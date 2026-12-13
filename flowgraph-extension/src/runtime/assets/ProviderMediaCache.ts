// ProviderMediaCache.ts — Persistent IndexedDB cache for generated Flow images & videos
// with bounded in-memory LRU Blob URL management and automatic URL.revokeObjectURL() cleanup.
const DB_NAME = 'flowgraph-provider-media-cache-v1';
const STORE_NAME = 'media';
export const PROVIDER_MEDIA_CACHE_MAX_ENTRIES = 120;
export const PROVIDER_MEDIA_LRU_TOUCH_THROTTLE_MS = 60_000;
const DEFAULT_MAX_MEM_URLS = 64;

interface CachedRecord { key: string; projectId: string; mediaId: string; blob: Blob; savedAt: number; }

let dbPromise: Promise<IDBDatabase> | null = null;
let maxEntries = PROVIDER_MEDIA_CACHE_MAX_ENTRIES;
let maxMemUrls = DEFAULT_MAX_MEM_URLS;
// Map preserves insertion order; oldest entry sits at head for O(1) LRU eviction.
const memUrls = new Map<string, string>();
const inFlightReads = new Map<string, Promise<string | null>>();
const lastTouchedAt = new Map<string, number>();
let pageHideAttached = false;

function safeRevokeObjectUrl(url: string | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore in non-browser or already-revoked contexts
  }
}

function ensurePageHideCleanup(): void {
  if (pageHideAttached || typeof window === 'undefined') return;
  pageHideAttached = true;
  window.addEventListener('pagehide', () => {
    clearCachedProviderMediaUrls();
  });
}

function touchMemUrl(key: string): string | undefined {
  const existing = memUrls.get(key);
  if (!existing) return undefined;
  // Move to MRU tail.
  memUrls.delete(key);
  memUrls.set(key, existing);
  return existing;
}

function putMemUrl(key: string, url: string): void {
  ensurePageHideCleanup();
  const previous = memUrls.get(key);
  if (previous && previous !== url) {
    safeRevokeObjectUrl(previous);
    memUrls.delete(key);
  } else if (previous) {
    memUrls.delete(key);
  }
  memUrls.set(key, url);
  while (memUrls.size > maxMemUrls) {
    const oldestKey = memUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestUrl = memUrls.get(oldestKey);
    memUrls.delete(oldestKey);
    safeRevokeObjectUrl(oldestUrl);
  }
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const pending: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IDB_UNAVAILABLE'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const os = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        os.createIndex('savedAt', 'savedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      if (pending && dbPromise === pending) dbPromise = null;
      reject(req.error || new Error('IDB_OPEN_FAILED'));
    };
    req.onblocked = () => {
      if (pending && dbPromise === pending) dbPromise = null;
      reject(new Error('IDB_BLOCKED'));
    };
  }).catch((error) => {
    if (pending && dbPromise === pending) dbPromise = null;
    throw error;
  });
  dbPromise = pending;
  return pending;
}

const cacheKey = (projectId: string, mediaId: string) => `${projectId}:${mediaId}`;

async function touchRecordSavedAtIfStale(db: IDBDatabase, key: string, knownSavedAt?: number): Promise<void> {
  const now = Date.now();
  const prev = Math.max(knownSavedAt ?? 0, lastTouchedAt.get(key) ?? 0);
  if (now - prev < PROVIDER_MEDIA_LRU_TOUCH_THROTTLE_MS) {
    if (knownSavedAt && knownSavedAt > (lastTouchedAt.get(key) ?? 0)) {
      lastTouchedAt.set(key, knownSavedAt);
    }
    return;
  }
  lastTouchedAt.set(key, now);
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const os = tx.objectStore(STORE_NAME);
      const req = os.get(key);
      req.onsuccess = () => {
        const current = req.result as CachedRecord | undefined;
        if (current && now > current.savedAt) {
          os.put({ ...current, savedAt: now });
        } else {
          resolve();
        }
      };
      req.onerror = () => resolve();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function readCachedProviderMediaUrl(projectId?: string, mediaId?: string): Promise<string | null> {
  if (!projectId || !mediaId || mediaId.startsWith('stitch-idb:')) return null;
  const key = cacheKey(projectId, mediaId);
  const existing = touchMemUrl(key);
  if (existing) {
    if (typeof indexedDB !== 'undefined' && Date.now() - (lastTouchedAt.get(key) ?? 0) >= PROVIDER_MEDIA_LRU_TOUCH_THROTTLE_MS) {
      void openDb().then((db) => touchRecordSavedAtIfStale(db, key)).catch(() => undefined);
    }
    return existing;
  }
  if (typeof indexedDB === 'undefined') return null;
  const pending = inFlightReads.get(key);
  if (pending) return pending;
  const readPromise = (async (): Promise<string | null> => {
    try {
      const db = await openDb();
      const record = await new Promise<CachedRecord | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result as CachedRecord | undefined);
        req.onerror = () => reject(req.error);
      });
      if (!record?.blob || record.blob.size === 0) return null;
      await touchRecordSavedAtIfStale(db, key, record.savedAt);
      const cachedNow = touchMemUrl(key);
      if (cachedNow) return cachedNow;
      const url = URL.createObjectURL(record.blob);
      putMemUrl(key, url);
      return url;
    } catch {
      return null;
    }
  })().finally(() => {
    if (inFlightReads.get(key) === readPromise) {
      inFlightReads.delete(key);
    }
  });
  inFlightReads.set(key, readPromise);
  return readPromise;
}

