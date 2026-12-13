import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { formatProjectDisplayName } from '../projectNameFormat';
import { hydrateSecrets } from '../../shared/secretStore';
import { createPortal } from 'react-dom';
import {
  addEdge,
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  reconnectEdge,
  useEdgesState,
  useNodesState,
  useUpdateNodeInternals,
  type Connection,
  type EdgeChange,
  type NodeChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import './xyflow-layer.css';
import {
  createTrackedBlobUrl,
  registerTrackedBlobUrl,
  revokeTrackedBlobUrlsOutside,
  revokeAllTrackedBlobUrls,
} from './media/tempBlobRegistry';
import {
  CircleUserRound,
  LayoutGrid,
  LayoutTemplate,
  Maximize2,
  Play,
  Undo2,
  Redo2,
  Settings as SettingsIcon,
  Layers,
  Images,
  Terminal,
  Sun,
  Moon,
} from 'lucide-react';
import { calculateAutoLayout } from './autoLayout';
import { AvoidObstacleEdge } from './AvoidObstacleEdge';

const edgeTypes = {
  default: AvoidObstacleEdge,
  avoid: AvoidObstacleEdge,
};
import {
  loadSettings,
  saveSettings,
  type FlowGraphSettings,
} from './SettingsModal';
import {
  applyStoredTheme,
  applyTheme,
  getPairedTheme,
  isLightTheme,
  THEME_SETTINGS_STORAGE_KEY,
} from '../themeSystem';
import {
  applyDocumentLanguage,
  LanguageToggle,
  useLanguage,
} from '../i18n';

applyStoredTheme();
applyDocumentLanguage();

const CHUNK_RELOAD_GUARD_KEY = 'flowgraph.chunkReloadAt';
function tryRecoverStaleChunk(reason: unknown): boolean {
  const msg = reason instanceof Error ? reason.message : String(reason ?? '');
  if (!/Failed to fetch dynamically imported module|Importing a module script failed/i.test(msg)) {
    return false;
  }
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || 0);
    const now = Date.now();
    if (now - last < 10_000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
  } catch {
    // ignore storage errors
  }
  window.location.reload();
  return true;
}
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    tryRecoverStaleChunk((event as Event & { payload?: unknown })?.payload ?? 'Failed to fetch dynamically imported module');
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (tryRecoverStaleChunk(event.reason)) {
      event.preventDefault();
    }
  });
}
import { ConfirmDialog, type ConfirmDialogSpec } from './ConfirmDialog';
import { FlowGraphLogo } from '../FlowGraphLogo';

const TemplatesModal = React.lazy(() => import('./TemplatesModal').then((m) => ({ default: m.TemplatesModal })));
const SettingsModal = React.lazy(() => import('./SettingsModalDialog').then((m) => ({ default: m.SettingsModalDialog })));
const DebugLogDrawer = React.lazy(() => import('./DebugLogDrawer').then((m) => ({ default: m.DebugLogDrawer })));
import { CanvasDirectorActivity } from './CanvasDirectorActivity';

const FloatingCopilotDock = React.lazy(() => import('./FloatingCopilotDock').then((m) => ({ default: m.FloatingCopilotDock })));
import {
  appendTemplateNodesToGraph,
  sanitizeTemplateNodes,
  type WorkflowTemplate,
} from './customTemplateStorage';
import '../theme.css';
import './professional-workspace.css';
import './studio-motion.css';
import './flowgraph-light.css';
import WorkflowNode from './WorkflowNode';
import { resolveSpawnConnection } from './spawnAndConnect';
import { restoreWorkflow } from './workflowPersistence';
import { useWorkflowPersistence } from './useRunHistory';
import { collectStorageLocalMediaKeys, pruneUnreferencedLocalMediaBlobs, setMediaBlob } from './mediaStorage';
import {
  storedEntitlementServiceTier,
  applyStoredEntitlement,
  restoreSavedNodes,
  restoreSavedEdges,
  initialSelectedNodeId,
  ratioForFlow,
  resolveSelectedSyncTarget,
  syncValuesForNode,
} from './studioHelpers';
import {
  bindProviderMediaInput,
  collectVerifiedGraphMedia,
  localImageDropAction,
} from './mediaInputUi';
import { applySelectAllNodes, isEditableKeyTarget, isImeComposing, isSelectAllShortcut } from './canvasKeyboard';
import {
  acceptProjectUploadResult,
  beginProjectImageUpload,
  classifyProjectUploadFile,
  friendlyUploadError,
  PROJECT_UPLOAD_VIDEO_DISABLED,
  projectUploadAvailability,
  recentUploadAsVerifiedMedia,
  recentUploadInputKind,
  recentUploadsForProject,
  loadMediaLibrary,
  saveMediaLibrary,
  type ProjectUploadState,
  type RecentProjectUpload,
} from './projectMediaUploadUi';
import { isLocalMediaKey } from '../../runtime/mediaProvenance';
import { imageAssetLifecycle, isImageArtifact } from '../../runtime/image/ImageArtifactStore';
import { stitchAssetLifecycle, isStitchArtifact } from '../../runtime/stitch/StitchArtifactStore';
import { MediaLibrary } from './MediaLibrary';
import { RunModeControl } from './RunModeControl';
import { ProjectFolderControl } from './ProjectFolderControl';
import {
  checkOrRequestFolderPermission,
  getProjectDirectoryHandle,
  syncProjectToDirectory,
  type HandoffLoadResult,
} from './projectFolderSync';
import { readFilmBible, updateFilmBible } from '../../agent/filmBible';
import { friendlyError } from './errorCopy';
import { NodeLibrary } from './NodeLibrary';
import { type WorkflowRunMode } from './workflowRunMode';
import {
  FLOWGRAPH_MEDIA_CLIP,
  FLOWGRAPH_MEDIA_DRAG,
  FLOWGRAPH_NODES_CLIP,
  copySelectedGraph,
  cutSelectedGraph,
  isCopyShortcut,
  isCutShortcut,
  isPasteShortcut,
  parseClipboardPayload,
  pasteGraph,
} from './studioClipboard';
import {
  cloneFlowEdges,
  cloneFlowNodes,
  hydrateNodeData,
  palette,
  paletteSpecForKind,
  type FlowEdge,
  type FlowNode,
  type PaletteSpec,
  type RunStatus,
} from './model';
import {
  aspectRatioOptions,
  deriveRegistryConfig,
  modelFamilyOptions,
} from './flowModelRegistry';
import {
  evaluateEdgeConnection,
  findInvalidEdgesAfterMutation,
  type NodeLike,
} from './ports';
import { useStudioConnection } from './useStudioConnection';
import { ConnectionPill, CreditsPill, ProjectGateOverlay, accountPillLabel } from './ProjectGate';
import {
  filterEdgeChangesDuringRun,
  filterNodeChangesDuringRun,
  generationAfterProjectChange,
  isSemanticMutationLocked,
  type RunGeneration,
} from './runGenerationGuard';
import {
  applySemanticReverseSync,
  collectDownstreamNodeIds,
  resetRuntimeStateForNodes,
} from './reverseSyncInvalidation';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';

import type { WorkflowRuntime } from '../../runtime/WorkflowRuntime';
import { FlowSyncController } from '../../shared/sync/FlowSyncController';
import { STUDIO_SUPPORTED_KINDS, validateWorkflowGraph } from './studioGraphValidation';
import { sortConcatVideoEdges } from '../../runtime/GraphPlanner';
import {
  executeRunWorkflow,
  retryFailedNodeRun,
  stopWorkflowRun,
  type NodeErrorInfo,
  type RunWorkflowExecutionContext,
} from './runWorkflowExecution';
import {
  isAuthoritativeFlowToStudioEvent,
  type FlowSyncEvent,
  type FlowSyncField,
} from '../../shared/sync/FlowSyncTypes';
import { flowUiModelLabelsEquivalent, isSyncGenerationNode, normalizeFlowUiModelLabel, type SyncNodeKind } from '../../shared/sync/SyncCapabilityRegistry';

// Live Flow -> Graph setting sync: bounded retry for transient bridge errors
// (Flow tab still loading/navigating) so they self-heal instead of desyncing.
const SYNC_WRITE_ATTEMPTS = 3;
const SYNC_WRITE_RETRY_DELAY_MS = 1_500;
const SYNC_TRANSIENT_CODES = new Set(['UI_NOT_READY', 'NO_FLOW_TAB', 'TIMEOUT', 'PROVIDER_TIMEOUT', 'BRIDGE_TIMEOUT']);

function colorForTone(tone: PaletteSpec['tone']) {
  return tone === 'purple'
    ? 'var(--edge-purple)'
    : tone === 'blue'
      ? 'var(--edge-blue)'
      : tone === 'green'
        ? 'var(--edge-green)'
        : 'var(--edge-orange)';
}

function releaseProjectLegacyArtifactUrls(
  projectId: string | undefined,
  remainingNodes: readonly FlowNode[] = [],
): void {
  if (!projectId) return;
  const keepImageIds = new Set<string>();
  const keepStitchIds = new Set<string>();
  for (const n of remainingNodes) {
    for (const candidate of [n.data?.result?.mediaId, n.data?.config?.mediaId]) {
      if (typeof candidate !== 'string' || !candidate) continue;
      if (isImageArtifact(candidate)) keepImageIds.add(candidate);
      else if (isStitchArtifact(candidate)) keepStitchIds.add(candidate);
    }
  }
  imageAssetLifecycle.releaseUnreferencedLegacyUrls(projectId, keepImageIds);
  stitchAssetLifecycle.releaseUnreferencedLegacyUrls(projectId, keepStitchIds);
}

