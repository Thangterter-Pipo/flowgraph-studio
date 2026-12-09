// Lightweight IndexedDB wrapper for large binary / media data (anti QuotaExceededError in localStorage)

const DB_NAME = 'flowgraph_media_db';
const DB_VERSION = 1;
const STORE_NAME = 'media_cache';

let dbPromise: Promise<IDBDatabase> | null = null;
let cachedDb: IDBDatabase | null = null;

export function resetMediaDbForTest(): void {
  cachedDb?.close();
  cachedDb = null;
  dbPromise = null;
}

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB is not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      cachedDb = db;
      db.onclose = () => {
        if (cachedDb === db) cachedDb = null;
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        if (cachedDb === db) cachedDb = null;
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('IndexedDB open blocked'));
    };
  });
  return dbPromise;
}

async function runWriteTx(
  opName: string,
  invoke: (store: IDBObjectStore) => IDBRequest,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = invoke(store);
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err ?? `${opName} failed`)));
    };
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    tx.onerror = () => fail(tx.error ?? req.error ?? `IndexedDB ${opName} transaction error`);
    tx.onabort = () => fail(tx.error ?? req.error ?? `IndexedDB ${opName} transaction aborted`);
    req.onerror = () => fail(req.error ?? tx.error ?? `IndexedDB ${opName} request error`);
  });
}

export async function setMediaBlob(key: string, dataUrl: string): Promise<void> {
  return runWriteTx('setMediaBlob', (store) => store.put(dataUrl, key));
}

export async function getMediaBlob(key: string): Promise<string | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB getMediaBlob request error'));
    });
  } catch (err) {
    console.warn('IndexedDB getMediaBlob error:', err);
    return null;
  }
}

export async function deleteMediaBlob(key: string): Promise<void> {
  return runWriteTx('deleteMediaBlob', (store) => store.delete(key));
}

const LOCAL_CANVAS_BLOB_PREFIX_RE = /^(?:local-|dropped-)/;
const LOCAL_CANVAS_KEY_SCAN_RE = /\b(?:local|dropped)-[A-Za-z0-9._-]{3,128}\b/g;

/**
 * Collect every `local-*` / `dropped-*` key currently referenced across persisted
 * `flowgraph.*` localStorage entries plus caller-supplied runtime keys (such as
 * active nodes, Undo/Redo history, or in-memory uploads).
 */
export function collectStorageLocalMediaKeys(
  extraKeys: Iterable<string> = [],
  storage?: Pick<Storage, 'length' | 'key' | 'getItem'>,
): Set<string> {
  const keep = new Set<string>();
  for (const key of extraKeys) {
    if (key && LOCAL_CANVAS_BLOB_PREFIX_RE.test(key)) keep.add(key);
  }
  const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!st) return keep;
  try {
    for (let i = 0; i < st.length; i += 1) {
      const storageKey = st.key(i);
      if (!storageKey || !storageKey.startsWith('flowgraph.')) continue;
      const raw = st.getItem(storageKey);
      if (!raw || (!raw.includes('local-') && !raw.includes('dropped-'))) continue;
      const matches = raw.match(LOCAL_CANVAS_KEY_SCAN_RE);
      if (matches) {
        for (const token of matches) keep.add(token);
      }
    }
  } catch {
    // Storage enumeration may be restricted; fail safe by keeping what we collected.
  }
  return keep;
}

/**
 * Remove orphaned local canvas drop/upload blobs (`local-*` / `dropped-*`) from
 * IndexedDB while preserving every key in `keepKeys` and leaving non-local keys
 * (such as custom template previews) completely untouched.
 */
export async function pruneUnreferencedLocalMediaBlobs(
  keepKeys: Iterable<string>,
): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const keep = new Set<string>(keepKeys);
  try {
    const db = await openDB();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let deleted = 0;
      const req = store.openKeyCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const key = String(cursor.key ?? '');
        if (LOCAL_CANVAS_BLOB_PREFIX_RE.test(key) && !keep.has(key)) {
          store.delete(cursor.key);
          deleted += 1;
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB prune cursor error'));
      tx.oncomplete = () => resolve(deleted);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB prune transaction error'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB prune transaction aborted'));
    });
  } catch (err) {
    console.warn('IndexedDB pruneUnreferencedLocalMediaBlobs error:', err);
    return 0;
  }
}
