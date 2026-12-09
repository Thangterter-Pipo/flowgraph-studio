/**
 * projectFolderSync.ts — Local Project Folder persistence & Cross-Account Handoff.
 *
 * Stores workflows, Film Bible, character references, keyframes, rendered scenes,
 * and final masters cleanly inside a user-chosen disk folder:
 *   <ProjectFolder>/
 *     ├─ project.flowgraph.json
 *     ├─ characters/
 *     ├─ keyframes/
 *     ├─ scenes/
 *     └─ master/
 *
 * Security invariants:
 * - Never persists cookies, bearer/reCAPTCHA tokens, emails, or signed/transient URLs.
 * - Cross-account handoff never forges GOOGLE_FLOW server receipts: completed local scenes
 *   become verified `stitch-idb:` VideoInput nodes (0 credits) while unrendered downstream
 *   inputs stage as `local-handoff-` ImageInput nodes that auto-upload once on Account B.
 */

import { type FlowEdge, type FlowNode, hydrateNodeData, paletteSpecForKind } from './model';
import { isSafeMediaDisplayUrl } from '../../shared/security';
import { portsForKind } from './ports';
import {
  buildSavedWorkflow,
  migrateSavedWorkflow,
  persistWorkflow,
  WORKFLOW_SCHEMA_VERSION,
  type SavedWorkflow,
} from './workflowPersistence';
import { readFilmBible, type FilmBible } from '../../agent/filmBible';
import {
  downloadFileName,
  registerProjectFolderMediaSaver,
  sanitizePathSegment,
  type ProjectMediaCategory,
  type SaveResult,
} from './mediaDownload';
import {
  readCachedProviderMediaUrl,
} from '../../runtime/assets/ProviderMediaCache';
import {
  isImageArtifact,
  loadImageArtifact,
} from '../../runtime/image/ImageArtifactStore';
import {
  isStitchArtifact,
  loadStitchArtifact,
  saveStitchArtifact,
  stitchArtifactUrl,
} from '../../runtime/stitch/StitchArtifactStore';
import { getMediaBlob, setMediaBlob } from './mediaStorage';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';

const FOLDER_DB_NAME = 'flowgraph_project_folders_v1';
const FOLDER_STORE_NAME = 'handles';
const PROJECT_BUNDLE_FILE = 'project.flowgraph.json';
const FILM_BIBLE_PREFIX = 'flowgraph.filmBible.v1.';
const HANDOFF_PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface FileSystemFileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<File | Blob>;
  createWritable(): Promise<{
    write(data: Blob | Uint8Array | string): Promise<void>;
    close(): Promise<void>;
  }>;
}

