import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { formatProjectDisplayName } from '../projectNameFormat';
import { installDiagnostics } from '../../shared/devDiagnostics';
import { hydrateSecrets } from '../../shared/secretStore';
installDiagnostics('studio');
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
  Save,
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

applyStoredTheme();
import { ConfirmDialog, type ConfirmDialogSpec } from './ConfirmDialog';
import { FlowGraphLogo } from '../FlowGraphLogo';

const TemplatesModal = React.lazy(() => import('./TemplatesModal').then((m) => ({ default: m.TemplatesModal })));
const SettingsModal = React.lazy(() => import('./SettingsModalDialog').then((m) => ({ default: m.SettingsModalDialog })));
const DebugLogDrawer = React.lazy(() => import('./DebugLogDrawer').then((m) => ({ default: m.DebugLogDrawer })));
import { CanvasDirectorActivity } from './CanvasDirectorActivity';

const FloatingCopilotDock = React.lazy(() => import('./FloatingCopilotDock').then((m) => ({ default: m.FloatingCopilotDock })));
import {
  sanitizeTemplateNodes,
  saveCustomTemplate,
  type WorkflowTemplate,
} from './customTemplateStorage';
import '../theme.css';
import './professional-workspace.css';
import './studio-motion.css';
import './flowgraph-light.css';
import WorkflowNode, { NodeIcon } from './WorkflowNode';
import { resolveSpawnConnection } from './spawnAndConnect';
import { restoreWorkflow } from './workflowPersistence';
import { useWorkflowPersistence } from './useRunHistory';
import { setMediaBlob } from './mediaStorage';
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
import { checkNodeConnectionSemantics, inputPort, outputPort, portTypesCompatible } from './ports';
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
import { validateWorkflowGraph } from './studioGraphValidation';
import type {
  NodeErrorInfo,
  RunWorkflowExecutionContext,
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
  return tone === 'purple' ? '#9a52f8' : tone === 'blue' ? '#4e9fff' : tone === 'green' ? '#3ad39c' : '#ff9941';
}




