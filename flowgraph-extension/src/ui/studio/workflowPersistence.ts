import type {
  FlowEdge,
  FlowNode,
} from './model';
import { isSafeMediaDisplayUrl } from '../../shared/security';

const TRANSIENT_NODE_URL_KEYS = [
  'signedPreviewUrl',
  'transientUrl',
  'previewDataUrl',
  'resultUrl',
  'outputUrl',
  'thumbnailUrl',
  'posterUrl',
] as const;

export const WORKFLOW_SCHEMA_VERSION = 5;
const isStitchArtifactId = (id?: string) => Boolean(id?.startsWith('stitch-idb:'));
export const LEGACY_WORKFLOW_KEY = 'flowgraph.demo.workflow';
const WORKFLOW_KEY_PREFIX = 'flowgraph.workflow.v1';

export interface SavedWorkflow {
  schemaVersion: number;
  workflowId?: string;
  name: string;
  savedAt: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  projectBinding?: { projectId: string; projectName: string };
  runtimeResults?: Record<string, { type: 'image' | 'video'; mediaId: string; mimeType?: string; fileName?: string; projectId?: string }>;
}

type ReadWriteStorage = Pick<Storage, 'getItem' | 'setItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

// Key under which the last corrupted/unreadable payload is parked so a user can
// recover (or we can inspect) instead of losing it silently.
export const CORRUPTED_WORKFLOW_BACKUP_KEY = 'flowgraph.workflow.corrupted.v1';

/**
 * Upgrade an older saved workflow to the current schema version.
 *
 * Historically {@link readSavedWorkflow} compared `schemaVersion === WORKFLOW_SCHEMA_VERSION`
 * and silently discarded anything older, wiping the canvas. We instead accept any
 * payload whose shape is structurally valid (nodes + edges arrays) and forward-migrate
 * it, so legacy v1–v4 graphs survive an extension upgrade.
 *
 * v5 migration also splices out removed `preview` nodes, transfers their saved
 * `runtimeResults` upstream when needed (for instance onto `videoLastFrame`), and
 * resets stale `skipped` statuses left by the legacy sink-scoping rule back to `idle`.
 */
export function migrateSavedWorkflow(raw: unknown): SavedWorkflow | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Partial<SavedWorkflow>;
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) return undefined;

  const version = typeof candidate.schemaVersion === 'number' ? candidate.schemaVersion : 0;

  // Future/unknown schema versions newer than this build: do not attempt to
  // downgrade — the shape may contain fields we would drop. Treat as unreadable
  // so the caller can park a backup rather than corrupt it.
  if (version > WORKFLOW_SCHEMA_VERSION) return undefined;

  const rawNodes = candidate.nodes as FlowNode[];
  let nextEdges = [...(candidate.edges as FlowEdge[])];
  const nextRuntimeResults = candidate.runtimeResults ? { ...candidate.runtimeResults } : undefined;
  const previewIds = new Set(rawNodes.filter((n) => n?.data?.kind === 'preview').map((n) => n.id));

  if (previewIds.size > 0) {
    for (const previewId of previewIds) {
      const inEdges = nextEdges.filter((e) => e.target === previewId && e.source !== previewId);
      const outEdges = nextEdges.filter((e) => e.source === previewId && e.target !== previewId);
      if (inEdges.length === 1) {
        const upstream = inEdges[0];
        if (nextRuntimeResults && nextRuntimeResults[previewId] && !nextRuntimeResults[upstream.source]) {
          nextRuntimeResults[upstream.source] = nextRuntimeResults[previewId];
        }
        const splicedEdges: FlowEdge[] = [];
        for (const edge of nextEdges) {
          if (edge.source === previewId || edge.target === previewId) continue;
          splicedEdges.push(edge);
        }
        for (const out of outEdges) {
          const duplicate = splicedEdges.some((e) =>
            e.source === upstream.source
            && (e.sourceHandle ?? '') === (upstream.sourceHandle ?? '')
            && e.target === out.target
            && (e.targetHandle ?? '') === (out.targetHandle ?? ''),
          );
          if (!duplicate) {
            splicedEdges.push({
              ...out,
              source: upstream.source,
              sourceHandle: upstream.sourceHandle,
            });
          }
        }
        nextEdges = splicedEdges;
      } else {
        nextEdges = nextEdges.filter((e) => e.source !== previewId && e.target !== previewId);
      }
      if (nextRuntimeResults) {
        delete nextRuntimeResults[previewId];
      }
    }
  }

  const normalizedRuntimeResults = nextRuntimeResults && Object.keys(nextRuntimeResults).length
    ? nextRuntimeResults
    : undefined;

  return {
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    workflowId: candidate.workflowId,
    name: typeof candidate.name === 'string' ? candidate.name : 'Untitled workflow',
    savedAt: typeof candidate.savedAt === 'string' ? candidate.savedAt : new Date().toISOString(),
    nodes: rawNodes
      .filter((node) => !previewIds.has(node.id))
      .map((node) => {
        if (node.data?.status === 'skipped') {
          return { ...node, data: { ...node.data, status: 'idle' } };
        }
        if (node.data?.status !== 'success' || !node.data.errorMessage) return node;
        // Old node-level retries kept HTTP errors after a successful run.
        // Successful media receipts are authoritative; stale errors are not.
        return {
          ...node,
          data: {
            ...node.data,
            errorMessage: undefined,
            errorCode: undefined,
            errorRetryable: undefined,
            diagnosticId: undefined,
          },
        };
      }),
    edges: nextEdges,
    projectBinding: candidate.projectBinding,
    runtimeResults: normalizedRuntimeResults,
  };
}