function Studio() {
  const { t, isEnglish } = useLanguage();
  // FG-1102 — restore a saved workflow once on mount (lazy initializer avoids
  // parsing localStorage and deriving registry configs on every re-render).
  const [initialGraph] = useState(() => ({
    nodes: restoreSavedNodes(),
    edges: restoreSavedEdges(),
  }));
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(initialGraph.nodes);
  const [edges, setEdges, onEdgesChangeRaw] = useEdgesState<FlowEdge>(initialGraph.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(initialSelectedNodeId);
  const [hoveredNodeId, setHoveredNodeId] = useState<string>('');
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string>('');
  const [edgeDisconnectMenu, setEdgeDisconnectMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [search, setSearch] = useState('');
  const [activeWorkflowId, setActiveWorkflowId] = useState('main');
  const [workflowName, setWorkflowName] = useState('FlowGraph V1 Pipeline');
  const [runStatus, setRunStatus] = useState<RunStatus>('ready');
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  const [runFeedback, setRunFeedback] = useState('');
  const [qualityMode] = useState<'DRAFT' | 'MASTER'>(() => {
    try {
      return (localStorage.getItem('flowgraph.qualityMode.v1') as 'DRAFT' | 'MASTER') || 'MASTER';
    } catch {
      return 'MASTER';
    }
  });

  const pendingRunModeRef = useRef<WorkflowRunMode>('continue');
  const runStartingRef = useRef(false);

  const [reactFlow, setReactFlow] = useState<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const updateNodeInternals = useUpdateNodeInternals();
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [runError, setRunError] = useState<NodeErrorInfo | undefined>();
  const [creditsBefore, setCreditsBefore] = useState<number | undefined>();
  const [confirmRerun, setConfirmRerun] = useState<string[]>([]); // node ids with cached results
  const [confirmSpec, setConfirmSpec] = useState<ConfirmDialogSpec | null>(null);
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [activeDockTab, setActiveDockTab] = useState<'nodes' | 'media'>('nodes');
  const [debugLogOpen, setDebugLogOpen] = useState<boolean>(false);
  const [liveEvents, setLiveEvents] = useState<any[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => typeof window !== 'undefined' ? window.innerWidth > 768 : true);
  const [settings, setSettings] = useState<FlowGraphSettings>(loadSettings);

  const closeTemplatesModal = useCallback(() => setTemplatesModalOpen(false), []);
  const closeSettingsModal = useCallback(() => setSettingsModalOpen(false), []);
  const handleSaveSettings = useCallback((newSettings: FlowGraphSettings) => {
    setSettings(newSettings);
    // Cập nhật nóng vào adapter đang chạy mà không cần reload trang
    try {
      const geminiAdapter = (window as unknown as {
        __geminiAdapter?: { updateConfig?: (cfg: { baseUrl: string; apiKey: string; defaultModel: string }) => void };
      }).__geminiAdapter;
      geminiAdapter?.updateConfig?.({
        baseUrl: newSettings.aiGatewayUrl,
        apiKey: newSettings.aiApiKey,
        defaultModel: newSettings.aiModel,
      });
    } catch { /* ignore */ }
  }, []);
  const closeDebugLog = useCallback(() => setDebugLogOpen(false), []);
  const clearConfirmSpec = useCallback(() => setConfirmSpec(null), []);

  const fitWorkflowView = useCallback((duration = 300) => {
    if (!reactFlow) return;
    // Overview must be allowed to shrink large graphs below the previous 40% floor.
    void reactFlow.fitView({ padding: 0.18, minZoom: 0.02, maxZoom: 1.0, duration });
  }, [reactFlow]);

  useEffect(() => {
    if (!runFeedback) return;
    const timer = window.setTimeout(() => setRunFeedback(''), 4200);
    return () => window.clearTimeout(timer);
  }, [runFeedback]);

  useEffect(() => {
    applyTheme(settings.theme);
  }, [settings.theme]);

  // Keep Studio settings and Light/Dark theme in sync with Copilot Dock and Side Panel.
  useEffect(() => {
    const syncSettings = () => {
      const latest = loadSettings();
      applyTheme(latest.theme);
      setSettings((prev) => (
        prev.aiModel === latest.aiModel &&
          prev.directorFullAutopilot === latest.directorFullAutopilot &&
          prev.pauseAfterImageStage === latest.pauseAfterImageStage &&
          prev.theme === latest.theme &&
          prev.language === latest.language
          ? prev
          : latest
      ));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_SETTINGS_STORAGE_KEY) {
        syncSettings();
      }
    };
    window.addEventListener('flowgraph:settings-updated', syncSettings);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('flowgraph:settings-updated', syncSettings);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const cancelRef = useRef(false);
  const runtimeRef = useRef<WorkflowRuntime | null>(null);
  const connection = useStudioConnection();
  const isGraphEditable = connection.isCanvasUnlocked;
  const runStatusRef = useRef(runStatus);
  const isGraphEditableRef = useRef(isGraphEditable);
  useLayoutEffect(() => {
    runStatusRef.current = runStatus;
    isGraphEditableRef.current = isGraphEditable;
    if (isSemanticMutationLocked(runStatus) || runStartingRef.current) {
      queueMicrotask(() => setConfirmSpec(null));
    }
  }, [runStatus, isGraphEditable]);
  const [hydratedProjectId, setHydratedProjectId] = useState<string | undefined>(undefined);

  // Provider entitlements are account-scoped, not node-scoped. Older saved
  // workflows and palette defaults carry INTERMEDIATE, which hid Ultra-only
  // variants even after an ADVANCED account connected. Auto uses the live
  // provider tier; the explicit Pro/Ultra override is a safe escape hatch while
  // the legacy OAuth credits endpoint is unavailable on the new Flow frontend.
  const liveServiceTier = connection.credits?.serviceTier;
  const effectiveServiceTier = settings.flowEntitlement === 'ultra'
    ? 'SERVICE_TIER_ADVANCED'
    : settings.flowEntitlement === 'pro'
      ? 'SERVICE_TIER_INTERMEDIATE'
      : liveServiceTier;
  const nodeServiceTierSignature = nodes
    .map((node) => `${node.id}:${node.data.config.serviceTier ?? ''}`)
    .join('|');
  useEffect(() => {
    if (!effectiveServiceTier || ![
      'SERVICE_TIER_ENTRY',
      'SERVICE_TIER_INTERMEDIATE',
      'SERVICE_TIER_ADVANCED',
    ].includes(effectiveServiceTier)) return;
    const tierRelevantKinds = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'imageUpscale', 'videoUpscale']);
    setNodes((current) => {
      let changed = false;
      const next = current.map((node) => {
        if (!tierRelevantKinds.has(node.data.kind) && !node.data.config.serviceTier) return node;
        if (node.data.config.serviceTier === effectiveServiceTier) return node;
        changed = true;
        return {
          ...node,
          data: {
            ...node.data,
            config: deriveRegistryConfig(node.data.kind, {
              ...node.data.config,
              serviceTier: effectiveServiceTier,
            }),
          },
        };
      });
      return changed ? next : current;
    });
  }, [effectiveServiceTier, nodeServiceTierSignature, activeWorkflowId, setNodes]);
  const [projectUploadState, setProjectUploadState] = useState<ProjectUploadState>('idle');
  const [projectUploadMessage, setProjectUploadMessage] = useState('');
  const [projectUploadFileName, setProjectUploadFileName] = useState('');
  const [recentUploads, setRecentUploads] = useState<RecentProjectUpload[]>([]);
  const [librarySelectedId, setLibrarySelectedId] = useState('');
  const recentUploadsRef = useRef<RecentProjectUpload[]>([]);
  const agentBusyRef = useRef(false);
  const nodeClipboardRef = useRef<ReturnType<typeof copySelectedGraph>>(null);
  const mediaClipboardRef = useRef<RecentProjectUpload | null>(null);
  recentUploadsRef.current = recentUploads;
  const runGenerationRef = useRef<RunGeneration | undefined>(undefined);
  const runProjectRef = useRef<string | undefined>(undefined);
  const runEpochRef = useRef(0);
  const cancelledRunEpochsRef = useRef(new Set<number>());
  const historyRef = useRef<{
    past: Array<{ nodes: FlowNode[]; edges: FlowEdge[] }>;
    future: Array<{ nodes: FlowNode[]; edges: FlowEdge[] }>;
  }>({ past: [], future: [] });
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  const activeProjectId = connection.activeProject?.projectId;
  const activeProjectNameRef = useRef(connection.activeProject?.projectName);
  useLayoutEffect(() => {
    activeProjectNameRef.current = connection.activeProject?.projectName;
  }, [connection.activeProject?.projectName]);
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  // Invalidate during render (before effects) so autosave never sees binding B + hydrated A.
  if (hydratedProjectId !== undefined && hydratedProjectId !== activeProjectId) {
    setHydratedProjectId(undefined);
  }

  const syncHistoryCounts = useCallback(() => {
    const { past, future } = historyRef.current;
    setHistoryCounts({ past: past.length, future: future.length });
  }, []);

  const clearHistory = useCallback(() => {
    historyRef.current = { past: [], future: [] };
    setHistoryCounts({ past: 0, future: 0 });
  }, []);

  const pushHistory = useCallback((prevNodes: FlowNode[], prevEdges: FlowEdge[]) => {
    const nextPast = [...historyRef.current.past, { nodes: cloneFlowNodes(prevNodes), edges: cloneFlowEdges(prevEdges) }];
    historyRef.current = {
      past: nextPast.length > 30 ? nextPast.slice(nextPast.length - 30) : nextPast,
      future: [],
    };
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  useEffect(() => {
    if (!activeProjectId) {
      setRecentUploads([]);
      return;
    }
    setRecentUploads(loadMediaLibrary(activeProjectId));
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeProjectId) return;
    if (recentUploads.length > 0 && recentUploads.some((item) => item.projectId !== activeProjectId)) return;
    saveMediaLibrary(activeProjectId, recentUploads);
  }, [activeProjectId, recentUploads]);

  const handleSpawnNode = useCallback((spec: PaletteSpec) => {
    if (!isGraphEditable) return;
    if (spec.paletteDisabled) return;
    if (isSemanticMutationLocked(runStatus)) return;
    pushHistory(nodes, edges);
    const id = `${Date.now()}`;
    let spawnPos = { x: 350 + Math.random() * 80, y: 220 + Math.random() * 80 };
    if (reactFlow) {
      try {
        const centerPos = reactFlow.screenToFlowPosition({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });
        spawnPos = { x: centerPos.x - 100 + Math.random() * 60, y: centerPos.y - 60 + Math.random() * 60 };
      } catch { }
    }
    const newNode: FlowNode = {
      id,
      type: 'flowNode',
      position: spawnPos,
      data: {
        ...hydrateNodeData(spec),
        title: spec.title,
        subtitle: spec.subtitle,
        tone: spec.tone,
        status: 'idle',
      },
    };
    setNodes((current) => [...current, newNode]);
    setSelectedNodeId(id);
  }, [isGraphEditable, nodes, edges, pushHistory, reactFlow, setNodes, runStatus]);

  const uploadAvailability = projectUploadAvailability({
    activeProjectId: connection.activeProject?.projectId,
    runStatus,
    canvasUnlocked: connection.isCanvasUnlocked,
  });

  const handleProjectImageFile = useCallback(async (file: File) => {
    const begun = beginProjectImageUpload({
      file,
      activeProjectId: connection.activeProject?.projectId,
      runStatus,
      canvasUnlocked: connection.isCanvasUnlocked,
    });
    if (!begun.ok) {
      setProjectUploadState('error');
      setProjectUploadMessage(begun.message);
      setProjectUploadFileName(file.name);
      return;
    }
    const snapshotProjectId = begun.projectId;
    setProjectUploadState('uploading');
    setProjectUploadFileName(file.name);
    setProjectUploadMessage(file.name);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read image'));
        reader.readAsDataURL(file);
      });
      const match = /^data:([^;,]+)[^,]*,(.*)$/s.exec(dataUrl);
      if (!match) throw new Error('Unreadable image');
      const adapter = new RealGoogleFlowAdapter();
      const ref = await adapter.uploadImage({
        projectId: snapshotProjectId,
        imageBytesBase64: match[2],
        mimeType: match[1],
        fileName: file.name,
      });
      if (ref.projectId && ref.projectId !== snapshotProjectId) {
        throw new Error(`Upload returned project ${ref.projectId}, not ${snapshotProjectId}`);
      }
      let previewUrl = '';
      try {
        previewUrl = (await adapter.resolvePreviewUrl(ref.mediaId, snapshotProjectId, 'IMAGE')) ?? '';
      } catch { }
      const accepted = acceptProjectUploadResult({
        snapshotProjectId,
        currentProjectId: activeProjectIdRef.current ?? '',
        mediaId: ref.mediaId,
        mediaType: 'IMAGE',
        fileName: file.name,
        previewUrl,
      });
      if (!accepted.ok) {
        setProjectUploadState('error');
        setProjectUploadMessage(accepted.message);
        return;
      }
      setRecentUploads((current) => [accepted.item, ...current.filter((item) => item.id !== accepted.item.id)].slice(0, 8));
      setProjectUploadState('success');
      setProjectUploadMessage(
        accepted.visibleInCurrentProject
          ? t('Đã tải lên', 'Uploaded')
          : t('Đã tải lên dự án trước đó', 'Uploaded to previous project'),
      );
    } catch (error) {
      setProjectUploadState('error');
      setProjectUploadMessage(friendlyUploadError(error));
    }
  }, [connection.activeProject?.projectId, connection.isCanvasUnlocked, runStatus, t]);

  const handleProjectDropFiles = useCallback((files: File[]) => {
    const video = files.find((file) => classifyProjectUploadFile(file) === 'video');
    const image = files.find((file) => classifyProjectUploadFile(file) === 'image');
    if (video && !image) {
      setProjectUploadState('error');
      setProjectUploadFileName(video.name);
      setProjectUploadMessage(t(PROJECT_UPLOAD_VIDEO_DISABLED, 'Video upload is not runtime-verified yet'));
      return;
    }
    if (image) void handleProjectImageFile(image);
  }, [handleProjectImageFile, t]);

  const handleAddRecentUploadToCanvas = useCallback((
    item: RecentProjectUpload,
    dropPosition?: { x: number; y: number },
  ): boolean => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return false;
    const isLocal = isLocalMediaKey(item.mediaId);
    const kind = isLocal
      ? (item.mediaType === 'VIDEO' ? 'videoInput' : 'imageInput')
      : recentUploadInputKind(item);
    const spec = palette.find((entry) => entry.kind === kind);
    if (!spec) return false;

    let boundMediaId = item.mediaId;
    let boundMediaType = item.mediaType;
    let boundProjectId = item.projectId;

    if (!isLocal) {
      const bound = bindProviderMediaInput({
        kind,
        mediaId: item.mediaId,
        mediaType: item.mediaType,
        projectId: item.projectId,
        activeProjectId: connection.activeProject?.projectId ?? '',
      });
      if (!bound.ok) {
        setProjectUploadState('error');
        setProjectUploadMessage(bound.message);
        return false;
      }
      boundMediaId = bound.mediaId;
      boundMediaType = bound.mediaType;
      boundProjectId = bound.projectId;
    }

    pushHistory(nodes, edges);
    const id = `${Date.now()}`;
    let spawnPos = dropPosition ?? { x: 320, y: 200 };
    if (!dropPosition && reactFlow) {
      try {
        const centerPos = reactFlow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
        spawnPos = { x: centerPos.x - 80, y: centerPos.y - 40 };
      } catch { }
    }
    const newNode: FlowNode = {
      id,
      type: 'flowNode',
      position: spawnPos,
      data: hydrateNodeData(spec, {
        config: { mediaId: boundMediaId, mediaType: boundMediaType, projectId: isLocal ? 'local' : boundProjectId, fileName: item.fileName },
        result: {
          type: boundMediaType === 'VIDEO' ? 'video' : 'image',
          previewUrl: item.previewUrl || '',
          mediaId: boundMediaId,
          projectId: isLocal ? 'local' : boundProjectId,
          fileName: item.fileName,
        },
        status: 'idle',
      }),
    };
    setNodes((current) => [...current, newNode]);
    setSelectedNodeId(id);
    return true;
  }, [isGraphEditable, connection.activeProject?.projectId, edges, nodes, pushHistory, reactFlow, runStatus, setNodes]);

  const handleUndo = useCallback(() => {
    if (!isGraphEditable || runStatus === 'running') return;
    const { past, future } = historyRef.current;
    if (past.length === 0) return;
    const last = past[past.length - 1];
    historyRef.current = {
      past: past.slice(0, -1),
      future: [{ nodes: cloneFlowNodes(nodes), edges: cloneFlowEdges(edges) }, ...future].slice(0, 30),
    };
    syncHistoryCounts();
    setNodes(cloneFlowNodes(last.nodes));
    setEdges(cloneFlowEdges(last.edges));
  }, [isGraphEditable, runStatus, nodes, edges, setNodes, setEdges, syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    if (!isGraphEditable || runStatus === 'running') return;
    const { past, future } = historyRef.current;
    if (future.length === 0) return;
    const next = future[0];
    historyRef.current = {
      past: [...past, { nodes: cloneFlowNodes(nodes), edges: cloneFlowEdges(edges) }].slice(-30),
      future: future.slice(1),
    };
    syncHistoryCounts();
    setNodes(cloneFlowNodes(next.nodes));
    setEdges(cloneFlowEdges(next.edges));
  }, [isGraphEditable, runStatus, nodes, edges, setNodes, setEdges, syncHistoryCounts]);

  const handleGlobalKeyDown = (e: KeyboardEvent) => {
    if (isImeComposing(e)) return;
    if (templatesModalOpen || settingsModalOpen || Boolean(confirmSpec)) return;
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
    if (isCtrlOrCmd && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')) {
      e.preventDefault();
      saveCurrent();
      return;
    }
    if (isEditableKeyTarget(e.target as HTMLElement | null)) return;
    if (isCtrlOrCmd && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        handleRedo();
      } else {
        handleUndo();
      }
    } else if (isCtrlOrCmd && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
    } else if (isSelectAllShortcut(e)) {
      e.preventDefault();
      e.stopPropagation();
      window.getSelection()?.removeAllRanges();
      if (!isGraphEditable) return;
      setNodes((current) => applySelectAllNodes(current));
    } else if (isCopyShortcut(e)) {
      e.preventDefault();
      if (activeDockTab === 'media' && librarySelectedId) {
        const item = recentUploads.find((entry) => entry.id === librarySelectedId);
        if (item) {
          mediaClipboardRef.current = item;
          void navigator.clipboard.writeText(JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item: { ...item, previewUrl: undefined } })).catch(() => {});
        }
        return;
      }
      const clip = copySelectedGraph(nodes, edges);
      if (clip) {
        nodeClipboardRef.current = clip;
        void navigator.clipboard.writeText(JSON.stringify(clip)).catch(() => {});
      }
    } else if (isCutShortcut(e)) {
      e.preventDefault();
      if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
      if (activeDockTab === 'media' && librarySelectedId) {
        const item = recentUploads.find((entry) => entry.id === librarySelectedId);
        if (item) {
          mediaClipboardRef.current = item;
          void navigator.clipboard.writeText(JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item: { ...item, previewUrl: undefined } })).catch(() => {});
          setRecentUploads((current) => current.filter((entry) => entry.id !== item.id));
          setLibrarySelectedId('');
        }
        return;
      }
      const cut = cutSelectedGraph(nodes, edges);
      if (!cut) return;
      nodeClipboardRef.current = cut.clipboard;
      void navigator.clipboard.writeText(JSON.stringify(cut.clipboard)).catch(() => {});
      pushHistory(nodes, edges);
      setNodes(cut.nodes);
      setEdges(cut.edges);
    } else if (isPasteShortcut(e)) {
      e.preventDefault();
      if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
      const pasteProjectId = activeProjectIdRef.current;
      void (async () => {
        const text = await navigator.clipboard.readText().catch(() => '');
        if (activeProjectIdRef.current !== pasteProjectId) return;
        const parsed = parseClipboardPayload(text);
        if (parsed?.type === FLOWGRAPH_MEDIA_CLIP && parsed.item) {
          const item = parsed.item as RecentProjectUpload;
          if (activeDockTab === 'media') {
            if (item.projectId === connection.activeProject?.projectId) {
              setRecentUploads((current) => [item, ...current.filter((entry) => entry.id !== item.id)].slice(0, 24));
            }
            return;
          }
          handleAddRecentUploadToCanvas(item);
          return;
        }
        if (!parsed && mediaClipboardRef.current && activeDockTab === 'media') {
          const item = mediaClipboardRef.current;
          if (item.projectId === connection.activeProject?.projectId) {
            setRecentUploads((current) => [item, ...current.filter((entry) => entry.id !== item.id)].slice(0, 24));
          }
          return;
        }
        const graph = parsed?.type === FLOWGRAPH_NODES_CLIP ? parsed : nodeClipboardRef.current;
        if (graph && 'nodes' in graph) {
          const pasted = pasteGraph(graph as { type: typeof FLOWGRAPH_NODES_CLIP; nodes: FlowNode[]; edges: FlowEdge[] }, `p${Date.now()}`);
          if (!pasted) return;
          pushHistory(preflightGraphRef.current.nodes, preflightGraphRef.current.edges);
          setNodes((current) => [...current.map((node) => ({ ...node, selected: false })), ...pasted.nodes]);
          setEdges((current) => [...current, ...pasted.edges]);
          return;
        }
        if (!parsed && mediaClipboardRef.current) {
          handleAddRecentUploadToCanvas(mediaClipboardRef.current);
          return;
        }
        const clipboardItems = await navigator.clipboard.read().catch(() => []);
        if (activeProjectIdRef.current !== pasteProjectId) return;
        for (const clip of clipboardItems) {
          const type = clip.types.find((value) => value === 'image/png' || value === 'image/jpeg');
          if (!type) continue;
          const blob = await clip.getType(type);
          const file = new File([blob], type === 'image/png' ? 'paste.png' : 'paste.jpg', { type });
          await handleProjectImageFile(file);
          break;
        }
      })();
    }
  };

// Reclaim temporary dropped-file Blob URLs when their owning nodes are removed or on unmount.
useEffect(() => {
  const activeOwnerKeys = new Set(nodes.map((n) => `node-drop:${n.id}`));
  revokeTrackedBlobUrlsOutside(activeOwnerKeys);
}, [nodes]);
useEffect(() => {
  if (nodes.length === 0 && hydratedProjectId) {
    releaseProjectLegacyArtifactUrls(hydratedProjectId, nodes);
    const keepIds: string[] = recentUploadsRef.current.map((u) => u.id);
    for (const snap of [...historyRef.current.past, ...historyRef.current.future]) {
      for (const n of snap.nodes) {
        if (typeof n.data.config?.mediaId === 'string') keepIds.push(n.data.config.mediaId);
        if (typeof n.data.result?.mediaId === 'string') keepIds.push(n.data.result.mediaId);
      }
    }
    void pruneUnreferencedLocalMediaBlobs(collectStorageLocalMediaKeys(keepIds));
  }
}, [nodes, hydratedProjectId]);
useEffect(() => () => {
  revokeAllTrackedBlobUrls();
  releaseProjectLegacyArtifactUrls(activeProjectIdRef.current);
}, []);

const nodeTypes = useMemo(() => ({ flowNode: WorkflowNode }), []);
const { save, exportJson } = useWorkflowPersistence(
  nodes,
  edges,
  activeWorkflowId,
  workflowName,
  connection.activeProject ? { projectId: connection.activeProject.projectId, projectName: connection.activeProject.projectName } : undefined,
  hydratedProjectId,
  settings.autoSave,
  setRunFeedback,
);

const selectedNode = nodes.find((node) => node.id === selectedNodeId);