export interface FileSystemDirectoryHandleLike {
  kind: 'directory';
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FileSystemDirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike>;
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

export interface ManifestAssetEntry {
  nodeId?: string;
  characterId?: string;
  category: ProjectMediaCategory;
  relativePath: string;
  fileName: string;
  mediaType: 'IMAGE' | 'VIDEO';
  mimeType: string;
  bytes: number;
  width?: number;
  height?: number;
  duration?: number;
}

export interface ProjectFolderBundle {
  bundleVersion: 1;
  exportedAt: string;
  sourceProjectId: string;
  sourceProjectName: string;
  workflow: SavedWorkflow;
  filmBible: FilmBible;
  assets: ManifestAssetEntry[];
}

export interface SyncFolderResult {
  folderName: string;
  manifestPath: string;
  imagesSaved: number;
  videosSaved: number;
  charactersSaved: number;
  mastersSaved: number;
  skippedAssets: number;
}

export interface CharacterReuploadCandidate {
  characterId: string;
  name: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

export interface HandoffLoadResult {
  folderName: string;
  sourceProjectName: string;
  targetProjectId: string;
  workflowName: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  filmBible: FilmBible;
  frozenVideoCount: number;
  stagedImageCount: number;
  pendingNodeCount: number;
  characterReuploads: CharacterReuploadCandidate[];
}

export interface SyncFolderOptions {
  /** Inject blob resolvers in unit tests or offline callers. */
  resolveMediaBlob?: (args: {
    projectId: string;
    node: FlowNode;
  }) => Promise<{ blob: Blob; width?: number; height?: number; duration?: number } | null>;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface HandoffLoadOptions {
  targetProjectName?: string;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  probeVideoMetadata?: (blob: Blob) => Promise<{ duration: number; width: number; height: number } | null>;
}

// Track active granted handles in-memory for instant mediaDownload saves without
// re-opening IndexedDB on every download click.
const activeDirectoryHandles = new Map<string, FileSystemDirectoryHandleLike>();

function openFolderDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(FOLDER_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FOLDER_STORE_NAME)) {
        db.createObjectStore(FOLDER_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open folder DB'));
  });
}

export async function saveProjectDirectoryHandle(
  projectId: string,
  handle: FileSystemDirectoryHandleLike,
): Promise<void> {
  if (!projectId) return;
  activeDirectoryHandles.set(projectId, handle);
  try {
    const db = await openFolderDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(FOLDER_STORE_NAME, 'readwrite');
        const req = tx.objectStore(FOLDER_STORE_NAME).put(handle, projectId);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('[ProjectFolder] Could not persist directory handle to IndexedDB:', err);
  }
}

export async function getProjectDirectoryHandle(
  projectId: string,
): Promise<FileSystemDirectoryHandleLike | null> {
  if (!projectId) return null;
  const cached = activeDirectoryHandles.get(projectId);
  if (cached) return cached;
  try {
    const db = await openFolderDb();
    try {
      const handle = await new Promise<FileSystemDirectoryHandleLike | null>((resolve, reject) => {
        const tx = db.transaction(FOLDER_STORE_NAME, 'readonly');
        const req = tx.objectStore(FOLDER_STORE_NAME).get(projectId);
        req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandleLike | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
      if (handle) activeDirectoryHandles.set(projectId, handle);
      return handle;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearProjectDirectoryHandle(projectId: string): Promise<void> {
  if (!projectId) return;
  activeDirectoryHandles.delete(projectId);
  try {
    const db = await openFolderDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(FOLDER_STORE_NAME, 'readwrite');
        const req = tx.objectStore(FOLDER_STORE_NAME).delete(projectId);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore cleanup failure
  }
}

export async function checkOrRequestFolderPermission(
  handle: FileSystemDirectoryHandleLike,
  promptUser = false,
  mode: 'read' | 'readwrite' = 'readwrite',
): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode });
      if (current === 'granted') return true;
      if (promptUser && typeof handle.requestPermission === 'function') {
        const next = await handle.requestPermission({ mode });
        return next === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export async function pickProjectDirectory(
  mode: 'read' | 'readwrite' = 'readwrite',
): Promise<FileSystemDirectoryHandleLike> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
    }
  ).showDirectoryPicker;
  if (typeof picker !== 'function') {
    throw new Error('Trình duyệt hiện tại không hỗ trợ API chọn thư mục (showDirectoryPicker).');
  }
  return await picker({ mode });
}

async function writeBlobToDirectoryFile(
  root: FileSystemDirectoryHandleLike,
  relativePath: string,
  data: Blob | Uint8Array | string,
): Promise<void> {
  const segments = relativePath.split('/').filter(Boolean);
  if (!segments.length) throw new Error('Invalid target relative path');
  let dir = root;
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await dir.getDirectoryHandle(segments[i], { create: true });
  }
  const fileHandle = await dir.getFileHandle(segments[segments.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(data);
  } finally {
    await writable.close();
  }
}

async function readFileFromDirectory(
  root: FileSystemDirectoryHandleLike,
  relativePath: string,
): Promise<Blob | null> {
  try {
    const segments = relativePath.split('/').filter(Boolean);
    if (!segments.length) return null;
    let dir = root;
    for (let i = 0; i < segments.length - 1; i++) {
      dir = await dir.getDirectoryHandle(segments[i], { create: false });
    }
    const fh = await dir.getFileHandle(segments[segments.length - 1], { create: false });
    return await fh.getFile();
  } catch {
    return null;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader === 'undefined') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);
    return `data:${blob.type || 'application/octet-stream'};base64,${base64}`;
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh cục bộ.'));
    reader.readAsDataURL(blob);
  });
}

async function fetchUrlAsBlob(url: string): Promise<Blob | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

function extensionForBlob(mediaType: 'IMAGE' | 'VIDEO', mimeType?: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mediaType === 'IMAGE') {
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
    if (mime.includes('webp')) return 'webp';
    return 'png';
  }
  if (mime.includes('webm')) return 'webm';
  return 'mp4';
}

function categoryForNode(node: FlowNode): ProjectMediaCategory {
  if (node.data.kind === 'videoConcat') return 'master';
  if (node.data.result?.type === 'image') return 'keyframes';
  if (['t2i', 'imageInput', 'uploadImage', 'imageUpscale', 'imageTransform', 'imageWatermarkRemove', 'imageSelect'].includes(node.data.kind)) {
    return 'keyframes';
  }
  return 'scenes';
}

