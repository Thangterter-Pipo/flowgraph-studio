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

  constructor(options: GatewayClientOptions = {}) {
    const defaultModel = options.defaultModel || (typeof window !== 'undefined' ? (() => {
      try {
        const raw = localStorage.getItem('flowgraph.settings.v1');
        return raw ? JSON.parse(raw).aiModel : undefined;
      } catch { return undefined; }
    })() : undefined) || 'cx/gpt-5.6-luna';

    const baseUrl = options.baseUrl || (typeof window !== 'undefined' ? (() => {
      try {
        const raw = localStorage.getItem('flowgraph.settings.v1');
        return raw ? JSON.parse(raw).aiGatewayUrl : undefined;
      } catch { return undefined; }
    })() : undefined) || 'http://localhost:20128/v1';

    const configuredKey = options.apiKey !== undefined ? options.apiKey : getAiApiKey();
    // Fail closed: never ship a baked-in credential. Configure aiApiKey in Studio
    // settings; enhancePrompt throws if the key is still empty.
    const apiKey = String(configuredKey ?? '').trim();

    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
    this.defaultModel = defaultModel;
  }

  updateConfig(options: GatewayClientOptions): void {
    if (options.baseUrl) this.baseUrl = options.baseUrl.replace(/\/$/, '');
    if (options.apiKey !== undefined) this.apiKey = options.apiKey;
    if (options.defaultModel) this.defaultModel = options.defaultModel;
  }

  async enhancePrompt(prompt: string, options?: GeminiEnhanceOptions): Promise<string> {
    const style = options?.style || 'AUTO';
    const custom = options?.customInstruction ? ` Additional instructions: ${options.customInstruction}` : '';
    const styleClause = style === 'AUTO' 
      ? 'Style requested: Automatically analyze the intent and topic of the user prompt to apply the most optimal visual aesthetic and cinematic grade.'
      : `Style requested: ${style}.`;

    const systemPrompt = `You are a world-class prompt engineer for cinematic AI image and video generation (Google Flow / Veo / Imagen).
Your task is to take the user's base idea/prompt and expand it into a visually stunning, highly descriptive, photorealistic, cinematic prompt with lighting, atmosphere, camera lens, depth of field, and compositional details.
${styleClause}${custom}
OUTPUT RULE: Return ONLY the final enhanced English prompt. Do not write any preamble, explanation, notes, or markdown backticks.`;

    const payload = {
      model: options?.model || this.defaultModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ],
      temperature: 0.7,
      max_tokens: 1000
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
    }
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
      const bridgeRes = await new Promise<ProxyFetchReply | undefined>((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: 'FLOWGRAPH_PROXY_FETCH',
            payload: { url, method: 'POST', headers, body: bodyStr },
          },
          (reply) => {
            const err = chrome.runtime?.lastError?.message;
            resolve(err ? { ok: false, error: { message: err } } : (reply as ProxyFetchReply | undefined));
          }
        );
      });

      if (bridgeRes?.error && !bridgeRes?.data) {
        throw new Error(`AI Gateway bridge error: ${bridgeRes.error.message || JSON.stringify(bridgeRes.error)}`);
      }
      const response = bridgeRes?.data || bridgeRes?.payload;
      if (!response?.ok) {
        throw providerFailure(response?.status, response?.text || response?.statusText);
      }
      try {
        resData = JSON.parse(response.text ?? 'null') as ChatCompletionResponse | null;
      } catch {
        throw new Error('AI Gateway trả về dữ liệu không phải JSON. Kiểm tra cấu hình model và nhật ký gateway.');
      }
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      let res: Response;
      try {
        res = await fetch(url, { method: 'POST', headers, body: bodyStr, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw providerFailure(res.status, errText || res.statusText);
      }
      resData = (await res.json()) as ChatCompletionResponse | null;
    }

    const content = resData?.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('AI Gateway returned empty response content.');
    }

    return content;
  }
}