function Studio() {
  // FG-1102 — restore a saved workflow on mount (schema 3; earlier schemas reset to the V1 chain).
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(restoreSavedNodes());
  const [edges, setEdges, onEdgesChangeRaw] = useEdgesState<FlowEdge>(restoreSavedEdges());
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

  const [experimentalGate, setExperimentalGate] = useState<{ open: boolean; failureMode: boolean }>({ open: false, failureMode: false });
  const [reactFlow, setReactFlow] = useState<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const updateNodeInternals = useUpdateNodeInternals();
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [runError, setRunError] = useState<NodeErrorInfo | undefined>();
  const [creditsBefore, setCreditsBefore] = useState<number | undefined>();
  const [, setCreditsAfter] = useState<number | undefined>();
  const [confirmRerun, setConfirmRerun] = useState<string[]>([]); // node ids with cached results
  const [confirmSpec, setConfirmSpec] = useState<ConfirmDialogSpec | null>(null);
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);
  const [saveTemplateDraft, setSaveTemplateDraft] = useState<{ title: string; description: string } | null>(null);
  const saveTemplateTitleRef = useRef<HTMLInputElement>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [activeDockTab, setActiveDockTab] = useState<'nodes' | 'media'>('nodes');
  const [debugLogOpen, setDebugLogOpen] = useState<boolean>(false);
  const [liveEvents, setLiveEvents] = useState<any[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => typeof window !== 'undefined' ? window.innerWidth > 768 : true);
  const [settings, setSettings] = useState<FlowGraphSettings>(loadSettings);
  const [, setSyncStatus] = useState<{ state: 'idle' | 'syncing' | 'synced' | 'desynced'; message?: string }>({ state: 'idle' });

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
          prev.flowUiPipeline === latest.flowUiPipeline &&
          prev.theme === latest.theme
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
  const runExecutionModuleRef = useRef<typeof import('./runWorkflowExecution') | null>(null);
  const loadRunExecutionModule = useCallback(async () => {
    if (runExecutionModuleRef.current) return runExecutionModuleRef.current;
    const mod = await import('./runWorkflowExecution');
    runExecutionModuleRef.current = mod;
    return mod;
  }, []);
  const connection = useStudioConnection();
  const isGraphEditable = connection.isCanvasUnlocked;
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
  const [history, setHistory] = useState<Array<{ nodes: FlowNode[]; edges: FlowEdge[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ nodes: FlowNode[]; edges: FlowEdge[] }>>([]);
  const isUndoRedoActionRef = useRef(false);
  const activeProjectId = connection.activeProject?.projectId;
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  // Invalidate during render (before effects) so autosave never sees binding B + hydrated A.
  if (hydratedProjectId !== undefined && hydratedProjectId !== activeProjectId) {
    setHydratedProjectId(undefined);
  }

  const pushHistory = useCallback((prevNodes: FlowNode[], prevEdges: FlowEdge[]) => {
    if (isUndoRedoActionRef.current) return;
    setHistory((prev) => {
      const next = [...prev, { nodes: prevNodes, edges: prevEdges }];
      return next.length > 30 ? next.slice(next.length - 30) : next;
    });
    setRedoStack([]);
  }, []);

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
      setProjectUploadMessage(accepted.visibleInCurrentProject ? 'Đã tải lên' : 'Đã tải lên dự án trước đó');
    } catch (error) {
      setProjectUploadState('error');
      setProjectUploadMessage(friendlyUploadError(error));
    }
  }, [connection.activeProject?.projectId, connection.isCanvasUnlocked, runStatus]);

  const handleProjectDropFiles = useCallback((files: File[]) => {
    const video = files.find((file) => classifyProjectUploadFile(file) === 'video');
    const image = files.find((file) => classifyProjectUploadFile(file) === 'image');
    if (video && !image) {
      setProjectUploadState('error');
      setProjectUploadFileName(video.name);
      setProjectUploadMessage(PROJECT_UPLOAD_VIDEO_DISABLED);
      return;
    }
    if (image) void handleProjectImageFile(image);
  }, [handleProjectImageFile]);

  const handleAddRecentUploadToCanvas = useCallback((item: RecentProjectUpload) => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
    const isLocal = isLocalMediaKey(item.mediaId);
    const kind = isLocal
      ? (item.mediaType === 'VIDEO' ? 'videoInput' : 'imageInput')
      : recentUploadInputKind(item);
    const spec = palette.find((entry) => entry.kind === kind);
    if (!spec) return;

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
        return;
      }
      boundMediaId = bound.mediaId;
      boundMediaType = bound.mediaType;
      boundProjectId = bound.projectId;
    }

    pushHistory(nodes, edges);
    const id = `${Date.now()}`;
    let spawnPos = { x: 320, y: 200 };
    if (reactFlow) {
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
  }, [isGraphEditable, connection.activeProject?.projectId, edges, nodes, pushHistory, reactFlow, runStatus, setNodes]);

  const handleUndo = useCallback(() => {
    if (!isGraphEditable || runStatus === 'running') return;
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const remaining = prev.slice(0, -1);
      setRedoStack((r) => [{ nodes, edges }, ...r]);
      isUndoRedoActionRef.current = true;
      setNodes(cloneFlowNodes(last.nodes));
      setEdges(cloneFlowEdges(last.edges));
      setTimeout(() => { isUndoRedoActionRef.current = false; }, 50);
      return remaining;
    });
  }, [isGraphEditable, runStatus, nodes, edges, setNodes, setEdges]);

  const handleRedo = useCallback(() => {
    if (!isGraphEditable || runStatus === 'running') return;
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[0];
      const remaining = prev.slice(1);
      setHistory((h) => [...h, { nodes, edges }]);
      isUndoRedoActionRef.current = true;
      setNodes(cloneFlowNodes(next.nodes));
      setEdges(cloneFlowEdges(next.edges));
      setTimeout(() => { isUndoRedoActionRef.current = false; }, 50);
      return remaining;
    });
  }, [isGraphEditable, runStatus, nodes, edges, setNodes, setEdges]);

  const handleGlobalKeyDown = (e: KeyboardEvent) => {
    if (isImeComposing(e) || isEditableKeyTarget(e.target as HTMLElement | null)) return;
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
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
          void navigator.clipboard.writeText(JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item: { ...item, previewUrl: undefined } }));
        }
        return;
      }
      const clip = copySelectedGraph(nodes, edges);
      if (clip) {
        nodeClipboardRef.current = clip;
        void navigator.clipboard.writeText(JSON.stringify(clip));
      }
    } else if (isCutShortcut(e)) {
      e.preventDefault();
      if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
      if (activeDockTab === 'media' && librarySelectedId) {
        const item = recentUploads.find((entry) => entry.id === librarySelectedId);
        if (item) {
          mediaClipboardRef.current = item;
          void navigator.clipboard.writeText(JSON.stringify({ type: FLOWGRAPH_MEDIA_CLIP, item: { ...item, previewUrl: undefined } }));
          setRecentUploads((current) => current.filter((entry) => entry.id !== item.id));
          setLibrarySelectedId('');
        }
        return;
      }
      const cut = cutSelectedGraph(nodes, edges);
      if (!cut) return;
      nodeClipboardRef.current = cut.clipboard;
      void navigator.clipboard.writeText(JSON.stringify(cut.clipboard));
      pushHistory(nodes, edges);
      setNodes(cut.nodes);
      setEdges(cut.edges);
    } else if (isPasteShortcut(e)) {
      e.preventDefault();
      if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
      void (async () => {
        const text = await navigator.clipboard.readText().catch(() => '');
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
        const graph = parsed?.type === FLOWGRAPH_NODES_CLIP ? parsed : nodeClipboardRef.current;
        if (graph && 'nodes' in graph) {
          const pasted = pasteGraph(graph as { type: typeof FLOWGRAPH_NODES_CLIP; nodes: FlowNode[]; edges: FlowEdge[] }, `p${Date.now()}`);
          if (!pasted) return;
          pushHistory(nodes, edges);
          setNodes((current) => [...current.map((node) => ({ ...node, selected: false })), ...pasted.nodes]);
          setEdges((current) => [...current, ...pasted.edges]);
          return;
        }
        const clipboardItems = await navigator.clipboard.read().catch(() => []);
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
useEffect(() => () => revokeAllTrackedBlobUrls(), []);

const nodeTypes = useMemo(() => ({ flowNode: WorkflowNode }), []);
const { save, exportJson } = useWorkflowPersistence(
  nodes,
  edges,
  activeWorkflowId,
  workflowName,
  connection.activeProject ? { projectId: connection.activeProject.projectId, projectName: connection.activeProject.projectName } : undefined,
  hydratedProjectId,
  settings.autoSave,
);

const selectedNode = nodes.find((node) => node.id === selectedNodeId);

useEffect(() => {
  const activeProject = connection.activeProject;
  const nextId = activeProject?.projectId;
  const previousId = runProjectRef.current;
  if (previousId && nextId && previousId !== nextId) {
    runEpochRef.current += 1;
    cancelRef.current = true;
    void runtimeRef.current?.cancel();
  }
  runGenerationRef.current = generationAfterProjectChange(previousId, nextId, runGenerationRef.current);
  runProjectRef.current = nextId;
  if (!activeProject?.projectId) {
    setHydratedProjectId(undefined);
    return;
  }
  const restored = restoreWorkflow(activeProject.projectId, 'main');
  const restoredNodes = applyStoredEntitlement(restored.nodes);
  setNodes(restoredNodes);
  setEdges(restored.edges);
  setActiveWorkflowId('main');
  setWorkflowName(restored.name ?? `${activeProject.projectName} · FlowGraph`);
  setSelectedNodeId(restoredNodes.find((node) => isSyncGenerationNode(node.data.kind))?.id ?? restoredNodes[0]?.id ?? '');
  setRunStatus('ready');
  setRunError(undefined);
  setHydratedProjectId(activeProject.projectId);
}, [connection.activeProject?.projectId, connection.activeProject?.projectName, setEdges, setNodes]);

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
          setSyncStatus({ state: 'syncing', message: `Applying ${event.field ?? 'state'} to Google Flow.` });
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
                  setSyncStatus({
                    state: 'desynced',
                    message: error instanceof Error ? error.message : 'Google Flow did not apply the setting.',
                  });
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
                    const limitations = [...syncNoCounterpartFieldsRef.current];
                    setSyncStatus({
                      state: 'synced',
                      message: limitations.length
                        ? `No Google Flow UI counterpart: ${limitations.join(', ')}.`
                        : undefined,
                    });
                  } else if (syncPendingWritesRef.current === 0) {
                    setSyncStatus({
                      state: 'desynced',
                      message: `Google Flow could not apply: ${[...syncFailedFieldsRef.current].join(', ')}.`,
                    });
                  } else {
                    setSyncStatus({
                      state: 'syncing',
                      message: `${syncPendingWritesRef.current} sync write(s) pending.`,
                    });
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
          setNodes((current) => applySemanticReverseSync(current, edgesRef.current, event, {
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
          }));
        }
      },
    })
    : null;
  syncControllerRef.current = controller;
  if (!projectId) setSyncStatus({ state: 'idle' });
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
      setSyncStatus({ state: 'idle' });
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
            setSyncStatus({
              state: 'desynced',
              message: `Google Flow is ${String(event.value)}; active ${active?.nodeKind ?? 'node'} requires ${active?.mode ?? 'its mapped mode'}.`,
            });
          } else if (syncFailedFieldsRef.current.size === 0) {
            syncUiVerifiedRef.current = true;
            setSyncStatus({ state: 'synced' });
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
  setCreditsAfter,
  setLiveEvents,
  setConfirmRerun,
  setExperimentalGate,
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
  setNodes([]);
  setEdges([]);
  setRunStatus('ready');
  setValidationIssues([]);
  setRunError(undefined);
  setSelectedNodeId('');
  window.setTimeout(() => reactFlow?.fitView({ padding: .18, duration: 350 }), 0);
}, [nodes, edges, pushHistory, reactFlow, setEdges, setNodes]);

