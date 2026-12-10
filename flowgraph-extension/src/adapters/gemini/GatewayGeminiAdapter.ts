import type { GeminiAdapter, GeminiEnhanceOptions } from './GeminiAdapter';
import { getAiApiKey } from '../../shared/secretStore';

export interface GatewayClientOptions {
  baseUrl?: string;
  apiKey?: string;
  defaultModel?: string;
}

export class GatewayGeminiAdapter implements GeminiAdapter {
  private baseUrl: string;
  private apiKey: string;
  private defaultModel: string;
  private explicitBaseUrl?: string;
  private explicitApiKey?: string;
  private explicitModel?: string;

  constructor(options: GatewayClientOptions = {}) {
    this.explicitBaseUrl = options.baseUrl;
    this.explicitApiKey = options.apiKey;
    this.explicitModel = options.defaultModel;
    this.baseUrl = 'http://localhost:20128/v1';
    this.apiKey = '';
    this.defaultModel = 'cx/gpt-5.6-luna';
    this.refreshConfig();
  }

  private readStoredSettings(): { aiGatewayUrl?: string; aiModel?: string; aiApiKey?: string } {
    if (typeof window === 'undefined') return {};
    for (const key of ['flowgraph_settings', 'flowgraph.settings.v1']) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as { aiGatewayUrl?: string; aiModel?: string; aiApiKey?: string };
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        }
      } catch { /* ignore malformed settings */ }
    }
    return {};
  }

  private refreshConfig(): void {
    const settings = this.readStoredSettings();
    const baseUrl = this.explicitBaseUrl || settings.aiGatewayUrl || this.baseUrl || 'http://localhost:20128/v1';
    const configuredKey = this.explicitApiKey !== undefined ? this.explicitApiKey : (getAiApiKey() || settings.aiApiKey);
    const defaultModel = this.explicitModel || settings.aiModel || this.defaultModel || 'cx/gpt-5.6-luna';
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = String(configuredKey ?? '').trim();
    this.defaultModel = defaultModel;
  }

  updateConfig(options: GatewayClientOptions): void {
    if (options.baseUrl) {
      this.explicitBaseUrl = options.baseUrl;
      this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    }
    if (options.apiKey !== undefined) {
      this.explicitApiKey = options.apiKey;
      this.apiKey = String(options.apiKey).trim();
    }
    if (options.defaultModel) {
      this.explicitModel = options.defaultModel;
      this.defaultModel = options.defaultModel;
    }
  }

  async enhancePrompt(prompt: string, options?: GeminiEnhanceOptions): Promise<string> {
    if (options?.abortSignal?.aborted) {
      throw new Error('AI Gateway request aborted.');
    }
    this.refreshConfig();
    const style = options?.style || 'AUTO';
    const custom = options?.customInstruction ? ` Additional instructions: ${options.customInstruction}` : '';
    const styleClause = style === 'AUTO' 
      ? 'Style requested: Automatically analyze the intent and topic of the user prompt to apply the most optimal visual aesthetic and cinematic grade.'
      : `Style requested: ${style}.`;

    const systemPrompt = `You are a world-class prompt engineer for cinematic AI image and video generation (Google Flow / Veo / Imagen).
Your task is to take the user's base idea/prompt and expand it into a visually stunning, highly descriptive, photorealistic, cinematic prompt with lighting, atmosphere, camera lens, depth of field, and compositional details.
FRAMING RULE: Unless the user explicitly requests a border or decorative frame, specify full-bleed edge-to-edge imagery filling 100% of the canvas corner-to-corner with no white borders, outer margins, letterbox bars, film-strip sprocket holes, or decorative frames. Never introduce border-triggering wording such as "contact sheet", "film strip", "storyboard page", or "framed panels".
${styleClause}${custom}
OUTPUT RULE: Return ONLY the final enhanced English prompt. Do not write any preamble, explanation, notes, or markdown backticks.`;

    const payload = {
      model: options?.model || this.defaultModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ],
      temperature: 0.7,
      max_tokens: 1000,
      stream: false,
    };

    const url = `${this.baseUrl}/chat/completions`;
    if (!this.apiKey) {
      throw new Error('AI Gateway API key is missing. Set "aiApiKey" in Studio settings for this gateway URL.');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.apiKey}`
    };
    const bodyStr = JSON.stringify(payload);

    interface ChatCompletionResponse {
      choices?: Array<{ message?: { content?: string | null } }>;
      error?: { message?: string };
    }
    const parseCompletionOrSse = (rawText: string): ChatCompletionResponse | null => {
      const trimmed = (rawText ?? '').trim();
      if (!trimmed) return null;
      try {
        return JSON.parse(trimmed) as ChatCompletionResponse | null;
      } catch {
        if (!/^data:\s*/m.test(trimmed)) {
          throw new Error('AI Gateway trả về dữ liệu không phải JSON. Kiểm tra cấu hình model và nhật ký gateway.');
        }
        let content = '';
        let parsedAny = false;
        let sseErrorMessage: string | undefined;
        for (const line of trimmed.split(/\r?\n/)) {
          const m = line.match(/^data:\s*(.*)$/);
          if (!m) continue;
          const frame = m[1].trim();
          if (!frame || frame === '[DONE]') continue;
          try {
            const chunk = JSON.parse(frame) as {
              choices?: Array<{ delta?: { content?: string | null }; message?: { content?: string | null } }>;
              error?: { message?: string };
            };
            parsedAny = true;
            if (!sseErrorMessage && typeof chunk?.error?.message === 'string' && chunk.error.message.trim()) {
              sseErrorMessage = chunk.error.message.trim().slice(0, 180).replace(/[\r\n\t]+/g, ' ');
            }
            const deltaText = chunk?.choices?.[0]?.delta?.content ?? chunk?.choices?.[0]?.message?.content;
            if (typeof deltaText === 'string') content += deltaText;
          } catch { /* skip malformed SSE frame */ }
        }
        if (!parsedAny) {
          throw new Error('AI Gateway trả về dữ liệu không phải JSON. Kiểm tra cấu hình model và nhật ký gateway.');
        }
        if (!content.trim() && sseErrorMessage) {
          throw new Error(`AI Gateway SSE error: ${sseErrorMessage}`);
        }
        return { choices: [{ message: { content } }] };
      }
    };
    let resData: ChatCompletionResponse | null = null;

    // Cloudflare 524 means the origin did not respond before the proxy timeout.
    // The upstream request might still complete after the client receives 524:
    // never automatically resubmit it or expose the HTML error document in UI.
    const providerFailure = (status: number | undefined, body: unknown): Error => {
      if (status === 524) {
        return new Error('AI Gateway HTTP 524: máy chủ gốc phản hồi quá hạn (Cloudflare). '
          + 'Không tự gửi lại vì chưa xác định yêu cầu trước có được xử lý hay không. '
          + 'Kiểm tra gateway/model và nhật ký máy chủ trước khi chạy lại.');
      }
      const text = typeof body === 'string' ? body : '';
      const isHtml = /<!doctype html|<html[\s>]/i.test(text);
      const hint = isHtml ? 'Máy chủ trả về trang lỗi HTML.' : (text.slice(0, 180).replace(/[\r\n\t]+/g, ' '));
      return new Error(`AI Gateway HTTP ${status ?? 'unknown'}: ${hint || 'Request failed.'}`);
    };

    // Use chrome.runtime.sendMessage to execute fetch in the background service worker (bypassing page CORS/Mixed-Content)
    if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
      interface ProxyFetchPayload {
        ok?: boolean;
        status?: number;
        statusText?: string;
        text?: string;
      }
      interface ProxyFetchReply {
        ok?: boolean;
        error?: { message?: string };
        data?: ProxyFetchPayload;
        payload?: ProxyFetchPayload;
      }
      const abortSignal = options?.abortSignal;
      const bridgeRes = await new Promise<ProxyFetchReply | undefined>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          clearTimeout(timer);
          abortSignal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('AI Gateway request aborted.'));
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ok: false, error: { message: 'AI Gateway bridge request timed out.' } });
        }, 120_000);
        abortSignal?.addEventListener('abort', onAbort, { once: true });
        try {
          chrome.runtime.sendMessage(
            {
              type: 'FLOWGRAPH_PROXY_FETCH',
              payload: { url, method: 'POST', headers, body: bodyStr },
            },
            (reply) => {
              // Always consume chrome.runtime.lastError before checking settled.
              const err = chrome.runtime?.lastError?.message;
              if (settled) return;
              settled = true;
              cleanup();
              resolve(err ? { ok: false, error: { message: err } } : (reply as ProxyFetchReply | undefined));
            }
          );
        } catch (err) {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ ok: false, error: { message: err instanceof Error ? err.message : 'Service worker message send failed' } });
        }
      });

      if (bridgeRes?.error && !bridgeRes?.data) {
        throw new Error(`AI Gateway bridge error: ${bridgeRes.error.message || JSON.stringify(bridgeRes.error)}`);
      }
      const response = bridgeRes?.data || bridgeRes?.payload;
      if (!response?.ok) {
        throw providerFailure(response?.status, response?.text || response?.statusText);
      }
      resData = parseCompletionOrSse(response.text ?? '');
    } else {
      const controller = new AbortController();
      const abortSignal = options?.abortSignal;
      const onAbort = () => controller.abort();
      abortSignal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(url, { method: 'POST', headers, body: bodyStr, signal: controller.signal });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw providerFailure(res.status, errText || res.statusText);
        }
        const rawText = await res.text();
        resData = parseCompletionOrSse(rawText);
      } finally {
        clearTimeout(timer);
        abortSignal?.removeEventListener('abort', onAbort);
      }
    }

    const content = resData?.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('AI Gateway returned empty response content.');
    }

    return content;
  }
}
