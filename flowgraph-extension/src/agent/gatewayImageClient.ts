import { assertSafeGatewayEndpoint } from './directorStreaming';
import { isSafeHttpsUrl, redactSensitiveText } from '../shared/security';

export const MAX_GATEWAY_IMAGE_BYTES = 25 * 1024 * 1024;

export interface GatewayImageRequest {
  baseUrl: string;
  apiKey?: string;
  model: string;
  prompt: string;
  aspectRatio?: '16:9' | '9:16' | '1:1' | string;
  quality?: 'standard' | 'hd';
  signal?: AbortSignal;
}

export interface GatewayImageResult {
  dataUrl: string;
  mimeType: string;
  model: string;
  size: string;
  revisedPrompt?: string;
}

function normalizeGatewayBase(baseUrl: string): string {
  return (baseUrl || '').trim().replace(/\/+$/, '');
}

function aspectRatioToSize(aspectRatio?: string): string {
  const norm = (aspectRatio || '').trim();
  if (norm === '9:16') return '1024x1792';
  if (norm === '1:1') return '1024x1024';
  return '1792x1024';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function streamImageResponseToDataUrl(
  res: Response,
  maxBytes = MAX_GATEWAY_IMAGE_BYTES,
): Promise<{ dataUrl: string; mimeType: string }> {
  const ct = (res.headers.get('content-type') || '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ct.startsWith('image/')) {
    void res.body?.cancel().catch(() => undefined);
    throw new Error('GATEWAY_IMAGE_INVALID_CONTENT_TYPE');
  }

  const rawCl = res.headers.get('content-length');
  const contentLength = rawCl !== null ? Number(rawCl) : 0;
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    void res.body?.cancel().catch(() => undefined);
    throw new Error('GATEWAY_IMAGE_SIZE_LIMIT_EXCEEDED');
  }

  let merged: Uint8Array;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new Error('GATEWAY_IMAGE_SIZE_LIMIT_EXCEEDED');
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new Error('GATEWAY_IMAGE_SIZE_LIMIT_EXCEEDED');
    }
    merged = new Uint8Array(buf);
  }

  const base64 = bytesToBase64(merged);
  return { dataUrl: `data:${ct};base64,${base64}`, mimeType: ct };
}

const IMAGE_MODEL_NAME_RE =
  /(?:image|imagen|dall[-_]?e|flux|banana|midjourney|ideogram|recraft|sdxl|stable[-_]?diffusion|grok[-_]?2[-_]?image|qwen[-_]?image|seedream|kolors|kling[-_]?image)/i;

function extractModelIds(payload: unknown): string[] {
  if (!payload) return [];
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { data?: unknown[] }).data)
      ? (payload as { data: unknown[] }).data
      : Array.isArray((payload as { models?: unknown[] }).models)
        ? (payload as { models: unknown[] }).models
        : [];
  const ids: string[] = [];
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      ids.push(item.trim());
    } else if (item && typeof item === 'object') {
      const rec = item as { id?: unknown; name?: unknown; model?: unknown };
      const id = typeof rec.id === 'string' ? rec.id.trim()
        : typeof rec.model === 'string' ? rec.model.trim()
          : typeof rec.name === 'string' ? rec.name.trim() : '';
      if (id) ids.push(id);
    }
  }
  return Array.from(new Set(ids));
}

async function fetchJsonViaProxyOrDirect(
  url: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ ok: boolean; status: number; json?: unknown; text?: string }> {
  if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
    const bridgeRes = await new Promise<{
      data?: { ok?: boolean; status?: number; text?: string };
      payload?: { ok?: boolean; status?: number; text?: string };
    } | undefined>((resolve) => {
      chrome.runtime.sendMessage(
        { type: 'FLOWGRAPH_PROXY_FETCH', payload: { url, method: 'GET', headers } },
        (reply) => {
          const lastError = chrome.runtime.lastError;
          resolve(lastError ? undefined : reply);
        },
      );
    });
    const res = bridgeRes?.data ?? bridgeRes?.payload;
    if (res) {
      let json: unknown;
      try { json = res.text ? JSON.parse(res.text) : undefined; } catch { json = undefined; }
      return { ok: Boolean(res.ok), status: Number(res.status ?? 0), json, text: res.text };
    }
  }
  const res = await fetch(url, { method: 'GET', redirect: 'error', headers, signal });
  const text = await res.text().catch(() => '');
  let json: unknown;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { ok: res.ok, status: res.status, json, text };
}

