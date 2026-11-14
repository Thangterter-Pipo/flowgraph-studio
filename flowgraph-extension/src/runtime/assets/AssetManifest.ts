import { RuntimeError } from '../RuntimeError';

export type AssetType = 'image' | 'video' | 'audio';
export interface AssetMetadata {
  width?: number;
  height?: number;
  duration?: number;
  channels?: number;
  sampleRate?: number;
}
export interface AssetManifest {
  id: string;
  projectId: string;
  type: AssetType;
  mimeType: string;
  byteSize: number;
  sha256: string;
  createdAt: number;
  lastAccessedAt: number;
  /** Session URL references; persisted manifests always store zero. */
  refCount: number;
  metadata: AssetMetadata;
}
export function assertAssetBlob(blob: Blob, type: AssetType): void {
  if (!(blob instanceof Blob) || !blob.size || !new RegExp('^'+type+'/[a-z0-9.+-]+(?:;.*)?$','i').test(blob.type))
    throw new RuntimeError('INVALID_INPUT', 'Invalid local asset MIME or bytes.');
}
export async function sha256Asset(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
export function cleanAssetMetadata(metadata: AssetMetadata = {}): AssetMetadata {
  const out: AssetMetadata = {};
  for (const key of ['width','height','duration','channels','sampleRate'] as const) {
    const v = metadata[key];
    if (v === undefined) continue;
    if (!Number.isFinite(v) || v <= 0 || (key !== 'duration' && !Number.isSafeInteger(v)))
      throw new RuntimeError('INVALID_INPUT', 'Invalid asset metadata: '+key);
    out[key] = v;
  }
  return out;
}
export async function createAssetManifest(input: {
  id: string; projectId: string; type: AssetType; blob: Blob; metadata?: AssetMetadata; now?: number;
}): Promise<AssetManifest> {
  if (!input.id || !input.projectId) throw new RuntimeError('INVALID_INPUT','Asset identity is required.');
  assertAssetBlob(input.blob,input.type);
  const now = input.now ?? Date.now();
  if (!Number.isSafeInteger(now) || now < 0) throw new RuntimeError('INVALID_INPUT','Invalid asset timestamp.');
  const metadata = cleanAssetMetadata(input.metadata);
  return { id:input.id,projectId:input.projectId,type:input.type,mimeType:input.blob.type,
    byteSize:input.blob.size,sha256:await sha256Asset(input.blob),createdAt:now,lastAccessedAt:now,refCount:0,metadata };
}
export async function verifyAssetIntegrity(manifest: AssetManifest, blob: Blob,
  identity: {id:string;projectId:string;type:AssetType}): Promise<void> {
  assertAssetBlob(blob,identity.type);
  if (manifest.id !== identity.id || manifest.projectId !== identity.projectId || manifest.type !== identity.type ||
      manifest.mimeType !== blob.type || manifest.byteSize !== blob.size ||
      !/^[a-f0-9]{64}$/.test(manifest.sha256) || manifest.sha256 !== await sha256Asset(blob))
    throw new RuntimeError('MEDIA_FAILED','Asset integrity mismatch (identity, MIME, size or SHA-256).');
}