async function defaultResolveNodeMediaBlob(
  projectId: string,
  node: FlowNode,
): Promise<{ blob: Blob; width?: number; height?: number; duration?: number } | null> {
  const result = node.data.result;
  const mediaId = String(result?.mediaId || node.data.config?.mediaId || '').trim();
  const isVideo = result?.type === 'video' || (!result?.type && categoryForNode(node) !== 'keyframes');

  if (mediaId && isStitchArtifact(mediaId)) {
    try {
      const artifact = await loadStitchArtifact(mediaId, projectId);
      return { blob: artifact.blob, duration: artifact.duration, width: artifact.width, height: artifact.height };
    } catch {
      // fall through
    }
  }
  if (mediaId && isImageArtifact(mediaId)) {
    try {
      const blob = await loadImageArtifact(mediaId, projectId);
      if (blob.size > 0) return { blob };
    } catch {
      // fall through
    }
  }
  if (mediaId && /^(?:local-|dropped-)/.test(mediaId)) {
    const dataUrl = await getMediaBlob(mediaId);
    const blob = dataUrl ? await fetchUrlAsBlob(dataUrl) : null;
    if (blob) return { blob };
  }
  if (mediaId) {
    const cachedUrl = await readCachedProviderMediaUrl(projectId, mediaId);
    if (cachedUrl) {
      const blob = await fetchUrlAsBlob(cachedUrl);
      if (blob) return { blob };
    }
  }
  const candidates = [result?.previewUrl, node.data.config?.localDataUrl];
  for (const url of candidates) {
    if (typeof url === 'string' && (url.startsWith('data:') || url.startsWith('blob:'))) {
      const blob = await fetchUrlAsBlob(url);
      if (blob) return { blob };
    }
  }
  if (!isVideo && result?.previewUrl?.startsWith('https://')) {
    const blob = await fetchUrlAsBlob(result.previewUrl);
    if (blob) return { blob };
  }
  if (mediaId && typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function') {
    const adapter = new RealGoogleFlowAdapter();
    if (!isVideo) {
      try {
        const captured = await adapter.captureImageBytes(mediaId, projectId, result?.previewUrl);
        if (captured?.dataUrl?.startsWith('data:image/')) {
          const blob = await fetchUrlAsBlob(captured.dataUrl);
          if (blob) return { blob };
        }
      } catch { /* unavailable or offline */ }
    } else if (/^[0-9a-f-]{36}$/i.test(mediaId)) {
      try {
        const captured = await adapter.captureStitchVideo(mediaId, projectId);
        if (captured?.dataUrl?.startsWith('data:video/mp4;base64,')) {
          const blob = await fetchUrlAsBlob(captured.dataUrl);
          if (blob) return { blob };
        }
      } catch { /* unavailable or offline */ }
    }
  }
  return null;
}

const IMAGE_NODE_KINDS = new Set([
  't2i',
  'imageInput',
  'uploadImage',
  'imageUpscale',
  'imageTransform',
  'imageWatermarkRemove',
  'imageSelect',
]);

const VIDEO_NODE_KINDS = new Set([
  't2v',
  'i2v',
  'reference',
  'interpolation',
  'extend',
  'videoUpscale',
  'videoWatermarkRemove',
  'videoInput',
]);

const TRANSIENT_NODE_URL_KEYS = [
  'signedPreviewUrl',
  'transientUrl',
  'previewDataUrl',
  'resultUrl',
  'outputUrl',
  'thumbnailUrl',
  'posterUrl',
] as const;

/** Remove sensitive runtime secrets/transient URLs from SavedWorkflow before writing to disk. */
function sanitizeWorkflowForDisk(saved: SavedWorkflow): SavedWorkflow {
  return {
    ...saved,
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    nodes: saved.nodes.map((node) => {
      const config = { ...node.data.config };
      for (const key of TRANSIENT_NODE_URL_KEYS) {
        delete config[key];
      }
      delete config.localDataUrl;
      const result = node.data.result
        ? {
            type: node.data.result.type,
            mediaId: node.data.result.mediaId,
            mimeType: node.data.result.mimeType,
            fileName: node.data.result.fileName,
            projectId: node.data.result.projectId,
            previewUrl: '',
          }
        : undefined;
      return {
        ...node,
        data: {
          ...node.data,
          runReceipt: undefined,
          result,
          config,
        },
      };
    }),
  };
}

const projectSyncQueues = new Map<string, Promise<unknown>>();