useEffect(() => {
  const nextId = connection.activeProject?.projectId;
  const previousId = runProjectRef.current;
  if (previousId && previousId !== nextId) {
    releaseProjectLegacyArtifactUrls(previousId);
    nodeClipboardRef.current = null;
    mediaClipboardRef.current = null;
    if (nextId) {
      runEpochRef.current += 1;
      cancelRef.current = true;
      void runtimeRef.current?.cancel();
    }
  }
  runGenerationRef.current = generationAfterProjectChange(previousId, nextId, runGenerationRef.current);
  runProjectRef.current = nextId;
  if (!nextId) {
    clearHistory();
    nodeClipboardRef.current = null;
    mediaClipboardRef.current = null;
    setHydratedProjectId(undefined);
    return;
  }
  const restored = restoreWorkflow(nextId, 'main');
  const restoredNodes = applyStoredEntitlement(restored.nodes);
  setNodes(restoredNodes);
  setEdges(restored.edges);
  clearHistory();
  setActiveWorkflowId('main');
  setWorkflowName(restored.name ?? `${activeProjectNameRef.current || nextId} · FlowGraph`);
  setSelectedNodeId(restoredNodes.find((node) => isSyncGenerationNode(node.data.kind))?.id ?? restoredNodes[0]?.id ?? '');
  setRunStatus('ready');
  setRunError(undefined);
  setHydratedProjectId(nextId);
}, [connection.activeProject?.projectId, clearHistory, setEdges, setNodes]);

// React Flow's initial fit happens before the project-scoped workflow is hydrated.
// Re-fit exactly once per hydrated project so restored graphs never inherit stale
// pan/zoom or get magnified to fill the whole viewport.
useEffect(() => {
  if (!reactFlow || !hydratedProjectId) return;
  // Restored nodes receive their measured dimensions after the first React Flow
  // paint. A single rAF can therefore fit the pre-hydration/default graph and
  // leave the real project at max zoom. Fit once immediately and once after
  // measurements settle; both calls are scoped to project hydration only, so
  // user pan/zoom is never fought during normal editing.
  let cancelled = false;
  const frame = window.requestAnimationFrame(() => {
    if (!cancelled) fitWorkflowView(0);
  });
  const settleTimer = window.setTimeout(() => {
    if (!cancelled) fitWorkflowView(260);
  }, 240);
  return () => {
    cancelled = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(settleTimer);
  };
}, [reactFlow, hydratedProjectId, fitWorkflowView]);

// Realtime sync: the pure controller owns conflict/loop rules; this React layer
// only maps node config, applies Flow-originated writes, and verifies UI state.
const syncControllerRef = useRef<FlowSyncController | null>(null);
const syncUiVerifiedRef = useRef(false);
const syncWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
const syncTargetVersionRef = useRef(0);
const syncPendingWritesRef = useRef(0);
const syncFailedFieldsRef = useRef<Set<FlowSyncField>>(new Set());
const syncNoCounterpartFieldsRef = useRef<Set<FlowSyncField>>(new Set());
const edgesRef = useRef(edges);
const adapterForSync = useCallback(() => new RealGoogleFlowAdapter(), []);

useEffect(() => {
  edgesRef.current = edges;
}, [edges]);

useEffect(() => {
  const projectId = connection.activeProject?.projectId;
  syncWriteQueueRef.current = Promise.resolve();
  syncUiVerifiedRef.current = false;
  syncPendingWritesRef.current = 0;
  syncFailedFieldsRef.current.clear();
  syncNoCounterpartFieldsRef.current.clear();
  const controller = projectId
    ? new FlowSyncController({
      projectId: projectId ?? 'unknown-project',
      toFlow: {
        write: (event) => {
          const targetVersion = syncTargetVersionRef.current;
          syncPendingWritesRef.current += 1;
          syncWriteQueueRef.current = syncWriteQueueRef.current
            .catch(() => undefined)
            .then(async () => {
              const active = syncControllerRef.current?.getActiveSnapshot();
              if (targetVersion !== syncTargetVersionRef.current || active?.nodeId !== event.nodeId) return;
              if (runGenerationRef.current) {
                syncPendingWritesRef.current = Math.max(0, syncPendingWritesRef.current - 1);
                return;
              }
              const startedAt = performance.now();
              try {
                if (event.field !== 'mode' && syncFailedFieldsRef.current.has('mode')) {
                  throw Object.assign(
                    new Error(`Cannot apply ${event.field ?? 'setting'} because the required Google Flow mode did not apply.`),
                    { code: 'MODE_MISMATCH', retryable: true },
                  );
                }
                // Bounded self-heal: Flow may still be loading (tab just opened
                // or navigated). Retry retryable sync errors before surfacing.
                for (let attempt = 1; ; attempt += 1) {
                  try {
                    await adapterForSync().writeSync(event);
                    break;
                  } catch (writeError) {
                    const writeCode = (writeError as { code?: string }).code ?? '';
                    const retryable = writeCode !== 'NO_UI_COUNTERPART'
                      && (writeError as { retryable?: boolean }).retryable !== false
                      && ((writeError as { retryable?: boolean }).retryable === true || SYNC_TRANSIENT_CODES.has(writeCode));
                    if (!retryable || attempt >= SYNC_WRITE_ATTEMPTS || targetVersion !== syncTargetVersionRef.current || runGenerationRef.current) throw writeError;
                    await new Promise((resolve) => setTimeout(resolve, SYNC_WRITE_RETRY_DELAY_MS));
                  }
                }
                if (event.field) {
                  syncFailedFieldsRef.current.delete(event.field);
                  syncNoCounterpartFieldsRef.current.delete(event.field);
                }
                if (event.field === 'mode') {
                  setNodes((current) => current.map((node) => node.id === event.nodeId
                    ? { ...node, data: { ...node.data, config: { ...node.data.config, flowMode: String(event.value) } } }
                    : node));
                }
                console.info(`[FlowGraph Sync] ${event.field ?? 'state'} F→G SUCCESS ${Math.round(performance.now() - startedAt)}ms`, {
                  syncId: event.syncId,
                  projectId: event.projectId,
                  nodeId: event.nodeId,
                });
              } catch (error) {
                if (targetVersion !== syncTargetVersionRef.current) return;
                const code = (error as { code?: string }).code ?? 'UNKNOWN';
                if (code === 'NO_UI_COUNTERPART') {
                  if (event.field) {
                    syncFailedFieldsRef.current.delete(event.field);
                    syncNoCounterpartFieldsRef.current.add(event.field);
                  }
                  console.info(`[FlowGraph Sync] ${event.field ?? 'state'} F→G NO_UI_COUNTERPART ${Math.round(performance.now() - startedAt)}ms`, {
                    syncId: event.syncId,
                    projectId: event.projectId,
                    nodeId: event.nodeId,
                  });
                } else {
                  if (event.field) syncFailedFieldsRef.current.add(event.field);
                  const failureDetail = {
                    syncId: event.syncId,
                    projectId: event.projectId,
                    nodeId: event.nodeId,
                    code,
                    message: error instanceof Error ? error.message : String(error),
                  };
                  const skippedAfterModeFailure = event.field !== 'mode'
                    && code === 'MODE_MISMATCH'
                    && syncFailedFieldsRef.current.has('mode');
                  console.info(
                    `[FlowGraph Sync] ${event.field ?? 'state'} F→G ${skippedAfterModeFailure ? 'SKIPPED' : 'FAILED'} ${Math.round(performance.now() - startedAt)}ms ${JSON.stringify(failureDetail)}`,
                  );
                  syncUiVerifiedRef.current = false;
                }
              } finally {
                // A newer sync target superseded this write: skip the trailing
                // status bookkeeping. Guarded with a conditional block rather
                // than `return` (returning from finally swallows try/catch
                // completion and is unsafe).
                if (targetVersion === syncTargetVersionRef.current) {
                  syncPendingWritesRef.current = Math.max(0, syncPendingWritesRef.current - 1);
                  if (syncPendingWritesRef.current === 0 && syncFailedFieldsRef.current.size === 0) {
                    syncUiVerifiedRef.current = true;
                  }
                }
              }
            });
        }
      },
      toStudio: {
        write: (event) => {
          if (!event.field) return;
          // resultMedia/generationStatus keep the existing no-op policy.
          if (event.field === 'resultMedia' || event.field === 'generationStatus') {
            return;
          }
          setNodes((current) => {
            const next = applySemanticReverseSync(current, edgesRef.current, event, {
              runActive: Boolean(runGenerationRef.current) || agentBusyRef.current,
              patchConfig: (node, ev) => {
                if (ev.field === 'prompt') {
                  return { ...node, data: { ...node.data, config: { ...node.data.config, prompt: String(ev.value ?? '') } } };
                }
                if (ev.field === 'mode') {
                  return { ...node, data: { ...node.data, config: { ...node.data.config, flowMode: String(ev.value ?? '') } } };
                }
                if (ev.field === 'model') {
                  const rawModel = String(ev.value ?? '');
                  const mappedModel = modelFamilyOptions(node.data.kind, node.data.config)
                    .find((candidate) => flowUiModelLabelsEquivalent(candidate, rawModel)) ?? rawModel;
                  return { ...node, data: { ...node.data, config: { ...node.data.config, model: mappedModel } } };
                }
                if (ev.field === 'aspectRatio') {
                  const rawRatio = String(ev.value ?? '');
                  const mappedRatio = aspectRatioOptions(node.data.kind, node.data.config)
                    .find((candidate) => ratioForFlow(candidate) === rawRatio) ?? rawRatio;
                  return { ...node, data: { ...node.data, config: { ...node.data.config, aspectRatio: mappedRatio } } };
                }
                if (ev.field === 'durationSeconds') {
                  return { ...node, data: { ...node.data, config: { ...node.data.config, duration: `${ev.value} seconds` } } };
                }
                if (ev.field === 'seed') {
                  return { ...node, data: { ...node.data, config: { ...node.data.config, seed: String(ev.value ?? '') } } };
                }
                if (ev.field === 'targetResolution') {
                  const value = String(ev.value ?? '');
                  const config = { ...node.data.config };
                  if ('targetResolution' in config) config.targetResolution = value;
                  if ('resolution' in config || !('targetResolution' in config)) config.resolution = value;
                  return { ...node, data: { ...node.data, config } };
                }
                if (ev.field === 'startImage') {
                  const mediaId = (ev.value as { mediaId?: unknown } | undefined)?.mediaId;
                  if (typeof mediaId !== 'string') return node;
                  return { ...node, data: { ...node.data, config: { ...node.data.config, flowStartImageMediaId: mediaId } } };
                }
                if (ev.field === 'endImage') {
                  const mediaId = (ev.value as { mediaId?: unknown } | undefined)?.mediaId;
                  if (typeof mediaId !== 'string') return node;
                  return { ...node, data: { ...node.data, config: { ...node.data.config, flowEndImageMediaId: mediaId } } };
                }
                if (ev.field === 'referenceMedia') {
                  const mediaIds = Array.isArray(ev.value)
                    ? ev.value
                      .map((binding) => (binding as { mediaId?: unknown } | null)?.mediaId)
                      .filter((mediaId): mediaId is string => typeof mediaId === 'string' && mediaId.length > 0)
                    : [];
                  return {
                    ...node,
                    data: {
                      ...node.data,
                      config: {
                        ...node.data.config,
                        references: `${mediaIds.length} Image MediaRef${mediaIds.length === 1 ? '' : 's'}`,
                        flowReferenceMediaIds: mediaIds.join(','),
                      },
                    },
                  };
                }
                if (ev.field === 'batchCount') {
                  return { ...node, data: { ...node.data, config: { ...node.data.config, batchCount: String(ev.value ?? '') } } };
                }
                return node;
              },
            });
            if (event.field === 'batchCount' || event.field === 'targetResolution') {
              const changedIds = new Set<string>();
              for (let i = 0; i < next.length; i += 1) {
                if (next[i] !== current[i]) changedIds.add(next[i].id);
              }
              if (changedIds.size > 0) {
                const nextLikes: NodeLike[] = next.map((n) => ({ id: n.id, kind: n.data.kind, config: n.data.config }));
                const invalidIds = findInvalidEdgesAfterMutation(changedIds, nextLikes, edgesRef.current);
                if (invalidIds.size > 0) {
                  queueMicrotask(() => {
                    setEdges((edgeList) => edgeList.filter((edge) => !invalidIds.has(edge.id)));
                  });
                }
              }
            }
            return next;
          });
        }
      },
    })
    : null;
  syncControllerRef.current = controller;
}, [adapterForSync, connection.activeProject?.projectId, setNodes]);

