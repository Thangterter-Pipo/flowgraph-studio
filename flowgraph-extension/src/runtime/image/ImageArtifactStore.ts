import { RuntimeError } from '../RuntimeError';

const DATABASE = 'flowgraph-image-artifacts-v1';
const STORE = 'images';

export const isImageArtifact = (id?: string): boolean => Boolean(id?.startsWith('image-idb:'));

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new RuntimeError('MEDIA_FAILED', 'IndexedDB required for local images.'));
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(new RuntimeError('MEDIA_FAILED', 'Cannot open image artifact store.'));
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => reject(new RuntimeError('MEDIA_FAILED', 'Local image database is blocked.'));
  });
}

export async function saveImageArtifact(projectId: string, blob: Blob, signal?: AbortSignal): Promise<string> {
  if (!projectId || !blob.size || !blob.type.startsWith('image/')) {
    throw new RuntimeError('INVALID_INPUT', 'Invalid local IMAGE artifact.');
  }
  const db = await database();
  const id = 'image-idb:' + crypto.randomUUID();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const abort = () => tx.abort();
      signal?.addEventListener('abort', abort, { once: true });
      tx.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve(); };
      tx.onerror = tx.onabort = () => { signal?.removeEventListener('abort', abort); reject(new RuntimeError('MEDIA_FAILED', 'Local image write was interrupted.')); };
      tx.objectStore(STORE).add({ blob, projectId }, id);
    });
    return id;
  } finally { db.close(); }
}

export async function loadImageArtifact(id: string, projectId: string): Promise<Blob> {
  if (!isImageArtifact(id) || !projectId) throw new RuntimeError('INVALID_INPUT', 'Invalid local IMAGE identity.');
  const db = await database();
  try {
    const data = await new Promise<{blob: Blob; projectId: string} | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const q = tx.objectStore(STORE).get(id);
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(new RuntimeError('MEDIA_FAILED', 'Local image could not be read.'));
    });
    if (!data || !(data.blob instanceof Blob) || !data.blob.size) {
      throw new RuntimeError('MEDIA_FAILED', 'IMAGE artifact is missing; rerun the upstream node.');
    }
    if (data.projectId !== projectId) throw new RuntimeError('PROJECT_ISOLATION', 'Image belongs to a different project.');
    return data.blob;
  } finally { db.close(); }
}

const blobUrls = new Map<string, string>();
export async function imageArtifactUrl(id: string, projectId: string): Promise<string> {
  const blob = await loadImageArtifact(id, projectId);
  const key = projectId + '/' + id;
  let url = blobUrls.get(key);
  if (!url) { url = URL.createObjectURL(blob); blobUrls.set(key, url); }
  return url;
}


const FLOW_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A provider identity is attached only after DOM upload returns a verified
 * project-scoped IMAGE. This prevents repeated uploads on downstream retries. */
export async function linkedFlowImageArtifact(id: string, projectId: string): Promise<string | undefined> {
  if (!isImageArtifact(id) || !projectId) return undefined;
  const db = await database();
  try {
    const value = await new Promise<{ projectId?: string; flowMediaId?: string } | undefined>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new RuntimeError('MEDIA_FAILED', 'Cannot read image upload identity.'));
    });
    if (value?.projectId !== projectId) throw new RuntimeError('PROJECT_ISOLATION', 'Image belongs to another project.');
    return value.flowMediaId && FLOW_ID_RE.test(value.flowMediaId) ? value.flowMediaId : undefined;
  } finally { db.close(); }
}

export async function linkFlowImageArtifact(id: string, projectId: string, flowMediaId: string): Promise<void> {
  if (!isImageArtifact(id) || !projectId || !FLOW_ID_RE.test(flowMediaId)) {
    throw new RuntimeError('INVALID_INPUT', 'Cannot bind an unverified Flow IMAGE id.');
  }
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const get = store.get(id);
      get.onsuccess = () => {
        const current = get.result as { blob?: Blob; projectId?: string; flowMediaId?: string } | undefined;
        if (!current || current.projectId !== projectId || !(current.blob instanceof Blob)) {
          tx.abort();
          return;
        }
        if (current.flowMediaId && current.flowMediaId !== flowMediaId) {
          tx.abort(); // Never replace a previously approved provider identity.
          return;
        }
        store.put({ ...current, flowMediaId }, id);
      };
      get.onerror = () => tx.abort();
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new RuntimeError('MEDIA_FAILED', 'Cannot persist Flow image identity.'));
    });
  } finally { db.close(); }
}