/** Write the complete project (JSON + Film Bible + characters/ + keyframes/ + scenes/ + master/) to the selected directory. */
export function syncProjectToDirectory(
  root: FileSystemDirectoryHandleLike,
  args: {
    projectId: string;
    projectName: string;
    workflowId: string;
    workflowName: string;
    nodes: FlowNode[];
    edges: FlowEdge[];
  },
  options: SyncFolderOptions = {},
): Promise<SyncFolderResult> {
  const queueKey = args.projectId || root.name || 'default';
  const previous = projectSyncQueues.get(queueKey) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => syncProjectToDirectoryInner(root, args, options));
  const tracked = next.finally(() => {
    if (projectSyncQueues.get(queueKey) === tracked) {
      projectSyncQueues.delete(queueKey);
    }
  });
  projectSyncQueues.set(queueKey, tracked);
  return next;
}

async function syncProjectToDirectoryInner(
  root: FileSystemDirectoryHandleLike,
  args: {
    projectId: string;
    projectName: string;
    workflowId: string;
    workflowName: string;
    nodes: FlowNode[];
    edges: FlowEdge[];
  },
  options: SyncFolderOptions = {},
): Promise<SyncFolderResult> {
  const granted = await checkOrRequestFolderPermission(root, false, 'readwrite');
  if (!granted) {
    throw new Error('Chưa được cấp quyền ghi vào thư mục dự án.');
  }

  for (const sub of ['characters', 'keyframes', 'scenes', 'master'] as const) {
    await root.getDirectoryHandle(sub, { create: true });
  }

  const assets: ManifestAssetEntry[] = [];
  let imagesSaved = 0;
  let videosSaved = 0;
  let charactersSaved = 0;
  let mastersSaved = 0;
  let skippedAssets = 0;

  // 1. Export node media artifacts (keyframes, scenes, master)
  for (const node of args.nodes) {
    const hasResultOrMedia = Boolean(
      node.data.result?.mediaId ||
      node.data.result?.previewUrl ||
      node.data.config?.localDataUrl ||
      (node.data.config?.mediaId && IMAGE_NODE_KINDS.has(node.data.kind)) ||
      (node.data.config?.mediaId && VIDEO_NODE_KINDS.has(node.data.kind)),
    );
    if (!hasResultOrMedia) continue;

    const resolved = options.resolveMediaBlob
      ? await options.resolveMediaBlob({ projectId: args.projectId, node })
      : await defaultResolveNodeMediaBlob(args.projectId, node);
    if (!resolved || resolved.blob.size === 0) {
      if (node.data.status === 'success') skippedAssets++;
      continue;
    }

    const category = categoryForNode(node);
    const mediaType: 'IMAGE' | 'VIDEO' = category === 'keyframes' ? 'IMAGE' : 'VIDEO';
    const mimeType = resolved.blob.type || (mediaType === 'IMAGE' ? 'image/png' : 'video/mp4');
    const ext = extensionForBlob(mediaType, mimeType);
    const titleSlug = sanitizePathSegment(node.data.title || node.data.kind, node.id);
    const fileName = `${sanitizePathSegment(node.id, 'node')}__${titleSlug}.${ext}`;
    const relativePath = `${category}/${fileName}`;

    await writeBlobToDirectoryFile(root, relativePath, resolved.blob);
    assets.push({
      nodeId: node.id,
      category,
      relativePath,
      fileName,
      mediaType,
      mimeType,
      bytes: resolved.blob.size,
      ...(resolved.width ? { width: resolved.width } : {}),
      ...(resolved.height ? { height: resolved.height } : {}),
      ...(resolved.duration ? { duration: resolved.duration } : {}),
    });

    if (category === 'master') mastersSaved++;
    else if (category === 'keyframes') imagesSaved++;
    else videosSaved++;
  }

  // 2. Export Film Bible & character reference images
  const storage = options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  let bible: FilmBible;
  try {
    bible = readFilmBible(args.projectId, storage);
  } catch {
    bible = {
      version: 1,
      projectId: args.projectId,
      revision: 0,
      updatedAt: 0,
      project: { title: args.projectName || '', logline: '', genre: '', targetDuration: '', aspectRatio: '' },
      style: { visual: '', camera: '', lighting: '', pacing: '', audio: '' },
      characters: [],
      locations: [],
      shots: [],
      decisions: [],
    };
  }

  for (const ch of bible.characters) {
    if (!ch.referenceMediaId) continue;
    let charBlob: Blob | null = null;
    if (/^(?:local-|dropped-)/.test(ch.referenceMediaId)) {
      const dataUrl = await getMediaBlob(ch.referenceMediaId);
      if (dataUrl) charBlob = await fetchUrlAsBlob(dataUrl);
    } else if (isImageArtifact(ch.referenceMediaId)) {
      charBlob = await loadImageArtifact(ch.referenceMediaId, args.projectId).catch(() => null);
    } else {
      const cachedUrl = await readCachedProviderMediaUrl(args.projectId, ch.referenceMediaId);
      if (cachedUrl) charBlob = await fetchUrlAsBlob(cachedUrl);
      if ((!charBlob || charBlob.size === 0) && /^[0-9a-f-]{36}$/i.test(ch.referenceMediaId) && typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function') {
        try {
          const captured = await new RealGoogleFlowAdapter().captureImageBytes(ch.referenceMediaId, args.projectId, cachedUrl || undefined);
          if (captured?.dataUrl?.startsWith('data:image/')) {
            charBlob = await fetchUrlAsBlob(captured.dataUrl);
          }
        } catch { /* ignore offline capture miss */ }
      }
    }
    if (!charBlob || charBlob.size === 0) continue;

    const mimeType = charBlob.type || 'image/png';
    const ext = extensionForBlob('IMAGE', mimeType);
    const fileName = `${sanitizePathSegment(ch.id, 'char')}__${sanitizePathSegment(ch.name, 'character')}.${ext}`;
    const relativePath = `characters/${fileName}`;
    await writeBlobToDirectoryFile(root, relativePath, charBlob);
    assets.push({
      characterId: ch.id,
      category: 'characters',
      relativePath,
      fileName,
      mediaType: 'IMAGE',
      mimeType,
      bytes: charBlob.size,
    });
    charactersSaved++;
  }

  const rawSaved = buildSavedWorkflow(
    args.nodes,
    args.edges,
    args.workflowId,
    args.workflowName,
    { projectId: args.projectId, projectName: args.projectName },
  );
  const bundle: ProjectFolderBundle = {
    bundleVersion: 1,
    exportedAt: new Date().toISOString(),
    sourceProjectId: args.projectId,
    sourceProjectName: args.projectName,
    workflow: sanitizeWorkflowForDisk(rawSaved),
    filmBible: bible,
    assets,
  };

  await writeBlobToDirectoryFile(root, PROJECT_BUNDLE_FILE, JSON.stringify(bundle, null, 2));

  return {
    folderName: root.name,
    manifestPath: `${root.name}/${PROJECT_BUNDLE_FILE}`,
    imagesSaved,
    videosSaved,
    charactersSaved,
    mastersSaved,
    skippedAssets,
  };
}

