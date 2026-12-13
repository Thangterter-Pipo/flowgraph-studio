import { assertSafeGatewayEndpoint, fetchDirectorStream } from './directorStreaming';
import type {AgentStreamSnapshot} from './streamTypes';
import { loadSettings } from '../ui/studio/SettingsModal';
import { redactSensitiveText } from '../shared/security';
import type { AgentMessage, AgentChatMessage, AgentTool, ToolCall } from './types';
import { extractTextToolCalls } from './textToolCalls';

export interface AgentClientConfig {
  baseUrl?: string;
  token?: string;
  model?: string;
}

export interface ChatCompletionResponse {
  message: AgentMessage;
  finishReason?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

function sanitizeLogUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return rawUrl;
  }
}

interface RawUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

interface RawToolCall {
  id?: string;
  type?: string;
  index?: number;
  function?: {
    name?: string;
    arguments?: unknown;
  };
}

interface RawChatPayload {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: RawToolCall[];
    };
    finish_reason?: string;
  }>;
  usage?: RawUsage;
}

interface ProxyBridgeReply {
  data?: { ok?: boolean; status?: number; text?: string; statusText?: string };
  payload?: { ok?: boolean; status?: number; text?: string; statusText?: string };
}

interface GatewayHttpError extends Error {
  status?: number;
  responseText?: string;
  retryAfterMs?: number;
}

function createHttpError(message: string, status: number, responseText: string, retryAfter?: string | null): GatewayHttpError {
  const err: GatewayHttpError = new Error(message);
  err.status = status;
  err.responseText = responseText;
  if (retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter)) err.retryAfterMs = Math.min(40_000, Number(retryAfter) * 1000);
  return err;
}

function readHttpError(err: unknown): { status?: number; responseText?: string; message?: string; retryAfterMs?: number } {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    return {
      retryAfterMs: typeof record.retryAfterMs === 'number' ? record.retryAfterMs : undefined,
      status: typeof record.status === 'number' ? record.status : undefined,
      responseText: typeof record.responseText === 'string' ? record.responseText : undefined,
      message: typeof record.message === 'string' ? record.message : undefined,
    };
  }
  return { message: typeof err === 'string' ? err : undefined };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Detect a gateway-wrapped upstream failure returned as plain assistant content. */
export function wrappedUpstreamError(rawText: string): string | undefined {
  try {
    const json = JSON.parse(rawText) as { choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown[] } }> };
    const msg = json?.choices?.[0]?.message;
    if (!msg || (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0)) return undefined;
    const content = typeof msg.content === 'string' ? msg.content.trim() : '';
    if (content.length > 600 || !/^\[error\]/i.test(content)) return undefined;
    return /overload|\bbusy\b|try again|retry your request|temporarily|unavailable|error occurred while processing|rate[ _-]?limit|timeout|quota|billing|unauthorized|authentication|forbidden|invalid[ _-]?api[ _-]?key/i.test(content)
      ? redactSensitiveText(content).slice(0, 300)
      : undefined;
  } catch {
    return undefined;
  }
}

// AUTO: omit max_tokens so each model/gateway selects its supported output budget.
// Fallback budgets are only used if a provider explicitly REQUIRES this parameter.
export const DIRECTOR_REQUIRED_TOKEN_BUDGETS = [32768, 16384, 8192, 4096] as const;
/** Bounded backoff before re-sending a chat request after a gateway overload (HTTP 429/5xx). */
export const GATEWAY_OVERLOAD_BACKOFF_MS: readonly number[] = [2_000, 4_000, 8_000, 12_000, 18_000, 25_000, 30_000, 40_000];

export class AgentClient {
  private baseUrl!: string;
  private bearerToken!: string;
  private model!: string;
  private readonly customConfig?: AgentClientConfig;

  constructor(customConfig?: AgentClientConfig) {
    this.customConfig = customConfig;
    this.refreshConfig();
  }

  private refreshConfig(): void {
    const settings = loadSettings();
    this.baseUrl = (this.customConfig?.baseUrl || settings.aiGatewayUrl || 'http://localhost:20128/v1').replace(/\/$/, '');
    const userDefinedToken = this.customConfig?.token !== undefined ? this.customConfig.token : settings.aiApiKey;
    // Fail closed: never ship a baked-in credential. Local gateways still need
    // an explicit Settings → AI API key (can be any shared secret the gateway expects).
    this.bearerToken = (userDefinedToken || '').trim();
    this.model = this.customConfig?.model || settings.aiModel || 'cx/gpt-5.6-luna';
  }

