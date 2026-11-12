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