async function defaultProbeVideoMetadata(
  blob: Blob,
): Promise<{ duration: number; width: number; height: number } | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(blob);
    let settled = false;
    const finish = (meta: { duration: number; width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(meta);
    };
    const timer = setTimeout(() => finish(null), 3000);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      finish(duration > 0 && width > 0 && height > 0 ? { duration, width, height } : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

function ensureTypedBlob(
  blob: Blob | null,
  expectedPrefix: 'video/' | 'image/',
  fallbackMime: string,
): Blob | null {
  if (!blob || blob.size <= 0) return null;
  if (blob.type && blob.type.toLowerCase().startsWith(expectedPrefix)) return blob;
  const targetType = fallbackMime.toLowerCase().startsWith(expectedPrefix)
    ? fallbackMime
    : expectedPrefix === 'video/'
      ? 'video/mp4'
      : 'image/png';
  return new Blob([blob], { type: targetType });
}

function defaultBible(projectId: string, projectName = ''): FilmBible {
  return {
    version: 1,
    projectId,
    revision: 0,
    updatedAt: Date.now(),
    project: { title: projectName, logline: '', genre: '', targetDuration: '', aspectRatio: '' },
    style: { visual: '', camera: '', lighting: '', pacing: '', audio: '' },
    characters: [],
    locations: [],
    shots: [],
    decisions: [],
  };
}

/**
 * Parse and migrate a ProjectFolderBundle or legacy SavedWorkflow JSON into the
 * target project ID, rehydrating local video/image assets without trusting old
 * Google account provider IDs or tokens.
 */
export async function applyBundleForTargetProject(args: {
  bundle: ProjectFolderBundle;
  targetProjectId: string;
  folderName?: string;
  readAssetBlob?: (entry: ManifestAssetEntry) => Promise<Blob | null>;
  options?: HandoffLoadOptions;
}): Promise<HandoffLoadResult> {
  const { bundle, targetProjectId, readAssetBlob, options = {} } = args;
  const folderName = args.folderName || bundle.sourceProjectName || 'ProjectFolder';
  const storage = options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  const migratedWorkflow = migrateSavedWorkflow(bundle.workflow);
  if (!migratedWorkflow) {
    throw new Error('Tệp project.flowgraph.json không hợp lệ hoặc bị hỏng.');
  }

  const rawNodes = migratedWorkflow.nodes;
  const rawEdges = migratedWorkflow.edges;
  const byId = new Map(rawNodes.map((n) => [n.id, n]));
  const assetByNode = new Map<string, ManifestAssetEntry>();
  const assetByChar = new Map<string, ManifestAssetEntry>();
  for (const entry of bundle.assets || []) {
    if (entry.nodeId) assetByNode.set(entry.nodeId, entry);
    if (entry.characterId) assetByChar.set(entry.characterId, entry);
  }

  // Track which nodes get converted into self-contained input nodes (so their
  // incoming edges must be pruned because videoInput/imageInput have inputs: []).
  const convertedToInputIds = new Set<string>();
  const frozenVideoIds = new Set<string>();
  const stagedImageIds = new Set<string>();
  const nodeReplacements = new Map<string, FlowNode>();

  for (const node of rawNodes) {
    const asset = assetByNode.get(node.id);
    if (!asset || !readAssetBlob) continue;

    // 1. Freeze completed video scene into stitch-idb: VideoInput (unless downstream extends/upscales it directly on Flow)
    const feedsServerVideoOp = rawEdges.some(
      (e) => e.source === node.id && (byId.get(e.target)?.data.kind === 'extend' || byId.get(e.target)?.data.kind === 'videoUpscale'),
    );
    if (VIDEO_NODE_KINDS.has(node.data.kind) && asset.category === 'scenes' && !feedsServerVideoOp) {
      const blob = ensureTypedBlob(await readAssetBlob(asset), 'video/', asset.mimeType);
      if (blob) {
        let duration = asset.duration && asset.duration > 0 ? asset.duration : 0;
        let width = asset.width && asset.width > 0 ? asset.width : 0;
        let height = asset.height && asset.height > 0 ? asset.height : 0;
        if (duration <= 0 || width <= 0 || height <= 0) {
          const probed = options.probeVideoMetadata
            ? await options.probeVideoMetadata(blob)
            : await defaultProbeVideoMetadata(blob);
          duration = duration > 0 ? duration : (probed?.duration ?? 4);
          width = width > 0 ? width : (probed?.width ?? 1280);
          height = height > 0 ? height : (probed?.height ?? 720);
        }
        const stitchId = await saveStitchArtifact(targetProjectId, { blob, duration, width, height });
        const previewUrl = await stitchArtifactUrl(stitchId, targetProjectId).catch(() => '');
        const spec = paletteSpecForKind('videoInput');
        if (spec) {
          const data = hydrateNodeData(spec, {
            title: node.data.title || 'Cảnh đã lưu',
            subtitle: 'Cảnh cục bộ (0 credit)',
            tone: 'blue',
            status: 'idle',
            config: {
              mediaId: stitchId,
              mediaType: 'VIDEO',
              projectId: targetProjectId,
              fileName: asset.fileName,
              handoffSourceKind: node.data.kind,
              ...(node.data.config?.prompt ? { handoffOriginalPrompt: node.data.config.prompt } : {}),
            },
            result: {
              type: 'video',
              mediaId: stitchId,
              projectId: targetProjectId,
              previewUrl,
              mimeType: blob.type || asset.mimeType || 'video/mp4',
              fileName: asset.fileName,
            },
          });
          nodeReplacements.set(node.id, { ...node, data });
          convertedToInputIds.add(node.id);
          frozenVideoIds.add(node.id);
          continue;
        }
      }
    }

    // 2. Stage completed/source images into local-handoff- ImageInput (auto-uploads once to Account B)
    const feedsImageSelectBatch = rawEdges.some(
      (e) => e.source === node.id && (e.sourceHandle === 'images' || byId.get(e.target)?.data.kind === 'imageSelect'),
    );
    if (IMAGE_NODE_KINDS.has(node.data.kind) && asset.category === 'keyframes' && !feedsImageSelectBatch) {
      const blob = ensureTypedBlob(await readAssetBlob(asset), 'image/', asset.mimeType);
      if (blob) {
        const dataUrl = await blobToDataUrl(blob);
        if (/^data:image\//i.test(dataUrl)) {
          const localKey = `local-handoff-${sanitizePathSegment(node.id, 'img')}-${Date.now()}`;
          await setMediaBlob(localKey, dataUrl);
          const spec = paletteSpecForKind('imageInput');
          if (spec) {
            const data = hydrateNodeData(spec, {
              title: node.data.title || 'Ảnh cục bộ',
              subtitle: 'Sẵn sàng upload sang project mới',
              tone: 'blue',
              status: 'idle',
              config: {
                mediaId: localKey,
                mediaType: 'IMAGE',
                projectId: targetProjectId,
                fileName: asset.fileName,
              },
              result: {
                type: 'image',
                mediaId: localKey,
                projectId: 'local',
                previewUrl: dataUrl,
                mimeType: blob.type || asset.mimeType || 'image/png',
                fileName: asset.fileName,
              },
            });
            nodeReplacements.set(node.id, { ...node, data });
            convertedToInputIds.add(node.id);
            stagedImageIds.add(node.id);
          }
        }
      }
    }
  }

  // Prune incoming edges whose targets were frozen into rootless Input nodes
  const nextEdges: FlowEdge[] = rawEdges
    .filter((edge) => !convertedToInputIds.has(edge.target))
    .map((edge) => {
      if (!convertedToInputIds.has(edge.source)) return edge;
      const replacement = nodeReplacements.get(edge.source);
      if (!replacement) return edge;
      const validOut = portsForKind(replacement.data.kind).outputs.find((p) => p.connectable !== false);
      return validOut ? { ...edge, sourceHandle: validOut.id } : edge;
    });

  // For any staged ImageInput whose outputs no longer feed any un-frozen downstream
  // generation node (only had frozen video children), mark localOnly='true' so running
  // the workflow doesn't waste an upload call on an already-finished scene.
  for (const id of stagedImageIds) {
    const hasLiveConsumer = nextEdges.some((e) => e.source === id);
    if (!hasLiveConsumer) {
      const cur = nodeReplacements.get(id);
      if (cur) {
        nodeReplacements.set(id, {
          ...cur,
          data: {
            ...cur.data,
            subtitle: 'Keyframe cảnh đã hoàn tất',
            config: { ...cur.data.config, localOnly: 'true' },
          },
        });
      }
    }
  }

  // Finalize all nodes cleanly for targetProjectId
  let pendingNodeCount = 0;
  const nextNodes: FlowNode[] = rawNodes.map((node) => {
    const replaced = nodeReplacements.get(node.id);
    if (replaced) return replaced;

    pendingNodeCount++;
    const config = { ...node.data.config };
    for (const key of TRANSIENT_NODE_URL_KEYS) {
      delete config[key];
    }
    if (
      typeof config.localDataUrl === 'string' &&
      !(config.localDataUrl.startsWith('data:') && isSafeMediaDisplayUrl(config.localDataUrl))
    ) {
      delete config.localDataUrl;
    }
    if (config.projectId) config.projectId = targetProjectId;
    if (config.mediaId && !/^(?:local-|dropped-)/.test(config.mediaId) && (VIDEO_NODE_KINDS.has(node.data.kind) || IMAGE_NODE_KINDS.has(node.data.kind))) {
      // Cross-account provider IDs are invalid on the new account; clear stale mediaId
      // on non-frozen nodes unless backed by a local blob.
      if (node.data.kind === 'videoInput' || node.data.kind === 'imageInput') {
        config.mediaId = '';
      }
    }
    return {
      ...node,
      data: {
        ...node.data,
        status: 'idle',
        runReceipt: undefined,
        cacheHit: false,
        errorCode: undefined,
        errorMessage: undefined,
        errorRetryable: undefined,
        diagnosticId: undefined,
        result: undefined,
        config,
      },
    };
  });

  // Migrate Film Bible & extract Character portraits
  const characterReuploads: CharacterReuploadCandidate[] = [];
  const nextBible: FilmBible = bundle.filmBible
    ? {
        ...bundle.filmBible,
        version: 1,
        projectId: targetProjectId,
        revision: Math.max(1, bundle.filmBible.revision || 1),
        updatedAt: Date.now(),
        characters: await Promise.all(
          (bundle.filmBible.characters || []).map(async (ch) => {
            const charAsset = assetByChar.get(ch.id);
            if (charAsset && readAssetBlob) {
              const blob = ensureTypedBlob(await readAssetBlob(charAsset), 'image/', charAsset.mimeType);
              if (blob) {
                const dataUrl = await blobToDataUrl(blob);
                const localCharId = `local-char-${sanitizePathSegment(ch.id, 'c')}-${Date.now()}`;
                await setMediaBlob(localCharId, dataUrl);
                characterReuploads.push({
                  characterId: ch.id,
                  name: ch.name,
                  fileName: charAsset.fileName,
                  mimeType: blob.type || charAsset.mimeType || 'image/png',
                  dataUrl,
                });
                return { ...ch, referenceMediaId: localCharId };
              }
            }
            // Strip stale provider referenceMediaId from Account A
            return { ...ch, referenceMediaId: undefined };
          }),
        ),
      }
    : defaultBible(targetProjectId, bundle.sourceProjectName);

  if (storage && HANDOFF_PROJECT_ID_RE.test(targetProjectId)) {
    try {
      storage.setItem(`${FILM_BIBLE_PREFIX}${targetProjectId}`, JSON.stringify(nextBible));
    } catch {
      // ignore storage quota failure
    }
  }

  const workflowName = migratedWorkflow.name || bundle.sourceProjectName || 'Dự án đã khôi phục';
  if (storage) {
    persistWorkflow(
      nextNodes,
      nextEdges,
      migratedWorkflow.workflowId || 'main',
      workflowName,
      { projectId: targetProjectId, projectName: options.targetProjectName || bundle.sourceProjectName || targetProjectId },
      storage,
    );
  }

  return {
    folderName,
    sourceProjectName: bundle.sourceProjectName || workflowName,
    targetProjectId,
    workflowName,
    nodes: nextNodes,
    edges: nextEdges,
    filmBible: nextBible,
    frozenVideoCount: frozenVideoIds.size,
    stagedImageCount: stagedImageIds.size,
    pendingNodeCount,
    characterReuploads,
  };
}

function isProjectFolderBundle(raw: unknown): raw is ProjectFolderBundle {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<ProjectFolderBundle>;
  return candidate.bundleVersion === 1 && Boolean(candidate.workflow) && Array.isArray(candidate.assets);
}

function normalizeParsedProjectBundle(
  raw: unknown,
  targetProjectId: string,
  fallbackName: string,
): ProjectFolderBundle {
  if (isProjectFolderBundle(raw)) return raw;
  const wf = raw as SavedWorkflow;
  return {
    bundleVersion: 1,
    exportedAt: new Date().toISOString(),
    sourceProjectId: wf.projectBinding?.projectId || 'legacy',
    sourceProjectName: wf.projectBinding?.projectName || wf.name || fallbackName,
    workflow: wf,
    filmBible: defaultBible(targetProjectId, wf.name),
    assets: [],
  };
}

/** Load project.flowgraph.json + media files from a disk folder into a new project / Google account. */
export async function loadProjectFromDirectoryForHandoff(
  root: FileSystemDirectoryHandleLike,
  targetProjectId: string,
  options: HandoffLoadOptions = {},
): Promise<HandoffLoadResult> {
  const granted = await checkOrRequestFolderPermission(root, true, 'read');
  if (!granted) {
    throw new Error('Cần cấp quyền đọc để mở Thư mục Dự án.');
  }
  const bundleBlob = await readFileFromDirectory(root, PROJECT_BUNDLE_FILE);
  if (!bundleBlob) {
    throw new Error(`Không tìm thấy tệp "${PROJECT_BUNDLE_FILE}" trong thư mục "${root.name}".`);
  }
  const parsed: unknown = JSON.parse(await bundleBlob.text());
  const bundle = normalizeParsedProjectBundle(parsed, targetProjectId, root.name);

  return applyBundleForTargetProject({
    bundle,
    targetProjectId,
    folderName: root.name,
    readAssetBlob: (entry) => readFileFromDirectory(root, entry.relativePath),
    options,
  });
}

/** Parse an imported standalone `.json` file (either ProjectFolderBundle or legacy SavedWorkflow) safely. */
export async function importProjectJsonFileForHandoff(
  jsonText: string,
  targetProjectId: string,
  options: HandoffLoadOptions = {},
): Promise<HandoffLoadResult> {
  const parsed: unknown = JSON.parse(jsonText);
  const bundle = normalizeParsedProjectBundle(parsed, targetProjectId, 'Imported Workflow');
  return applyBundleForTargetProject({
    bundle,
    targetProjectId,
    folderName: bundle.sourceProjectName,
    options,
  });
}

/** Register File System Access saver into mediaDownload so single-node downloads stay inside Project Folder. */
export function activateProjectFolderMediaSaver(): void {
  registerProjectFolderMediaSaver(async ({ projectId, category, filename, url }): Promise<SaveResult | null> => {
    const handle = await getProjectDirectoryHandle(projectId);
    if (!handle) return null;
    const granted = await checkOrRequestFolderPermission(handle, false, 'readwrite');
    if (!granted) return null;
    const blob = await fetchUrlAsBlob(url);
    if (!blob) return null;
    const safeLeaf = sanitizePathSegment(filename, downloadFileName({ base: 'flowgraph-media' }));
    const relPath = `${category}/${safeLeaf}`;
    await writeBlobToDirectoryFile(handle, relPath, blob);
    return {
      ok: true,
      downloadId: 1,
      filename: `${handle.name}/${relPath}`,
      target: 'project-folder',
    };
  });
}