export async function fetchGatewayImageModels(
  baseUrl: string,
  apiKey?: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const base = normalizeGatewayBase(baseUrl);
  if (!base) throw new Error('GATEWAY_URL_REQUIRED');
  assertSafeGatewayEndpoint(base, 'AI_GATEWAY_ENDPOINT_INVALID');
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;

  // 1. Primary 9Router endpoint: GET /v1/models/image
  const imgRes = await fetchJsonViaProxyOrDirect(`${base}/models/image`, headers, signal);
  if (imgRes.ok) {
    const ids = extractModelIds(imgRes.json);
    if (ids.length > 0) return ids;
  } else if (imgRes.status === 401 || imgRes.status === 403) {
    const safeText = imgRes.text ? redactSensitiveText(imgRes.text).slice(0, 160) : '';
    throw new Error(`GATEWAY_IMAGE_MODELS_HTTP_${imgRes.status}${safeText ? `: ${safeText}` : ''}`);
  }

  // 2. Fallback: GET /v1/models and filter image-capable models
  const allRes = await fetchJsonViaProxyOrDirect(`${base}/models`, headers, signal);
  if (!allRes.ok) {
    const safeText = allRes.text ? redactSensitiveText(allRes.text).slice(0, 160) : '';
    throw new Error(`GATEWAY_IMAGE_MODELS_HTTP_${allRes.status}${safeText ? `: ${safeText}` : ''}`);
  }
  const allIds = extractModelIds(allRes.json);
  return allIds.filter((id) => IMAGE_MODEL_NAME_RE.test(id));
}

export const CODEX_IMAGE_MODEL_PRESETS = [
  'cx/gpt-image-2.5',
  'cx/gpt-image-2.5-flare',
  'cx/gpt-image-2.5-sunburst',
  'cx/gpt-image-2.6-flare',
  'cx/gpt-image-2.6-sunburst',
  'cx/gpt-image-2',
  'cx/gpt-image-1.5',
  'cx/gpt-6.0-sol-image',
] as const;

function isCodexImageModel(model: string): boolean {
  return /^(?:cx|codex)\//i.test(model.trim());
}

function parseSseOrJsonImagePayload(rawText: string): { b64_json?: string; url?: string; revised_prompt?: string } | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const extractFromObj = (obj: unknown): { b64_json?: string; url?: string; revised_prompt?: string } | null => {
    if (!obj || typeof obj !== 'object') return null;
    const rec = obj as Record<string, unknown>;
    if (Array.isArray(rec.data)) {
      for (const item of rec.data) {
        if (item && typeof item === 'object') {
          const entry = item as { b64_json?: unknown; url?: unknown; revised_prompt?: unknown };
          const b64 = typeof entry.b64_json === 'string' && entry.b64_json.trim() ? entry.b64_json.trim() : undefined;
          const url = typeof entry.url === 'string' && entry.url.trim() ? entry.url.trim() : undefined;
          if (b64 || url) {
            return {
              ...(b64 ? { b64_json: b64 } : {}),
              ...(url ? { url } : {}),
              ...(typeof entry.revised_prompt === 'string' ? { revised_prompt: entry.revised_prompt } : {}),
            };
          }
        }
      }
    }
    const directB64 = typeof rec.b64_json === 'string' && rec.b64_json.trim()
      ? rec.b64_json.trim()
      : typeof rec.result === 'string' && rec.result.length > 100 && /^[A-Za-z0-9+/=]+$/.test(rec.result.trim())
        ? rec.result.trim()
        : undefined;
    const directUrl = typeof rec.url === 'string' && rec.url.trim() ? rec.url.trim() : undefined;
    if (directB64 || directUrl) {
      return {
        ...(directB64 ? { b64_json: directB64 } : {}),
        ...(directUrl ? { url: directUrl } : {}),
      };
    }
    return null;
  };

  try {
    const direct = extractFromObj(JSON.parse(trimmed));
    if (direct) return direct;
  } catch { /* may be SSE text/event-stream */ }

  let lastMatch: { b64_json?: string; url?: string; revised_prompt?: string } | null = null;
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean.startsWith('data:')) continue;
    const dataPart = clean.slice(5).trim();
    if (!dataPart || dataPart === '[DONE]') continue;
    try {
      const parsed = extractFromObj(JSON.parse(dataPart));
      if (parsed) lastMatch = parsed;
    } catch { /* ignore partial/heartbeat SSE lines */ }
  }
  return lastMatch;
}