const resetWorkflow = useCallback(() => {
  if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
  if (nodes.length || edges.length) {
    setConfirmSpec({
      title: 'Làm trống canvas hiện tại?',
      description: 'Toàn bộ node và dây nối đang có trên vùng làm việc sẽ bị xóa khỏi canvas.',
      metaChips: [`${nodes.length} node`, `${edges.length} dây nối`],
      hint: 'Thay đổi chưa lưu có thể mất nếu đóng Studio. Bạn có thể hoàn tác ngay bằng Ctrl+Z.',
      confirmLabel: 'Làm trống canvas',
      cancelLabel: 'Hủy',
      tone: 'danger',
      onConfirm: () => performResetWorkflow(),
    });
    return;
  }
  performResetWorkflow();
}, [isGraphEditable, nodes.length, edges.length, performResetWorkflow, runStatus]);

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
  const { executeRunWorkflow } = await loadRunExecutionModule();
  await executeRunWorkflow(runExecutionCtx(), failureMode, allowExperimental, restartConfirmed, mode, forceTransport);
}, [loadRunExecutionModule, runExecutionCtx]);

const stopWorkflow = useCallback(() => {
  if (runExecutionModuleRef.current) {
    runExecutionModuleRef.current.stopWorkflowRun(runExecutionCtx());
    return;
  }
  cancelRef.current = true;
  if (runtimeRef.current || runStartingRef.current) {
    void loadRunExecutionModule().then((mod) => {
      mod.stopWorkflowRun(runExecutionCtx());
    });
  } else {
    setRunStatus('ready');
  }
}, [loadRunExecutionModule, runExecutionCtx]);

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
const runtimeGateOpen = confirmRerun.length > 0 || experimentalGate.open;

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
      if (experimentalGate.open) setExperimentalGate({ open: false, failureMode: false });
      else if (confirmRerun.length > 0) setConfirmRerun([]);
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
}, [confirmRerun.length, experimentalGate.open, runtimeGateOpen]);

const retryFailedNode = useCallback(async (nodeId: string) => {
  const { retryFailedNodeRun } = await loadRunExecutionModule();
  await retryFailedNodeRun(runExecutionCtx(), nodeId);
}, [loadRunExecutionModule, runExecutionCtx]);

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
}, [edges, invalidateFromTargets, onEdgesChangeRaw, runStatus]);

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
  if (next.length) onNodesChange(next);
}, [onNodesChange, runStatus]);

