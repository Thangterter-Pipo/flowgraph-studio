// ProviderMediaCache.ts — Persistent IndexedDB cache for generated Flow images & videos
// so closing and reopening Studio restores every shot instantly without re-fetching Flow.
const DB_NAME = 'flowgraph-provider-media-cache-v1';
const STORE_NAME = 'media';
const MAX_ENTRIES = 60;

interface CachedRecord { key: string; projectId: string; mediaId: string; blob: Blob; savedAt: number; }

let dbPromise: Promise<IDBDatabase> | null = null;
const memUrls = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IDB_UNAVAILABLE'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const os = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        os.createIndex('savedAt', 'savedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IDB_OPEN_FAILED'));
  });
  return dbPromise;
}

const cacheKey = (projectId: string, mediaId: string) => `${projectId}:${mediaId}`;

export async function readCachedProviderMediaUrl(projectId?: string, mediaId?: string): Promise<string | null> {
  if (!projectId || !mediaId || mediaId.startsWith('stitch-idb:')) return null;
  const key = cacheKey(projectId, mediaId);
  const existing = memUrls.get(key);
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
    memUrls.set(key, url);
    return url;
  } catch {
    return null;
  }
}

export async function saveCachedProviderMedia(projectId?: string, mediaId?: string, blob?: Blob): Promise<void> {
  if (!projectId || !mediaId || !blob || blob.size === 0 || mediaId.startsWith('stitch-idb:')) return;
  const key = cacheKey(projectId, mediaId);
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
            if (c && left > 0) { c.delete(); left -= 1; c.continue(); }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export function cacheProviderMediaFromUrl(projectId?: string, mediaId?: string, url?: string): void {
  if (!projectId || !mediaId || !url || mediaId.startsWith('stitch-idb:')) return;
  void fetch(url).then((r) => (r.ok ? r.blob() : null)).then((b) => {
    if (b && b.size > 0 && (b.type.startsWith('video/') || b.type.startsWith('image/'))) {
      return saveCachedProviderMedia(projectId, mediaId, b);
    }
  }).catch(() => undefined);
}