export async function generateGatewayImage(req: GatewayImageRequest): Promise<GatewayImageResult> {
  const base = normalizeGatewayBase(req.baseUrl);
  const model = (req.model || '').trim();
  const prompt = (req.prompt || '').trim();
  if (!base) throw new Error('GATEWAY_URL_REQUIRED');
  assertSafeGatewayEndpoint(base, 'AI_GATEWAY_ENDPOINT_INVALID');
  if (!model) throw new Error('GATEWAY_IMAGE_MODEL_REQUIRED');
  if (!prompt) throw new Error('IMAGE_PROMPT_REQUIRED');

  const codex = isCodexImageModel(model);
  const size = aspectRatioToSize(req.aspectRatio);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: codex ? 'text/event-stream' : 'application/json, text/event-stream',
  };
  if (req.apiKey?.trim()) headers.Authorization = `Bearer ${req.apiKey.trim()}`;

  const body: Record<string, unknown> = codex
    ? {
        model,
        prompt,
        n: 1,
        size,
        quality: req.quality ?? 'auto',
        background: 'auto',
        image_detail: 'high',
        output_format: 'png',
        watermark: false,
        prompt_extend: false,
      }
    : {
        model,
        prompt,
        size,
        response_format: 'b64_json',
        ...(req.quality ? { quality: req.quality } : {}),
      };

  const endpoint = `${base}/images/generations`;
  let rawText = '';

  if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
    const bridgeRes = await new Promise<{
      data?: { ok?: boolean; status?: number; text?: string };
      payload?: { ok?: boolean; status?: number; text?: string };
    } | undefined>((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: 'FLOWGRAPH_PROXY_FETCH',
          payload: { url: endpoint, method: 'POST', headers, body: JSON.stringify(body) },
        },
        (reply) => {
          const lastError = chrome.runtime.lastError;
          resolve(lastError ? undefined : reply);
        },
      );
    });
    const proxyRes = bridgeRes?.data ?? bridgeRes?.payload;
    if (proxyRes) {
      if (!proxyRes.ok) {
        const safeText = proxyRes.text ? redactSensitiveText(proxyRes.text).slice(0, 200) : '';
        throw new Error(`GATEWAY_IMAGE_HTTP_${proxyRes.status ?? 0}${safeText ? `: ${safeText}` : ''}`);
      }
      rawText = proxyRes.text || '';
    }
  }

  if (!rawText) {
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!res.ok) {
      const errText = redactSensitiveText(await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`GATEWAY_IMAGE_HTTP_${res.status}${errText ? `: ${errText}` : ''}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) {
      const { dataUrl, mimeType } = await streamImageResponseToDataUrl(res, MAX_GATEWAY_IMAGE_BYTES);
      return { dataUrl, mimeType, model, size };
    }
    rawText = await res.text();
  }

  const first = parseSseOrJsonImagePayload(rawText);
  if (!first) throw new Error('GATEWAY_IMAGE_EMPTY_RESPONSE');

  if (typeof first.b64_json === 'string' && first.b64_json.trim()) {
    const raw = first.b64_json.trim();
    const dataUrl = raw.startsWith('data:image/') ? raw : `data:image/png;base64,${raw}`;
    const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/.exec(dataUrl);
    return {
      dataUrl,
      mimeType: mimeMatch?.[1] || 'image/png',
      model,
      size,
      ...(first.revised_prompt ? { revisedPrompt: first.revised_prompt } : {}),
    };
  }

  if (typeof first.url === 'string' && first.url.trim()) {
    const url = first.url.trim();
    if (url.startsWith('data:image/')) {
      const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(url);
      if (!mimeMatch?.[1] || !mimeMatch[2]) {
        throw new Error('GATEWAY_IMAGE_INVALID_CONTENT_TYPE');
      }
      const cleanB64 = mimeMatch[2].replace(/\s+/g, '');
      if (Math.floor((cleanB64.length * 3) / 4) > MAX_GATEWAY_IMAGE_BYTES) {
        throw new Error('GATEWAY_IMAGE_SIZE_LIMIT_EXCEEDED');
      }
      return {
        dataUrl: `data:${mimeMatch[1]};base64,${cleanB64}`,
        mimeType: mimeMatch[1],
        model,
        size,
        ...(first.revised_prompt ? { revisedPrompt: first.revised_prompt } : {}),
      };
    }
    if (!isSafeHttpsUrl(url)) {
      throw new Error('GATEWAY_IMAGE_URL_UNSAFE');
    }
    const imgRes = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      signal: req.signal,
    });
    if (!imgRes.ok) throw new Error(`GATEWAY_IMAGE_URL_FETCH_HTTP_${imgRes.status}`);
    const { dataUrl, mimeType } = await streamImageResponseToDataUrl(imgRes, MAX_GATEWAY_IMAGE_BYTES);
    return {
      dataUrl,
      mimeType,
      model,
      size,
      ...(first.revised_prompt ? { revisedPrompt: first.revised_prompt } : {}),
    };
  }

  throw new Error('GATEWAY_IMAGE_UNSUPPORTED_PAYLOAD');
}
