// swGenerateResponseCapture.ts - read the generated media id from Flow's own
// Generate response (observed over chrome.debugger Network events), so a video
// node does not have to open the new clip's editor just to learn its id.

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const MEDIA_KEY_RE = /^(mediaGenerationId|generatedMediaId|mediaId|mediaKey|videoId|imageId|name)$/i;
// Ids under these path segments are inputs or bookkeeping, never the new media.
const SKIP_PATH_RE = /^(operation|operations\.operation|request|requests|clientContext|project|projectId|scene|sceneId|workflow|session|startImage|endImage|referenceImages|videoInput|inputs?)$/i;

export function isFlowGenerateRequest(url: string, method?: string): boolean {
  if ((method ?? '').toUpperCase() !== 'POST') return false;
  if (/recaptcha|\/log\b|\/log\?|metrics|telemetry|analytics/i.test(url)) return false;
  return /batchAsyncGenerate|:generate|generateVideo|generateImage|runVideoFx|runImageFx|flowMedia:batch/i.test(url);
}

export function extractGeneratedMediaIds(body: string, exclude: string[]): string[] {
  let json: unknown;
  try {
    json = JSON.parse(String(body ?? '').replace(/^\)\]\}'\s*/, ''));
  } catch {
    return [];
  }
  const skip = new Set(exclude.map((id) => id.toLowerCase()));
  const found: string[] = [];
  const walk = (node: unknown, skipped: boolean) => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item, skipped);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const underSkip = skipped || SKIP_PATH_RE.test(key);
      if (typeof value === 'string') {
        if (underSkip || !MEDIA_KEY_RE.test(key)) continue;
        const id = value.match(UUID_RE)?.[0]?.toLowerCase();
        if (id && !skip.has(id) && !found.includes(id)) found.push(id);
      } else {
        walk(value, underSkip);
      }
    }
  };
  walk(json, false);
  return found;
}
/**
 * Flow now sends Generate as a batchexecute RPC. The generate call is the POST
 * whose form body (f.req) carries the prompt we typed; polls never do.
 */
export function isPromptCarryingBatchexecute(url: string, method: string | undefined, postData: string | undefined, prompt: string): boolean {
  if ((method ?? '').toUpperCase() !== 'POST' || !postData || !/\/batchexecute\b/.test(url)) return false;
  const needle = prompt.replace(/\s+/g, ' ').trim().slice(0, 48);
  if (needle.length < 8) return false;
  let decoded = postData;
  try { decoded = decodeURIComponent(postData.replace(/\+/g, ' ')); } catch { /* keep raw */ }
  return decoded.replace(/\\+"/g, '"').replace(/\s+/g, ' ').includes(needle);
}

/** UUIDs in a batchexecute reply (inner payloads are escaped JSON strings), minus inputs. Hints only. */
export function extractBatchexecuteUuids(body: string, exclude: string[]): string[] {
  const skip = new Set(exclude.map((id) => id.toLowerCase()));
  const found: string[] = [];
  for (const match of String(body ?? '').matchAll(new RegExp(UUID_RE.source, 'gi'))) {
    const id = match[0].toLowerCase();
    if (!skip.has(id) && !found.includes(id)) found.push(id);
  }
  return found;
}
const ASB_TOKEN_RE = /\\?\/asb\\?\/([A-Za-z0-9_-]{20,})(?:[=?&#\\/"'\s]|$)/g;
const VIDEO_URL_UUID_RE = /flow-content\.google\\?\/video\\?\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

export function extractVideoUrlMediaIds(body: string, exclude: string[]): string[] {
  const skip = new Set(exclude.map((id) => id.toLowerCase()));
  const found: string[] = [];
  for (const m of String(body || '').matchAll(VIDEO_URL_UUID_RE)) {
    const id = m[1].toLowerCase();
    if (!skip.has(id) && !found.includes(id)) found.push(id);
  }
  return found;
}

export function extractAsbMediaPairs(body: string, exclude: string[]): Array<{ fp: string; mediaId: string }> {
  const text = String(body || '');
  if (!text.includes('/asb/')) return [];
  const skip = new Set(exclude.map((id) => id.toLowerCase()));
  const pairs: Array<{ fp: string; mediaId: string }> = [];
  const uuidGlobal = new RegExp(UUID_RE.source, 'gi');
  for (const m of text.matchAll(ASB_TOKEN_RE)) {
    const fp = m[1];
    const pos = m.index ?? 0;
    const win = text.slice(Math.max(0, pos - 420), Math.min(text.length, pos + 420));
    const uuids = [...new Set([...win.matchAll(uuidGlobal)].map((x) => x[0].toLowerCase()).filter((id) => !skip.has(id)))];
    if (uuids.length === 1) pairs.push({ fp, mediaId: uuids[0] });
  }
  return pairs;
}
