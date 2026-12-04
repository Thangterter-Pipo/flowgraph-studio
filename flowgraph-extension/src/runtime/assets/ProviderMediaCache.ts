// ProviderMediaCache.ts — Persistent IndexedDB cache for generated Flow images & videos
// with bounded in-memory LRU Blob URL management and automatic URL.revokeObjectURL() cleanup.
const DB_NAME = 'flowgraph-provider-media-cache-v1';
const STORE_NAME = 'media';
const MAX_ENTRIES = 60;
const DEFAULT_MAX_MEM_URLS = 24;

interface CachedRecord { key: string; projectId: string; mediaId: string; blob: Blob; savedAt: number; }

let dbPromise: Promise<IDBDatabase> | null = null;
let maxMemUrls = DEFAULT_MAX_MEM_URLS;
// Map preserves insertion order; oldest entry sits at head for O(1) LRU eviction.
const memUrls = new Map<string, string>();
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

export async function readCachedProviderMediaUrl(projectId?: string, mediaId?: string): Promise<string | null> {
  if (!projectId || !mediaId || mediaId.startsWith('stitch-idb:')) return null;
  const key = cacheKey(projectId, mediaId);
  const existing = touchMemUrl(key);
  if (existing) return existing;
  try {
    const db = await openDb();
    const record = await new Promise<CachedRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as CachedRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record?.blob || record.blob.size === 0) return null;
    const url = URL.createObjectURL(record.blob);
    putMemUrl(key, url);
    return url;
  } catch {
    return null;
  }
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
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const os = tx.objectStore(STORE_NAME);
      os.put({ key, projectId, mediaId, blob, savedAt: Date.now() } satisfies CachedRecord);
      const countReq = os.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_ENTRIES;
        if (excess > 0) {
          let left = excess;
          const cur = os.index('savedAt').openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (c && left > 0) {
              const recordKey = (c.value as CachedRecord | undefined)?.key;
              if (recordKey && memUrls.has(recordKey)) {
                const evictedUrl = memUrls.get(recordKey);
                memUrls.delete(recordKey);
                safeRevokeObjectUrl(evictedUrl);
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

function isValidMp4Bytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= MIN_MP4_CACHE_BYTES
    && bytes.byteLength <= MAX_VIDEO_CACHE_BYTES
    && bytes[4] === 0x66
    && bytes[5] === 0x74
    && bytes[6] === 0x79
    && bytes[7] === 0x70;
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

export async function readCachedProviderVideoDataUrl(projectId?: string, mediaId?: string): Promise<string | null> {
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
    if (!record || record.projectId !== projectId || record.mediaId !== mediaId || !record.blob) return null;
    const bytes = new Uint8Array(await record.blob.arrayBuffer());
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

export function cacheProviderMediaFromUrl(projectId?: string, mediaId?: string, url?: string): void {
  if (!projectId || !mediaId || !url || mediaId.startsWith('stitch-idb:')) return;
  void fetch(url).then((r) => (r.ok ? r.blob() : null)).then((b) => {
    if (b && b.size > 0 && (b.type.startsWith('video/') || b.type.startsWith('image/'))) {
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
  maxMemUrls = DEFAULT_MAX_MEM_URLS;
  dbPromise = null;
}