function backupCorruptedPayload(raw: string, storage: ReadWriteStorage, reason: string): void {
  try {
    storage.setItem(
      CORRUPTED_WORKFLOW_BACKUP_KEY,
      JSON.stringify({ reason, backedUpAt: new Date().toISOString(), raw }),
    );
  } catch {
    // Backup is best-effort; never throw from the read path.
  }
  console.warn(`workflowPersistence: parked unreadable payload (${reason})`);
}

function isLocalPseudoMediaId(mediaId?: string): boolean {
  return Boolean(mediaId && /^(?:local-|dropped-|local-vid-)/.test(mediaId));
}

export function workflowStorageKey(projectId: string, workflowId: string) {
  return `${WORKFLOW_KEY_PREFIX}.${encodeURIComponent(projectId)}.${encodeURIComponent(workflowId)}`;
}

const MAX_INLINE_LOCAL_DATA_URL_CHARS = 120_000;

function nodesForPersistence(nodes: FlowNode[]): FlowNode[] {
  return nodes.map((node) => {
    // Ảnh/video cục bộ có mediaId đã được lưu trong IndexedDB (MediaBlobStore)
    // nên không nhồi lại data: URL lớn vào localStorage để tránh tràn quota 5MB.
    const mediaId = (node.data.result?.mediaId || node.data.config?.mediaId || '').trim();
    const hasIndexedDbBackedMedia = Boolean(mediaId && /^(?:local-|dropped-|local-vid-)/.test(mediaId));
    const rawPreview = node.data.result?.previewUrl;
    const rawLocal = node.data.config?.localDataUrl;
    let previewUrl = '';
    if (
      !hasIndexedDbBackedMedia
      && typeof rawPreview === 'string'
      && rawPreview.startsWith('data:')
      && rawPreview.length <= MAX_INLINE_LOCAL_DATA_URL_CHARS
      && isSafeMediaDisplayUrl(rawPreview)
    ) {
      previewUrl = rawPreview;
    } else if (
      !hasIndexedDbBackedMedia
      && typeof rawLocal === 'string'
      && rawLocal.startsWith('data:')
      && rawLocal.length <= MAX_INLINE_LOCAL_DATA_URL_CHARS
      && isSafeMediaDisplayUrl(rawLocal)
    ) {
      previewUrl = rawLocal;
    }

    const sanitizedShotPreviews = Array.isArray(node.data.result?.shotPreviews)
      ? node.data.result.shotPreviews.map((shot) => ({
          ...shot,
          previewUrl: '',
        }))
      : undefined;
    const result = node.data.result
      ? {
          ...node.data.result,
          previewUrl,
          ...(sanitizedShotPreviews ? { shotPreviews: sanitizedShotPreviews } : {}),
        }
      : undefined;

    // Strip signed/transient URLs and large/IDB-backed localDataUrl values.
    const config = { ...node.data.config };
    for (const key of TRANSIENT_NODE_URL_KEYS) {
      delete config[key];
    }
    if (
      typeof config.localDataUrl === 'string' &&
      (hasIndexedDbBackedMedia
        || config.localDataUrl.length > MAX_INLINE_LOCAL_DATA_URL_CHARS
        || !(config.localDataUrl.startsWith('data:') && isSafeMediaDisplayUrl(config.localDataUrl)))
    ) {
      delete config.localDataUrl;
    }

    return {
      ...node,
      data: {
        ...node.data,
        result,
        config,
      },
    };
  });
}