  public getConfig(): { baseUrl: string; model: string; hasToken: boolean } {
    this.refreshConfig();
    return {
      baseUrl: sanitizeLogUrl(this.baseUrl),
      model: this.model,
      hasToken: Boolean(this.bearerToken),
    };
  }

  private parseSsePayload(raw: string): RawChatPayload | null {
    if (!/^data:\s*/m.test(raw)) return null;
    let content = '';
    let finishReason: string | undefined;
    let usage: RawUsage | undefined;
    let parsedAny = false;
    const calls = new Map<number, { id: string; type: 'function'; function: { name: string; arguments: string } }>();
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^data:\s*(.*)$/);
      if (!m) continue;
      const frame = m[1].trim();
      if (!frame || frame === '[DONE]') continue;
      let chunk: unknown;
      try {
        chunk = JSON.parse(frame);
      } catch {
        continue; // ignore malformed SSE event
      }
      if (!isPlainRecord(chunk)) continue;
      if (chunk.error) {
        const msg = isPlainRecord(chunk.error) && typeof chunk.error.message === 'string'
          ? redactSensitiveText(chunk.error.message).slice(0, 400)
          : 'SSE_UPSTREAM_ERROR';
        throw new Error(`AI Gateway SSE error: ${msg}`);
      }
      parsedAny = true;
      if (isPlainRecord(chunk.usage)) usage = chunk.usage as RawUsage;
      const choices = Array.isArray(chunk.choices) ? chunk.choices : undefined;
      const ch = choices && isPlainRecord(choices[0]) ? choices[0] : undefined;
      if (!ch) continue;
      if (typeof ch.finish_reason === 'string') finishReason = ch.finish_reason;
      const delta = isPlainRecord(ch.delta) ? ch.delta : isPlainRecord(ch.message) ? ch.message : {};
      if (typeof delta.content === 'string') content += delta.content;
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          if (!isPlainRecord(tc)) continue;
          const idx = Number.isInteger(tc.index) ? Number(tc.index) : 0;
          const tcId = typeof tc.id === 'string' ? tc.id : '';
          const fn = isPlainRecord(tc.function) ? tc.function : undefined;
          const entry = calls.get(idx) ?? { id: tcId, type: 'function' as const, function: { name: '', arguments: '' } };
          if (tcId) entry.id = tcId;
          if (typeof fn?.name === 'string') entry.function.name += fn.name;
          if (typeof fn?.arguments === 'string') entry.function.arguments += fn.arguments;
          calls.set(idx, entry);
        }
      }
    }
    if (!parsedAny) return null;
    const orderedCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, v]) => v);
    return {
      choices: [{
        message: {
          role: 'assistant',
          content: content || null,
          ...(orderedCalls.length ? { tool_calls: orderedCalls } : {}),
        },
        finish_reason: finishReason || (orderedCalls.length ? 'tool_calls' : 'stop'),
      }],
      ...(usage ? { usage } : {}),
    };
  }

  private cleanJsonPayload(text: string): RawChatPayload {
    let clean = (text || '').trim();
    if (clean.endsWith('data: [DONE]')) {
      clean = clean.slice(0, -12).trim();
    }
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    }
    try {
      const parsed: unknown = JSON.parse(clean);
      return isPlainRecord(parsed) ? (parsed as RawChatPayload) : {};
    } catch {
      const sseObj = this.parseSsePayload(text || '');
      if (sseObj) return sseObj;
      const first = clean.indexOf('{');
      const last = clean.lastIndexOf('}');
      if (first !== -1 && last !== -1 && last > first) {
        try {
          const parsed: unknown = JSON.parse(clean.slice(first, last + 1));
          return isPlainRecord(parsed) ? (parsed as RawChatPayload) : {};
        } catch {
          throw new Error('AI Gateway trả về phản hồi JSON không hợp lệ hoặc chứa nhiều sự kiện. Chưa xác nhận model đã nhận được media; hãy chọn model/gateway có hỗ trợ multimodal.');
        }
      }
      throw new Error(`Invalid JSON returned from AI Gateway: ${redactSensitiveText(clean).slice(0, 150)}...`);
    }
  }

  private async executeFetch(
    url: string,
    headers: Record<string, string>,
    bodyStr: string,
    signal?: AbortSignal
  ): Promise<string> {
    assertSafeGatewayEndpoint(url, 'AI_GATEWAY_ENDPOINT_INVALID');
    if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
      const bridgeRes = await new Promise<ProxyBridgeReply | undefined>((resolve, reject) => {
        if (signal?.aborted) {
          return reject(new Error('Aborted'));
        }
        const cleanup = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => {
          cleanup();
          reject(new Error('Aborted'));
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error('AI_GATEWAY_TIMEOUT'));
        }, 180000);
        signal?.addEventListener('abort', onAbort, { once: true });

        try {
          chrome.runtime.sendMessage(
            {
              type: 'FLOWGRAPH_PROXY_FETCH',
              payload: { url, method: 'POST', headers, body: bodyStr },
            },
            (reply) => {
              cleanup();
              const error = chrome.runtime.lastError;
              if (error) {
                reject(new Error('AI_GATEWAY_BRIDGE_UNAVAILABLE'));
                return;
              }
              resolve(isPlainRecord(reply) ? (reply as ProxyBridgeReply) : undefined);
            }
          );
        } catch (syncError) {
          cleanup();
          reject(syncError);
        }
      });

      const response = bridgeRes?.data || bridgeRes?.payload;
      if (!response?.ok) {
        const status = response?.status || 500;
        const msg = redactSensitiveText(response?.text || response?.statusText || 'Bridge fetch failed');
        throw createHttpError(`AI Gateway error HTTP ${status}: ${msg}`, status, msg);
      }
      return response.text ?? '';
    }

    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: bodyStr,
      signal,
    });

    if (!res.ok) {
      const errText = redactSensitiveText(await res.text().catch(() => ''));
      throw createHttpError(`AI Gateway error HTTP ${res.status}: ${errText || res.statusText}`, res.status, errText, res.headers?.get('Retry-After'));
    }
    return await res.text();
  }

  /**
   * Vision-only gateway request using actual in-memory JPEG frames. No tools,
   * no media generation and no persistent storage of image bytes.
   */
  public async analyzeImages(request: {
    systemPrompt:string;userText:string;imageDataUrls:string[];signal?:AbortSignal;
  }): Promise<{text:string;model:string}> {
    this.refreshConfig();
    if(!this.bearerToken)throw new Error('Chưa cấu hình AI Gateway token để đánh giá ảnh.');
    if(request.imageDataUrls.length<1||request.imageDataUrls.length>4
      ||request.imageDataUrls.some(src=>!src.startsWith('data:image/jpeg;base64,')||src.length>400000))
      throw new Error('VISION_INVALID_FRAMES');
    const body=JSON.stringify({
      model:this.model,
      messages:[
        {role:'system',content:request.systemPrompt},
        {role:'user',content:[
          {type:'text',text:request.userText},
          ...request.imageDataUrls.map(url=>({type:'image_url',image_url:{url,detail:'low'}})),
        ]},
      ],temperature:0.15,stream:false,
    });
    const url=this.baseUrl+'/chat/completions';
    const response=await this.executeFetch(url,{
      'Content-Type':'application/json',Authorization:'Bearer '+this.bearerToken,
    },body,request.signal);
    const json=this.cleanJsonPayload(response);
    const content=json?.choices?.[0]?.message?.content;
    if(typeof content!=='string'||!content.trim())throw new Error('VISION_EMPTY_RESPONSE');
    return {text:content,model:this.model};
  }

  public async chat(
    messages: AgentChatMessage[],
    tools: AgentTool[],
    signal?: AbortSignal,
    onStream?: (snapshot:AgentStreamSnapshot)=>void
  ): Promise<ChatCompletionResponse> {
    this.refreshConfig();
    if (!this.bearerToken) {
      throw new Error('Chưa thiết lập AI Token. Vui lòng mở Settings và kiểm tra cấu hình.');
    }

    // Reject unsupported multimodal requests visibly. Never retry with a text-only
    // payload because that would make AI pretend it inspected missing media.
    const hasMedia = messages.some(message => Array.isArray(message.content)
      && message.content.some(part => part.type === 'image_url' || part.type === 'input_audio'));
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.bearerToken}`,
    };

    const makePayload = (modelName: string, maxTokens?: number) => ({
      model: modelName,
      messages,
      tools: tools.length > 0 ? tools : undefined,
      tool_choice: tools.length > 0 ? 'auto' : undefined,
      temperature: 0.65,
      ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
    });

    const url = `${this.baseUrl}/chat/completions`;
    const activeModel = this.model;
    let rawText: string;

    const rawRequest = (modelName:string,budget?:number)=>onStream
      ? fetchDirectorStream(url,headers,makePayload(modelName,budget),signal,onStream)
      : this.executeFetch(url,headers,JSON.stringify({...makePayload(modelName,budget),stream:false}),signal);
    // Chat completions never spend Flow credits and carry no side effects, so a
    // gateway "overloaded / temporarily unavailable" HTTP error is safe to retry a
    // few times with backoff (abortable) before surfacing it to the user.
    const request = async (modelName:string,budget?:number): Promise<string> => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const text = await rawRequest(modelName,budget);
          // Some gateways wrap an upstream failure as a normal HTTP 200 completion whose
          // only content is "[Error] ..." (no tool calls). Treat it as a transient overload.
          const payload = this.cleanJsonPayload(text);
          const upstream = (payload as Record<string, unknown>).error;
          if (upstream) throw new Error(`AI Gateway error: ${redactSensitiveText(isPlainRecord(upstream) ? String(upstream.message ?? upstream.code ?? '') : String(upstream)).slice(0, 400)}`);
          const firstChoice = Array.isArray((payload as { choices?: unknown[] }).choices)
            ? (payload as { choices: Array<{ finish_reason?: unknown; message?: { content?: unknown; tool_calls?: unknown[] } }> }).choices[0]
            : undefined;
          const finishReason = typeof firstChoice?.finish_reason === 'string' ? firstChoice.finish_reason.toLowerCase() : '';
          const hasToolCalls = Array.isArray(firstChoice?.message?.tool_calls) && firstChoice!.message!.tool_calls!.length > 0;
          const hasContent = typeof firstChoice?.message?.content === 'string' && firstChoice.message.content.trim().length > 0;
          if ((finishReason === 'failed' || finishReason === 'error') && !hasToolCalls && !hasContent) {
            throw createHttpError(`AI Gateway returned empty completion with finish_reason=${finishReason}`, 503, `finish_reason=${finishReason}`);
          }
          const wrapped = wrappedUpstreamError(JSON.stringify(payload));
          if (wrapped) throw createHttpError(`AI Gateway upstream error: ${wrapped}`, 503, wrapped);
          return text;
        } catch (error: unknown) {
          const parsed = readHttpError(error);
          const detail = `${parsed.responseText ?? ''} ${parsed.message ?? ''}`.slice(0, 1200);
          const denied = [401, 403].includes(Number(parsed.status)) || /insufficient[ _-]?(?:quota|credit)|quota[ _-]?exceeded|invalid[ _-]?api[ _-]?key|token_revoked|invalidated oauth token|invalid_grant|oauth.{0,24}revoked|authentication_error|unauthorized|billing|authentication|forbidden/i.test(detail);
          const overloaded = !denied && ([408, 429].includes(Number(parsed.status)) || Number(parsed.status) >= 500 || /overload|\bbusy\b|temporarily unavailable|service unavailable|try again later|rate[ _-]?limit|upstream connection lost|connection (?:lost|reset|closed|dropped)|socket hang up|bad gateway|gateway timeout/i.test(detail));
          const baseDelay = GATEWAY_OVERLOAD_BACKOFF_MS[attempt];
          if (signal?.aborted) throw new Error('Aborted');
          if (!overloaded) throw error;
          if (baseDelay === undefined) throw new Error('AI Gateway đang quá tải. Đã thử kết nối lại nhiều lần; vui lòng thử lại sau.');
          const delayMs = Math.min(40_000, Math.max(baseDelay + Math.floor(Math.random() * 100), parsed.retryAfterMs ?? 0));
          onStream?.({ text: '', tools: [] });
          console.info(`[AgentClient] Gateway overloaded (HTTP ${parsed.status}); retry ${attempt + 1}/${GATEWAY_OVERLOAD_BACKOFF_MS.length} in ${delayMs}ms.`);
          await new Promise<void>((resolve) => {
            const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
            const timer = setTimeout(done, delayMs);
            signal?.addEventListener('abort', done, { once: true });
            if (signal?.aborted) done();
          });
          if (signal?.aborted) throw new Error('Aborted');
        }
      }
    };
    const requestWithBudgetFallback = async (modelName: string): Promise<string> => {
      try {
        return await request(modelName);
      } catch (error: unknown) {
        const parsed = readHttpError(error);
        const detail = String(parsed.responseText || parsed.message || '').slice(0, 1200);
        const requiresBudget = [400, 422].includes(Number(parsed.status))
          && /max_tokens|max_completion_tokens/i.test(detail)
          && /(required|missing|must.be.provided|field.required|is.required)/i.test(detail);
        if (!requiresBudget || signal?.aborted) throw error;
      }
      // The gateway explicitly requires a numeric cap: negotiate a compatible
      // one, without duplicating work on network errors or server timeouts.
      for (const budget of DIRECTOR_REQUIRED_TOKEN_BUDGETS) {
        try {
          return await request(modelName,budget);
        } catch (error: unknown) {
          const parsed = readHttpError(error);
          const detail = String(parsed.responseText || parsed.message || '').slice(0, 1200);
          const rejected = [400, 413, 422].includes(Number(parsed.status))
            && /max_tokens|max_completion_tokens|token.limit|context.length|too.many.tokens/i.test(detail);
          if (!rejected || signal?.aborted || budget === DIRECTOR_REQUIRED_TOKEN_BUDGETS.at(-1)) throw error;
        }
      }
      throw new Error('AI Gateway không chấp nhận ngân sách token đã thương lượng.');
    };
    try {
      rawText = await requestWithBudgetFallback(activeModel);
    } catch (err: unknown) {
      const parsed = readHttpError(err);
      if (parsed.status === 404 && activeModel.startsWith('cx/')) {
        const fallbackModel = activeModel.replace(/^cx\//, 'x/');
        console.info('[AgentClient] Model alias not found (404); trying fallback alias.');
        rawText = await requestWithBudgetFallback(fallbackModel);
      } else {
        const detail = String(parsed.responseText || parsed.message || '');
        if (
          Number(parsed.status) >= 500 &&
          /token_revoked|invalidated oauth token|invalid_grant|oauth.{0,24}revoked|authentication_error|invalid[ _-]?api[ _-]?key/i.test(detail.slice(0, 1500))
        ) {
          throw new Error('AI Gateway báo lỗi xác thực tài khoản upstream (token_revoked / Invalid API key). Hãy kiểm tra hoặc đăng nhập lại tài khoản/API key trên AI Gateway (9Router) rồi thử lại.');
        }
        if (
          hasMedia &&
          [400, 415, 422].includes(Number(parsed.status)) &&
          /image|audio|multimodal|content.?type|input_audio|unsupported/i.test(detail.slice(0, 1500))
        ) {
          throw new Error('Model/Gateway hiện tại không nhận được media đính kèm. Hãy chọn model có hỗ trợ Vision/Audio trong Cài đặt AI; chưa có nội dung media nào được phân tích.');
        }
        if (
          parsed.status === 413 ||
          ([400, 422].includes(Number(parsed.status)) &&
            /context.length|context.window|maximum.context|too.many.tokens|input.too.long|prompt.too.long/i.test(detail))
        ) {
          throw new Error('AI Gateway từ chối do yêu cầu vượt dung lượng hoặc context window của model. Nội dung đã gửi vẫn trong lịch sử; hãy chọn model context lớn hơn hoặc chia yêu cầu theo nhiệm vụ. Không tự động gửi lại.');
        }
        throw err;
      }
    }

    if(signal?.aborted)throw Error('Aborted');
    const json = this.cleanJsonPayload(rawText);
    const choice = json.choices?.[0];
    if (!choice || !choice.message) {
      throw new Error('AI Gateway không trả về lựa chọn hợp lệ.');
    }

    const resMsg = choice.message;
    const toolCalls: ToolCall[] = [];

    if (Array.isArray(resMsg.tool_calls)) {
      for (const tc of resMsg.tool_calls) {
        if ((!tc.type || tc.type === 'function') && tc.function?.name) {
          toolCalls.push({
            id: tc.id || `call_${Math.random().toString(36).slice(2, 9)}`,
            type: 'function',
            function: {
              name: tc.function.name,
              arguments: typeof tc.function.arguments === 'string'
                ? tc.function.arguments
                : JSON.stringify(tc.function.arguments || {}),
            },
          });
        }
      }
    }

    let finalContent = resMsg.content || null;
    if (toolCalls.length === 0 && typeof finalContent === 'string' && tools.length > 0) {
      // Some gateway/upstream models print tool calls as XML/JSON text instead of
      // structured tool_calls. Recover only complete blocks for offered tools.
      const recovered = extractTextToolCalls(finalContent, tools.map((t) => t.function.name));
      if (recovered.calls.length > 0) {
        for (const call of recovered.calls) {
          toolCalls.push({
            id: `call_${Math.random().toString(36).slice(2, 9)}`,
            type: 'function',
            function: { name: call.name, arguments: call.arguments },
          });
        }
        finalContent = recovered.remainingContent || null;
        console.info(`[AgentClient] Recovered ${recovered.calls.length} text-format tool call(s) from assistant content.`);
      }
    }

    return {
      message: {
        role: 'assistant',
        content: finalContent,
        tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
      },
      finishReason: toolCalls.length > 0 && !(Array.isArray(resMsg.tool_calls) && resMsg.tool_calls.length > 0)
        ? 'tool_calls'
        : choice.finish_reason,
      usage: json.usage
        ? {
            promptTokens: json.usage.prompt_tokens,
            completionTokens: json.usage.completion_tokens,
            totalTokens: json.usage.total_tokens,
          }
        : undefined,
    };
  }
}
