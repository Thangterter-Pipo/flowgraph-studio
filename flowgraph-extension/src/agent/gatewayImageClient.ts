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

async function blobOrResponseToDataUrl(res: Response, fallbackMime = 'image/png'): Promise<{ dataUrl: string; mimeType: string }> {
  const ct = (res.headers.get('content-type') || fallbackMime).split(';')[0].trim() || fallbackMime;
  const buf = await res.arrayBuffer();
  const base64 = bytesToBase64(new Uint8Array(buf));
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
        (reply) => resolve(reply),
      );
    });
    const res = bridgeRes?.data ?? bridgeRes?.payload;
    if (res) {
      let json: unknown;
      try { json = res.text ? JSON.parse(res.text) : undefined; } catch { json = undefined; }
      return { ok: Boolean(res.ok), status: Number(res.status ?? 0), json, text: res.text };
    }
  }
  const res = await fetch(url, { method: 'GET', headers, signal });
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
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;

  // 1. Primary 9Router endpoint: GET /v1/models/image
  const imgRes = await fetchJsonViaProxyOrDirect(`${base}/models/image`, headers, signal);
  if (imgRes.ok) {
    const ids = extractModelIds(imgRes.json);
    if (ids.length > 0) return ids;
  } else if (imgRes.status === 401 || imgRes.status === 403) {
    throw new Error(`GATEWAY_IMAGE_MODELS_HTTP_${imgRes.status}${imgRes.text ? `: ${imgRes.text.slice(0, 160)}` : ''}`);
  }

  // 2. Fallback: GET /v1/models and filter image-capable models
  const allRes = await fetchJsonViaProxyOrDirect(`${base}/models`, headers, signal);
  if (!allRes.ok) {
    throw new Error(`GATEWAY_IMAGE_MODELS_HTTP_${allRes.status}${allRes.text ? `: ${allRes.text.slice(0, 160)}` : ''}`);
  }
  const allIds = extractModelIds(allRes.json);
  return allIds.filter((id) => IMAGE_MODEL_NAME_RE.test(id));
}

export async function generateGatewayImage(req: GatewayImageRequest): Promise<GatewayImageResult> {
  const base = normalizeGatewayBase(req.baseUrl);
  const model = (req.model || '').trim();
  const prompt = (req.prompt || '').trim();
  if (!base) throw new Error('GATEWAY_URL_REQUIRED');
  if (!model) throw new Error('GATEWAY_IMAGE_MODEL_REQUIRED');
  if (!prompt) throw new Error('IMAGE_PROMPT_REQUIRED');

  const size = aspectRatioToSize(req.aspectRatio);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (req.apiKey?.trim()) headers.Authorization = `Bearer ${req.apiKey.trim()}`;

  const body: Record<string, unknown> = {
    model,
    prompt,
    size,
    response_format: 'b64_json',
    ...(req.quality ? { quality: req.quality } : {}),
  };

  const res = await fetch(`${base}/images/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`GATEWAY_IMAGE_HTTP_${res.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    const { dataUrl, mimeType } = await blobOrResponseToDataUrl(res, 'image/png');
    return { dataUrl, mimeType, model, size };
  }

  const payload = (await res.json()) as {
    data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
  };
  const first = Array.isArray(payload?.data) ? payload.data[0] : undefined;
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
      const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/.exec(url);
      return {
        dataUrl: url,
        mimeType: mimeMatch?.[1] || 'image/png',
        model,
        size,
        ...(first.revised_prompt ? { revisedPrompt: first.revised_prompt } : {}),
      };
    }
    const imgRes = await fetch(url, { method: 'GET', signal: req.signal });
    if (!imgRes.ok) throw new Error(`GATEWAY_IMAGE_URL_FETCH_HTTP_${imgRes.status}`);
    const { dataUrl, mimeType } = await blobOrResponseToDataUrl(imgRes, 'image/png');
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