export function buildSavedWorkflow(
  nodes: FlowNode[],
  edges: FlowEdge[],
  workflowId: string,
  workflowName: string,
  projectBinding?: { projectId: string; projectName: string },
): SavedWorkflow {
  const runtimeResults: NonNullable<SavedWorkflow['runtimeResults']> = {};
  for (const node of nodes) {
    if (node.data.result?.mediaId && !isLocalPseudoMediaId(node.data.result.mediaId)) {
      runtimeResults[node.id] = {
        type: node.data.result.type,
        mediaId: node.data.result.mediaId,
        mimeType: node.data.result.mimeType,
        fileName: node.data.result.fileName,
        projectId: node.data.result.projectId,
      };
    }
  }

  return {
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    workflowId,
    name: workflowName,
    savedAt: new Date().toISOString(),
    nodes: nodesForPersistence(nodes),
    edges,
    projectBinding,
    runtimeResults: Object.keys(runtimeResults).length ? runtimeResults : undefined,
  };
}

export function persistWorkflow(
  nodes: FlowNode[],
  edges: FlowEdge[],
  workflowId: string,
  workflowName: string,
  projectBinding?: { projectId: string; projectName: string },
  storage: WriteStorage = localStorage,
): boolean {
  try {
    const payload = buildSavedWorkflow(nodes, edges, workflowId, workflowName, projectBinding);
    const key = projectBinding?.projectId
      ? workflowStorageKey(projectBinding.projectId, workflowId)
      : LEGACY_WORKFLOW_KEY;
    storage.setItem(key, JSON.stringify(payload));
    return true;
  } catch (error) {
    // Chống sập do QuotaExceededError khi kéo ảnh dung lượng lớn
    if (error instanceof Error && (error.name === 'QuotaExceededError' || error.message.toLowerCase().includes('quota'))) {
      console.warn('localStorage QuotaExceededError: stripping large local data URLs and runReceipts before retrying');
      try {
        const strippedNodes = nodes.map((n) => {
          const config = { ...n.data.config };
          delete config.localDataUrl;
          const result = n.data.result ? { ...n.data.result, previewUrl: '' } : undefined;
          return {
            ...n,
            data: {
              ...n.data,
              config,
              result,
              runReceipt: undefined,
            },
          };
        });
        const strippedPayload = buildSavedWorkflow(strippedNodes, edges, workflowId, workflowName, projectBinding);
        const key = projectBinding?.projectId
          ? workflowStorageKey(projectBinding.projectId, workflowId)
          : LEGACY_WORKFLOW_KEY;
        storage.setItem(key, JSON.stringify(strippedPayload));
        return true;
      } catch (innerError) {
        console.error('Failed to persist workflow even after stripping large data URLs:', innerError);
        return false;
      }
    } else {
      console.error('Failed to persist workflow:', error);
      return false;
    }
  }
}