useEffect(() => {
  const controller = syncControllerRef.current;
  const selected = nodes.find((node) => node.id === selectedNodeId);
  const target = resolveSelectedSyncTarget(selected, nodes, edges);
  const projectReady = connection.flow.state === 'READY'
    && connection.flow.projectId === connection.activeProject?.projectId;
  syncTargetVersionRef.current += 1;
  syncPendingWritesRef.current = 0;
  syncFailedFieldsRef.current.clear();
  syncNoCounterpartFieldsRef.current.clear();
  syncUiVerifiedRef.current = false;
  if (!controller || !target || !projectReady || runGenerationRef.current) {
    if (!runGenerationRef.current) {
      syncControllerRef.current?.clearActiveNode();
    }
    return;
  }
  const decision = controller.setActiveNode(target.id, target.data.kind as SyncNodeKind);
  if (decision.action === 'apply') {
    const values = syncValuesForNode(target, nodes, edges);
    for (const [field, value] of Object.entries(values) as [FlowSyncField, unknown][]) {
      // setActiveNode already emits the mode write first. Sending it again
      // needlessly serializes a second DOM operation ahead of model/settings.
      if (field === 'mode') continue;
      controller.handleStudioChange({ nodeId: target.id, field, value });
    }
  }
  // Node config changes are sent explicitly by updateConfig; excluding `nodes`
  // prevents a reverse Flow event from re-triggering a complete outbound sync.
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [selectedNodeId, connection.activeProject?.projectId, connection.flow.state, edges]);

useEffect(() => {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;
  const listener = (message: { type?: string; requestId?: string; payload?: unknown }) => {
    if (message?.type === 'FLOWGRAPH_FOCUS_TELEMETRY' && message.requestId?.startsWith('sw:focus:')) {
      const telemetry = message.payload as {
        timestamp?: string;
        code?: string;
        action?: string;
        requestId?: string;
        durationMs?: number;
        fromTabId?: number;
        toTabId?: number;
        providerTabId?: number;
        windowId?: number;
        message?: string;
      } | undefined;
      const timestamp = telemetry?.timestamp ? Date.parse(telemetry.timestamp) : Date.now();
      const detail = telemetry?.message
        ?? `Google Flow became active during ${telemetry?.action ?? 'automatic provider work'}.`;
      setLiveEvents((prev) => [...prev.slice(-499), {
        timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
        kind: 'focus:steal',
        nodeId: 'Provider focus',
        status: 'warning',
        message: detail,
        telemetry,
      }]);
      console.info(`[FlowGraph Focus Telemetry] ${detail} ${JSON.stringify(telemetry ?? {})}`);
      return;
    }
    // Content-script notifications are also visible to extension pages. Only
    // consume the service-worker relay so each originEventId is handled once.
    if (!message.requestId?.startsWith('sw:sync:')) return;
    if (message?.type === 'FLOWGRAPH_SYNC_STATE') {
      const state = message.payload as { uiVerified?: boolean } | undefined;
      // A one-way latch was observed live: a download resolve parked the tab
      // on /edit/<mediaId> (no composer), which set the ref false, and the
      // pill still read SYNCED after the tab came back. Every later run then
      // died in preflight with NO_UI_COUNTERPART despite a healthy UI.
      // Recovery is still conditional: a field that genuinely failed to apply
      // must keep blocking Generate, so we only re-arm when nothing is failed.
      if (state?.uiVerified && syncFailedFieldsRef.current.size === 0) {
        syncUiVerifiedRef.current = true;
      } else if (!state?.uiVerified) {
        syncUiVerifiedRef.current = false;
      }
      return;
    }
    if (message?.type === 'FLOWGRAPH_SYNC_EVENT') {
      const event = message.payload as FlowSyncEvent | undefined;
      if (event) {
        const controller = syncControllerRef.current;
        const hadPendingStudioWrites = syncPendingWritesRef.current > 0;
        // Flow's React tree can remount or clear adjacent controls after a
        // programmatic mode/media change. Those DOM mutations are provider
        // side effects, not user intent, and must never become authoritative
        // Studio edits. Content-script listeners explicitly tag trusted
        // pointer/keyboard edits; lifecycle events remain automatic.
        if (!isAuthoritativeFlowToStudioEvent(event)) {
          console.info(`[FlowGraph Sync] ${event.field ?? 'state'} G→F PROVIDER_SIDE_EFFECT_IGNORED`, {
            syncId: event.syncId,
            projectId: event.projectId,
          });
          return;
        }
        const decision = controller?.handleFlowEvent(event);
        if (decision?.action === 'apply') {
          const latencyMs = Math.max(0, Date.now() - Date.parse(event.timestamp));
          if (event.field) {
            syncFailedFieldsRef.current.delete(event.field);
            syncNoCounterpartFieldsRef.current.delete(event.field);
          }
          const active = syncControllerRef.current?.getActiveSnapshot();
          console.info(`[FlowGraph Sync] ${event.field ?? 'state'} G→F SUCCESS ${latencyMs}ms`, {
            syncId: event.syncId,
            projectId: event.projectId,
            nodeId: active?.nodeId,
          });
          if (event.field === 'mode' && event.value !== active?.mode) {
            syncFailedFieldsRef.current.add('mode');
            syncUiVerifiedRef.current = false;
          } else if (syncFailedFieldsRef.current.size === 0) {
            syncUiVerifiedRef.current = true;
          }
          // If a Flow user edit races with an older queued Studio write, append
          // the observed value after that queue. This makes the later user
          // action deterministic without oscillation; the resulting DOM echo
          // carries a tracked origin and is suppressed by the guard.
          if (hadPendingStudioWrites && event.field && event.field !== 'mode' && active && !runGenerationRef.current) {
            controller?.handleStudioChange({
              nodeId: active.nodeId,
              field: event.field,
              value: event.value,
            });
          }
        }
      }
    }
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}, []);

// FG-0206 — switching projects resets run UI only. Do not strip restored runtimeResults.
const lastProjectRef = useRef<string | undefined>(activeProjectId);
useEffect(() => {
  if (lastProjectRef.current !== activeProjectId) {
    lastProjectRef.current = activeProjectId;
    setRunStatus('ready');
    setValidationIssues([]);
    setRunError(undefined);
  }
}, [activeProjectId]);

const preflightGraphRef = useRef({ nodes, edges, projectId: connection.activeProject?.projectId });
preflightGraphRef.current = { nodes, edges, projectId: connection.activeProject?.projectId };
const runExecutionCtx = useCallback((): RunWorkflowExecutionContext => ({
  currentGraph: () => preflightGraphRef.current,
  preflightProbe: async () => { const h = await new RealGoogleFlowAdapter().healthCheck(); return { accountState: h.account.state, flowState: h.flow.state, projectId: h.flow.projectId, credits: h.credits?.credits, serviceTier: h.credits?.serviceTier }; },
  nodes,
  edges,
  setNodes,
  connection,
  settings,
  qualityMode,
  activeWorkflowId,
  workflowName,
  runStatus,
  setRunStatus,
  setRunError,
  setValidationIssues,
  setRunFeedback,
  setRunMenuOpen,
  setCreditsBefore,
  setLiveEvents,
  setConfirmRerun,
  creditsBefore,
  pendingRunModeRef,
  runStartingRef,
  cancelRef,
  runtimeRef,
  runGenerationRef,
  runEpochRef,
  cancelledRunEpochsRef,
  syncControllerRef,
  syncWriteQueueRef,
}), [
  nodes, edges, setNodes, connection, settings, qualityMode, activeWorkflowId, workflowName,
  runStatus, creditsBefore,
]);

const performResetWorkflow = useCallback(() => {
  // Lưu trạng thái hiện tại vào lịch sử Undo để lỡ tay vẫn bấm Ctrl+Z cứu lại được 100%!
  pushHistory(nodes, edges);
  cancelRef.current = true;
  releaseProjectLegacyArtifactUrls(connection.activeProject?.projectId, []);
  setNodes([]);
  setEdges([]);
  setRunStatus('ready');
  setValidationIssues([]);
  setRunError(undefined);
  setSelectedNodeId('');
  window.setTimeout(() => reactFlow?.fitView({ padding: .18, duration: 350 }), 0);
}, [connection.activeProject?.projectId, nodes, edges, pushHistory, reactFlow, setEdges, setNodes]);

const resetWorkflow = useCallback(() => {
  if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
  if (nodes.length || edges.length) {
    setConfirmSpec({
      title: t('Làm trống canvas hiện tại?', 'Clear current canvas?'),
      description: t(
        'Toàn bộ node và dây nối đang có trên vùng làm việc sẽ bị xóa khỏi canvas.',
        'All nodes and connections currently in the workspace will be removed from the canvas.',
      ),
      metaChips: [
        t('{count} node', nodes.length === 1 ? '{count} node' : '{count} nodes', { count: nodes.length }),
        t('{count} dây nối', edges.length === 1 ? '{count} connection' : '{count} connections', { count: edges.length }),
      ],
      hint: t(
        'Thay đổi chưa lưu có thể mất nếu đóng Studio. Bạn có thể hoàn tác ngay bằng Ctrl+Z.',
        'Unsaved changes may be lost if you close Studio. You can undo immediately with Ctrl+Z.',
      ),
      confirmLabel: t('Làm trống canvas', 'Clear canvas'),
      cancelLabel: t('Hủy', 'Cancel'),
      tone: 'danger',
      onConfirm: () => performResetWorkflow(),
    });
    return;
  }
  performResetWorkflow();
}, [isGraphEditable, nodes.length, edges.length, performResetWorkflow, runStatus, t]);

const validate = useCallback((nodesToValidate: FlowNode[] = nodes) => {
  return validateWorkflowGraph(nodesToValidate, edges, connection.activeProject?.projectId);
}, [nodes, edges, connection.activeProject]);

const runWorkflow = useCallback(async (
  failureMode = false,
  allowExperimental = false,
  restartConfirmed = false,
  mode: WorkflowRunMode = 'continue',
  forceTransport?: 'BATCH_RPC' | 'FLOW_UI',
) => {
  await executeRunWorkflow(runExecutionCtx(), failureMode, allowExperimental, restartConfirmed, mode, forceTransport);
}, [runExecutionCtx]);

const stopWorkflow = useCallback(() => {
  stopWorkflowRun(runExecutionCtx());
}, [runExecutionCtx]);

const handleAgentBusyChange = useCallback((busy: boolean) => {
  agentBusyRef.current = busy;
}, []);

const handleBeforeGraphMutation = useCallback(() => {
  const { nodes: currentNodes, edges: currentEdges } = preflightGraphRef.current;
  if (currentNodes.length > 0 || currentEdges.length > 0) {
    pushHistory(currentNodes, currentEdges);
  }
}, [pushHistory]);

const handleRunWorkflowEvent = (event: Event) => {
  const detail = (event as CustomEvent<{ mode?: string; confirmed?: boolean; transport?: string }>).detail;
  const mode: WorkflowRunMode = detail?.mode === 'restart'
    ? 'restart'
    : detail?.mode === 'keyframes'
      ? 'keyframes'
      : 'continue';
  const confirmed = detail?.confirmed ?? true;
  const transport = detail?.transport === 'FLOW_UI' ? 'FLOW_UI' : undefined;
  void runWorkflow(false, true, confirmed, mode, transport);
};
const handleCancelRunEvent = () => {
  stopWorkflow();
};

const runtimeGateModalRef = useRef<HTMLDivElement | null>(null);
const runtimeGateOpen = confirmRerun.length > 0;

useEffect(() => {
  if (!runtimeGateOpen) return;
  const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = runtimeGateModalRef.current;
  if (dialog && !dialog.contains(prevActive)) {
    const firstFocusable = dialog.querySelector<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (firstFocusable ?? dialog).focus();
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (confirmRerun.length > 0) setConfirmRerun([]);
      return;
    }
    if (event.key !== 'Tab' || !dialog) return;
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    if (prevActive && prevActive.isConnected) prevActive.focus();
  };
}, [confirmRerun.length, runtimeGateOpen]);

const retryFailedNode = useCallback(async (nodeId: string) => {
  await retryFailedNodeRun(runExecutionCtx(), nodeId);
}, [runExecutionCtx]);

const handleRetryNodeEvent = (event: Event) => {
  const detail = (event as CustomEvent<{ nodeId: string }>).detail;
  if (detail?.nodeId) void retryFailedNode(detail.nodeId);
};
const handleFocusNodeEvent = (event: Event) => {
  const detail = (event as CustomEvent<{ nodeId: string }>).detail;
  const targetId = detail?.nodeId;
  if (!targetId) return;
  setSelectedNodeId(targetId);
  setNodes((current) => current.map((n) => ({ ...n, selected: n.id === targetId })));
  if (reactFlow) {
    void reactFlow.fitView({
      nodes: [{ id: targetId }],
      padding: 0.45,
      maxZoom: 1.15,
      duration: 320,
    });
  }
};

const invalidateFromTargets = useCallback((targetIds: Iterable<string>, topologyEdges: FlowEdge[] = edges) => {
  const affected = collectDownstreamNodeIds(targetIds, topologyEdges);
  if (!affected.size) return;
  setNodes((current) => resetRuntimeStateForNodes(current, affected));
}, [edges, setNodes]);

const onEdgesChange = useCallback((changes: EdgeChange<FlowEdge>[]) => {
  const next = filterEdgeChangesDuringRun(changes, runStatus);
  if (!next.length) return;
  const topologyChanges = next.filter((change) => change.type !== 'select');
  if (topologyChanges.length) {
    if (topologyChanges.some((change) => change.type === 'remove')) {
      pushHistory(nodes, edges);
    }
    const affectedTargets = new Set<string>();
    for (const change of topologyChanges) {
      if ('id' in change && change.id) {
        const existing = edges.find((edge) => edge.id === change.id);
        if (existing) affectedTargets.add(existing.target);
      }
      if ('item' in change && change.item && 'target' in change.item && change.item.target) {
        affectedTargets.add(change.item.target);
      }
    }
    if (affectedTargets.size) invalidateFromTargets(affectedTargets, edges);
  }
  onEdgesChangeRaw(next);
}, [edges, invalidateFromTargets, nodes, onEdgesChangeRaw, pushHistory, runStatus]);

const disconnectEdge = useCallback((edgeId: string) => {
  if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
  const edge = edges.find((candidate) => candidate.id === edgeId);
  if (!edge) return;
  pushHistory(nodes, edges);
  invalidateFromTargets([edge.target], edges);
  setEdges((current) => current.filter((candidate) => candidate.id !== edgeId));
  setEdgeDisconnectMenu(null);
}, [isGraphEditable, runStatus, edges, nodes, pushHistory, invalidateFromTargets, setEdges]);

const onNodesChangeGuarded = useCallback((changes: NodeChange<FlowNode>[]) => {
  const next = filterNodeChangesDuringRun(changes, runStatus);
  if (!next.length) return;
  if (next.some((change) => change.type === 'remove')) {
    pushHistory(nodes, edges);
  }
  onNodesChange(next);
}, [edges, nodes, onNodesChange, pushHistory, runStatus]);

const resolveEdgeConnectionCheck = (
  connection: Connection | FlowEdge,
  allNodes: FlowNode[],
  allEdges: FlowEdge[],
  ignoreEdgeId?: string,
) => {
  const sourceNode = allNodes.find((node) => node.id === connection.source);
  const targetNode = allNodes.find((node) => node.id === connection.target);
  if (!sourceNode || !targetNode) return null;
  const nodesById = new Map<string, NodeLike>(
    allNodes.map((node) => [node.id, { id: node.id, kind: node.data.kind, config: node.data.config }]),
  );
  return evaluateEdgeConnection({
    sourceNode: { id: sourceNode.id, kind: sourceNode.data.kind, config: sourceNode.data.config },
    targetNode: { id: targetNode.id, kind: targetNode.data.kind, config: targetNode.data.config },
    sourceHandle: connection.sourceHandle,
    targetHandle: connection.targetHandle,
    edges: allEdges,
    ignoreEdgeId,
    supportedKinds: STUDIO_SUPPORTED_KINDS,
    nodesById,
  });
};

const canConnectEdgePorts = (
  connection: Connection | FlowEdge,
  allNodes: FlowNode[],
  allEdges: FlowEdge[],
  ignoreEdgeId?: string,
): boolean => Boolean(resolveEdgeConnectionCheck(connection, allNodes, allEdges, ignoreEdgeId)?.ok);

const isValidConnection = useCallback((connection: Connection | FlowEdge) => (
  canConnectEdgePorts(connection, nodes, edges)
), [edges, nodes]);

const onConnect = useCallback((candidate: Connection) => {
  if (!isGraphEditable) return;
  if (isSemanticMutationLocked(runStatus)) return;
  const checked = resolveEdgeConnectionCheck(candidate, nodes, edges);
  if (!checked?.ok) return;
  pushHistory(nodes, edges);
  const source = nodes.find((node) => node.id === candidate.source);
  if (candidate.target) invalidateFromTargets([candidate.target], edges);
  const normalized: Connection = {
    ...candidate,
    sourceHandle: checked.sourceHandle,
    targetHandle: checked.targetHandle,
  };
  setEdges((current) => {
    const added = addEdge({ ...normalized, type: 'default', style: { stroke: colorForTone(source?.data.tone ?? 'purple') } }, current);
    const metaById = new Map(nodes.map((n) => [n.id, { id: n.id, kind: n.data.kind, title: n.data.title, position: n.position, config: n.data.config }]));
    return sortConcatVideoEdges(added, metaById);
  });
}, [isGraphEditable, nodes, edges, pushHistory, setEdges, invalidateFromTargets, runStatus]);

const onReconnect = useCallback((oldEdge: FlowEdge, newConnection: Connection) => {
  if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
  const checked = resolveEdgeConnectionCheck(newConnection, nodes, edges, oldEdge.id);
  if (!checked?.ok) return;
  pushHistory(nodes, edges);
  const targetsToInvalidate = [oldEdge.target, newConnection.target].filter((v): v is string => Boolean(v));
  if (targetsToInvalidate.length) invalidateFromTargets(targetsToInvalidate, edges);
  const source = nodes.find((node) => node.id === newConnection.source);
  const normalized: Connection = {
    ...newConnection,
    sourceHandle: checked.sourceHandle,
    targetHandle: checked.targetHandle,
  };
  setEdges((current) => {
    const reconnected = reconnectEdge(
      { ...oldEdge, style: { stroke: colorForTone(source?.data.tone ?? 'purple') } },
      normalized,
      current,
    );
    const metaById = new Map(nodes.map((n) => [n.id, { id: n.id, kind: n.data.kind, title: n.data.title, position: n.position, config: n.data.config }]));
    return sortConcatVideoEdges(reconnected, metaById);
  });
}, [isGraphEditable, runStatus, nodes, edges, pushHistory, invalidateFromTargets, setEdges]);

  const handleNodeDropMedia = (e: Event) => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
    const detail = (e as CustomEvent).detail as {
      nodeId: string;
      kind?: string;
      type: 'image' | 'video';
      file: File;
      blobUrl: string;
    };
    if (!detail?.nodeId) return;
    const target = nodes.find((n) => n.id === detail.nodeId);
    const action = localImageDropAction(detail.kind ?? target?.data.kind, 'node');
    if (detail.type === 'video' || action === 'reject') {
      console.warn('[FlowGraph] Local file rejected on node', detail.kind ?? target?.data.kind, detail.file?.name);
      return;
    }

    pushHistory(nodes, edges);

    const initialMediaId = `dropped-${Date.now()}`;
    if (detail.type === 'image') {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target?.result as string;
        if (dataUrl) {
          void setMediaBlob(initialMediaId, dataUrl).catch((err) => {
            console.warn('[FlowGraph] Failed to persist dropped media blob:', err);
          });
        }
      };
      reader.readAsDataURL(detail.file);
    }

    if (action === 'spawn-upload') {
      const spec = paletteSpecForKind('imageInput') || palette.find((p) => p.kind === 'imageInput');
      if (!spec) return;
      const id = `${Date.now()}`;
      registerTrackedBlobUrl(`node-drop:${id}`, detail.blobUrl);
      const origin = target?.position ?? { x: 240, y: 180 };
      const imgNode: FlowNode = {
        id,
        type: 'flowNode',
        position: { x: origin.x + 48, y: origin.y + 48 },
        data: {
          ...hydrateNodeData(spec),
          title: detail.file.name.length > 20 ? `${detail.file.name.slice(0, 18)}…` : detail.file.name,
          subtitle: 'Local Image File',
          tone: 'blue',
          config: { source: detail.file.name, fileName: detail.file.name, mediaId: initialMediaId, mediaType: 'IMAGE' },
          status: 'idle',
          result: { type: 'image', mediaId: initialMediaId, previewUrl: detail.blobUrl, fileName: detail.file.name },
        },
      };
      setNodes((current) => [...current, imgNode]);
      setSelectedNodeId(id);
      return;
    }

    registerTrackedBlobUrl(`node-drop:${detail.nodeId}`, detail.blobUrl);
    const updatedNodeLikes: NodeLike[] = nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      config: n.id === detail.nodeId && detail.type === 'image'
        ? { ...n.data.config, mediaId: initialMediaId, fileName: detail.file.name }
        : n.data.config,
    }));
    const invalidDropEdges = findInvalidEdgesAfterMutation(new Set([detail.nodeId]), updatedNodeLikes, edges);
    setNodes((current) => current.map((n) => {
      if (n.id !== detail.nodeId) return n;
      return {
        ...n,
        data: {
          ...n.data,
          status: 'idle',
          config: detail.type === 'image'
            ? { ...n.data.config, mediaId: initialMediaId, fileName: detail.file.name }
            : n.data.config,
          result: {
            type: detail.type,
            mediaId: initialMediaId,
            previewUrl: detail.blobUrl,
            fileName: detail.file.name,
          },
        },
      };
    }));
    if (invalidDropEdges.size > 0) {
      setEdges((current) => current.filter((edge) => !invalidDropEdges.has(edge.id)));
      setRunFeedback(
        t(
          'Đã tự ngắt dây nối không còn tương thích với ảnh cục bộ vừa thả vào.',
          'Disconnected edges that are no longer compatible with the dropped local image.',
        ),
      );
    }
  };

  const handleAddNodeClick = (e: Event) => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
    const customEvent = e as CustomEvent<PaletteSpec>;
    const spec = customEvent.detail;
    if (!spec || spec.paletteDisabled) return;

    pushHistory(nodes, edges);
    const id = `${Date.now()}`;

    let spawnPos = { x: 300 + Math.random() * 80, y: 200 + Math.random() * 80 };
    if (reactFlow) {
      try {
        const centerPos = reactFlow.screenToFlowPosition({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });
        spawnPos = { x: centerPos.x - 100 + Math.random() * 60, y: centerPos.y - 60 + Math.random() * 60 };
      } catch { }
    }

    const newNode: FlowNode = {
      id,
      type: 'flowNode',
      position: spawnPos,
      data: {
        ...hydrateNodeData(spec),
        title: spec.title,
        subtitle: spec.subtitle,
        tone: spec.tone,
        status: 'idle',
      },
    };
    setNodes((current) => [...current, newNode]);
    setSelectedNodeId(id);
  };

  const handleRequestVerifiedMedia = (e: Event) => {
    const detail = (e as CustomEvent<{ nodeId: string; kind: string }>).detail;
    if (!detail?.nodeId) return;
    const activeProjectId = connection.activeProject?.projectId ?? '';
    const recent = recentUploadsRef.current
      .map((item) => recentUploadAsVerifiedMedia(item, activeProjectId))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    const items = [...collectVerifiedGraphMedia(nodes, activeProjectId), ...recent]
      .filter((item) => {
        if (detail.kind === 'imageInput') return item.mediaType === 'IMAGE';
        if (detail.kind === 'videoInput') return item.mediaType === 'VIDEO';
        return true;
      });
    window.dispatchEvent(new CustomEvent('flowgraph:verified-media', {
      detail: { nodeId: detail.nodeId, items },
    }));
  };

  const handleBindProviderMedia = (e: Event) => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
    const detail = (e as CustomEvent<{
      nodeId: string;
      kind: string;
      mediaId: string;
      mediaType: string;
      projectId: string;
      previewUrl?: string;
    }>).detail;
    if (!detail?.nodeId) return;
    const target = nodes.find((node) => node.id === detail.nodeId);
    const bound = target && target.data.kind === detail.kind
      ? bindProviderMediaInput({
        kind: target.data.kind,
        mediaId: detail.mediaId,
        mediaType: detail.mediaType,
        projectId: detail.projectId,
        activeProjectId: connection.activeProject?.projectId ?? '',
      })
      : {
        ok: false as const,
        code: 'INVALID_INPUT',
        message: t('Không tìm thấy node đích hợp lệ để liên kết media.', 'No valid target node found to bind media.'),
      };
    if (!bound.ok) {
      window.dispatchEvent(new CustomEvent('flowgraph:provider-media-bind-result', {
        detail: { nodeId: detail.nodeId, ok: false, message: bound.message },
      }));
      return;
    }
    window.dispatchEvent(new CustomEvent('flowgraph:provider-media-bind-result', {
      detail: { nodeId: detail.nodeId, ok: true },
    }));
    pushHistory(nodes, edges);
    const updatedBindLikes: NodeLike[] = nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      config: n.id === detail.nodeId
        ? { ...n.data.config, mediaId: bound.mediaId, mediaType: bound.mediaType, projectId: bound.projectId }
        : n.data.config,
    }));
    const invalidBindEdges = findInvalidEdgesAfterMutation(new Set([detail.nodeId]), updatedBindLikes, edges);
    setNodes((current) => current.map((n) => {
      if (n.id !== detail.nodeId) return n;
      return {
        ...n,
        data: {
          ...n.data,
          status: 'idle',
          config: {
            ...n.data.config,
            mediaId: bound.mediaId,
            mediaType: bound.mediaType,
            projectId: bound.projectId,
          },
          result: {
            type: bound.mediaType === 'VIDEO' ? 'video' : 'image',
            mediaId: bound.mediaId,
            previewUrl: detail.previewUrl || n.data.result?.previewUrl || '',
            projectId: bound.projectId,
          },
        },
      };
    }));
    if (invalidBindEdges.size > 0) {
      setEdges((current) => current.filter((edge) => !invalidBindEdges.has(edge.id)));
      setRunFeedback(
        t(
          'Đã tự ngắt dây nối không còn tương thích với nguồn media vừa chọn.',
          'Disconnected edges that are no longer compatible with the selected media source.',
        ),
      );
    }
  };

  const handleConnectNodes = (e: Event) => {
    const detail = (e as CustomEvent<{ source: string; sourceHandle?: string; target: string; targetHandle?: string }>).detail;
    if (!detail?.source || !detail?.target) return;
    onConnect({
      source: detail.source,
      sourceHandle: detail.sourceHandle ?? null,
      target: detail.target,
      targetHandle: detail.targetHandle ?? null,
    });
  };

  const handleDisconnectEdgeFromPort = (event: Event) => {
    const edgeId = (event as CustomEvent<{ edgeId?: string }>).detail?.edgeId;
    if (edgeId) disconnectEdge(edgeId);
  };

  const handleSpawnAndConnect = (e: Event) => {
    if (!isGraphEditable) {
      setRunFeedback(
        connection.runBlockReason?.message
          || t('Hãy mở một dự án Google Flow ở tab Flow để thêm và nối node.', 'Open a Google Flow project in the Flow tab to add and connect nodes.'),
      );
      return;
    }
    if (isSemanticMutationLocked(runStatus)) {
      setRunFeedback(t('Workflow đang chạy, chưa thể thêm node mới.', 'Workflow is running; cannot add a new node right now.'));
      return;
    }
    const detail = (e as CustomEvent<{ kind: string; source?: string; sourceHandle?: string; target?: string; targetHandle?: string }>).detail;
    if (!detail?.kind || Boolean(detail.source) === Boolean(detail.target)) return;
    const spec = paletteSpecForKind(detail.kind);
    if (!spec || spec.paletteDisabled) return;
    const sourceNode = detail.source ? nodes.find((n) => n.id === detail.source) : undefined;
    const targetNode = detail.target ? nodes.find((n) => n.id === detail.target) : undefined;
    if (!sourceNode && !targetNode) return;
    const newId = `${detail.kind}-${crypto.randomUUID()}`;
    const link = resolveSpawnConnection({
      kind: detail.kind, newId, sourceNode, targetNode,
      sourceHandle: detail.sourceHandle, targetHandle: detail.targetHandle, edges,
    });
    if (!link) {
      console.warn('[FlowGraph] Tạo mới và nối: không có cặp cổng tương thích còn trống.', detail.kind);
      return;
    }
    const spawnX = sourceNode ? sourceNode.position.x + 300 : targetNode!.position.x - 300;
    const spawnY = sourceNode ? sourceNode.position.y : targetNode!.position.y;
    const spawnExtra = detail.kind === 't2i' && link.source === newId && link.sourceHandle === 'images'
      ? { config: { batchCount: '2' } }
      : undefined;
    const newNode: FlowNode = {
      id: newId,
      type: 'flowNode',
      position: { x: spawnX, y: spawnY },
      data: {
        ...hydrateNodeData(spec, spawnExtra),
        title: spec.title,
        subtitle: spec.subtitle,
        tone: spec.tone,
        status: 'idle',
      },
    };
    pushHistory(nodes, edges);
    if (targetNode) invalidateFromTargets([targetNode.id], edges);
    setNodes(current => [...current, newNode]);
    const originTone = sourceNode?.data.tone ?? newNode.data.tone;
    setEdges(current => addEdge({
      ...link, type: 'default', style: { stroke: colorForTone(originTone) },
    }, current));
    setSelectedNodeId(newId);
  };

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(async (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isGraphEditable) return;
    if (isSemanticMutationLocked(runStatus)) return;
    if (!reactFlow) return;

    const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });

    const mediaRaw = event.dataTransfer.getData(FLOWGRAPH_MEDIA_DRAG) || '';
    const draggedMedia = mediaRaw ? parseClipboardPayload(mediaRaw) as RecentProjectUpload | null : ((window as any).__draggedLibraryMedia as RecentProjectUpload | undefined);
    if (draggedMedia?.mediaId) {
      handleAddRecentUploadToCanvas(
        {
          ...draggedMedia,
          previewUrl: draggedMedia.previewUrl,
        },
        position,
      );
      return;
    }

    // 1. Kiểm tra xem người dùng có kéo thả TỆP NGOÀI (Ảnh, Video, Text) vào Canvas không
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      pushHistory(nodes, edges);
      const newCreatedNodes: FlowNode[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const fileId = `${Date.now()}_${i}`;
        const offsetPosition = { x: position.x + i * 40, y: position.y + i * 40 };

        if (file.type.startsWith('image/')) {
          const initialBlob = createTrackedBlobUrl(`node-drop:${fileId}`, file);
          const initialMediaId = `local-${fileId}`;
          const canAutoUploadToFlow = Boolean(connection.isCanvasUnlocked && connection.activeProject?.projectId);

          // Lưu trực tiếp vào IndexedDB để tái sử dụng
          const reader = new FileReader();
          reader.onload = (e) => {
            const dataUrl = e.target?.result as string;
            if (dataUrl) {
              void setMediaBlob(initialMediaId, dataUrl).catch((err) => {
                console.warn('[FlowGraph] Failed to persist dropped media blob:', err);
              });
            }
          };
          reader.readAsDataURL(file);

          const spec = paletteSpecForKind('imageInput') || palette.find((p) => p.kind === 'imageInput') || {
            kind: 'imageInput',
            title: 'Image Input',
            subtitle: 'Local PNG/JPEG or Flow image',
            tone: 'blue' as const,
            group: 'Utility' as const,
            preview: 'image' as const,
            config: { mediaId: '', mediaType: 'IMAGE', projectId: '' },
          };

          const imgNode: FlowNode = {
            id: fileId,
            type: 'flowNode',
            position: offsetPosition,
            data: {
              ...hydrateNodeData(spec),
              title: file.name.length > 20 ? `${file.name.slice(0, 18)}…` : file.name,
              subtitle: canAutoUploadToFlow ? t('Đang tải lên Google Flow…', 'Uploading to Google Flow…') : t('Ảnh cục bộ', 'Local Image'),
              tone: 'blue',
              config: { source: file.name, fileName: file.name, mediaId: initialMediaId, mediaType: 'IMAGE', projectId: connection.activeProject?.projectId ?? '' },
              status: 'idle',
              result: {
                type: 'image',
                mediaId: initialMediaId,
                previewUrl: initialBlob,
                fileName: file.name,
              },
            },
          };
          newCreatedNodes.push(imgNode);

          // Tự động upload ảnh lên Google Flow CHỈ khi phiên Flow đang kết nối (giữ an toàn Offline Draft)
          if (canAutoUploadToFlow) {
            void (async () => {
              try {
                const dataUrl = await new Promise<string>((resolve, reject) => {
                  const r = new FileReader();
                  r.onload = () => resolve(String(r.result || ''));
                  r.onerror = () => reject(new Error('Failed reading file'));
                  r.readAsDataURL(file);
                });
                const match = /^data:([^;,]+)[^,]*,(.*)$/s.exec(dataUrl);
                const activeProjId = connection.activeProject?.projectId;
                if (match && activeProjId) {
                  const adapter = new RealGoogleFlowAdapter();
                  const ref = await adapter.uploadImage({
                    projectId: activeProjId,
                    imageBytesBase64: match[2],
                    mimeType: match[1],
                    fileName: file.name,
                  });
                  if (activeProjectIdRef.current !== activeProjId) return;
                  if (ref.projectId && ref.projectId !== activeProjId) return;
                  if (ref.mediaId) {
                    setNodes((current) =>
                      current.map((n) =>
                        n.id === fileId
                          ? {
                            ...n,
                            data: {
                              ...n.data,
                              subtitle: t('Đã đồng bộ Flow', 'Synced to Flow'),
                              status: 'success',
                              config: {
                                ...n.data.config,
                                mediaId: ref.mediaId,
                                projectId: activeProjId,
                              },
                              result: {
                                ...n.data.result,
                                type: 'image',
                                mediaId: ref.mediaId,
                                projectId: activeProjId,
                                fileName: file.name,
                                previewUrl: initialBlob,
                              },
                            },
                          }
                          : n,
                      ),
                    );
                    setRecentUploads((cur) => [
                      {
                        id: `${activeProjId}_${ref.mediaId}`,
                        projectId: activeProjId,
                        mediaId: ref.mediaId,
                        mediaType: 'IMAGE',
                        fileName: file.name,
                        uploadedAt: Date.now(),
                      },
                      ...cur.filter((item) => item.id !== `${activeProjId}_${ref.mediaId}`),
                    ]);
                  }
                }
              } catch (err) {
                console.warn('[FlowGraph] Auto-sync dropped image to Flow failed:', err);
                if (activeProjectIdRef.current === connection.activeProject?.projectId) {
                  setNodes((current) =>
                    current.map((n) =>
                      n.id === fileId
                        ? { ...n, data: { ...n.data, subtitle: t('Ảnh cục bộ (chưa đồng bộ Flow)', 'Local Image (not synced to Flow)') } }
                        : n,
                    ),
                  );
                }
              }
            })();
          }
        } else if (file.type.startsWith('video/')) {
          // There is no verified local-video upload executor yet. Do not create a fake
          // Download/source node with a pseudo mediaId: that would look runnable but fail
          // project provenance checks downstream. Existing Flow videos should enter via
          // Video Input until a real UploadVideoExecutor is implemented.
          console.warn('[FlowGraph] Local video drop ignored: use Video Input with an existing Flow mediaId.', file.name);
          continue;
        } else if (file.type.includes('text') || file.name.endsWith('.txt')) {
          const textContent = await file.text();
          const spec = palette.find((p) => p.kind === 'prompt') || {
            kind: 'prompt',
            title: 'Prompt',
            subtitle: 'Creative Direction',
            tone: 'purple' as const,
            group: 'Generative' as const,
            config: {},
          };

          const promptNode: FlowNode = {
            id: fileId,
            type: 'flowNode',
            position: offsetPosition,
            data: {
              ...hydrateNodeData(spec),
              title: file.name,
              subtitle: 'Dropped Text File',
              tone: 'purple',
              config: { prompt: textContent },
              status: 'idle',
            },
          };
          newCreatedNodes.push(promptNode);
        }
      }

      if (newCreatedNodes.length > 0) {
        setNodes((current) => [...current, ...newCreatedNodes]);
        setSelectedNodeId(newCreatedNodes[0].id);
        return;
      }
    }

    // 2. Kéo thả Node từ Thư viện Node Library bên trái
    const raw = event.dataTransfer.getData('application/flowgraph-node') || event.dataTransfer.getData('text/plain');
    let spec: PaletteSpec | undefined = (window as any).__draggedPaletteSpec;
    if (raw) {
      try {
        spec = JSON.parse(raw) as PaletteSpec;
      } catch { }
    }
    if (!spec || spec.paletteDisabled) return;
    (window as any).__draggedPaletteSpec = undefined;
    const id = `${Date.now()}`;
    const newNode: FlowNode = {
      id,
      type: 'flowNode',
      position,
      data: hydrateNodeData(spec),
    };
    pushHistory(nodes, edges);
    setNodes((current) => [...current, newNode]);
    setSelectedNodeId(id);
  }, [isGraphEditable, connection.isCanvasUnlocked, connection.activeProject, reactFlow, nodes, edges, pushHistory, setNodes, runStatus, handleAddRecentUploadToCanvas, t]);

  const updateConfigBatch = (updates: Record<string, string>, targetNodeId?: string) => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
    const entries = Object.entries(updates);
    if (entries.length === 0) return;
    const effectiveId = targetNodeId ?? selectedNodeId;
    const editedBefore = nodes.find((n) => n.id === effectiveId);
    pushHistory(nodes, edges);

    let derivedNextConfig: Record<string, string> | undefined;
    const incompatibleEdgeIds = new Set<string>();
    if (editedBefore) {
      const requestedConfig = { ...editedBefore.data.config, ...updates };
      if (editedBefore.data.kind === 'imageUpscale' && updates.targetResolution) {
        requestedConfig.model = updates.targetResolution === '4K' ? '4k' : '2K';
      }
      if (editedBefore.data.kind === 'videoUpscale' && updates.targetResolution) {
        requestedConfig.model = updates.targetResolution === '4K' ? 'Veo 3.1 - Upsampler 4K' : 'Veo 3.1 - Upsampler 1080P';
      }
      derivedNextConfig = deriveRegistryConfig(editedBefore.data.kind, requestedConfig);

      // Tell the user when model/duration/resolution/aspect constraints auto-adjust another control.
      const constraintKeys = ['model', 'duration', 'resolution', 'aspectRatio'];
      if (entries.some(([k]) => constraintKeys.includes(k))) {
        const labels: Record<string, string> = {
          model: 'Model',
          duration: t('Thời lượng', 'Duration'),
          resolution: t('Độ phân giải', 'Resolution'),
          aspectRatio: t('Tỷ lệ', 'Aspect Ratio'),
        };
        const displayConfigValue = (field: string, rawValue: string) => {
          if (field === 'duration') return rawValue.replace(/\s*seconds?$/i, 's');
          if (field === 'aspectRatio') return rawValue.match(/\d+:\d+/)?.[0] ?? rawValue;
          return rawValue;
        };
        const editedSet = new Set(Object.keys(updates));
        const adjustments = Object.keys(labels)
          .filter((field) => !editedSet.has(field) && derivedNextConfig![field] !== requestedConfig[field])
          .map((field) => `${labels[field]} → ${displayConfigValue(field, derivedNextConfig![field])}`);
        if (adjustments.length > 0) {
          setRunFeedback(
            t(
              'Đã tự điều chỉnh {adjustments} để phù hợp với cấu hình đã chọn.',
              'Auto-adjusted {adjustments} to match the selected configuration.',
              { adjustments: adjustments.join(', ') },
            ),
          );
        }
      }

      const nextLikes: NodeLike[] = nodes.map((n) => ({
        id: n.id,
        kind: n.data.kind,
        config: n.id === effectiveId ? derivedNextConfig! : n.data.config,
      }));
      for (const edgeId of findInvalidEdgesAfterMutation(new Set([effectiveId]), nextLikes, edges)) {
        incompatibleEdgeIds.add(edgeId);
      }
    }

    // A config change invalidates the edited node and every downstream result.
    const invalidatedNodeIds = collectDownstreamNodeIds([effectiveId], edges);

    setNodes((current) => current.map((node) => {
      const isEditedNode = node.id === effectiveId;
      const shouldInvalidate = invalidatedNodeIds.has(node.id);
      if (!isEditedNode && !shouldInvalidate) return node;
      let config = node.data.config;
      if (isEditedNode) {
        config = { ...node.data.config, ...updates };
        if (node.data.kind === 'imageUpscale' && updates.targetResolution) {
          config.model = updates.targetResolution === '4K' ? '4k' : '2K';
        }
        if (node.data.kind === 'videoUpscale' && updates.targetResolution) {
          config.model = updates.targetResolution === '4K' ? 'Veo 3.1 - Upsampler 4K' : 'Veo 3.1 - Upsampler 1080P';
        }
        config = deriveRegistryConfig(node.data.kind, config);
      }
      return {
        ...node,
        data: {
          ...node.data,
          config,
          status: 'idle',
          result: undefined,
          runReceipt: undefined,
          cacheHit: false,
          errorMessage: undefined,
          errorCode: undefined,
          errorRetryable: undefined,
          diagnosticId: undefined,
        },
      };
    }));
    if (incompatibleEdgeIds.size > 0) {
      setEdges((current) => current.filter((edge) => !incompatibleEdgeIds.has(edge.id)));
    }

    const configKeyToField: Partial<Record<string, FlowSyncField>> = {
      prompt: 'prompt',
      model: 'model',
      aspectRatio: 'aspectRatio',
      batchCount: 'batchCount',
      duration: 'durationSeconds',
      seed: 'seed',
      targetResolution: 'targetResolution',
      resolution: 'targetResolution',
    };
    const targetNode = editedBefore ?? selectedNode;
    const syncTarget = resolveSelectedSyncTarget(targetNode, nodes, edges);
    if (!syncTarget || runGenerationRef.current) return;

    // Sync both directly edited fields and any registry auto-adjusted fields so Flow stays in lockstep.
    const syncEntries = new Map<string, string>(entries);
    if (editedBefore && derivedNextConfig) {
      for (const fieldKey of ['model', 'duration', 'resolution', 'aspectRatio'] as const) {
        if (!syncEntries.has(fieldKey) && derivedNextConfig[fieldKey] && derivedNextConfig[fieldKey] !== editedBefore.data.config[fieldKey]) {
          syncEntries.set(fieldKey, derivedNextConfig[fieldKey]);
        }
      }
    }

    Array.from(syncEntries.entries()).forEach(([key, value]) => {
      const field = configKeyToField[key];
      if (!field || !syncTarget || runGenerationRef.current) return;
      const activeSync = syncControllerRef.current?.getActiveSnapshot();
      if (field === 'model' || activeSync?.nodeId !== syncTarget.id) {
        syncControllerRef.current?.setActiveNode(syncTarget.id, syncTarget.data.kind as SyncNodeKind);
      }
      const syncValue = field === 'durationSeconds' || field === 'seed'
        ? Number.parseInt(value, 10)
        : field === 'model'
          ? normalizeFlowUiModelLabel(value)
          : field === 'aspectRatio'
            ? ratioForFlow(value)
            : field === 'batchCount'
              ? String(value).replace(/^x/i, '').trim()
              : value;
      if (syncValue === undefined || (typeof syncValue === 'number' && !Number.isFinite(syncValue))) return;
      void syncControllerRef.current?.handleStudioChange({ nodeId: syncTarget.id, field, value: syncValue });
    });
  };

  const updateConfig = (key: string, value: string, targetNodeId?: string) => {
    updateConfigBatch({ [key]: value }, targetNodeId);
  };

  const folderSyncBusyRef = useRef(false);
  const syncBoundProjectFolderInBackground = useCallback(() => {
    const pid = connection.activeProject?.projectId;
    if (!pid || folderSyncBusyRef.current) return;
    const pName = connection.activeProject?.projectName || workflowName || pid;
    const snapNodes = preflightGraphRef.current.nodes;
    const snapEdges = preflightGraphRef.current.edges;
    const wfId = activeWorkflowId;
    const wfName = workflowName;
    folderSyncBusyRef.current = true;
    void (async () => {
      try {
        const handle = await getProjectDirectoryHandle(pid);
        if (!handle) return;
        const granted = await checkOrRequestFolderPermission(handle, false, 'readwrite');
        if (!granted) return;
        await syncProjectToDirectory(handle, {
          projectId: pid,
          projectName: pName,
          workflowId: wfId,
          workflowName: wfName,
          nodes: snapNodes,
          edges: snapEdges,
        });
      } catch (error) {
        console.warn('[ProjectFolder] Background sync failed:', error);
      } finally {
        folderSyncBusyRef.current = false;
      }
    })();
  }, [connection.activeProject?.projectId, connection.activeProject?.projectName, activeWorkflowId, workflowName]);

  const handleApplyHandoff = useCallback(async (result: HandoffLoadResult) => {
    if (nodes.length > 0) {
      pushHistory(nodes, edges);
    }
    setNodes(result.nodes);
    setEdges(result.edges);
    setWorkflowName(result.workflowName);
    setRunStatus('ready');
    setValidationIssues([]);
    setRunError(undefined);
    window.requestAnimationFrame(() => {
      updateNodeInternals(result.nodes.map((n) => n.id));
    });
    window.setTimeout(() => fitWorkflowView(350), 80);

    const targetProjectId = connection.activeProject?.projectId;
    if (result.characterReuploads.length > 0 && connection.isCanvasUnlocked && targetProjectId) {
      const adapter = new RealGoogleFlowAdapter();
      for (const candidate of result.characterReuploads) {
        const match = /^data:([^;,]+)[^,]*,(.*)$/s.exec(candidate.dataUrl);
        if (!match) continue;
        try {
          const ref = await adapter.uploadImage({
            projectId: targetProjectId,
            imageBytesBase64: match[2],
            mimeType: match[1] || candidate.mimeType || 'image/png',
            fileName: candidate.fileName,
          });
          if (!ref.mediaId || (ref.projectId && ref.projectId !== targetProjectId)) continue;
          const latestBible = readFilmBible(targetProjectId);
          const charEntry = latestBible.characters.find((c) => c.id === candidate.characterId);
          if (charEntry && charEntry.name && charEntry.description) {
            updateFilmBible(targetProjectId, {
              section: 'characters',
              expectedRevision: latestBible.revision,
              id: charEntry.id,
              fields: { referenceMediaId: ref.mediaId },
            });
          }
        } catch (error) {
          console.warn('[ProjectFolder] Character reupload failed:', candidate.characterId, error);
        }
      }
    }

    setRunFeedback(
      t(
        'Đã mở dự án từ {folderName}: giữ nguyên {frozenVideoCount} cảnh video (0 credit), {stagedImageCount} ảnh sẵn sàng upload.',
        'Opened project from {folderName}: kept {frozenVideoCount} video clips (0 credits), {stagedImageCount} images ready to upload.',
        {
          folderName: result.folderName,
          frozenVideoCount: result.frozenVideoCount,
          stagedImageCount: result.stagedImageCount,
        },
      ),
    );
  }, [
    nodes,
    edges,
    pushHistory,
    setNodes,
    setEdges,
    updateNodeInternals,
    fitWorkflowView,
    connection.isCanvasUnlocked,
    connection.activeProject?.projectId,
    t,
  ]);

  const saveCurrent = () => {
    const saved = save();
    if (saved) setRunFeedback(t('Đã lưu dự án.', 'Project saved.'));
    syncBoundProjectFolderInBackground();
  };
  const exportCurrent = () => exportJson();

  const handleUpdateConfigEvent = (e: Event) => {
    const customEvent = e as CustomEvent<{ nodeId: string; key: string; value: string }>;
    if (!customEvent.detail) return;
    const { nodeId, key, value } = customEvent.detail;
    updateConfig(key, value, nodeId);
  };

  const handleUpdateConfigBatchEvent = (e: Event) => {
    const customEvent = e as CustomEvent<{ nodeId: string; updates: Record<string, string> }>;
    if (!customEvent.detail?.updates) return;
    updateConfigBatch(customEvent.detail.updates, customEvent.detail.nodeId);
  };

  const handlePromptParsedConfigEvent = (e: Event) => {
    const customEvent = e as CustomEvent<{ sourceNodeId: string; parsed: import('./promptConfigParser').ParsedPromptConfig }>;
    if (!customEvent.detail) return;
    const { sourceNodeId, parsed } = customEvent.detail;
    const targetEdges = edges.filter((edge) => edge.source === sourceNodeId);
    for (const edge of targetEdges) {
      const targetNode = nodes.find((n) => n.id === edge.target);
      if (!targetNode) continue;
      const isImage = targetNode.data.kind === 't2i' || targetNode.data.kind === 'uploadImage';
      const isVideo = targetNode.data.kind === 'i2v' || targetNode.data.kind === 't2v' || targetNode.data.kind === 'interpolation' || targetNode.data.kind === 'extend';
      const batch: Record<string, string> = {};
      if (parsed.aspectRatio) batch.aspectRatio = parsed.aspectRatio;
      if (parsed.duration && isVideo) batch.duration = parsed.duration;
      if (parsed.resolution && isVideo) batch.resolution = parsed.resolution;
      if (parsed.batchCount) batch.batchCount = parsed.batchCount;
      if (parsed.modelKeyword) {
        const isBanana = parsed.modelKeyword.includes('Banana');
        if ((isBanana && isImage) || (!isBanana && isVideo)) {
          batch.model = parsed.modelKeyword;
        }
      }
      if (Object.keys(batch).length > 0) {
        updateConfigBatch(batch, targetNode.id);
      }
    }
  };

  const accountState = connection.account.state;

  // Derive node status signature so 60fps node dragging (position updates)
  // never re-runs O(E * N) lookups or recreates all React Flow edge objects.
  const nodeStatusKey = useMemo(
    () => nodes.map((n) => `${n.id}:${n.data.status}`).join('\n'),
    [nodes],
  );
  const nodeStatusMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!nodeStatusKey) return map;
    for (const entry of nodeStatusKey.split('\n')) {
      const sep = entry.lastIndexOf(':');
      if (sep > 0) map.set(entry.slice(0, sep), entry.slice(sep + 1));
    }
    return map;
  }, [nodeStatusKey]);

  const computedEdges = useMemo(() => {
    const edgeType = settings.edgeType === 'straight'
      ? 'straight'
      : settings.edgeType === 'step'
        ? 'smoothstep'
        : 'default';
    const isRunning = runStatus === 'running';
    return edges.map((edge) => {
      const sourceStatus = nodeStatusMap.get(edge.source);
      const targetStatus = nodeStatusMap.get(edge.target);
      const isTargetRunning = targetStatus === 'running';
      const isSourceSuccess = sourceStatus === 'success';

      let className = '';
      let animated = false;

      // Đường light hiện lên bằng hover chuột thay vì click:
      const isDirectlyHovered = Boolean(hoveredEdgeId && edge.id === hoveredEdgeId);
      const isConnectedToHoveredNode = Boolean(hoveredNodeId && (edge.source === hoveredNodeId || edge.target === hoveredNodeId));

      let style = edge.style;

      if (isDirectlyHovered) {
        className = 'edge-light-hovered';
        animated = false;
        style = {
          ...(edge.style || {}),
          stroke: 'var(--accent)',
          strokeWidth: 2.8,
          cursor: 'pointer',
        };
      } else if (isConnectedToHoveredNode) {
        const isIncoming = edge.target === hoveredNodeId;
        className = isIncoming ? 'edge-light-incoming' : 'edge-light-outgoing';
        animated = false;
        style = {
          ...(edge.style || {}),
          stroke: isIncoming ? 'var(--accent-strong)' : 'var(--accent)',
          strokeWidth: 2.6,
          cursor: 'pointer',
        };
      } else if (isRunning && isTargetRunning) {
        className = 'running-active';
        animated = true;
      } else if (isSourceSuccess && isTargetRunning) {
        className = 'running-active';
        animated = true;
      } else if (isSourceSuccess && !isRunning && targetStatus === 'success') {
        className = 'running-success';
      }

      return {
        ...edge,
        type: edgeType,
        animated,
        className,
        style,
      };
    });
  }, [edges, nodeStatusMap, runStatus, settings.edgeType, hoveredNodeId, hoveredEdgeId]);

  const performApplyTemplate = useCallback((template: WorkflowTemplate, mode: 'replace' | 'append' = 'replace'): boolean => {
    if (!isGraphEditableRef.current || isSemanticMutationLocked(runStatusRef.current) || runStartingRef.current) return false;
    const liveNodes = preflightGraphRef.current.nodes;
    const liveEdges = preflightGraphRef.current.edges;
    pushHistory(liveNodes, liveEdges);
    const serviceTier = storedEntitlementServiceTier() ?? 'SERVICE_TIER_INTERMEDIATE';
    const TIER_NODE_KINDS = new Set(['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'imageUpscale', 'videoUpscale']);
    const preparedNodes = sanitizeTemplateNodes(cloneFlowNodes(template.nodes)).map((node) => {
      const baseConfig = { ...(node.data.config || {}) };
      const nextConfig = TIER_NODE_KINDS.has(node.data.kind)
        ? deriveRegistryConfig(node.data.kind, { ...baseConfig, serviceTier })
        : baseConfig;
      return {
        ...node,
        data: {
          ...node.data,
          config: nextConfig,
          status: 'idle' as const,
          result: undefined,
          runReceipt: undefined,
          cacheHit: false,
          errorMessage: undefined,
          errorCode: undefined,
          errorRetryable: undefined,
          diagnosticId: undefined,
        },
      };
    });
    if (preparedNodes.length === 0) return false;
    const preparedEdges = cloneFlowEdges(template.edges);
    const hasUploadPlaceholder = preparedNodes.some((n) => n.data.kind === 'uploadImage' && !n.data.config?.mediaId);

    if (mode === 'append' && liveNodes.length > 0) {
      const appended = appendTemplateNodesToGraph(liveNodes, liveEdges, preparedNodes, preparedEdges);
      setNodes([...liveNodes.map((n) => ({ ...n, selected: false })), ...appended.nodes]);
      setEdges([...liveEdges, ...appended.edges]);
      if (hasUploadPlaceholder) {
        setRunFeedback(
          t(
            'Mẫu đã thêm có node ảnh tải lên — hãy chọn tệp ảnh cho node trước khi chạy.',
            'Appended template includes an image upload node — select an image file before running.',
          ),
        );
      }
      window.requestAnimationFrame(() => {
        updateNodeInternals(appended.appendedNodeIds);
        window.requestAnimationFrame(() => fitWorkflowView(300));
      });
      return true;
    }

    releaseProjectLegacyArtifactUrls(connection.activeProject?.projectId, preparedNodes);
    setNodes(preparedNodes);
    setEdges(preparedEdges);
    setWorkflowName(template.title || 'Workflow');
    if (hasUploadPlaceholder) {
      setRunFeedback(
        t(
          'Mẫu đã nạp có node ảnh tải lên — hãy chọn tệp ảnh cho node trước khi chạy.',
          'Loaded template includes an image upload node — select an image file before running.',
        ),
      );
    }
    // React Flow v12 keeps newly replaced nodes hidden until their DOM bounds
    // are measured. A 50ms fitView race left template nodes at
    // visibility:hidden and the edge layer empty. Re-measure all fresh nodes
    // after React commits them, then fit only on the following frame.
    window.requestAnimationFrame(() => {
      updateNodeInternals(preparedNodes.map((node) => node.id));
      window.requestAnimationFrame(() => fitWorkflowView(300));
    });
    return true;
  }, [connection.activeProject?.projectId, pushHistory, fitWorkflowView, setEdges, setNodes, setRunFeedback, updateNodeInternals, t]);

  const applyTemplate = useCallback((template: WorkflowTemplate, options?: { mode?: 'replace' | 'append' }): boolean => {
    if (!isGraphEditableRef.current || isSemanticMutationLocked(runStatusRef.current) || runStartingRef.current) return false;
    const mode = options?.mode === 'append' ? 'append' : 'replace';
    if (mode === 'append') {
      return performApplyTemplate(template, 'append');
    }
    const liveNodes = preflightGraphRef.current.nodes;
    const liveEdges = preflightGraphRef.current.edges;
    // All callers (modal, AI Director and external events) share this guard.
    // We conservatively treat any nonempty canvas as potentially unsaved;
    // persistent dirty-state cannot be inferred from nodes alone.
    if (liveNodes.length || liveEdges.length) {
      setConfirmSpec({
        title: t(
          'Thay thế canvas bằng mẫu “{title}”?',
          'Replace canvas with template “{title}”?',
          { title: template.title || t('Mẫu quy trình', 'Workflow template') },
        ),
        description: t(
          'Toàn bộ bố cục trên Studio sẽ được thay thế bằng mẫu đã chọn.',
          'The entire Studio workspace layout will be replaced by the selected template.',
        ),
        metaChips: [
          t('{count} node hiện có', liveNodes.length === 1 ? '{count} existing node' : '{count} existing nodes', { count: liveNodes.length }),
          t('{count} dây nối', liveEdges.length === 1 ? '{count} connection' : '{count} connections', { count: liveEdges.length }),
        ],
        hint: t(
          'Thay đổi chưa lưu có thể mất nếu đóng Studio. Bạn có thể hoàn tác ngay bằng Ctrl+Z.',
          'Unsaved changes may be lost if you close Studio. You can undo immediately with Ctrl+Z.',
        ),
        confirmLabel: t('Thay thế canvas', 'Replace canvas'),
        cancelLabel: t('Hủy', 'Cancel'),
        tone: 'warning',
        onConfirm: () => {
          if (performApplyTemplate(template, 'replace')) {
            setTemplatesModalOpen(false);
          }
        },
      });
      return false;
    }
    return performApplyTemplate(template, 'replace');
  }, [performApplyTemplate, t]);

  // Hook listener — single stable ref-backed registration so 19+ window listeners
  // never detach & re-attach on every graph/render tick.
  const handleApplyWorkflowEvent = (event: Event) => {
    const detail = (event as CustomEvent<{
      template?: WorkflowTemplate;
      workflow?: WorkflowTemplate;
      nodes?: FlowNode[];
      edges?: FlowEdge[];
      mode?: 'replace' | 'append';
    }>).detail;
    const tpl = detail?.template || detail?.workflow || (Array.isArray(detail?.nodes) && Array.isArray(detail?.edges) ? detail as unknown as WorkflowTemplate : null);
    if (tpl && Array.isArray(tpl.nodes) && Array.isArray(tpl.edges)) {
      const normalizedTpl: WorkflowTemplate = {
        ...tpl,
        title: typeof tpl.title === 'string' && tpl.title.trim() ? tpl.title : t('Mẫu quy trình', 'Workflow template'),
      };
      applyTemplate(normalizedTpl, detail?.mode === 'append' ? { mode: 'append' } : undefined);
    }
  };

  const studioWindowHandlersRef = useRef({
    handleGlobalKeyDown,
    handleRunWorkflowEvent,
    handleCancelRunEvent,
    handleRetryNodeEvent,
    handleFocusNodeEvent,
    handleNodeDropMedia,
    handleAddNodeClick,
    handleRequestVerifiedMedia,
    handleBindProviderMedia,
    handleConnectNodes,
    handleDisconnectEdgeFromPort,
    handleSpawnAndConnect,
    handleUpdateConfigEvent,
    handleUpdateConfigBatchEvent,
    handlePromptParsedConfigEvent,
    handleApplyWorkflowEvent,
  });
  studioWindowHandlersRef.current = {
    handleGlobalKeyDown,
    handleRunWorkflowEvent,
    handleCancelRunEvent,
    handleRetryNodeEvent,
    handleFocusNodeEvent,
    handleNodeDropMedia,
    handleAddNodeClick,
    handleRequestVerifiedMedia,
    handleBindProviderMedia,
    handleConnectNodes,
    handleDisconnectEdgeFromPort,
    handleSpawnAndConnect,
    handleUpdateConfigEvent,
    handleUpdateConfigBatchEvent,
    handlePromptParsedConfigEvent,
    handleApplyWorkflowEvent,
  };

  useEffect(() => {
    const preventChromeNavigation = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.canvas-wrap') || target?.closest('.react-flow') || target?.closest('.studio-main')) {
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => studioWindowHandlersRef.current.handleGlobalKeyDown(e);
    const onRunWorkflow = (e: Event) => studioWindowHandlersRef.current.handleRunWorkflowEvent(e);
    const onCancelRun = () => studioWindowHandlersRef.current.handleCancelRunEvent();
    const onRetryNode = (e: Event) => studioWindowHandlersRef.current.handleRetryNodeEvent(e);
    const onFocusNode = (e: Event) => studioWindowHandlersRef.current.handleFocusNodeEvent(e);
    const onNodeDropMedia = (e: Event) => studioWindowHandlersRef.current.handleNodeDropMedia(e);
    const onAddNodeClick = (e: Event) => studioWindowHandlersRef.current.handleAddNodeClick(e);
    const onRequestVerifiedMedia = (e: Event) => studioWindowHandlersRef.current.handleRequestVerifiedMedia(e);
    const onBindProviderMedia = (e: Event) => studioWindowHandlersRef.current.handleBindProviderMedia(e);
    const onConnectNodes = (e: Event) => studioWindowHandlersRef.current.handleConnectNodes(e);
    const onDisconnectEdge = (e: Event) => studioWindowHandlersRef.current.handleDisconnectEdgeFromPort(e);
    const onSpawnAndConnect = (e: Event) => studioWindowHandlersRef.current.handleSpawnAndConnect(e);
    const onUpdateConfig = (e: Event) => studioWindowHandlersRef.current.handleUpdateConfigEvent(e);
    const onUpdateConfigBatch = (e: Event) => studioWindowHandlersRef.current.handleUpdateConfigBatchEvent(e);
    const onPromptParsedConfig = (e: Event) => studioWindowHandlersRef.current.handlePromptParsedConfigEvent(e);
    const onApplyWorkflow = (e: Event) => studioWindowHandlersRef.current.handleApplyWorkflowEvent(e);
    const onLocalMediaRejected = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) setRunFeedback(detail.message);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('dragover', preventChromeNavigation);
    window.addEventListener('drop', preventChromeNavigation);
    window.addEventListener('flowgraph:run-workflow', onRunWorkflow);
    window.addEventListener('flowgraph:cancel-run', onCancelRun);
    window.addEventListener('flowgraph:retry-node', onRetryNode);
    window.addEventListener('flowgraph:focus-node', onFocusNode);
    window.addEventListener('flowgraph:node-drop-media', onNodeDropMedia);
    window.addEventListener('flowgraph:add-node-click', onAddNodeClick);
    window.addEventListener('flowgraph:request-verified-media', onRequestVerifiedMedia);
    window.addEventListener('flowgraph:bind-provider-media', onBindProviderMedia);
    window.addEventListener('flowgraph:connect-nodes', onConnectNodes);
    window.addEventListener('flowgraph:disconnect-edge', onDisconnectEdge);
    window.addEventListener('flowgraph:spawn-and-connect', onSpawnAndConnect);
    window.addEventListener('flowgraph:update-config', onUpdateConfig);
    window.addEventListener('flowgraph:update-config-batch', onUpdateConfigBatch);
    window.addEventListener('flowgraph:prompt-parsed-config', onPromptParsedConfig);
    window.addEventListener('flowgraph:apply-workflow', onApplyWorkflow);
    window.addEventListener('flowgraph:local-video-rejected', onLocalMediaRejected);
    window.addEventListener('flowgraph:local-file-rejected', onLocalMediaRejected);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('dragover', preventChromeNavigation);
      window.removeEventListener('drop', preventChromeNavigation);
      window.removeEventListener('flowgraph:run-workflow', onRunWorkflow);
      window.removeEventListener('flowgraph:cancel-run', onCancelRun);
      window.removeEventListener('flowgraph:retry-node', onRetryNode);
      window.removeEventListener('flowgraph:focus-node', onFocusNode);
      window.removeEventListener('flowgraph:node-drop-media', onNodeDropMedia);
      window.removeEventListener('flowgraph:add-node-click', onAddNodeClick);
      window.removeEventListener('flowgraph:request-verified-media', onRequestVerifiedMedia);
      window.removeEventListener('flowgraph:bind-provider-media', onBindProviderMedia);
      window.removeEventListener('flowgraph:connect-nodes', onConnectNodes);
      window.removeEventListener('flowgraph:disconnect-edge', onDisconnectEdge);
      window.removeEventListener('flowgraph:spawn-and-connect', onSpawnAndConnect);
      window.removeEventListener('flowgraph:update-config', onUpdateConfig);
      window.removeEventListener('flowgraph:update-config-batch', onUpdateConfigBatch);
      window.removeEventListener('flowgraph:prompt-parsed-config', onPromptParsedConfig);
      window.removeEventListener('flowgraph:apply-workflow', onApplyWorkflow);
      window.removeEventListener('flowgraph:local-video-rejected', onLocalMediaRejected);
      window.removeEventListener('flowgraph:local-file-rejected', onLocalMediaRejected);
    };
  }, []);

  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const openTemplatesModal = useCallback(() => setTemplatesModalOpen(true), []);
  const handlePickImageFile = useCallback((file: File) => { void handleProjectImageFile(file); }, [handleProjectImageFile]);
  const handleFitView350 = useCallback(() => {
    if (!reactFlow) return;
    const ids = reactFlow.getNodes().map((node) => node.id);
    if (ids.length) updateNodeInternals(ids);
    window.requestAnimationFrame(() => fitWorkflowView(350));
  }, [fitWorkflowView, reactFlow, updateNodeInternals]);
  const handleRunFromCopilot = useCallback((mode?: WorkflowRunMode) => {
    void runWorkflow(false, true, true, mode || 'continue');
  }, [runWorkflow]);
  const projectRecentUploads = useMemo(
    () => recentUploadsForProject(recentUploads, connection.activeProject?.projectId ?? ''),
    [recentUploads, connection.activeProject?.projectId],
  );

  const handleAutoLayout = useCallback(() => {
    if (!isGraphEditable || nodes.length === 0) return;
    if (isSemanticMutationLocked(runStatus)) return;
    pushHistory(nodes, edges);
    const layoutedNodes = calculateAutoLayout(nodes, edges, { strategy: 'pipeline', gridSize: settings.gridSize });
    setNodes(layoutedNodes);
    window.requestAnimationFrame(() => {
      updateNodeInternals(layoutedNodes.map((n) => n.id));
      window.requestAnimationFrame(() => fitWorkflowView(350));
    });
  }, [isGraphEditable, nodes, edges, pushHistory, setNodes, fitWorkflowView, runStatus, settings.gridSize, updateNodeInternals]);

  return (
    <div className="fg-shell studio-app">
      <header className="studio-topbar">
        <div className="fg-brand">
          <div className="fg-logo" aria-label="FlowGraph Studio Logo">
            <FlowGraphLogo />
          </div>
          <div className="fg-brand-title">
            Flow<span className="brand-graph">Graph</span>
            <span className="brand-studio">Studio</span>
          </div>
          {connection.activeProject?.projectName ? (
            <div className="fg-brand-project" title={connection.activeProject.projectName}>
              {formatProjectDisplayName(connection.activeProject.projectName)}
            </div>
          ) : null}
        </div>
        <div className="topbar-actions">
          <ConnectionPill
            state={accountState === 'CONNECTED' ? 'online' : accountState === 'CHECKING' ? 'checking' : accountState === 'SESSION_EXPIRED' ? 'warn' : accountState === 'DISCONNECTED' ? 'offline' : 'error'}
            label={accountPillLabel(accountState, connection.account.email)}
            onRefresh={() => void connection.refreshAccount()}
            icon={<CircleUserRound size={14} />}
            className="account-pill"
          />
          <CreditsPill
            accountState={accountState}
            credits={connection.credits}
            onRefresh={() => void connection.refreshAccount()}
          />
          <ProjectFolderControl
            projectId={connection.activeProject?.projectId}
            projectName={connection.activeProject?.projectName}
            workflowId={activeWorkflowId}
            workflowName={workflowName}
            nodes={nodes}
            edges={edges}
            isGraphEditable={isGraphEditable}
            isProjectMismatch={connection.runBlockReason?.code === 'PROJECT_MISMATCH'}
            runStatus={runStatus}
            onApplyHandoff={handleApplyHandoff}
            onSaveWorkflow={saveCurrent}
            onExportJson={exportCurrent}
            onFeedback={setRunFeedback}
          />
          {/* Nút chuyển đổi nhanh Light/Dark trong cùng một theme family. */}
          {(() => {
            const themeToggleLabel = t('Chuyển sang FlowGraph {mode}', 'Switch to FlowGraph {mode}', {
              mode: isLightTheme(settings.theme) ? 'Dark' : 'Light',
            });
            return (
              <button
                type="button"
                className="fg-btn fg-icon-btn"
                onClick={() => {
                  const nextTheme = getPairedTheme(settings.theme);
                  const updated = { ...settings, theme: nextTheme };
                  setSettings(updated);
                  saveSettings(updated);
                }}
                title={themeToggleLabel}
                aria-label={themeToggleLabel}
              >
                {isLightTheme(settings.theme) ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
              </button>
            );
          })()}
          <LanguageToggle compact />
          <RunModeControl running={runStatus === 'running'} disabled={!connection.isCanvasUnlocked}
            menuOpen={runMenuOpen} onMenuChange={setRunMenuOpen}
            onContinue={() => void runWorkflow(false)}
            onRunKeyframes={() => void runWorkflow(false, false, false, 'keyframes')}
            onRestart={() => void runWorkflow(false, false, false, 'restart')}
            onStop={stopWorkflow} />
        </div>
      </header>
      {runFeedback && typeof document !== 'undefined' ? createPortal(
        <div className="run-feedback-toast" role="status">{runFeedback}</div>,
        document.body,
      ) : null}

      {(validationIssues.length > 0 || Boolean(runError?.message)) && runStatus === 'error' && (() => {
        const fe = runError?.message ? friendlyError(runError.message, runError.code) : undefined;
        const bannerText = fe?.message || runError?.message || validationIssues[0];
        const showFlowUi = fe?.action?.kind === 'FLOW_UI';
        const showRetry = !showFlowUi && (
          fe?.action?.kind === 'RETRY'
          || fe?.secondaryAction?.kind === 'RETRY'
          || Boolean(runError?.retryable)
        );
        return (
          <div role="alert" className="validation-alert-banner nodrag nopan">
            <span>⚠️ {bannerText}</span>
            {showFlowUi && (
              <button
                type="button"
                className="validation-alert-flowui"
                onClick={() => {
                  setValidationIssues([]);
                  setRunError(undefined);
                  window.dispatchEvent(new CustomEvent('flowgraph:run-workflow', {
                    detail: { mode: 'continue', transport: 'FLOW_UI', confirmed: true },
                  }));
                }}
              >
                {t('Chạy qua Flow UI', 'Run via Flow UI')}
              </button>
            )}
            {showRetry && (
              <button
                type="button"
                className="validation-alert-retry"
                onClick={() => {
                  setValidationIssues([]);
                  setRunError(undefined);
                  void runWorkflow(false, false, false, 'continue');
                }}
              >
                {t('Thử lại', 'Retry')}
              </button>
            )}
            <button
              type="button"
              className="validation-alert-close"
              onClick={() => {
                setValidationIssues([]);
                setRunError(undefined);
              }}
              title={t('Đóng thông báo', 'Dismiss notice')}
              aria-label={t('Đóng thông báo', 'Dismiss notice')}
            >
              ✕
            </button>
          </div>
        );
      })()}

      <main className={`studio-main ${sidebarOpen ? 'has-sidebar' : 'collapsed-sidebar'}`}>
        {/* Navigation Dock Rail ngoài cùng bên trái */}
        <nav className="studio-nav-dock" aria-label={t('Điều hướng Studio', 'Studio Navigation')}>
          <div className="dock-top-items">
            <button
              type="button"
              className={`dock-tab-btn ${activeDockTab === 'nodes' && sidebarOpen && !templatesModalOpen && !debugLogOpen ? 'active' : ''}`}
              aria-pressed={activeDockTab === 'nodes' && sidebarOpen && !templatesModalOpen && !debugLogOpen}
              onClick={() => {
                if (activeDockTab === 'nodes') {
                  setSidebarOpen(!sidebarOpen);
                } else {
                  setActiveDockTab('nodes');
                  setSidebarOpen(true);
                }
              }}
              title={t('Thư viện Node', 'Node Library')}
              aria-label={t('Thư viện Node', 'Node Library')}
            >
              <Layers size={18} aria-hidden="true" />
              <span>{t('Node', 'Nodes')}</span>
            </button>

            {isEnglish ? (
              <button
                type="button"
                className={`dock-tab-btn ${activeDockTab === 'media' && sidebarOpen && !templatesModalOpen && !debugLogOpen ? 'active' : ''}`}
                aria-pressed={activeDockTab === 'media' && sidebarOpen && !templatesModalOpen && !debugLogOpen}
                onClick={() => {
                  if (activeDockTab === 'media') {
                    setSidebarOpen(!sidebarOpen);
                  } else {
                    setActiveDockTab('media');
                    setSidebarOpen(true);
                  }
                }}
                title="Media Library"
                aria-label="Media Library"
              >
                <Images size={18} aria-hidden="true" />
                <span>Media</span>
              </button>
            ) : (
              <button
                type="button"
                className={`dock-tab-btn ${activeDockTab === 'media' && sidebarOpen && !templatesModalOpen && !debugLogOpen ? 'active' : ''}`}
                aria-pressed={activeDockTab === 'media' && sidebarOpen && !templatesModalOpen && !debugLogOpen}
                onClick={() => {
                  if (activeDockTab === 'media') {
                    setSidebarOpen(!sidebarOpen);
                  } else {
                    setActiveDockTab('media');
                    setSidebarOpen(true);
                  }
                }}
                title="Kho Media"
                aria-label="Kho Media"
              >
                <Images size={18} aria-hidden="true" />
                <span>Media</span>
              </button>
            )}

            <button
              type="button"
              className={`dock-tab-btn open-templates-btn ${templatesModalOpen ? 'active' : ''}`}
              aria-pressed={templatesModalOpen}
              onClick={() => setTemplatesModalOpen(true)}
              title={t('Mẫu quy trình', 'Workflow Templates')}
              aria-label={t('Mẫu quy trình', 'Workflow Templates')}
            >
              <LayoutTemplate size={18} aria-hidden="true" />
              <span>{t('Mẫu', 'Templates')}</span>
            </button>

            <button
              type="button"
              className={`dock-tab-btn ${debugLogOpen ? 'active' : ''}`}
              aria-pressed={debugLogOpen}
              onClick={() => setDebugLogOpen(!debugLogOpen)}
              title={t('Nhật ký workflow', 'Workflow Logs')}
              aria-label={t('Nhật ký workflow', 'Workflow Logs')}
            >
              <Terminal size={18} aria-hidden="true" />
              <span>{t('Nhật ký', 'Logs')}</span>
            </button>
          </div>

          <div className="dock-bottom-items">
            <button
              type="button"
              className="dock-tab-btn"
              aria-pressed={settingsModalOpen}
              onClick={() => setSettingsModalOpen(true)}
              title={t('Cài đặt hệ thống', 'System Settings')}
              aria-label={t('Cài đặt hệ thống', 'System Settings')}
            >
              <SettingsIcon size={18} aria-hidden="true" />
              <span>{t('Cài đặt', 'Settings')}</span>
            </button>
          </div>
        </nav>

        <section className="studio-center">
          <ProjectGateOverlay connection={connection}>
            <div className="canvas-wrap copilot-workspace" data-copilot-dock="right">
              <div className="copilot-canvas-stage" onDrop={onDrop} onDragOver={onDragOver}>
                <CanvasDirectorActivity nodes={nodes} runStatus={runStatus} />
                <div className="copilot-canvas-actions" aria-label={t('Công cụ canvas', 'Canvas tools')}>
                  {isEnglish ? (
                    <>
                      <button type="button" className="fg-btn" onClick={handleUndo} disabled={!isGraphEditable || historyCounts.past === 0 || runStatus === 'running'} title="Undo" aria-label="Undo"><Undo2 size={15} aria-hidden="true" /></button>
                      <button type="button" className="fg-btn" onClick={handleRedo} disabled={!isGraphEditable || historyCounts.future === 0 || runStatus === 'running'} title="Redo" aria-label="Redo"><Redo2 size={15} aria-hidden="true" /></button>
                      <button type="button" className="fg-btn" onClick={handleAutoLayout} disabled={!isGraphEditable || isSemanticMutationLocked(runStatus)} title="Auto-layout" aria-label="Auto-layout nodes"><LayoutGrid size={15} aria-hidden="true" /></button>
                      <button type="button" className="fg-btn" onClick={() => fitWorkflowView(300)} title="Fit view" aria-label="Fit canvas view"><Maximize2 size={15} aria-hidden="true" /></button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="fg-btn" onClick={handleUndo} disabled={!isGraphEditable || historyCounts.past === 0 || runStatus === 'running'} title="Hoàn tác" aria-label="Hoàn tác"><Undo2 size={15} aria-hidden="true" /></button>
                      <button type="button" className="fg-btn" onClick={handleRedo} disabled={!isGraphEditable || historyCounts.future === 0 || runStatus === 'running'} title="Làm lại" aria-label="Làm lại"><Redo2 size={15} aria-hidden="true" /></button>
                      <button type="button" className="fg-btn" onClick={handleAutoLayout} disabled={!isGraphEditable || isSemanticMutationLocked(runStatus)} title="Sắp xếp" aria-label="Sắp xếp node"><LayoutGrid size={15} aria-hidden="true" /></button>
                      <button type="button" className="fg-btn" onClick={() => fitWorkflowView(300)} title="Vừa khung" aria-label="Vừa khung canvas"><Maximize2 size={15} aria-hidden="true" /></button>
                    </>
                  )}
                  <details>
                    <summary aria-label={t('Thêm công cụ', 'More tools')}>⋯</summary>
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger"
                      disabled={!isGraphEditable || isSemanticMutationLocked(runStatus) || (nodes.length === 0 && edges.length === 0)}
                      onClick={() => resetWorkflow()}
                    >
                      {t('Làm trống canvas', 'Clear canvas')}
                    </button>
                  </details>
                </div>
                {/* Danh sách Node HUD nổi trực tiếp trên nền Canvas (Không viền, không box, chỉ Icon + Chữ) */}
                {sidebarOpen && activeDockTab === 'media' && (
                  <MediaLibrary
                    enabled={uploadAvailability.ok}
                    disabledReason={uploadAvailability.ok ? undefined : uploadAvailability.reason}
                    state={projectUploadState}
                    message={projectUploadMessage}
                    fileName={projectUploadFileName}
                    recent={projectRecentUploads}
                    selectedId={librarySelectedId}
                    projectName={connection.activeProject?.projectName}
                    projectId={connection.activeProject?.projectId}
                    onSelect={setLibrarySelectedId}
                    onPickImageFile={handlePickImageFile}
                    onDropFiles={handleProjectDropFiles}
                    onAddToCanvas={handleAddRecentUploadToCanvas}
                    onClose={closeSidebar}
                  />
                )}
                {sidebarOpen && activeDockTab === 'nodes' && (
                  <NodeLibrary
                    search={search}
                    setSearch={setSearch}
                    locked={!isGraphEditable || isSemanticMutationLocked(runStatus)}
                    onOpenTemplatesModal={openTemplatesModal}
                    onClose={closeSidebar}
                    onAddNode={handleSpawnNode}
                  />
                )}

                <ReactFlow<FlowNode, FlowEdge>
                  className={isSemanticMutationLocked(runStatus) ? 'is-run-locked' : undefined}
                  nodes={nodes}
                  edges={computedEdges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  onDrop={onDrop}
                  onDragOver={onDragOver}
                  onNodesChange={isGraphEditable ? onNodesChangeGuarded : undefined}
                  onEdgesChange={isGraphEditable ? onEdgesChange : undefined}
                  onConnect={onConnect}
                  onReconnect={onReconnect}
                  nodesDraggable={!isSemanticMutationLocked(runStatus)}
                  nodesConnectable={isGraphEditable && !isSemanticMutationLocked(runStatus)}
                  edgesReconnectable={isGraphEditable && !isSemanticMutationLocked(runStatus)}
                  elementsSelectable={!isSemanticMutationLocked(runStatus)}
                  isValidConnection={isValidConnection}
                  onInit={setReactFlow}
                  onNodeClick={(_, node) => { if (isGraphEditable && !isSemanticMutationLocked(runStatus)) setSelectedNodeId(node.id); }}
                  onNodeMouseEnter={(_, node) => setHoveredNodeId(node.id)}
                  onNodeMouseLeave={() => setHoveredNodeId('')}
                  onEdgeClick={(event, edge) => {
                    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
                    setEdgeDisconnectMenu({ id: edge.id, x: Math.min(event.clientX + 12, window.innerWidth - 175), y: Math.min(event.clientY + 12, window.innerHeight - 56) });
                  }}
                  onEdgeDoubleClick={(_, edge) => disconnectEdge(edge.id)}
                  onEdgeMouseEnter={(_, edge) => setHoveredEdgeId(edge.id)}
                  onEdgeMouseLeave={() => setHoveredEdgeId('')}
                  onPaneClick={() => { setSelectedNodeId(''); setEdgeDisconnectMenu(null); }}
                  fitView
                  fitViewOptions={{ padding: .18, maxZoom: 1.0, minZoom: .02 }}
                  minZoom={.02}
                  maxZoom={1.8}
                  snapToGrid={settings.gridSnap}
                  snapGrid={[settings.gridSize, settings.gridSize]}
                  deleteKeyCode={isGraphEditable && !isSemanticMutationLocked(runStatus) ? ['Backspace', 'Delete'] : []}
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={settings.gridSize}
                    size={1}
                    color="var(--canvas-dot)"
                  />
                </ReactFlow>
                {edgeDisconnectMenu && edges.some((edge) => edge.id === edgeDisconnectMenu.id) && isGraphEditable && !isSemanticMutationLocked(runStatus) && (
                  <button
                    type="button"
                    aria-label={t('Ngắt kết nối dây đã chọn', 'Disconnect selected edge')}
                    title={t('Ngắt dây nối này (Ctrl+Z để hoàn tác)', 'Disconnect this edge (Ctrl+Z to undo)')}
                    className="fg-btn fg-btn-danger nodrag nopan"
                    style={{ position: 'fixed', left: edgeDisconnectMenu.x, top: edgeDisconnectMenu.y, zIndex: 1100, padding: '6px 10px', fontSize: 12 }}
                    onClick={() => disconnectEdge(edgeDisconnectMenu.id)}
                  >
                    {t('Ngắt kết nối', 'Disconnect')}
                  </button>
                )}
                {nodes.length === 0 && (
                  <div className="canvas-empty-state" style={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                    pointerEvents: 'none',
                    textAlign: 'center',
                    zIndex: 2,
                  }}>
                    <div style={{ fontSize: 26, marginBottom: 8, opacity: 0.5 }}>✦</div>
                    <h4 style={{ margin: '0 0 6px 0', fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{t('Dự án mới · Canvas trống', 'New project · Empty canvas')}</h4>
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)', maxWidth: 320, lineHeight: 1.5 }}>
                      {isEnglish ? (
                        <>Drag and drop nodes from the left sidebar or open <strong>Templates</strong> to start building your workflow.</>
                      ) : (
                        <>Kéo thả node từ thanh công cụ bên trái hoặc chọn <strong>Mẫu</strong> ở góc trên để bắt đầu quy trình sáng tạo.</>
                      )}
                    </p>
                  </div>
                )}
              </div>
              <React.Suspense fallback={null}>
                <FloatingCopilotDock
                  nodes={nodes}
                  edges={edges}
                  setNodes={setNodes}
                  setEdges={setEdges}
                  activeProject={connection.activeProject}
                  effectiveServiceTier={effectiveServiceTier}
                  onWorkflowTitleChange={setWorkflowName}
                  onFitView={handleFitView350}
                  isCanvasLocked={!isGraphEditable}
                  onRunWorkflow={handleRunFromCopilot}
                  onCancelRun={stopWorkflow}
                  runStatus={runStatus}
                  runFeedback={runFeedback}
                  runError={runError}
                  onBeforeGraphMutation={handleBeforeGraphMutation}
                  onAgentBusyChange={handleAgentBusyChange}
                />
              </React.Suspense>
              <div className="copilot-dock-drop-preview" aria-hidden="true" />
            </div>
          </ProjectGateOverlay>
        </section>
      </main>

      {confirmRerun.length > 0 && (() => {
        const rerunTitles = confirmRerun.map((id) => nodes.find((node) => node.id === id)?.data.title ?? id);
        const visibleTitles = rerunTitles.slice(0, 20);
        const hiddenCount = rerunTitles.length - visibleTitles.length;
        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-rerun-title">
            <div ref={runtimeGateModalRef} className="experimental-modal" tabIndex={-1}>
              <div className="experimental-modal-icon" aria-hidden="true">⚡</div>
              <div className="experimental-modal-copy">
                <span className="capability-badge credit-warning">{t('CẢNH BÁO CREDIT', 'CREDIT WARNING')}</span>
                <h3 id="confirm-rerun-title">{t('Chạy lại từ đầu?', 'Restart from beginning?')}</h3>
                <p>
                  {isEnglish ? (
                    <><strong>{rerunTitles.length}</strong> steps in the output scope will re-run without cache and may consume credits:</>
                  ) : (
                    <>Có <strong>{rerunTitles.length}</strong> bước trong phạm vi đầu ra sẽ chạy lại, không dùng cache và có thể tiêu tốn credit:</>
                  )}
                </p>
                <div className="experimental-rerun-list" aria-label={t('Danh sách bước sẽ chạy lại', 'Steps to be re-run')}>
                  {visibleTitles.map((title, idx) => (
                    <span key={`${confirmRerun[idx]}-${idx}`} className="experimental-rerun-chip" title={title}>
                      {title}
                    </span>
                  ))}
                  {hiddenCount > 0 && (
                    <span className="experimental-rerun-chip is-more">
                      {t('+{count} bước khác', hiddenCount === 1 ? '+{count} more step' : '+{count} more steps', { count: hiddenCount })}
                    </span>
                  )}
                </div>
                <p className="experimental-policy">
                  {t(
                    'Giữ nguyên lịch sử, dữ liệu đầu vào và cấu hình. Không bỏ qua giới hạn quota, thanh toán hoặc bảo mật của nhà cung cấp.',
                    'Preserves history, inputs, and configuration. Does not bypass provider quota, billing, or security limits.',
                  )}
                </p>
              </div>
              <div className="experimental-modal-actions">
                <button type="button" className="fg-btn" onClick={() => setConfirmRerun([])}>{t('Hủy', 'Cancel')}</button>
                <button type="button" className="fg-btn fg-btn-primary" disabled={runStatus === 'running'} onClick={() => { setConfirmRerun([]); void runWorkflow(false, true, true, pendingRunModeRef.current); }}><Play size={13} aria-hidden="true" /> {t('Xác nhận chạy lại', 'Confirm restart')}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Pop-up Khung Lớn Toàn Màn Hình: My Library Templates */}
      <React.Suspense fallback={null}>
        {templatesModalOpen && (
          <TemplatesModal
            isOpen={templatesModalOpen}
            onClose={closeTemplatesModal}
            onApplyTemplate={applyTemplate}
            currentNodes={nodes}
            currentEdges={edges}
            activeProjectId={activeProjectId}
            locked={!isGraphEditable || isSemanticMutationLocked(runStatus)}
          />
        )}
      </React.Suspense>

      {/* Pop-up Modal Cài đặt FlowGraph Settings */}
      <React.Suspense fallback={null}>
        {settingsModalOpen && (
          <SettingsModal
            open={settingsModalOpen}
            onClose={closeSettingsModal}
            settings={settings}
            onSave={handleSaveSettings}
          />
        )}
      </React.Suspense>

      {/* Drawer Nhật ký Debug Workflow (Logs) */}
      <React.Suspense fallback={null}>
        {debugLogOpen && (
          <DebugLogDrawer
            key={JSON.stringify([activeProjectId, activeWorkflowId])}
            projectId={activeProjectId}
            workflowId={activeWorkflowId}
            open={debugLogOpen}
            onClose={closeDebugLog}
            nodeTitles={Object.fromEntries(nodes.map((n) => [n.id, n.data.title || n.id]))}
            activeLiveEvents={liveEvents.filter(event => event.projectId === activeProjectId && event.workflowId === activeWorkflowId && !!activeProjectId)}
            liveStatus={runStatus}
          />
        )}
      </React.Suspense>

      <ConfirmDialog spec={confirmSpec} onCancel={clearConfirmSpec} />
    </div>
  );
}

export function App() {
  return <ReactFlowProvider><Studio /></ReactFlowProvider>;
}

// Load the AI gateway key from chrome.storage.local before the first
// loadSettings() call so Studio never renders with an empty cached key.
const rootElement = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (rootElement) {
  void hydrateSecrets().finally(() => {
    createRoot(rootElement).render(<React.StrictMode><App /></React.StrictMode>);
  });
}