export async function saveCachedProviderMedia(projectId?: string, mediaId?: string, blob?: Blob): Promise<void> {
  if (!projectId || !mediaId || !blob || blob.size === 0 || mediaId.startsWith('stitch-idb:')) return;
  const key = cacheKey(projectId, mediaId);
  // Revoke any stale in-memory Blob URL for this key so callers read fresh bytes.
  const staleUrl = memUrls.get(key);
  if (staleUrl) {
    memUrls.delete(key);
    safeRevokeObjectUrl(staleUrl);
  }
  const savedAt = Date.now();
  lastTouchedAt.set(key, savedAt);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const os = tx.objectStore(STORE_NAME);
      os.put({ key, projectId, mediaId, blob, savedAt } satisfies CachedRecord);
      const countReq = os.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - maxEntries;
        if (excess > 0) {
          let left = excess;
          const cur = os.index('savedAt').openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (c && left > 0) {
              const recordKey = (c.value as CachedRecord | undefined)?.key;
              if (recordKey) {
                lastTouchedAt.delete(recordKey);
                if (memUrls.has(recordKey)) {
                  const evictedUrl = memUrls.get(recordKey);
                  memUrls.delete(recordKey);
                  safeRevokeObjectUrl(evictedUrl);
                }
              }
              c.delete();
              left -= 1;
              c.continue();
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage quota/availability errors
  }
}

const MAX_VIDEO_CACHE_BYTES = 128 * 1024 * 1024;
const MIN_MP4_CACHE_BYTES = 1_000;

function hasMp4FtypHeader(header: Uint8Array, totalByteLength: number): boolean {
  return totalByteLength >= MIN_MP4_CACHE_BYTES
    && totalByteLength <= MAX_VIDEO_CACHE_BYTES
    && header.byteLength >= 8
    && header[4] === 0x66
    && header[5] === 0x74
    && header[6] === 0x79
    && header[7] === 0x70;
}

function isValidMp4Bytes(bytes: Uint8Array): boolean {
  return hasMp4FtypHeader(bytes, bytes.byteLength);
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += 32_768) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 32_768)));
  }
  return btoa(chunks.join(''));
}

function base64ToUint8(rawBase64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(rawBase64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function readCachedProviderVideoBlob(projectId?: string, mediaId?: string): Promise<Blob | null> {
  if (typeof indexedDB === 'undefined') return null;
  if (!projectId || !mediaId || mediaId.startsWith('stitch-idb:') || mediaId.startsWith('image-idb:')) return null;
  const key = cacheKey(projectId, mediaId);
  try {
    const db = await openDb();
    const record = await new Promise<CachedRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as CachedRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (
      !record
      || record.projectId !== projectId
      || record.mediaId !== mediaId
      || !record.blob
      || typeof record.blob.size !== 'number'
      || typeof record.blob.slice !== 'function'
    ) {
      return null;
    }
    if (record.blob.size < MIN_MP4_CACHE_BYTES || record.blob.size > MAX_VIDEO_CACHE_BYTES) return null;
    const header = new Uint8Array(await record.blob.slice(0, 8).arrayBuffer());
    if (!hasMp4FtypHeader(header, record.blob.size)) return null;
    await touchRecordSavedAtIfStale(db, key, record.savedAt);
    return record.blob.type === 'video/mp4' ? record.blob : new Blob([record.blob], { type: 'video/mp4' });
  } catch {
    return null;
  }
}

export async function readCachedProviderVideoDataUrl(projectId?: string, mediaId?: string): Promise<string | null> {
  const blob = await readCachedProviderVideoBlob(projectId, mediaId);
  if (!blob) return null;
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!isValidMp4Bytes(bytes)) return null;
    return 'data:video/mp4;base64,' + uint8ToBase64(bytes);
  } catch {
    return null;
  }
}

