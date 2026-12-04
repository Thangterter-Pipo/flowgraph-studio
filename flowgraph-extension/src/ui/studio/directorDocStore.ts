export interface DirectorDoc {
  name: string;
  text: string;
  addedAt: number;
}

const DB_NAME = 'flowgraph-director-docs';
const DB_VERSION = 1;
const STORE_NAME = 'docs';

function normalizeKey(projectKey: string): string {
  return projectKey || 'default';
}

function isValidDoc(item: unknown): item is DirectorDoc {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return typeof candidate.name === 'string' && typeof candidate.text === 'string';
}

function openDirectorDocsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function runStoreTx<T>(
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDirectorDocsDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      let resultValue: T;
      let hasResult = false;
      const request = executor(tx.objectStore(STORE_NAME));
      request.onsuccess = () => {
        resultValue = request.result;
        hasResult = true;
      };
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
      tx.oncomplete = () => resolve(hasResult ? resultValue : (undefined as T));
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

/**
 * Loads remembered Director documents for a project from IndexedDB without throwing.
 */
export async function loadDirectorDocs(projectKey: string): Promise<DirectorDoc[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const record = await runStoreTx<unknown>('readonly', (store) => store.get(normalizeKey(projectKey)));
    if (!record || typeof record !== 'object') return [];
    const rawDocs = (record as { docs?: unknown }).docs;
    if (!Array.isArray(rawDocs)) return [];
    return rawDocs
      .filter(isValidDoc)
      .map((doc) => ({
        name: doc.name,
        text: doc.text,
        addedAt: typeof doc.addedAt === 'number' && Number.isFinite(doc.addedAt) ? doc.addedAt : 0,
      }));
  } catch (error) {
    console.warn('⚠️ [DirectorDocStore] Could not load remembered docs:', error);
    return [];
  }
}

/**
 * Persists remembered Director documents for a project in IndexedDB without throwing.
 */
export async function saveDirectorDocs(projectKey: string, docs: DirectorDoc[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await runStoreTx('readwrite', (store) => store.put({ docs }, normalizeKey(projectKey)));
  } catch (error) {
    console.warn('⚠️ [DirectorDocStore] Could not save remembered docs:', error);
  }
}

/**
 * Clears remembered Director documents for a project in IndexedDB without throwing.
 */
export async function clearDirectorDocs(projectKey: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await runStoreTx('readwrite', (store) => store.delete(normalizeKey(projectKey)));
  } catch (error) {
    console.warn('⚠️ [DirectorDocStore] Could not clear remembered docs:', error);
  }
}