const wouldCreateEdgeCycle = (sourceId: string, targetId: string, activeEdges: FlowEdge[]): boolean => {
  if (sourceId === targetId) return true;
  const visited = new Set<string>([targetId]);
  const queue = [targetId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === sourceId) return true;
    for (const edge of activeEdges) {
      if (edge.source === current && !visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return false;
};

const canConnectEdgePorts = (
  connection: Connection | FlowEdge,
  allNodes: FlowNode[],
  allEdges: FlowEdge[],
  ignoreEdgeId?: string,
): boolean => {
  const sourceNode = allNodes.find((node) => node.id === connection.source);
  const targetNode = allNodes.find((node) => node.id === connection.target);
  if (!sourceNode || !targetNode || sourceNode.id === targetNode.id) return false;

  const source = outputPort(sourceNode.data.kind, connection.sourceHandle);
  const target = inputPort(targetNode.data.kind, connection.targetHandle);
  if (!source || !target || !portTypesCompatible(source.type, target.type)) return false;
  if (!checkNodeConnectionSemantics(sourceNode.data, targetNode.data).compatible) return false;

  if (sourceNode.data.kind === 't2i') {
    const count = Number(String(sourceNode.data.config.batchCount ?? '1').trim().replace(/^x/i, ''));
    const expectedOut = Number.isInteger(count) && count > 1 && count <= 4 ? 'images' : 'image';
    if ((source.id === 'image' || source.id === 'images') && source.id !== expectedOut) return false;
  }
  if (sourceNode.data.kind === 'storyboardSplit' && sourceNode.data.config.gridFormat === '2x2'
    && /^shot[5-9]$/.test(source.id)) {
    return false;
  }

  const activeEdges = ignoreEdgeId ? allEdges.filter((edge) => edge.id !== ignoreEdgeId) : allEdges;
  if (targetNode.data.kind === 'i2v') {
    if (target.id === 'image' && activeEdges.some((edge) => edge.target === targetNode.id && edge.targetHandle === 'references')) {
      return false;
    }
    if (target.id === 'references' && activeEdges.some((edge) => edge.target === targetNode.id && edge.targetHandle === 'image')) {
      return false;
    }
  }
  if (!target.multiple) {
    if (activeEdges.some((edge) => edge.target === targetNode.id && edge.targetHandle === target.id)) {
      return false;
    }
  } else if ((targetNode.data.kind === 'reference' || targetNode.data.kind === 'i2v') && target.id === 'references') {
    const refCount = activeEdges.filter((edge) => edge.target === targetNode.id && edge.targetHandle === 'references').length;
    if (refCount >= 3) return false;
  }

  return !wouldCreateEdgeCycle(sourceNode.id, targetNode.id, activeEdges);
};

const isValidConnection = useCallback((connection: Connection | FlowEdge) => (
  canConnectEdgePorts(connection, nodes, edges)
), [edges, nodes]);

const onConnect = useCallback((candidate: Connection) => {
  if (!isGraphEditable) return;
  if (isSemanticMutationLocked(runStatus)) return;
  if (!isValidConnection(candidate)) return;
  pushHistory(nodes, edges);
  const source = nodes.find((node) => node.id === candidate.source);
  if (candidate.target) invalidateFromTargets([candidate.target], edges);
  setEdges((current) => addEdge({ ...candidate, type: 'default', style: { stroke: colorForTone(source?.data.tone ?? 'purple') } }, current));
}, [isGraphEditable, isValidConnection, nodes, edges, pushHistory, setEdges, invalidateFromTargets, runStatus]);

const onReconnect = useCallback((oldEdge: FlowEdge, newConnection: Connection) => {
  if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
  if (!canConnectEdgePorts(newConnection, nodes, edges, oldEdge.id)) return;
  pushHistory(nodes, edges);
  const targetsToInvalidate = [oldEdge.target, newConnection.target].filter((v): v is string => Boolean(v));
  if (targetsToInvalidate.length) invalidateFromTargets(targetsToInvalidate, edges);
  const source = nodes.find((node) => node.id === newConnection.source);
  setEdges((current) => reconnectEdge(
    { ...oldEdge, style: { stroke: colorForTone(source?.data.tone ?? 'purple') } },
    newConnection,
    current,
  ));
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
      : { ok: false as const, code: 'INVALID_INPUT', message: 'Không tìm thấy node đích hợp lệ để liên kết media.' };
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
      setRunFeedback(connection.runBlockReason?.message || 'Hãy mở một dự án Google Flow ở tab Flow để thêm và nối node.');
      return;
    }
    if (isSemanticMutationLocked(runStatus)) {
      setRunFeedback('Workflow đang chạy, chưa thể thêm node mới.');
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
    const newNode: FlowNode = {
      id: newId,
      type: 'flowNode',
      position: { x: spawnX, y: spawnY },
      data: {
        ...hydrateNodeData(spec),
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
      handleAddRecentUploadToCanvas({
        ...draggedMedia,
        previewUrl: draggedMedia.previewUrl,
      });
      setNodes((current) => current.map((node, index) => index === current.length - 1 ? { ...node, position } : node));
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
              subtitle: canAutoUploadToFlow ? 'Đang tải lên Google Flow…' : 'Ảnh cục bộ',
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
                  if (ref.mediaId) {
                    setNodes((current) =>
                      current.map((n) =>
                        n.id === fileId
                          ? {
                            ...n,
                            data: {
                              ...n.data,
                              subtitle: 'Đã đồng bộ Flow',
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
                        previewUrl: initialBlob,
                      },
                      ...cur,
                    ]);
                  }
                }
              } catch (err) {
                console.warn('[FlowGraph] Auto-sync dropped image to Flow failed:', err);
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
  }, [isGraphEditable, connection.isCanvasUnlocked, connection.activeProject, reactFlow, nodes, edges, pushHistory, setNodes, runStatus, handleAddRecentUploadToCanvas]);

  const updateConfig = (key: string, value: string, targetNodeId?: string) => {
    if (!isGraphEditable) return;
    if (isSemanticMutationLocked(runStatus)) return;
    const effectiveId = targetNodeId ?? selectedNodeId;

    // Some provider/model choices constrain other controls. Keep that correction
    // atomic, but tell the user what changed so a valid auto-adjustment never
    // looks like a random configuration bug.
    const editedNodeBefore = nodes.find((node) => node.id === effectiveId);
    if (editedNodeBefore && ['model', 'duration', 'resolution', 'aspectRatio'].includes(key)) {
      const requestedConfig = { ...editedNodeBefore.data.config, [key]: value };
      const derivedConfig = deriveRegistryConfig(editedNodeBefore.data.kind, requestedConfig);
      const labels: Record<string, string> = {
        model: 'Model',
        duration: 'Thời lượng',
        resolution: 'Độ phân giải',
        aspectRatio: 'Tỷ lệ',
      };
      const displayConfigValue = (field: string, rawValue: string) => {
        if (field === 'duration') return rawValue.replace(/\s*seconds?$/i, 's');
        if (field === 'aspectRatio') return rawValue.match(/\d+:\d+/)?.[0] ?? rawValue;
        return rawValue;
      };
      const adjustments = Object.keys(labels)
        .filter((field) => field !== key && derivedConfig[field] !== requestedConfig[field])
        .map((field) => `${labels[field]} → ${displayConfigValue(field, derivedConfig[field])}`);
      if (adjustments.length > 0) {
        setRunFeedback(`Đã tự điều chỉnh ${adjustments.join(', ')} để phù hợp với cấu hình đã chọn.`);
      }
    }

    // A config change invalidates the edited node and every downstream result.
    // Without this, successful nodes remain in initialCompleted on the next run,
    // so an edited Prompt can be skipped together with its T2I/video descendants.
    const invalidatedNodeIds = new Set<string>([effectiveId]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const edge of edges) {
        if (invalidatedNodeIds.has(edge.source) && !invalidatedNodeIds.has(edge.target)) {
          invalidatedNodeIds.add(edge.target);
          expanded = true;
        }
      }
    }

  const findIncompatibleOutgoingEdgeIds = (
    nodeKind: string,
    nodeId: string,
    nextConfig: Record<string, string>,
  ): Set<string> => {
    const removed = new Set<string>();
    for (const edge of edges) {
      if (edge.source !== nodeId) continue;
      if (nodeKind === 't2i') {
        const count = Number(String(nextConfig.batchCount ?? '1').trim().replace(/^x/i, ''));
        const validHandle = Number.isInteger(count) && count > 1 && count <= 4 ? 'images' : 'image';
        if ((edge.sourceHandle === 'image' || edge.sourceHandle === 'images') && edge.sourceHandle !== validHandle) {
          removed.add(edge.id);
        }
      } else if (nodeKind === 'storyboardSplit' && nextConfig.gridFormat === '2x2'
        && /^shot[5-9]$/.test(edge.sourceHandle ?? '')) {
        removed.add(edge.id);
      }
    }
    return removed;
  };

    let incompatibleEdgeIds = new Set<string>();
    if (editedNodeBefore) {
      let nextConfig = { ...editedNodeBefore.data.config, [key]: value };
      if (editedNodeBefore.data.kind === 'imageUpscale' && key === 'targetResolution') {
        nextConfig.model = value === '4K' ? '4k' : '2K';
      }
      if (editedNodeBefore.data.kind === 'videoUpscale' && key === 'targetResolution') {
        nextConfig.model = value === '4K' ? 'Veo 3.1 - Upsampler 4K' : 'Veo 3.1 - Upsampler 1080P';
      }
      nextConfig = deriveRegistryConfig(editedNodeBefore.data.kind, nextConfig);
      incompatibleEdgeIds = findIncompatibleOutgoingEdgeIds(editedNodeBefore.data.kind, effectiveId, nextConfig);
    }

    setNodes((current) => current.map((node) => {
      const isEditedNode = node.id === effectiveId;
      const shouldInvalidate = invalidatedNodeIds.has(node.id);
      if (!isEditedNode && !shouldInvalidate) return node;

      let config = node.data.config;
      if (isEditedNode) {
        config = { ...node.data.config, [key]: value };

        if (node.data.kind === 'imageUpscale' && key === 'targetResolution') {
          config.model = value === '4K' ? '4k' : '2K';
        }
        if (node.data.kind === 'videoUpscale' && key === 'targetResolution') {
          config.model = value === '4K' ? 'Veo 3.1 - Upsampler 4K' : 'Veo 3.1 - Upsampler 1080P';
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
    const field = configKeyToField[key];
    const targetNode = nodes.find((n) => n.id === effectiveId) ?? selectedNode;
    const syncTarget = resolveSelectedSyncTarget(targetNode, nodes, edges);
    if (!field || !syncTarget || runGenerationRef.current) return;

    // A model selection is mode-scoped. Always enqueue the target node's mode
    // immediately before the model write, even when the controller already
    // thinks this node is active. The provider may have been switched by another
    // node/user action or a previous mode write may have failed; relying only on
    // nodeId leaves the controller stuck in a false "already VIDEO/IMAGE" state
    // and subsequent model writes loop as INVALID_MODEL on the wrong composer.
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
  };

  const updateConfigBatch = (updates: Record<string, string>, targetNodeId?: string) => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return;
    const entries = Object.entries(updates);
    if (entries.length === 0) return;
    const effectiveId = targetNodeId ?? selectedNodeId;
    const invalidatedNodeIds = new Set<string>([effectiveId]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const edge of edges) {
        if (invalidatedNodeIds.has(edge.source) && !invalidatedNodeIds.has(edge.target)) {
          invalidatedNodeIds.add(edge.target);
          expanded = true;
        }
      }
    }

    const batchEditedBefore = nodes.find((n) => n.id === effectiveId);
    const batchIncompatibleEdgeIds = new Set<string>();
    if (batchEditedBefore) {
      let nextConfig = { ...batchEditedBefore.data.config, ...updates };
      if (batchEditedBefore.data.kind === 'imageUpscale' && updates.targetResolution) {
        nextConfig.model = updates.targetResolution === '4K' ? '4k' : '2K';
      }
      if (batchEditedBefore.data.kind === 'videoUpscale' && updates.targetResolution) {
        nextConfig.model = updates.targetResolution === '4K' ? 'Veo 3.1 - Upsampler 4K' : 'Veo 3.1 - Upsampler 1080P';
      }
      nextConfig = deriveRegistryConfig(batchEditedBefore.data.kind, nextConfig);
      for (const edge of edges) {
        if (edge.source !== effectiveId) continue;
        if (batchEditedBefore.data.kind === 't2i') {
          const count = Number(String(nextConfig.batchCount ?? '1').trim().replace(/^x/i, ''));
          const validHandle = Number.isInteger(count) && count > 1 && count <= 4 ? 'images' : 'image';
          if ((edge.sourceHandle === 'image' || edge.sourceHandle === 'images') && edge.sourceHandle !== validHandle) {
            batchIncompatibleEdgeIds.add(edge.id);
          }
        } else if (batchEditedBefore.data.kind === 'storyboardSplit' && nextConfig.gridFormat === '2x2'
          && /^shot[5-9]$/.test(edge.sourceHandle ?? '')) {
          batchIncompatibleEdgeIds.add(edge.id);
        }
      }
    }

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
    if (batchIncompatibleEdgeIds.size > 0) {
      setEdges((current) => current.filter((edge) => !batchIncompatibleEdgeIds.has(edge.id)));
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
    const targetNode = nodes.find((n) => n.id === effectiveId) ?? selectedNode;
    const syncTarget = resolveSelectedSyncTarget(targetNode, nodes, edges);
    if (!syncTarget || runGenerationRef.current) return;

    for (const [key, value] of entries) {
      const field = configKeyToField[key];
      if (!field) continue;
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
      if (syncValue === undefined || (typeof syncValue === 'number' && !Number.isFinite(syncValue))) continue;
      void syncControllerRef.current?.handleStudioChange({ nodeId: syncTarget.id, field, value: syncValue });
    }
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

  const prevRunStatusRef = useRef<RunStatus>(runStatus);
  useEffect(() => {
    const prev = prevRunStatusRef.current;
    prevRunStatusRef.current = runStatus;
    if (prev === 'running' && (runStatus === 'ready' || runStatus === 'success')) {
      syncBoundProjectFolderInBackground();
    }
  }, [runStatus, syncBoundProjectFolderInBackground]);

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
      `Đã mở dự án từ ${result.folderName}: giữ nguyên ${result.frozenVideoCount} cảnh video (0 credit), ${result.stagedImageCount} ảnh sẵn sàng upload.`,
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
  ]);

  const saveCurrent = () => {
    save();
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

  const performApplyTemplate = useCallback((template: WorkflowTemplate) => {
    pushHistory(nodes, edges);
    const serviceTier = storedEntitlementServiceTier() ?? 'SERVICE_TIER_INTERMEDIATE';
    const freshNodes = sanitizeTemplateNodes(cloneFlowNodes(template.nodes)).map((node) => ({
      ...node,
      data: {
        ...node.data,
        config: deriveRegistryConfig(node.data.kind, {
          ...(node.data.config || {}),
          serviceTier: node.data.config?.serviceTier || serviceTier,
        }),
        status: 'idle' as const,
        result: undefined,
        runReceipt: undefined,
        cacheHit: false,
        errorMessage: undefined,
        errorCode: undefined,
        errorRetryable: undefined,
        diagnosticId: undefined,
      },
    }));
    setNodes(freshNodes);
    setEdges(cloneFlowEdges(template.edges));
    setWorkflowName(template.title);
    // React Flow v12 keeps newly replaced nodes hidden until their DOM bounds
    // are measured. A 50ms fitView race left template nodes at
    // visibility:hidden and the edge layer empty. Re-measure all fresh nodes
    // after React commits them, then fit only on the following frame.
    window.requestAnimationFrame(() => {
      updateNodeInternals(freshNodes.map((node) => node.id));
      window.requestAnimationFrame(() => fitWorkflowView(300));
    });
  }, [nodes, edges, pushHistory, fitWorkflowView, setEdges, setNodes, updateNodeInternals]);

  const applyTemplate = useCallback((template: WorkflowTemplate): boolean => {
    if (!isGraphEditable || isSemanticMutationLocked(runStatus)) return false;
    // All callers (modal, AI Director and external events) share this guard.
    // We conservatively treat any nonempty canvas as potentially unsaved;
    // persistent dirty-state cannot be inferred from nodes alone.
    if (nodes.length || edges.length) {
      setConfirmSpec({
        title: `Thay thế canvas bằng mẫu “${template.title}”?`,
        description: 'Toàn bộ bố cục trên Studio sẽ được thay thế bằng mẫu đã chọn.',
        metaChips: [`${nodes.length} node hiện có`, `${edges.length} dây nối`],
        hint: 'Thay đổi chưa lưu có thể mất nếu đóng Studio. Bạn có thể hoàn tác ngay bằng Ctrl+Z.',
        confirmLabel: 'Thay thế canvas',
        cancelLabel: 'Hủy',
        tone: 'warning',
        onConfirm: () => {
          performApplyTemplate(template);
          setTemplatesModalOpen(false);
        },
      });
      return false;
    }
    performApplyTemplate(template);
    return true;
  }, [isGraphEditable, nodes.length, edges.length, performApplyTemplate, runStatus]);

  // Hook listener — single stable ref-backed registration so 19+ window listeners
  // never detach & re-attach on every graph/render tick.
  const handleApplyWorkflowEvent = (event: Event) => {
    const detail = (event as CustomEvent<{
      template?: WorkflowTemplate;
      workflow?: WorkflowTemplate;
      nodes?: FlowNode[];
      edges?: FlowEdge[];
    }>).detail;
    const tpl = detail?.template || detail?.workflow || (detail?.nodes && detail?.edges ? detail as unknown as WorkflowTemplate : null);
    if (tpl && tpl.nodes && tpl.edges) {
      applyTemplate(tpl);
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

  const saveCurrentAsTemplate = useCallback(() => {
    setTemplatesModalOpen(false);
    setSaveTemplateDraft({
      title: workflowName || 'Quy trình tùy chỉnh',
      description: 'Mẫu quy trình do người dùng tạo',
    });
  }, [workflowName]);

  const closeSaveTemplateDialog = useCallback(() => {
    setSaveTemplateDraft(null);
    setTemplatesModalOpen(true);
  }, []);

  useEffect(() => {
    if (!saveTemplateDraft) return;
    const focusTimer = window.setTimeout(() => saveTemplateTitleRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.defaultPrevented) return;
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeSaveTemplateDialog();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [saveTemplateDraft, closeSaveTemplateDialog]);

  const confirmSaveTemplate = useCallback(() => {
    if (!saveTemplateDraft?.title.trim()) return;
    saveCustomTemplate({
      title: saveTemplateDraft.title.trim(),
      description: saveTemplateDraft.description.trim(),
      category: 'custom',
      tags: ['Custom', 'User'],
      nodes,
      edges,
    });
    setSaveTemplateDraft(null);
    setTemplatesModalOpen(true);
    setRunFeedback('Đã lưu workflow vào mục Mẫu của tôi.');
  }, [saveTemplateDraft, nodes, edges]);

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
            const themeToggleLabel = `Chuyển sang FlowGraph ${isLightTheme(settings.theme) ? 'Dark' : 'Light'}`;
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
        return (
          <div role="alert" className="validation-alert-banner nodrag nopan">
            <span>⚠️ {bannerText}</span>
            {showFlowUi && (
              <button
                className="validation-alert-flowui"
                onClick={() => {
                  setValidationIssues([]);
                  setRunError(undefined);
                  window.dispatchEvent(new CustomEvent('flowgraph:run-workflow', {
                    detail: { mode: 'continue', transport: 'FLOW_UI', confirmed: true },
                  }));
                }}
              >
                Chạy qua Flow UI
              </button>
            )}
            <button
              className="validation-alert-close"
              onClick={() => {
                setValidationIssues([]);
                setRunError(undefined);
              }}
              title="Đóng thông báo"
              aria-label="Đóng thông báo"
            >
              ✕
            </button>
          </div>
        );
      })()}

      <main className={`studio-main ${sidebarOpen ? 'has-sidebar' : 'collapsed-sidebar'}`}>
        {/* Navigation Dock Rail ngoài cùng bên trái */}
        <nav className="studio-nav-dock" aria-label="Điều hướng Studio">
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
              title="Thư viện Node"
              aria-label="Thư viện Node"
            >
              <Layers size={18} aria-hidden="true" />
              <span>Node</span>
            </button>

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

            <button
              type="button"
              className={`dock-tab-btn open-templates-btn ${templatesModalOpen ? 'active' : ''}`}
              aria-pressed={templatesModalOpen}
              onClick={() => setTemplatesModalOpen(true)}
              title="Mẫu quy trình"
              aria-label="Mẫu quy trình"
            >
              <LayoutTemplate size={18} aria-hidden="true" />
              <span>Mẫu</span>
            </button>

            <button
              type="button"
              className={`dock-tab-btn ${debugLogOpen ? 'active' : ''}`}
              aria-pressed={debugLogOpen}
              onClick={() => setDebugLogOpen(!debugLogOpen)}
              title="Nhật ký workflow"
              aria-label="Nhật ký workflow"
            >
              <Terminal size={18} aria-hidden="true" />
              <span>Nhật ký</span>
            </button>
          </div>

          <div className="dock-bottom-items">
            <button
              type="button"
              className="dock-tab-btn"
              aria-pressed={settingsModalOpen}
              onClick={() => setSettingsModalOpen(true)}
              title="Cài đặt hệ thống"
              aria-label="Cài đặt hệ thống"
            >
              <SettingsIcon size={18} aria-hidden="true" />
              <span>Cài đặt</span>
            </button>
          </div>
        </nav>

        <section className="studio-center">
          <ProjectGateOverlay connection={connection}>
            <div className="canvas-wrap copilot-workspace" data-copilot-dock="right">
              <div className="copilot-canvas-stage" onDrop={onDrop} onDragOver={onDragOver}>
                <CanvasDirectorActivity nodes={nodes} runStatus={runStatus} />
                <div className="copilot-canvas-actions" aria-label="Công cụ canvas">
                  <button type="button" className="fg-btn" onClick={handleUndo} disabled={!isGraphEditable || history.length === 0 || runStatus === 'running'} title="Hoàn tác" aria-label="Hoàn tác"><Undo2 size={15} aria-hidden="true" /></button>
                  <button type="button" className="fg-btn" onClick={handleRedo} disabled={!isGraphEditable || redoStack.length === 0 || runStatus === 'running'} title="Làm lại" aria-label="Làm lại"><Redo2 size={15} aria-hidden="true" /></button>
                  <button type="button" className="fg-btn" onClick={handleAutoLayout} disabled={!isGraphEditable || isSemanticMutationLocked(runStatus)} title="Sắp xếp" aria-label="Sắp xếp node"><LayoutGrid size={15} aria-hidden="true" /></button>
                  <button type="button" className="fg-btn" onClick={() => fitWorkflowView(300)} title="Vừa khung" aria-label="Vừa khung canvas"><Maximize2 size={15} aria-hidden="true" /></button>
                  <details>
                    <summary aria-label="Thêm công cụ">⋯</summary>
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger"
                      disabled={!isGraphEditable || isSemanticMutationLocked(runStatus) || (nodes.length === 0 && edges.length === 0)}
                      onClick={() => resetWorkflow()}
                    >
                      Làm trống canvas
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
                  nodesConnectable={isGraphEditable && !isSemanticMutationLocked(runStatus)}
                  edgesReconnectable={isGraphEditable && !isSemanticMutationLocked(runStatus)}
                  elementsSelectable
                  isValidConnection={isValidConnection}
                  onInit={setReactFlow}
                  onNodeClick={(_, node) => { if (isGraphEditable) setSelectedNodeId(node.id); }}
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
                    aria-label="Ngắt kết nối dây đã chọn"
                    title="Ngắt dây nối này (Ctrl+Z để hoàn tác)"
                    className="fg-btn fg-btn-danger nodrag nopan"
                    style={{ position: 'fixed', left: edgeDisconnectMenu.x, top: edgeDisconnectMenu.y, zIndex: 1100, padding: '6px 10px', fontSize: 12 }}
                    onClick={() => disconnectEdge(edgeDisconnectMenu.id)}
                  >
                    Ngắt kết nối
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
                    <h4 style={{ margin: '0 0 6px 0', fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Dự án mới · Canvas trống</h4>
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)', maxWidth: 320, lineHeight: 1.5 }}>
                      Kéo thả node từ thanh công cụ bên trái hoặc chọn <strong>Mẫu</strong> ở góc trên để bắt đầu quy trình sáng tạo.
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
                  onApplyTemplate={applyTemplate}
                  onFitView={handleFitView350}
                  isCanvasLocked={!isGraphEditable}
                  onRunWorkflow={handleRunFromCopilot}
                  onCancelRun={stopWorkflow}
                  runStatus={runStatus}
                  runFeedback={runFeedback}
                  runError={runError}
                  onUndo={handleUndo}
                  canUndo={isGraphEditable && history.length > 0 && runStatus !== 'running'}
                  onRedo={handleRedo}
                  canRedo={isGraphEditable && redoStack.length > 0 && runStatus !== 'running'}
                  onAutoLayout={handleAutoLayout}
                  onReset={resetWorkflow}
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
                <span className="capability-badge credit-warning">CẢNH BÁO CREDIT</span>
                <h3 id="confirm-rerun-title">Chạy lại từ đầu?</h3>
                <p>
                  Có <strong>{rerunTitles.length}</strong> bước trong phạm vi đầu ra sẽ chạy lại, không dùng cache và có thể tiêu tốn credit:
                </p>
                <div className="experimental-rerun-list" aria-label="Danh sách bước sẽ chạy lại">
                  {visibleTitles.map((title, idx) => (
                    <span key={`${confirmRerun[idx]}-${idx}`} className="experimental-rerun-chip" title={title}>
                      {title}
                    </span>
                  ))}
                  {hiddenCount > 0 && (
                    <span className="experimental-rerun-chip is-more">+{hiddenCount} bước khác</span>
                  )}
                </div>
                <p className="experimental-policy">Giữ nguyên lịch sử, dữ liệu đầu vào và cấu hình. Không bỏ qua giới hạn quota, thanh toán hoặc bảo mật của nhà cung cấp.</p>
              </div>
              <div className="experimental-modal-actions">
                <button type="button" className="fg-btn" onClick={() => setConfirmRerun([])}>Hủy</button>
                <button type="button" className="fg-btn fg-btn-primary" disabled={runStatus === 'running'} onClick={() => { setConfirmRerun([]); void runWorkflow(false, true, true, pendingRunModeRef.current); }}><Play size={13} aria-hidden="true" /> Xác nhận chạy lại</button>
              </div>
            </div>
          </div>
        );
      })()}

      {experimentalGate.open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="experimental-gate-title">
          <div ref={runtimeGateModalRef} className="experimental-modal" tabIndex={-1}>
            <div className="experimental-modal-icon" aria-hidden="true">!</div>
            <div className="experimental-modal-copy">
              <span className="capability-badge experimental">Thử nghiệm</span>
              <h3 id="experimental-gate-title">Tính năng Google Flow đang thử nghiệm</h3>
              <p>Quy trình này có những tính năng chưa ổn định trên runtime. Cấu trúc yêu cầu có thể đã biết, nhưng không đảm bảo chạy trọn vẹn trên phiên Google Flow hiện tại.</p>
              <div className="experimental-node-list">
                {nodes.filter((node) => node.data.experimental).map((node) => (
                  <div key={node.id}><NodeIcon kind={node.data.kind} size={13} /><span>{node.data.title}</span><strong>{node.data.capabilityLabel}</strong></div>
                ))}
              </div>
              <p className="experimental-policy">FlowGraph sẽ không vượt qua reCAPTCHA, xác thực, hạn mức, thanh toán hay các cơ chế bảo mật của nhà cung cấp.</p>
            </div>
            <div className="experimental-modal-actions">
              <button type="button" className="fg-btn" onClick={() => setExperimentalGate({ open: false, failureMode: false })}>Hủy</button>
              <button type="button" className="fg-btn fg-btn-primary" onClick={() => {
                const failureMode = experimentalGate.failureMode;
                setExperimentalGate({ open: false, failureMode: false });
                void runWorkflow(failureMode, true, false, pendingRunModeRef.current);
              }}><Play size={13} aria-hidden="true" /> Vẫn chạy</button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Khung Lớn Toàn Màn Hình: My Library Templates */}
      <React.Suspense fallback={null}>
        {templatesModalOpen && (
          <TemplatesModal
            isOpen={templatesModalOpen}
            onClose={closeTemplatesModal}
            onApplyTemplate={applyTemplate}
            onSaveAsTemplate={saveCurrentAsTemplate}
            currentNodes={nodes}
            currentEdges={edges}
            locked={!isGraphEditable || isSemanticMutationLocked(runStatus)}
          />
        )}
      </React.Suspense>

      {saveTemplateDraft && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={closeSaveTemplateDialog}
        >
          <div className="save-template-modal" role="dialog" aria-modal="true" aria-labelledby="save-template-title" onClick={(event) => event.stopPropagation()}>
            <div>
              <h3 id="save-template-title">Lưu workflow thành mẫu</h3>
              <p>Lưu đồ thị hiện tại vào mục Mẫu của tôi. Thao tác này không chạy workflow và không dùng credit.</p>
            </div>
            <label>
              <span>Tên mẫu</span>
              <input
                ref={saveTemplateTitleRef}
                value={saveTemplateDraft.title}
                onChange={(event) => setSaveTemplateDraft((current) => current ? { ...current, title: event.target.value } : current)}
              />
            </label>
            <label>
              <span>Mô tả</span>
              <textarea
                rows={3}
                value={saveTemplateDraft.description}
                onChange={(event) => setSaveTemplateDraft((current) => current ? { ...current, description: event.target.value } : current)}
              />
            </label>
            <div className="save-template-actions">
              <button type="button" className="fg-btn" onClick={closeSaveTemplateDialog}>Hủy</button>
              <button type="button" className="fg-btn fg-btn-primary" disabled={!saveTemplateDraft.title.trim()} onClick={confirmSaveTemplate}>
                <Save size={13} /> Lưu mẫu
              </button>
            </div>
          </div>
        </div>
      )}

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

function App() {
  return <ReactFlowProvider><Studio /></ReactFlowProvider>;
}

// Load the AI gateway key from chrome.storage.local before the first
// loadSettings() call so Studio never renders with an empty cached key.
void hydrateSecrets().finally(() => {
  createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
});