export async function saveCachedProviderVideoDataUrl(projectId?: string, mediaId?: string, dataUrl?: string): Promise<void> {
  if (!projectId || !mediaId || !dataUrl || !dataUrl.startsWith('data:video/mp4;base64,')) return;
  if (mediaId.startsWith('stitch-idb:') || mediaId.startsWith('image-idb:')) return;
  try {
    const bytes = base64ToUint8(dataUrl.slice('data:video/mp4;base64,'.length));
    if (!isValidMp4Bytes(bytes)) return;
    await saveCachedProviderMedia(projectId, mediaId, new Blob([bytes], { type: 'video/mp4' }));
  } catch {
    // ignore decode/quota errors
  }
}

const SAFE_IMAGE_DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif|avif));base64,([A-Za-z0-9+/=]+)$/i;

function isFlowAuthenticatedMediaHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'flow.google.com') return true;
    return host.endsWith('.googleusercontent.com') && /^(?:\/u\/\d+)?\/asb\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function decodeSafeImageDataUrlBlob(dataUrl?: string): Blob | null {
  if (!dataUrl) return null;
  const match = SAFE_IMAGE_DATA_URL_RE.exec(dataUrl.trim());
  if (!match) return null;
  try {
    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const bytes = base64ToUint8(match[2]);
    if (bytes.byteLength === 0) return null;
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

export function cacheProviderMediaFromUrl(projectId?: string, mediaId?: string, url?: string): void {
  if (!projectId || !mediaId || !url || mediaId.startsWith('stitch-idb:')) return;
  // googleusercontent /asb/ redirects cross-origin and is never readable from the extension page.
  if (/^https:\/\/[^/]*\.googleusercontent\.com\/(?:u\/\d+\/)?asb\//i.test(url)) return;
  const request = isFlowAuthenticatedMediaHost(url)
    ? fetch(url, { credentials: 'include' })
    : fetch(url);
  void request.then((r) => (r.ok ? r.blob() : null)).then((b) => {
    if (b && b.size > 0 && (b.type.startsWith('video/') || /^image\/(?:png|jpeg|jpg|webp|gif|avif)(?:;|$)/i.test(b.type))) {
      return saveCachedProviderMedia(projectId, mediaId, b);
    }
  }).catch(() => undefined);
}

export function revokeCachedProviderMediaUrl(projectId?: string, mediaId?: string): void {
  if (!projectId || !mediaId) return;
  const key = cacheKey(projectId, mediaId);
  const existing = memUrls.get(key);
  if (!existing) return;
  memUrls.delete(key);
  safeRevokeObjectUrl(existing);
}

export function clearCachedProviderMediaUrls(): void {
  for (const url of memUrls.values()) {
    safeRevokeObjectUrl(url);
  }
  memUrls.clear();
}

export function getCachedProviderMediaUrlCount(): number {
  return memUrls.size;
}

export function setProviderMediaMaxEntriesForTests(limit: number): void {
  maxEntries = Math.max(1, Math.floor(limit));
}

export function setProviderMediaMemLimitForTests(limit: number): void {
  maxMemUrls = Math.max(1, Math.floor(limit));
  while (memUrls.size > maxMemUrls) {
    const oldestKey = memUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestUrl = memUrls.get(oldestKey);
    memUrls.delete(oldestKey);
    safeRevokeObjectUrl(oldestUrl);
  }
}

export function resetProviderMediaCacheForTests(): void {
  clearCachedProviderMediaUrls();
  inFlightReads.clear();
  lastTouchedAt.clear();
  maxEntries = PROVIDER_MEDIA_CACHE_MAX_ENTRIES;
  maxMemUrls = DEFAULT_MAX_MEM_URLS;
  dbPromise = null;
}