export function readSavedWorkflow(
  projectId?: string,
  workflowId = 'main',
  storage: ReadWriteStorage = localStorage,
): SavedWorkflow | undefined {
  const primaryKey = projectId ? workflowStorageKey(projectId, workflowId) : LEGACY_WORKFLOW_KEY;
  const raw = storage.getItem(primaryKey);
  if (raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Corrupted JSON: park it for recovery instead of losing it silently.
      backupCorruptedPayload(raw, storage, 'invalid-json');
      parsed = undefined;
    }
    if (parsed !== undefined) {
      const migrated = migrateSavedWorkflow(parsed);
      if (migrated) {
        // Persist the upgraded payload so the migration happens once, not on every read.
        if (migrated.schemaVersion !== (parsed as Partial<SavedWorkflow>).schemaVersion) {
          try {
            storage.setItem(primaryKey, JSON.stringify(migrated));
          } catch {
            // Rewrite is best-effort; the in-memory migration still stands.
          }
        }
        return migrated;
      }
      // Structurally valid JSON but not a usable workflow (e.g. future schema).
      backupCorruptedPayload(raw, storage, 'unmigratable-schema');
    }
  }

  // One-time compatibility path for the pre-project-scoped V1 graph.
  if (projectId && workflowId === 'main') {
    const legacyRaw = storage.getItem(LEGACY_WORKFLOW_KEY);
    if (!legacyRaw) return undefined;
    let legacyParsed: unknown;
    try {
      legacyParsed = JSON.parse(legacyRaw);
    } catch {
      backupCorruptedPayload(legacyRaw, storage, 'invalid-json-legacy');
      return undefined;
    }
    const legacy = migrateSavedWorkflow(legacyParsed);
    if (legacy && legacy.projectBinding?.projectId === projectId) {
      const migrated = { ...legacy, workflowId: 'main' };
      try {
        storage.setItem(workflowStorageKey(projectId, 'main'), JSON.stringify(migrated));
      } catch {
        // Best-effort; return the migrated value regardless.
      }
      return migrated;
    }
  }
  return undefined;
}

export function resolveHydratedProjectId(
  activeProjectId?: string,
  hydratedProjectId?: string,
): string | undefined {
  return activeProjectId && hydratedProjectId === activeProjectId ? activeProjectId : undefined;
}

export function shouldPersistToProject(activeProjectId?: string, hydratedProjectId?: string): boolean {
  return resolveHydratedProjectId(activeProjectId, hydratedProjectId) !== undefined;
}

export function persistWorkflowIfHydrated(
  nodes: FlowNode[],
  edges: FlowEdge[],
  workflowId: string,
  workflowName: string,
  projectBinding: { projectId: string; projectName: string } | undefined,
  hydratedProjectId: string | undefined,
  storage: WriteStorage = localStorage,
): boolean {
  if (!shouldPersistToProject(projectBinding?.projectId, hydratedProjectId)) return false;
  return persistWorkflow(nodes, edges, workflowId, workflowName, projectBinding, storage);
}

export function restoreWorkflow(
  projectId?: string,
  workflowId = 'main',
  storage: ReadWriteStorage = localStorage,
) {
  const saved = readSavedWorkflow(projectId, workflowId, storage);
  const nodes = saved?.nodes?.length
    ? saved.nodes.map((node) => {
        const restored = { ...node, data: { ...node.data } } as FlowNode;
        if (saved.runtimeResults?.[node.id]) {
          const media = saved.runtimeResults[node.id];
          restored.data.result = {
            type: media.type,
            // Provider preview URLs are transient and are intentionally stripped
            // before persistence. Leave the source empty so VIDEO nodes use the
            // existing exact-media recovery path instead of guessing a URL.
            previewUrl: isStitchArtifactId(media.mediaId) ? '' : node.data.result?.previewUrl || '',
            mediaId: media.mediaId,
            mimeType: media.mimeType,
            fileName: media.fileName,
            projectId: media.projectId || node.data.result?.projectId,
            ...(Array.isArray(node.data.result?.shotPreviews)
              ? { shotPreviews: node.data.result.shotPreviews }
              : {}),
          };
          restored.data.status = 'success';
        } else if (
          typeof node.data.config?.localDataUrl === 'string' &&
          node.data.config.localDataUrl.startsWith('data:') &&
          isSafeMediaDisplayUrl(node.data.config.localDataUrl)
        ) {
          // Restore the safe local preview, but never mark a local pseudo-id as provider success.
          restored.data.result = {
            type: 'image',
            previewUrl: node.data.config.localDataUrl,
            mediaId: node.data.result?.mediaId || `local-${node.id}`,
          };
          restored.data.status = 'idle';
        } else if (node.data.result?.mediaId) {
          restored.data.status = isLocalPseudoMediaId(node.data.result.mediaId) ? 'idle' : 'success';
        }
        return restored;
      })
    : [];
  const edges = saved && Array.isArray(saved.edges) ? saved.edges : [];
  return { nodes, edges, name: saved?.name };
}
