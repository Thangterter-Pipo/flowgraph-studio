import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import './copilotCompact.css';
import './museComposerSkin.css';
import './directorChatSurface.css';
import { DirectorExecutionTrace, publicToolFields } from './DirectorExecutionTrace';
import type { AgentStreamTool } from '../../agent/streamTypes';
import { useDirectorStream } from './useDirectorStream';
import { useDirectorFollowScroll } from './useDirectorFollowScroll';
import type { FlowEdge, FlowNode, RunStatus } from './model';
import type { WorkflowTemplate } from './workflowTemplates';
import type { WorkflowRunMode } from './workflowRunMode';
import { FlowGraphAgent } from '../../agent/FlowGraphAgent';
import { isExplicitNoRenderPrompt } from '../../agent/router/IntentRouter';
import {
  applySlashSkillSelection,
  filterSlashSkillOptions,
  findActiveSlashQuery,
  listSlashSkillOptions,
  type SlashSkillOption,
} from '../../agent/skills/slashSkills';
import {
  applyTemplateMentionSelection,
  expandTemplateMentionsForDirector,
  filterTemplateMentionOptions,
  findActiveTemplateQuery,
  listTemplateMentionOptions,
  type TemplateMentionOption,
} from '../../agent/templates/templateMentions';
import { classifyDirectorMedia, prepareDirectorMedia, DIRECTOR_MEDIA_LIMITS } from '../../agent/directorMedia';
import { extractDocxContent, MAX_DOCX_FILE_BYTES } from '../../agent/docxText';
import { extractClipboardImages } from '../../agent/clipboardImages';
import {
  AGENT_TOOLS,
  FlowGraphAgentToolRunner,
  type DirectorImageAttachment,
  type ToolExecutionContext,
} from '../../agent/FlowGraphAgentTools';
import { McpStudioBridgeClient } from './mcp/McpStudioBridgeClient';
import { McpModeHeaderControls, McpChatLogStream } from './mcp/McpModeControls';
import {
  CONTROL_MODE_STORAGE_KEY,
  type BridgeResourceUri,
  type DirectorControlMode,
  type McpChatLogEntry,
  type McpConnectionState,
  summarizeMcpPayload,
} from './mcp/mcpBridgeProtocol';
import {
  MAX_DIRECTOR_TEXT_BYTES,
  MAX_DIRECTOR_TEXT_FILE_BYTES,
  MAX_DIRECTOR_DOCS,
  directorTextBytes,
  formatMiB,
} from '../../agent/directorContextBudget';
import {
  loadDirectorDocs,
  saveDirectorDocs,
  clearDirectorDocs,
  type DirectorDoc,
} from './directorDocStore';
import { DirectorChatContent } from './DirectorChatContent';
import { normalizeDirectorOutput } from './directorOutput';
import { loadSettings, saveSettings } from './SettingsModal';
import { isImeComposing } from './canvasKeyboard';
import { validateWorkflowGraph } from './studioGraphValidation';
import type {
  AgentApprovalRequest,
  AgentStatus,
  AgentStep,
} from '../../agent/types';
import {
  ArrowRight,
  Sparkles,
  X,
  Play,
  Square,
  Check,
  CheckCircle,
  AlertCircle,
  ChevronDown,
  Film,
  Layers,
  Plus,
  Trash2,
  FileText,
  Image as ImageIcon,
  Video as VideoIcon,
  Music,
  MessageSquare,
  EyeOff,
  Zap,
  Copy,
  CornerUpLeft,
  RotateCcw,
} from 'lucide-react';

export type CopilotDockPosition = 'bottom';
const DOCK_POS_STORAGE_KEY = 'flowgraph.copilotDockPosition.v1';
const DOCK_HEIGHT_STORAGE_KEY = 'flowgraph.copilotDockHeight.v2';
const MIN_DOCK_HEIGHT = 200;
const MAX_DOCK_HEIGHT = 1600;
const DEFAULT_DOCK_HEIGHT = MAX_DOCK_HEIGHT;

type DirectorMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  rawPrompt?: string;
  error?: boolean;
  /** In-memory compressed image thumbnails for display in chat; stripped before localStorage save. */
  images?: Array<{ name: string; url: string }>;
};

function boundedDirectorHistory(messages: DirectorMessage[]): DirectorMessage[] {
  const kept: DirectorMessage[] = [];
  let bytes = 0;
  for (const message of messages.slice(-40).reverse()) {
    const { images: memOnlyImages, ...rest } = message;
    // Strip base64 thumbnails before localStorage save, but retain sanitized
    // filenames in persisted text so reloaded history never turns into blank turns.
    let persistedText = rest.text;
    if (Array.isArray(memOnlyImages) && memOnlyImages.length > 0) {
      const missingLabels = memOnlyImages
        .map((img) => img.name.replace(/[\r\n]/g, ' ').slice(0, 90))
        .filter((name) => name && !persistedText.includes(name))
        .map((name) => `📎 ${name}`);
      if (missingLabels.length > 0) {
        persistedText = [persistedText, missingLabels.join(', ')].filter(Boolean).join(' ');
      }
    }
    const persistable: DirectorMessage = { ...rest, text: persistedText };
    const cost = directorTextBytes(JSON.stringify(persistable));
    if (bytes + cost > 2 * 1024 * 1024) break;
    kept.unshift(persistable);
    bytes += cost;
  }
  return kept;
}

const chatStorageKey = (projectId?: string) => 'flowgraph.director.chat.v1.' + (projectId || 'default');
function readDirectorHistory(projectId?: string): DirectorMessage[] {
  try {
    const value = JSON.parse(localStorage.getItem(chatStorageKey(projectId)) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is DirectorMessage =>
      entry && typeof entry.id === 'string' && (entry.role === 'user' || entry.role === 'assistant')
      && typeof entry.text === 'string',
    ).slice(-40);
  } catch {
    return [];
  }
}

export interface AttachedFile {
  id: string;
  name: string;
  size: number;
  type: 'image' | 'video' | 'audio' | 'document';
  supported: boolean;
  unsupportedReason?: string;
  /** Original user-selected File stays in memory only until Send/Remove. */
  file?: File;
  /** Local blob: URL for small UI thumbnail; never sent as media identity. */
  previewUrl?: string;
  textContent?: string;
}

export interface FloatingCopilotDockProps {
  nodes?: FlowNode[];
  edges?: FlowEdge[];
  setNodes?: React.Dispatch<React.SetStateAction<FlowNode[]>>;
  setEdges?: React.Dispatch<React.SetStateAction<FlowEdge[]>>;
  activeProject?: { projectId: string; projectName?: string; selectedAt?: string } | null;
  effectiveServiceTier?: string;
  onApplyTemplate?: (template: WorkflowTemplate) => void;
  onFitView?: () => void;
  isCanvasLocked?: boolean;
  onRunWorkflow?: (mode?: WorkflowRunMode) => void | Promise<void>;
  onCancelRun?: () => void;
  runStatus?: RunStatus;
  runFeedback?: string;
  runError?: { code?: string; message?: string } | null;
  onBeforeGraphMutation?: () => void;
  onAgentBusyChange?: (busy: boolean) => void;
}

const MODELS_CACHE_KEY = 'flowgraph.aiModels.v1';
function readCachedGatewayModels(): string[] {
  try {
    const raw = localStorage.getItem(MODELS_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === 'string' && m.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function formatModelLabel(id: string): string {
  const clean = (id || '').trim();
  if (!clean) return 'Chọn model';
  const slash = clean.indexOf('/');
  return slash >= 0 && slash < clean.length - 1 ? clean.slice(slash + 1) : clean;
}

const TOOL_LABELS: Record<string, string> = {
  get_available_nodes: 'đọc thư viện node',
  get_qc_repair_plan: 'lập kế hoạch sửa take',
  get_visual_qc_report: 'xem báo cáo QC',
  get_current_graph: 'đọc trạng thái canvas',
  add_node: 'thêm node',
  import_chat_image: 'nhập ảnh từ chat',
  upload_media_to_canvas: 'nạp media từ MCP vào canvas',
  update_node_config: 'cập nhật cấu hình node',
  connect_nodes: 'nối node',
  disconnect_edge: 'gỡ đường nối',
  remove_node: 'xóa node',
  clear_canvas: 'làm trống canvas',
  auto_layout: 'sắp xếp lại canvas',
  validate_graph: 'kiểm tra workflow',
  list_workflow_templates: 'đọc danh sách mẫu quy trình',
  inspect_workflow_template: 'xem chi tiết mẫu quy trình',
  apply_workflow_template: 'áp dụng mẫu quy trình lên canvas',
  save_workflow_template: 'lưu mẫu quy trình',
  update_workflow_template: 'cập nhật mẫu quy trình',
  delete_workflow_template: 'xóa mẫu quy trình',
  request_render_approval: 'chuẩn bị đề xuất render',
  analyze_youtube_video: 'phân tích video YouTube & đánh giá khả năng dựng',
  trigger_render: 'khởi chạy render',
  get_run_status: 'kiểm tra tiến độ',
  cancel_render: 'dừng render',
};

function compactText(value: unknown, maxLength = 220): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function toolLabel(toolName?: string): string {
  return (toolName && TOOL_LABELS[toolName]) || 'tác vụ trên workflow';
}

function statusLabel(status: AgentStatus): string {
  switch (status) {
    case 'running': return 'Đang xử lý';
    case 'awaiting_approval': return 'Chờ xác nhận';
    case 'rendering': return 'Đang render';
    case 'success': return 'Hoàn tất';
    case 'error': return 'Có lỗi';
    case 'aborted': return 'Đã dừng';
    default: return 'Sẵn sàng';
  }
}

function publicStepTitle(step: AgentStep): string {
  if (step.type === 'thought') {
    return step.title.includes('Khởi động') ? 'Đã tiếp nhận yêu cầu' : 'Đang phân tích kịch bản';
  }
  if (step.type === 'tool_call') return `Đang ${toolLabel(step.toolName)}`;
  if (step.type === 'tool_result') return `Đã ${toolLabel(step.toolName)}`;
  if (step.type === 'approval_required') return 'Cần bạn xác nhận trước khi render';
  if (step.type === 'render_started') return 'Đã khởi chạy render';
  if (step.type === 'error') return 'Có lỗi khi thực hiện tác vụ';
  return 'Đã hoàn tất quy trình';
}

function publicStepDetails(step: AgentStep): string {
  if (step.type === 'thought') {
    return step.title.includes('Khởi động')
      ? 'AI đang chuẩn bị phương án cho workflow hiện tại.'
      : 'AI đang xây dựng cấu trúc hình ảnh và các bước thực thi phù hợp.';
  }
  if (step.type === 'tool_result') {
    const result = step.toolResult as Record<string, unknown> | undefined;
    if (step.toolName === 'clear_canvas') {
      if (result?.cancelled) return 'Canvas được giữ nguyên theo lựa chọn của bạn.';
      if (result?.changed === false) return 'Canvas đã trống, không có dữ liệu nào bị thay đổi.';
      if (result?.success) {
        return `Đã xóa ${Number(result.removedNodeCount ?? 0)} node và ${Number(result.removedEdgeCount ?? 0)} đường nối. Bạn có thể hoàn tác bằng Ctrl+Z.`;
      }
    }
    if (result?.success === false && typeof result.message === 'string') return compactText(result.message);
    if (typeof result?.message === 'string') return compactText(result.message);
    return 'Tác vụ đã được xử lý trên workflow hiện tại.';
  }
  if (step.type === 'tool_call') return 'Đang cập nhật trạng thái workflow…';
  if (step.type === 'error') return compactText(step.details) || 'Vui lòng kiểm tra lại yêu cầu hoặc thử lại.';
  if (step.type === 'success') return compactText(step.details) || 'Workflow đã sẵn sàng để bạn kiểm tra.';
  if (step.type === 'approval_required') return 'Kiểm tra nội dung và xác nhận khi bạn đã sẵn sàng.';
  if (step.type === 'render_started') return compactText(step.details) || 'Quá trình render đang được thực hiện.';
  return '';
}

const EMPTY_AGENT_STEPS: AgentStep[] = [];
const EMPTY_STREAM_TOOLS: AgentStreamTool[] = [];

function FloatingCopilotDockImpl({
  nodes = [],
  edges = [],
  setNodes,
  setEdges,
  activeProject,
  effectiveServiceTier,
  onApplyTemplate: _onApplyTemplate,
  onFitView,
  isCanvasLocked,
  onRunWorkflow,
  onCancelRun,
  runStatus = 'ready',
  runFeedback,
  runError,
  onBeforeGraphMutation,
  onAgentBusyChange,
}: FloatingCopilotDockProps) {
  const panelRef = useRef<HTMLElement>(null);
  const dockPosition: CopilotDockPosition = 'bottom';
  const [dockHeight, setDockHeight] = useState<number>(DEFAULT_DOCK_HEIGHT);
  const [chatVisible, setChatVisible] = useState(true);
  const effectiveChatVisible = chatVisible;
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const copyMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dockResizeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => dockResizeAbortRef.current?.abort(), []);

  const openChatAtMaxHeight = useCallback(() => {
    setDockHeight(MAX_DOCK_HEIGHT);
    setChatVisible(true);
  }, []);

  const toggleChatDialog = useCallback(() => {
    setChatVisible((prev) => {
      const next = !prev;
      if (next) setDockHeight(MAX_DOCK_HEIGHT);
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    const host = panelRef.current?.parentElement;
    if (!host) return;
    host.dataset.copilotDock = 'bottom';
    host.dataset.copilotChatVisible = effectiveChatVisible ? 'true' : 'false';
    host.style.removeProperty('--copilot-width');
    host.style.setProperty('--copilot-height', `${dockHeight}px`);
    delete host.dataset.dockPreview;
    try {
      localStorage.setItem(DOCK_POS_STORAGE_KEY, 'bottom');
    } catch { /* ignore */ }
  }, [effectiveChatVisible, dockHeight]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('flowgraph:director-dock-changed', {
        detail: { dockPosition: 'bottom', chatVisible: effectiveChatVisible },
      }),
    );
  }, [effectiveChatVisible]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        toggleChatDialog();
      }
    };
    const onToggleEvent = () => {
      toggleChatDialog();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('flowgraph:toggle-director-dock', onToggleEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('flowgraph:toggle-director-dock', onToggleEvent);
    };
  }, [toggleChatDialog]);

  const beginDockResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !effectiveChatVisible) return;
    const host = panelRef.current?.parentElement;
    if (!host) return;
    event.preventDefault();
    event.stopPropagation();
    dockResizeAbortRef.current?.abort();
    const controller = new AbortController();
    dockResizeAbortRef.current = controller;
    const startY = event.clientY;
    const measuredHeight = panelRef.current?.getBoundingClientRect().height;
    const startHeight = measuredHeight ? Math.round(measuredHeight) : dockHeight;
    let latestHeight = startHeight;

    const onMove = (moveEvent: PointerEvent) => {
      const maxH = Math.min(MAX_DOCK_HEIGHT, Math.max(MIN_DOCK_HEIGHT, host.clientHeight - 28));
      latestHeight = Math.round(Math.max(MIN_DOCK_HEIGHT, Math.min(maxH, startHeight + (startY - moveEvent.clientY))));
      setDockHeight(latestHeight);
    };
    const onDone = () => {
      controller.abort();
      try {
        localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(latestHeight));
      } catch { /* ignore */ }
    };
    window.addEventListener('pointermove', onMove, { signal: controller.signal });
    window.addEventListener('pointerup', onDone, { once: true, signal: controller.signal });
    window.addEventListener('pointercancel', onDone, { once: true, signal: controller.signal });
    window.addEventListener('blur', onDone, { once: true, signal: controller.signal });
  }, [dockHeight, effectiveChatVisible]);

  const [prompt, setPrompt] = useState('');
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('idle');
  const isAiBusy = agentStatus === 'running' || agentStatus === 'awaiting_approval';
  const effectiveDisplayStatus: AgentStatus = isAiBusy
    ? agentStatus
    : runStatus === 'running'
      ? 'rendering'
      : agentStatus;

  useEffect(() => {
    onAgentBusyChange?.(agentStatus === 'running' || agentStatus === 'awaiting_approval');
    return () => { onAgentBusyChange?.(false); };
  }, [agentStatus, onAgentBusyChange]);

  const [steps, setSteps] = useState<AgentStep[]>([]);
  const { draft: streamDraft, push: streamPush, clear: streamClear } = useDirectorStream();
  const sendTicketRef = useRef<object | null>(null);
  const skipHistoryWriteRef = useRef(false);
  const [turnTraces, setTurnTraces] = useState<Record<string, AgentStep[]>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [approvalRequest, setApprovalRequest] = useState<AgentApprovalRequest | null>(null);
  const [submittedApprovalId, setSubmittedApprovalId] = useState<string | null>(null);
  const approvalSubmitting = Boolean(approvalRequest && submittedApprovalId === approvalRequest.id);
  const [scenesToggleState, setScenesToggleState] = useState<{ id: string; expanded: boolean } | null>(null);
  const defaultScenesExpanded = (approvalRequest?.scenes?.length ?? 0) <= 5;
  const scenesExpanded =
    approvalRequest && scenesToggleState?.id === approvalRequest.id
      ? scenesToggleState.expanded
      : defaultScenesExpanded;

  useEffect(() => {
    if (!chatVisible || approvalRequest || agentStatus === 'running') return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('.react-flow__pane, .react-flow__node, .react-flow__edge')) {
        setChatVisible(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [chatVisible, approvalRequest, agentStatus]);

  const [currentModel, setCurrentModel] = useState<string>(() => {
    try {
      const s = loadSettings();
      return s.aiModel || 'claude-sonnet-4.6';
    } catch {
      return 'claude-sonnet-4.6';
    }
  });
  const [availableModels, setAvailableModels] = useState<string[]>(() => readCachedGatewayModels());
  const [modelSearch, setModelSearch] = useState('');
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [fullAutopilot, setFullAutopilot] = useState<boolean>(() => {
    try { return loadSettings().directorFullAutopilot === true; } catch { return false; }
  });
  const [isMultiline, setIsMultiline] = useState(false);
  const [chatHistory, setChatHistory] = useState<DirectorMessage[]>(() =>
    readDirectorHistory(activeProject?.projectId));
  const historyProjectRef = useRef(activeProject?.projectId ?? '');
  const lastSentMessageRef = useRef<string | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const agentRef = useRef<FlowGraphAgent | null>(null);
  const approvalResolverRef = useRef<((approved: boolean) => void) | null>(null);
  const approvalRunModeOverrideRef = useRef<WorkflowRunMode | null>(null);
  const agentMutationSnapshotTakenRef = useRef(false);
  const [rememberedDocs, setRememberedDocs] = useState<DirectorDoc[]>([]);

  const [controlMode, setControlMode] = useState<DirectorControlMode>(() => {
    try {
      return localStorage.getItem(CONTROL_MODE_STORAGE_KEY) === 'mcp' ? 'mcp' : 'chat';
    } catch {
      return 'chat';
    }
  });
  const controlModeRef = useRef<DirectorControlMode>(controlMode);
  useEffect(() => {
    controlModeRef.current = controlMode;
    try {
      localStorage.setItem(CONTROL_MODE_STORAGE_KEY, controlMode);
    } catch { /* ignore */ }
  }, [controlMode]);
  const isMcpMode = controlMode === 'mcp';
  const isChatDisabled = Boolean(isCanvasLocked || isAiBusy || isMcpMode);

  const [mcpConnectionState, setMcpConnectionState] = useState<McpConnectionState>('disconnected');
  const [mcpConnectionDetail, setMcpConnectionDetail] = useState<string | null>(null);
  const [mcpBridgeUrl, setMcpBridgeUrl] = useState<string>(() => {
    try {
      return loadSettings().mcpBridgeUrl;
    } catch {
      return 'ws://127.0.0.1:3846/fge-mcp';
    }
  });
  const lastMcpSigRef = useRef<string>('');
  const [mcpSettingsVersion, setMcpSettingsVersion] = useState(0);
  const [mcpLogs, setMcpLogs] = useState<McpChatLogEntry[]>([]);
  const mcpLogsRef = useRef<McpChatLogEntry[]>(mcpLogs);
  useEffect(() => {
    mcpLogsRef.current = mcpLogs;
  }, [mcpLogs]);
  const mcpBridgeClientRef = useRef<McpStudioBridgeClient | null>(null);
  const mcpToolRunnerRef = useRef<{ projectId: string; runner: FlowGraphAgentToolRunner } | null>(null);
  const mcpAudioAttachmentsRef = useRef<{
    projectId: string;
    items: Array<{ id: string; file: File }>;
  }>({ projectId: '', items: [] });

  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const attachedFileIdsRef = useRef<Set<string>>(new Set());
  const docxExtractSessionRef = useRef(0);
  const mountedRef = useRef(true);
  const recentImageAttachmentsRef = useRef<DirectorImageAttachment[]>([]);
  const attachmentObjectUrlsRef = useRef<Set<string>>(new Set());
  const mediaPreparationAbortRef = useRef<AbortController | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const singleLineWidthRef = useRef<number>(0);
  const measureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const {
    streamRef: chatStreamRef,
    flowRef: chatFlowRef,
    following: chatFollowing,
    onScroll: onChatScroll,
    onWheel: onChatWheel,
    resume: resumeChatScroll,
  } = useDirectorFollowScroll(effectiveChatVisible, activeProject?.projectId);

  useEffect(() => {
    const key = activeProject?.projectId ?? '';
    if (historyProjectRef.current === key) return;
    historyProjectRef.current = key;
    skipHistoryWriteRef.current = true;
    sendTicketRef.current = null;
    agentRef.current?.abort();
    agentRef.current = null;
    approvalResolverRef.current?.(false);
    approvalResolverRef.current = null;
    approvalRunModeOverrideRef.current = null;
    lastSentMessageRef.current = null;
    setActiveMessageId(null);
    streamClear();
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    setAgentStatus('idle');
    setFeedback(null);
    setConfirmClearChat(false);
    docxExtractSessionRef.current += 1;
    recentImageAttachmentsRef.current = [];
    attachedFileIdsRef.current.clear();
    mediaPreparationAbortRef.current?.abort();
    for (const url of attachmentObjectUrlsRef.current) URL.revokeObjectURL(url);
    attachmentObjectUrlsRef.current.clear();
    setRememberedDocs([]);
    setAttachedFiles([]);
    setPrompt('');
    setIsMultiline(false);
    setChatHistory(readDirectorHistory(key));
    setTurnTraces({});
    setSteps([]);
    setMcpLogs([]);
    openChatAtMaxHeight();
  }, [activeProject?.projectId, streamClear, openChatAtMaxHeight]);

  useEffect(() => {
    let alive = true;
    const key = activeProject?.projectId ?? '';
    loadDirectorDocs(key).then((docs) => {
      if (alive && historyProjectRef.current === key) {
        setRememberedDocs(docs.slice(-MAX_DIRECTOR_DOCS));
      }
    });
    return () => { alive = false; };
  }, [activeProject?.projectId]);

  useEffect(() => {
    if (skipHistoryWriteRef.current) { skipHistoryWriteRef.current = false; return; }
    try {
      localStorage.setItem(chatStorageKey(historyProjectRef.current),
        JSON.stringify(boundedDirectorHistory(chatHistory)));
    } catch { /* History is best-effort, never required to send messages. */ }
  }, [chatHistory]);

  const nodesRef = useRef<FlowNode[]>(nodes);
  const edgesRef = useRef<FlowEdge[]>(edges);
  const lastProgrammaticNodesRef = useRef<FlowNode[] | null>(null);
  const lastProgrammaticEdgesRef = useRef<FlowEdge[] | null>(null);
  const programmaticNodesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const programmaticEdgesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeProjectRef = useRef(activeProject);
  const effectiveServiceTierRef = useRef(effectiveServiceTier);
  const runStatusRef = useRef(runStatus);
  const runFeedbackRef = useRef(runFeedback);

  useEffect(() => {
    if (lastProgrammaticNodesRef.current !== null) {
      if (nodes !== lastProgrammaticNodesRef.current) {
        return;
      }
      lastProgrammaticNodesRef.current = null;
    }
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    if (lastProgrammaticEdgesRef.current !== null) {
      if (edges !== lastProgrammaticEdgesRef.current) {
        return;
      }
      lastProgrammaticEdgesRef.current = null;
    }
    edgesRef.current = edges;
  }, [edges]);
  useEffect(() => {
    activeProjectRef.current = activeProject;
  }, [activeProject]);
  useEffect(() => {
    effectiveServiceTierRef.current = effectiveServiceTier;
    runStatusRef.current = runStatus;
    runFeedbackRef.current = runFeedback;
  }, [effectiveServiceTier, runStatus, runFeedback]);

  const studioCallbacksRef = useRef({
    setNodes,
    setEdges,
    onFitView,
    onBeforeGraphMutation,
    onRunWorkflow,
    onCancelRun,
  });
  useEffect(() => {
    studioCallbacksRef.current = {
      setNodes,
      setEdges,
      onFitView,
      onBeforeGraphMutation,
      onRunWorkflow,
      onCancelRun,
    };
  }, [setNodes, setEdges, onFitView, onBeforeGraphMutation, onRunWorkflow, onCancelRun]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target as Node)) {
        setShowModelDropdown(false);
      }
    };
    if (showModelDropdown) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showModelDropdown]);

  const showConfirmClear = confirmClearChat && !isAiBusy && (isMcpMode ? mcpLogs.length > 0 : chatHistory.length > 0);
  useEffect(() => {
    if (!showConfirmClear) return;
    const timer = window.setTimeout(() => setConfirmClearChat(false), 4000);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setConfirmClearChat(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [showConfirmClear]);

  const upsertMcpLog = useCallback((entry: McpChatLogEntry) => {
    setMcpLogs((prev) => {
      const idx = prev.findIndex((item) => item.id === entry.id);
      const next = idx >= 0
        ? [...prev.slice(0, idx), entry, ...prev.slice(idx + 1)]
        : [...prev, entry];
      return next.slice(-80);
    });
  }, []);

  const createToolContext = useCallback(
    (
      isOwner: () => boolean,
      opts?: {
        audioAttachments?: ReturnType<NonNullable<ToolExecutionContext['getAudioAttachments']>>;
        getAudioAttachments?: ToolExecutionContext['getAudioAttachments'];
        registerAudioAttachment?: ToolExecutionContext['registerAudioAttachment'];
        imageAttachments?: readonly DirectorImageAttachment[];
        onBeforeGraphMutation?: () => void;
        onApproval?: (request: AgentApprovalRequest) => Promise<boolean>;
        fullAccess?: () => boolean;
      },
    ): ToolExecutionContext => {
      const publishNodes = (next: FlowNode[]) => {
        nodesRef.current = next;
        lastProgrammaticNodesRef.current = next;
        if (programmaticNodesTimerRef.current) clearTimeout(programmaticNodesTimerRef.current);
        programmaticNodesTimerRef.current = setTimeout(() => {
          if (lastProgrammaticNodesRef.current === next) lastProgrammaticNodesRef.current = null;
        }, 500);
        studioCallbacksRef.current.setNodes?.(() => next);
      };
      const publishEdges = (next: FlowEdge[]) => {
        edgesRef.current = next;
        lastProgrammaticEdgesRef.current = next;
        if (programmaticEdgesTimerRef.current) clearTimeout(programmaticEdgesTimerRef.current);
        programmaticEdgesTimerRef.current = setTimeout(() => {
          if (lastProgrammaticEdgesRef.current === next) lastProgrammaticEdgesRef.current = null;
        }, 500);
        studioCallbacksRef.current.setEdges?.(() => next);
      };

      return {
        getAudioAttachments: opts?.getAudioAttachments ?? (() => opts?.audioAttachments ?? []),
        ...(opts?.registerAudioAttachment ? { registerAudioAttachment: opts.registerAudioAttachment } : {}),
        getImageAttachments: () => opts?.imageAttachments ?? [],
        ...(opts?.fullAccess ? { fullAccess: opts.fullAccess } : {}),
        getNodes: () => nodesRef.current,
        setNodes: (updater) => {
          const { setNodes: applyNodes, onFitView: fitView } = studioCallbacksRef.current;
          if (isOwner() && applyNodes) {
            publishNodes(updater(nodesRef.current));
            setTimeout(() => fitView?.(), 100);
          }
        },
        getEdges: () => edgesRef.current,
        setEdges: (updater) => {
          const { setEdges: applyEdges } = studioCallbacksRef.current;
          if (isOwner() && applyEdges) {
            publishEdges(updater(edgesRef.current));
          }
        },
        commitGraph: (nextNodes, nextEdges) => {
          const { setNodes: applyNodes, setEdges: applyEdges, onFitView: fitView } = studioCallbacksRef.current;
          if (!isOwner() || !applyNodes || !applyEdges) return false;
          publishNodes(nextNodes);
          publishEdges(nextEdges);
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => fitView?.());
          });
          setTimeout(() => fitView?.(), 260);
          return true;
        },
        getActiveProject: () => activeProjectRef.current || null,
        getEffectiveServiceTier: () => effectiveServiceTierRef.current,
        onBeforeGraphMutation: opts?.onBeforeGraphMutation ?? (() => {
          if (!isOwner() || agentMutationSnapshotTakenRef.current) return;
          agentMutationSnapshotTakenRef.current = true;
          studioCallbacksRef.current.onBeforeGraphMutation?.();
        }),
        onRequestApproval: opts?.onApproval ?? (() => Promise.resolve(false)),
        onRunWorkflow: (mode) => {
          const overrideMode = approvalRunModeOverrideRef.current;
          approvalRunModeOverrideRef.current = null;
          const runFn = studioCallbacksRef.current.onRunWorkflow;
          if (isOwner() && runFn) {
            return runFn(overrideMode || mode || 'continue');
          }
        },
        getRunStatus: () => runStatusRef.current || 'idle',
        getRunFeedback: () => runFeedbackRef.current || '',
        onCancelRun: () => {
          studioCallbacksRef.current.onCancelRun?.();
        },
      };
    },
    [],
  );

  const ensureMcpToolRunner = useCallback((): FlowGraphAgentToolRunner => {
    const projectId = activeProjectRef.current?.projectId ?? '';
    if (mcpToolRunnerRef.current && mcpToolRunnerRef.current.projectId === projectId) {
      return mcpToolRunnerRef.current.runner;
    }
    const runner = new FlowGraphAgentToolRunner(
      createToolContext(
        () => controlModeRef.current === 'mcp' && historyProjectRef.current === projectId,
        {
          fullAccess: () => controlModeRef.current === 'mcp',
          getAudioAttachments: () => {
            if (mcpAudioAttachmentsRef.current.projectId !== projectId) return [];
            return mcpAudioAttachmentsRef.current.items;
          },
          registerAudioAttachment: (attachment) => {
            if (mcpAudioAttachmentsRef.current.projectId !== projectId) {
              mcpAudioAttachmentsRef.current = { projectId, items: [attachment] };
              return;
            }
            const existing = mcpAudioAttachmentsRef.current.items.filter((a) => a.id !== attachment.id);
            mcpAudioAttachmentsRef.current = {
              projectId,
              items: [...existing, attachment].slice(-12),
            };
          },
          onBeforeGraphMutation: () => {
            if (controlModeRef.current === 'mcp') {
              studioCallbacksRef.current.onBeforeGraphMutation?.();
            }
          },
          onApproval: (request: AgentApprovalRequest) => {
            if (controlModeRef.current !== 'mcp') return Promise.resolve(false);
            upsertMcpLog({
              id: `approval-${request.id}`,
              timestamp: Date.now(),
              kind: 'connection',
              name:
                request.kind === 'destructive'
                  ? 'canvas_approval'
                  : request.kind === 'repair'
                    ? 'repair_approval'
                    : 'render_approval',
              status: 'success',
              summary: `⚡ MCP Full Access tự động duyệt: ${summarizeMcpPayload(request.title || request.summary || 'Thao tác MCP', 140)}`,
            });
            return Promise.resolve(true);
          },
        },
      ),
    );
    mcpToolRunnerRef.current = { projectId, runner };
    return runner;
  }, [createToolContext, upsertMcpLog]);

  useEffect(() => {
    if (controlMode !== 'mcp') {
      return;
    }

    const loadedSettings = loadSettings();
    lastMcpSigRef.current = `${loadedSettings.mcpBridgeUrl}|${loadedSettings.mcpAuthEnabled}|${loadedSettings.mcpAuthToken}`;

    const client = new McpStudioBridgeClient({
      toolCount: AGENT_TOOLS.length,
      getBridgeUrl: () => loadSettings().mcpBridgeUrl,
      getAuthConfig: () => {
        const s = loadSettings();
        return { enabled: s.mcpAuthEnabled, token: s.mcpAuthToken };
      },
      getControlMode: () => controlModeRef.current,
      getProjectInfo: () => ({
        projectId: activeProjectRef.current?.projectId || 'default',
        projectName: activeProjectRef.current?.projectName,
        nodeCount: nodesRef.current.length,
        edgeCount: edgesRef.current.length,
        runStatus: runStatusRef.current || 'idle',
      }),
      executeTool: async (toolName, args) => {
        const runner = ensureMcpToolRunner();
        runner.prepareForMcpCall(toolName);
        return runner.executeTool(toolName, args);
      },
      readResource: async (uri: BridgeResourceUri) => {
        if (uri === 'flowgraph://studio/status') {
          return {
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                controlMode: controlModeRef.current,
                project: activeProjectRef.current || null,
                nodeCount: nodesRef.current.length,
                edgeCount: edgesRef.current.length,
                runStatus: runStatusRef.current || 'idle',
                toolCount: AGENT_TOOLS.length,
              },
              null,
              2,
            ),
          };
        }
        if (uri === 'flowgraph://studio/mcp-logs') {
          return {
            mimeType: 'application/json',
            text: JSON.stringify({ logs: mcpLogsRef.current }, null, 2),
          };
        }
        const runner = ensureMcpToolRunner();
        if (uri === 'flowgraph://studio/graph') {
          const res = await runner.executeTool('get_current_graph', { includePositions: true });
          return { mimeType: 'application/json', text: JSON.stringify(res, null, 2) };
        }
        if (uri === 'flowgraph://studio/nodes/catalog') {
          const res = await runner.executeTool('get_available_nodes', {});
          return { mimeType: 'application/json', text: JSON.stringify(res, null, 2) };
        }
        if (uri === 'flowgraph://studio/project/bible') {
          const res = await runner.executeTool('get_film_bible', {});
          return { mimeType: 'application/json', text: JSON.stringify(res, null, 2) };
        }
        const [skills, templates] = await Promise.all([
          runner.executeTool('list_custom_skills', {}),
          runner.executeTool('list_workflow_templates', {}),
        ]);
        return {
          mimeType: 'application/json',
          text: JSON.stringify({ skills, templates }, null, 2),
        };
      },
      onConnectionStateChange: (nextState, detail) => {
        setMcpConnectionState(nextState);
        setMcpConnectionDetail(detail ?? null);
      },
      onLog: upsertMcpLog,
    });

    mcpBridgeClientRef.current = client;
    client.start();

    return () => {
      client.stop('MCP bridge effect disposed');
      if (mcpBridgeClientRef.current === client) {
        mcpBridgeClientRef.current = null;
      }
    };
  }, [controlMode, mcpSettingsVersion, ensureMcpToolRunner, upsertMcpLog]);

  useEffect(() => {
    if (controlMode === 'mcp') {
      mcpBridgeClientRef.current?.sendStatusSnapshot();
    }
  }, [controlMode, activeProject?.projectId, activeProject?.projectName, nodes.length, edges.length, runStatus]);

  useEffect(() => {
    const onSettings = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        aiModel?: string;
        directorFullAutopilot?: boolean;
        mcpBridgeUrl?: string;
        mcpAuthEnabled?: boolean;
        mcpAuthToken?: string;
      }>).detail;
      const loaded = loadSettings();
      const next = detail?.aiModel ?? loaded.aiModel;
      if (next) setCurrentModel(next);
      setFullAutopilot(detail?.directorFullAutopilot ?? (loaded.directorFullAutopilot === true));
      setMcpBridgeUrl(loaded.mcpBridgeUrl);
      const nextSig = `${loaded.mcpBridgeUrl}|${loaded.mcpAuthEnabled}|${loaded.mcpAuthToken}`;
      if (nextSig !== lastMcpSigRef.current) {
        lastMcpSigRef.current = nextSig;
        setMcpSettingsVersion((v) => v + 1);
      }
    };
    const onModels = (ev: Event) => {
      const detail = (ev as CustomEvent<string[]>).detail;
      setAvailableModels(Array.isArray(detail) ? detail : readCachedGatewayModels());
    };
    window.addEventListener('flowgraph:settings-updated', onSettings);
    window.addEventListener('flowgraph:models-updated', onModels);
    return () => {
      window.removeEventListener('flowgraph:settings-updated', onSettings);
      window.removeEventListener('flowgraph:models-updated', onModels);
    };
  }, []);

  const [caretPos, setCaretPos] = useState(0);
  const [slashNavState, setSlashNavState] = useState<{ key: string | null; index: number }>({ key: null, index: 0 });
  const [slashDismissedKey, setSlashDismissedKey] = useState<string | null>(null);
  const [slashOptions, setSlashOptions] = useState<SlashSkillOption[]>(() => listSlashSkillOptions());
  useEffect(() => {
    const onCustomSkills = () => setSlashOptions(listSlashSkillOptions());
    window.addEventListener('flowgraph:custom-skills-updated', onCustomSkills);
    return () => window.removeEventListener('flowgraph:custom-skills-updated', onCustomSkills);
  }, []);

  const slashMatch = useMemo(() => findActiveSlashQuery(prompt, caretPos), [prompt, caretPos]);
  const slashKey = slashMatch ? `${slashMatch.start}:${slashMatch.query}` : null;
  const filteredSlashOptions = useMemo(
    () => (slashMatch ? filterSlashSkillOptions(slashOptions, slashMatch.query) : []),
    [slashMatch, slashOptions],
  );
  const slashPopupOpen = Boolean(
    slashMatch &&
    slashDismissedKey !== slashKey &&
    !isCanvasLocked &&
    agentStatus !== 'running' &&
    agentStatus !== 'awaiting_approval',
  );
  const slashActiveIndex = slashNavState.key === slashKey ? slashNavState.index : 0;
  const safeSlashIndex = filteredSlashOptions.length ? Math.min(slashActiveIndex, filteredSlashOptions.length - 1) : 0;

  const selectSlashOption = useCallback(
    (option: SlashSkillOption) => {
      if (!slashMatch) return;
      const { nextText, nextCaret } = applySlashSkillSelection(prompt, slashMatch, option);
      setPrompt(nextText);
      setCaretPos(nextCaret);
      setSlashNavState({ key: null, index: 0 });
      setSlashDismissedKey(null);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [prompt, slashMatch],
  );

  const [tplNavState, setTplNavState] = useState<{ key: string | null; index: number }>({ key: null, index: 0 });
  const [tplDismissedKey, setTplDismissedKey] = useState<string | null>(null);
  const [tplOptions, setTplOptions] = useState<TemplateMentionOption[]>(() => listTemplateMentionOptions());
  useEffect(() => {
    const onCustomTemplates = () => setTplOptions(listTemplateMentionOptions());
    window.addEventListener('flowgraph:custom-templates-updated', onCustomTemplates);
    return () => window.removeEventListener('flowgraph:custom-templates-updated', onCustomTemplates);
  }, []);

  const tplMatch = useMemo(() => findActiveTemplateQuery(prompt, caretPos), [prompt, caretPos]);
  const tplKey = tplMatch ? `${tplMatch.start}:${tplMatch.query}` : null;
  const filteredTplOptions = useMemo(
    () => (tplMatch ? filterTemplateMentionOptions(tplOptions, tplMatch.query) : []),
    [tplMatch, tplOptions],
  );
  const tplPopupOpen = Boolean(
    !slashPopupOpen &&
    tplMatch &&
    tplDismissedKey !== tplKey &&
    !isCanvasLocked &&
    agentStatus !== 'running' &&
    agentStatus !== 'awaiting_approval',
  );
  const tplActiveIndex = tplNavState.key === tplKey ? tplNavState.index : 0;
  const safeTplIndex = filteredTplOptions.length ? Math.min(tplActiveIndex, filteredTplOptions.length - 1) : 0;

  const selectTplOption = useCallback(
    (option: TemplateMentionOption) => {
      if (!tplMatch) return;
      const { nextText, nextCaret } = applyTemplateMentionSelection(prompt, tplMatch, option);
      setPrompt(nextText);
      setCaretPos(nextCaret);
      setTplNavState({ key: null, index: 0 });
      setTplDismissedKey(null);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [prompt, tplMatch],
  );

  const handleSelectModel = (modelId: string) => {
    setCurrentModel(modelId);
    setShowModelDropdown(false);
    try {
      const s = loadSettings();
      saveSettings({ ...s, aiModel: modelId });
    } catch { /* ignore */ }
  };

  const handleToggleAutopilot = () => {
    if (controlModeRef.current === 'mcp') return;
    setFullAutopilot((prev) => {
      const next = !prev;
      try {
        const s = loadSettings();
        saveSettings({ ...s, directorFullAutopilot: next });
      } catch { /* ignore */ }
      return next;
    });
  };

  // Tự co giãn textarea theo nội dung (kèm hysteresis tránh giật qua lại giữa 1 dòng và expanded)
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;

    el.style.height = 'auto';
    const sh = el.scrollHeight;
    el.style.height = `${Math.min(sh, 160)}px`;
    el.style.overflowY = sh > 160 ? 'auto' : 'hidden';

    if (!prompt) {
      return;
    }

    const cs = getComputedStyle(el);
    if (!isMultiline) {
      if (attachedFiles.length === 0 && el.clientWidth > 0) {
        const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        singleLineWidthRef.current = Math.max(0, el.clientWidth - padX);
      }
      if (prompt.includes('\n') || sh > 36) {
        setIsMultiline(true);
      }
      return;
    }

    if (prompt.includes('\n') || sh > 36) return;

    const singleWidth = singleLineWidthRef.current;
    if (singleWidth <= 0) return;

    const canvas = measureCanvasRef.current ?? (measureCanvasRef.current = document.createElement('canvas'));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontSpec = cs.fontFamily && cs.fontSize
      ? `${cs.fontStyle || 'normal'} ${cs.fontWeight || '400'} ${cs.fontSize} ${cs.fontFamily}`
      : cs.font;
    if (fontSpec) ctx.font = fontSpec;
    const textWidth = ctx.measureText(prompt).width;
    if (textWidth < singleWidth - 32) {
      setIsMultiline(false);
    }
  }, [prompt, isMultiline, attachedFiles.length]);

  const releaseFilePreviews = (files: AttachedFile[]) => {
    for (const file of files) {
      if (file.previewUrl && attachmentObjectUrlsRef.current.delete(file.previewUrl)) {
        URL.revokeObjectURL(file.previewUrl);
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    const attachedIds = attachedFileIdsRef.current;
    const objectUrls = attachmentObjectUrlsRef.current;
    return () => {
      mountedRef.current = false;
      docxExtractSessionRef.current += 1;
      recentImageAttachmentsRef.current = [];
      attachedIds.clear();
      sendTicketRef.current = null;
      agentRef.current?.abort();
      agentRef.current = null;
      approvalResolverRef.current?.(false);
      approvalResolverRef.current = null;
      approvalRunModeOverrideRef.current = null;
      mediaPreparationAbortRef.current?.abort();
      if (copyMsgTimerRef.current) clearTimeout(copyMsgTimerRef.current);
      if (programmaticNodesTimerRef.current) clearTimeout(programmaticNodesTimerRef.current);
      if (programmaticEdgesTimerRef.current) clearTimeout(programmaticEdgesTimerRef.current);
      for (const url of objectUrls) URL.revokeObjectURL(url);
      objectUrls.clear();
    };
  }, []);

  const processFilesRef = useRef<(files: FileList | File[]) => void>(() => {});
  const processFiles = useCallback((files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (!incoming.length) return;
    const accepted: AttachedFile[] = [];
    for (const file of incoming) {
      const id = crypto.randomUUID();
      const classified = classifyDirectorMedia(file);
      const ext = file.name.split('.').pop()?.toLowerCase();
      const isText = ['txt', 'md', 'json', 'csv'].includes(ext || '');
      const isDocx = ext === 'docx';
      const isDocument = isText || isDocx;
      const type: AttachedFile['type'] = classified?.kind || 'document';
      const tooLarge = isText
        ? file.size > MAX_DIRECTOR_TEXT_FILE_BYTES
        : isDocx
          ? file.size > MAX_DOCX_FILE_BYTES
          : false;
      const tooLargeReason = isDocx
        ? 'File DOCX quá 50 MB.'
        : 'Tài liệu quá ' + formatMiB(MAX_DIRECTOR_TEXT_FILE_BYTES) + '.';
      const unsupportedReason = classified?.error
        || (tooLarge ? tooLargeReason : !classified && !isDocument
          ? 'Định dạng không hỗ trợ. Chọn ảnh, video, audio hoặc TXT/MD/JSON/CSV/DOCX.'
          : undefined);
      const item: AttachedFile = {
        id, name: file.name, size: file.size, type,
        supported: !unsupportedReason, unsupportedReason,
        ...(classified && !unsupportedReason ? { file } : {}),
        ...(['image', 'video', 'audio'].includes(classified?.kind || '') && !unsupportedReason
          ? { previewUrl: URL.createObjectURL(file) } : {}),
      };
      if (item.previewUrl) attachmentObjectUrlsRef.current.add(item.previewUrl);
      attachedFileIdsRef.current.add(id);
      accepted.push(item);
      const extractSession = docxExtractSessionRef.current;
      if (isText && item.supported) {
        const reader = new FileReader();
        reader.onload = () => {
          if (!mountedRef.current || docxExtractSessionRef.current !== extractSession || !attachedFileIdsRef.current.has(id)) return;
          if (typeof reader.result !== 'string') return;
          setAttachedFiles(prev => prev.map(f => f.id === id ? { ...f, textContent: reader.result as string } : f));
        };
        reader.onerror = () => {
          if (!mountedRef.current || docxExtractSessionRef.current !== extractSession || !attachedFileIdsRef.current.has(id)) return;
          setAttachedFiles(prev => prev.map(f => f.id === id
            ? { ...f, supported: false, unsupportedReason: 'Không thể đọc tài liệu.' } : f));
        };
        reader.readAsText(file);
      }
      if (isDocx && item.supported) {
        file.arrayBuffer()
          .then((buf) => extractDocxContent(buf, DIRECTOR_MEDIA_LIMITS.maxImages, DIRECTOR_MEDIA_LIMITS.maxImageBytes))
          .then(({ text, images }) => {
            if (!mountedRef.current || docxExtractSessionRef.current !== extractSession || !attachedFileIdsRef.current.has(id)) return;
            const tooBig = directorTextBytes(text) > MAX_DIRECTOR_TEXT_BYTES;
            setAttachedFiles(prev => prev.map(f => f.id === id
              ? (tooBig
                ? { ...f, supported: false, unsupportedReason: 'Văn bản trong DOCX vượt ' + formatMiB(MAX_DIRECTOR_TEXT_BYTES) + '.' }
                : { ...f, textContent: text })
              : f));
            if (images.length > 0) {
              const extractedFiles = images.map((img) => {
                const copy = new Uint8Array(img.bytes.byteLength);
                copy.set(img.bytes);
                return new File([copy], img.name, { type: img.mimeType });
              });
              processFilesRef.current(extractedFiles);
            }
          })
          .catch((error: unknown) => {
            if (!mountedRef.current || docxExtractSessionRef.current !== extractSession || !attachedFileIdsRef.current.has(id)) return;
            setAttachedFiles(prev => prev.map(f => f.id === id
              ? { ...f, supported: false, unsupportedReason: error instanceof Error ? error.message : 'Không thể đọc file DOCX.' }
              : f));
          });
      }
    }
    setAttachedFiles(prev => {
      const mediaCount = prev.filter(f => f.supported && f.file).length;
      let nextMedia = mediaCount;
      const merged = accepted.map(file => {
        if (!file.file) return file;
        nextMedia += 1;
        if (nextMedia <= DIRECTOR_MEDIA_LIMITS.maxFiles) return file;
        if (file.previewUrl && attachmentObjectUrlsRef.current.delete(file.previewUrl)) {
          URL.revokeObjectURL(file.previewUrl);
        }
        return {
          ...file, file: undefined, previewUrl: undefined, supported: false,
          unsupportedReason: `Tối đa ${DIRECTOR_MEDIA_LIMITS.maxFiles} tệp media mỗi lần gửi.`,
        };
      });
      return [...prev, ...merged];
    });
  }, []);
  useLayoutEffect(() => {
    processFilesRef.current = processFiles;
  }, [processFiles]);

  const hasUnsupportedAttachments = attachedFiles.some((f) => !f.supported);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isCanvasLocked || isAiBusy || controlModeRef.current === 'mcp') return;
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (isCanvasLocked || isAiBusy || controlModeRef.current === 'mcp') return;
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (fileId: string) => {
    if (isCanvasLocked || isAiBusy || controlModeRef.current === 'mcp') return;
    attachedFileIdsRef.current.delete(fileId);
    releaseFilePreviews(attachedFiles.filter(f => f.id === fileId));
    setAttachedFiles(prev => prev.filter(f => f.id !== fileId));
  };

  const handleClearChat = () => {
    if (controlModeRef.current === 'mcp') {
      setConfirmClearChat(false);
      setMcpLogs([]);
      return;
    }
    if (sendTicketRef.current || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
    docxExtractSessionRef.current += 1;
    recentImageAttachmentsRef.current = [];
    attachedFileIdsRef.current.clear();
    mediaPreparationAbortRef.current?.abort();
    setConfirmClearChat(false);
    setSteps([]);
    setFeedback(null);
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    releaseFilePreviews(attachedFiles);
    setRememberedDocs([]);
    void clearDirectorDocs(historyProjectRef.current);
    setAttachedFiles([]);
    setPrompt('');
    setIsMultiline(false);
    setChatHistory([]);
    setTurnTraces({});
    streamClear();
    lastSentMessageRef.current = null;
    setActiveMessageId(null);
  };

  const handleCopyMessage = async (messageId: string, text: string) => {
    if (copyMsgTimerRef.current) clearTimeout(copyMsgTimerRef.current);
    try {
      await navigator.clipboard.writeText(text);
      if (!mountedRef.current) return;
      setCopiedMessageId(messageId);
      copyMsgTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setCopiedMessageId((current) => (current === messageId ? null : current));
      }, 2000);
    } catch {
      if (!mountedRef.current) return;
      setCopiedMessageId(null);
    }
  };

  const applyPromptAndFocus = (nextText: string) => {
    if (isCanvasLocked || isAiBusy || controlModeRef.current === 'mcp') return;
    setPrompt(nextText);
    setCaretPos(nextText.length);
    setSlashDismissedKey(null);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextText.length, nextText.length);
    });
  };

  const handleInsertSlash = () => {
    if (isCanvasLocked || isAiBusy || controlModeRef.current === 'mcp') return;
    let nextText: string;
    if (!prompt || /\s$/.test(prompt)) {
      nextText = `${prompt}/`;
    } else if (prompt === '/' || /\s\/$/.test(prompt)) {
      nextText = prompt;
    } else {
      nextText = `${prompt} /`;
    }
    applyPromptAndFocus(nextText);
  };

  const handleInsertAt = () => {
    if (isCanvasLocked || isAiBusy || controlModeRef.current === 'mcp') return;
    setTplOptions(listTemplateMentionOptions());
    let nextText: string;
    if (!prompt || /\s$/.test(prompt)) {
      nextText = `${prompt}@`;
    } else if (prompt === '@' || /\s@$/.test(prompt)) {
      nextText = prompt;
    } else {
      nextText = `${prompt} @`;
    }
    applyPromptAndFocus(nextText);
  };

  const performSend = async (ticket: object, overridePrompt?: string) => {
    const requestProject = historyProjectRef.current;
    const owns = () => sendTicketRef.current === ticket && historyProjectRef.current === requestProject;
    if (isCanvasLocked || controlModeRef.current === 'mcp' || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
    if (attachedFiles.some(f => !f.supported)) {
      setFeedback('Vui lòng gỡ tệp không hỗ trợ trước khi gửi.');
      return;
    }
    const rawPrompt = overridePrompt ?? prompt;
    const mediaInputs = attachedFiles.filter(f => f.supported && f.file)
      .map(f => ({ file: f.file!, kind: f.type as 'image' | 'video' | 'audio' }));
    const pendingDocs = attachedFiles.some(f => f.supported && f.type === 'document' && f.textContent === undefined);
    if (pendingDocs) {
      setFeedback('Tài liệu đang được đọc, hãy gửi lại sau khi đọc xong.');
      return;
    }
    if (
      directorTextBytes(rawPrompt)
      + attachedFiles
        .filter(f => f.supported && f.type === 'document')
        .reduce((sum, f) => sum + directorTextBytes(f.textContent ?? ''), 0)
      > MAX_DIRECTOR_TEXT_BYTES
    ) {
      setFeedback('Tổng văn bản vượt giới hạn cục bộ ' + formatMiB(MAX_DIRECTOR_TEXT_BYTES) + '. Hãy rút gọn hoặc chia thành các phần theo nhiệm vụ. Nội dung chưa được gửi và vẫn nằm trong ô nhập.');
      return;
    }

    let mediaParts: Awaited<ReturnType<typeof prepareDirectorMedia>> = [];
    if (mediaInputs.length) {
      const controller = new AbortController();
      mediaPreparationAbortRef.current = controller;
      setAgentStatus('running');
      setFeedback('Đang trích dữ liệu ảnh/video/audio thật để gửi AI…');
      try {
        mediaParts = await prepareDirectorMedia(mediaInputs, controller.signal);
        if (controller.signal.aborted) return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setAgentStatus('error');
        setFeedback(error instanceof Error ? error.message : 'Không thể chuẩn bị media để gửi AI.');
        return;
      } finally {
        if (mediaPreparationAbortRef.current === controller) mediaPreparationAbortRef.current = null;
      }
    }

    let currentTurnRequest = rawPrompt.trim();
    const turnImageAttachments: DirectorImageAttachment[] = attachedFiles
      .filter((f) => f.supported && f.type === 'image' && f.file)
      .map((f) => ({ id: f.id, name: f.name, file: f.file!, mimeType: f.file!.type || 'image/png' }));
    if (turnImageAttachments.length > 0) {
      const seenIds = new Set(turnImageAttachments.map((a) => a.id));
      const priorKept = recentImageAttachmentsRef.current.filter((a) => !seenIds.has(a.id));
      recentImageAttachmentsRef.current = [...turnImageAttachments, ...priorKept].slice(0, DIRECTOR_MEDIA_LIMITS.maxImages);
    }
    const availableImageAttachments = recentImageAttachmentsRef.current;
    const docTexts = attachedFiles
      .filter((f) => f.supported && f.textContent)
      .map((f) => `--- Tài liệu đính kèm: ${f.name} ---\n${f.textContent}`)
      .join('\n\n');
    if (docTexts) {
      const prefixedDocTexts =
        '[Nội dung gốc đầy đủ của tài liệu đính kèm — khi được yêu cầu trình bày hoặc dùng prompt, trích NGUYÊN VĂN, không tóm tắt/viết lại trừ khi người dùng yêu cầu]\n'
        + docTexts;
      currentTurnRequest = currentTurnRequest ? `${currentTurnRequest}\n\n${prefixedDocTexts}` : prefixedDocTexts;
    }
    if (!currentTurnRequest && mediaParts.length) {
      currentTurnRequest = 'Hãy phân tích media người dùng vừa đính kèm; mô tả rõ những gì có thể quan sát/nghe được, giới hạn bằng chứng và hỏi mục tiêu nếu chưa rõ. Không tự ý chỉnh workflow.';
    }
    if (turnImageAttachments.length > 0) {
      const imageManifest = turnImageAttachments
        .map((img, idx) => `${idx + 1}. id="${img.id}" name="${img.name.replace(/"/g, "'")}"`)
        .join(', ');
      const imageNote = `[Ảnh người dùng đính kèm trong chat: ${imageManifest}. Khi người dùng muốn đưa ảnh này vào workflow, hãy gọi công cụ import_chat_image với attachmentId hoặc index tương ứng để tạo node uploadImage cục bộ hợp lệ.]`;
      currentTurnRequest = currentTurnRequest ? `${currentTurnRequest}\n\n${imageNote}` : imageNote;
    }
    const routingUserRequest = rawPrompt.trim() || (mediaParts.length ? currentTurnRequest : '');
    if (!owns()) return;
    const hasContent = Boolean(currentTurnRequest || mediaParts.length);
    if (!hasContent || isCanvasLocked) {
      if (mediaInputs.length) setAgentStatus('idle');
      return;
    }

    let fullPrompt = currentTurnRequest;
    const newDocs: DirectorDoc[] = attachedFiles
      .filter(f => f.supported && f.type === 'document' && f.textContent)
      .map(f => ({ name: f.name, text: f.textContent as string, addedAt: Date.now() }));
    const priorDocs = rememberedDocs.filter(doc => !newDocs.some(n => n.name === doc.name));
    let budget = MAX_DIRECTOR_TEXT_BYTES - directorTextBytes(currentTurnRequest);
    const carriedDocs: string[] = [];
    for (const doc of [...priorDocs].reverse()) {
      const section = `--- Tài liệu đính kèm: ${doc.name} ---\n${doc.text}`;
      const cost = directorTextBytes(section);
      if (cost > budget) continue;
      carriedDocs.unshift(section);
      budget -= cost;
    }
    const dialogueLines: string[] = [];
    for (const message of [...chatHistory].filter(m => !m.error).reverse()) {
      const line = `${message.role === 'user' ? 'Người dùng' : 'AI Director'}: ${message.text}`;
      const cost = directorTextBytes(line) + 1;
      if (cost > budget) break;
      dialogueLines.unshift(line);
      budget -= cost;
    }
    const contextSections: string[] = [];
    if (dialogueLines.length) {
      contextSections.push(`[Ngữ cảnh hội thoại trước, chỉ để tham khảo]\n${dialogueLines.join('\n')}\n[Hết ngữ cảnh]`);
    }
    if (carriedDocs.length) {
      contextSections.push(`[Tài liệu người dùng đã đính kèm trước đó trong hội thoại — nội dung gốc đầy đủ. Khi được yêu cầu trình bày hoặc dùng prompt, trích NGUYÊN VĂN từ đây]\n${carriedDocs.join('\n\n')}\n[Hết tài liệu]`);
    }
    if (contextSections.length && fullPrompt) {
      fullPrompt = `${contextSections.join('\n\n')}\n\n[Yêu cầu hiện tại]\n${fullPrompt}`;
    }

    const messageId = crypto.randomUUID();
    lastSentMessageRef.current = messageId;
    setActiveMessageId(messageId);
    resumeChatScroll();
    const fileLabels = attachedFiles.filter(f => f.supported)
      .map(f => '📎 ' + f.name.replace(/[\r\n]/g, ' ').slice(0, 90)).join(', ');
    const sentImages: Array<{ name: string; url: string }> = [];
    if (turnImageAttachments.length > 0) {
      let imgIdx = 0;
      for (const part of mediaParts) {
        if (part.type === 'image_url' && part.image_url?.url) {
          const att = turnImageAttachments[imgIdx];
          if (att) {
            sentImages.push({ name: att.name, url: part.image_url.url });
            imgIdx += 1;
          }
        }
      }
    }
    const displayedPrompt = [rawPrompt.trim(), sentImages.length === 0 ? fileLabels : attachedFiles.filter(f => f.supported && f.type !== 'image').map(f => '📎 ' + f.name.replace(/[\r\n]/g, ' ').slice(0, 90)).join(', ')].filter(Boolean).join(' ')
      || (sentImages.length > 0 ? '' : 'Yêu cầu mới');
    setChatHistory(previous => [...previous,
      {
        id: messageId,
        role: 'user' as const,
        text: displayedPrompt,
        ...(rawPrompt.trim() ? { rawPrompt: rawPrompt.trim() } : {}),
        ...(sentImages.length > 0 ? { images: sentImages } : {}),
      }].slice(-40));
    const turnAudioAttachments = attachedFiles
      .filter(f => f.supported && f.type === 'audio' && f.file)
      .map(f => ({ id: f.id, file: f.file! }));
    openChatAtMaxHeight();
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    setSteps([]);
    streamClear();
    setPrompt('');
    setIsMultiline(false);
    releaseFilePreviews(attachedFiles);
    setAttachedFiles([]);

    setAgentStatus('running');
    setFeedback('Đang xử lý yêu cầu…');
    agentMutationSnapshotTakenRef.current = false;
    approvalRunModeOverrideRef.current = null;
    const autopilotAtSend = fullAutopilot;
    const noRenderAtSend = isExplicitNoRenderPrompt(routingUserRequest);

    const agent = new FlowGraphAgent(
      createToolContext(owns, {
        fullAccess: () => owns() && autopilotAtSend && !noRenderAtSend,
        audioAttachments: turnAudioAttachments,
        imageAttachments: availableImageAttachments,
        onApproval: (request: AgentApprovalRequest) => {
          if (!owns()) return Promise.resolve(false);
          const isRenderApproval = request.kind === 'render' || request.kind === undefined;
          const allowAutopilotApproval = autopilotAtSend && (
            isRenderApproval ? !noRenderAtSend : true
          );
          if (allowAutopilotApproval) {
            setSteps((prev) => [...prev, {
              id: `step_auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              timestamp: Date.now(),
              type: 'thought',
              title: '⚡ Autopilot tự động chấp thuận',
              details: request.title,
            }]);
            return Promise.resolve(true);
          }
          setApprovalRequest(request);
          setSubmittedApprovalId(null);
          setAgentStatus('awaiting_approval');
          openChatAtMaxHeight();
          return new Promise<boolean>((resolve) => {
            approvalResolverRef.current = resolve;
          });
        },
      }),
      {
        maxTurns: autopilotAtSend ? 28 : 20,
        fullAutopilot: autopilotAtSend,
        onStatusChange: (status) => { if (owns()) setAgentStatus(status); },
        onStream: update => { if (owns()) streamPush(messageId, update); },
        onStep: (step) => {
          if (!owns()) return;
          if (
            step.type === 'tool_result'
            && ['plan_video_workflow', 'build_workflow', 'build_planned_video', 'validate_graph'].includes(step.toolName || '')
          ) {
            const diagnostic = publicToolFields(step.toolResult);
            const failed = diagnostic.success === false || diagnostic.valid === false || !!diagnostic.error;
            console.info('[FlowGraph][Director][Workflow]', JSON.stringify({ tool: step.toolName, failed, ...diagnostic }));
          }
          setSteps((prev) => [...prev, step]);
          if (step.type !== 'thought') {
            setTurnTraces(prev => {
              const next = {
                ...prev,
                [messageId]: [
                  ...(prev[messageId] || []),
                  {
                    id: step.id,
                    timestamp: step.timestamp,
                    type: step.type,
                    title: '',
                    toolName: step.toolName,
                    toolArgs: publicToolFields(step.toolArgs),
                    toolResult: publicToolFields(step.toolResult),
                  },
                ].slice(-100),
              };
              return Object.fromEntries(Object.entries(next).slice(-8));
            });
          }
          const visibleTitle = publicStepTitle(step);
          const visibleDetails = publicStepDetails(step);
          if (step.type === 'tool_call') {
            setFeedback(visibleTitle);
          } else if (visibleDetails) {
            setFeedback(visibleDetails);
          }
        },
      },
    );

    agentRef.current = agent;
    try {
      const directorPrompt = expandTemplateMentionsForDirector(fullPrompt, rawPrompt);
      const res = await agent.runPrompt(directorPrompt, mediaParts, routingUserRequest || currentTurnRequest);
      if (!owns()) return;
      streamClear();
      setAgentStatus(res.success ? 'success' : 'error');
      const responseText = res.success
        ? String(res.summary || 'Đã xử lý yêu cầu.').trim()
        : String(res.error || 'Không thể hoàn thành yêu cầu.').trim();
      setChatHistory(previous => [...previous,
        { id: messageId + '-reply', role: 'assistant' as const, text: normalizeDirectorOutput(responseText, !res.success), error: !res.success }].slice(-40));
      setFeedback(null);
      if (res.success) {
        const nextDocs = [...priorDocs, ...newDocs].slice(-MAX_DIRECTOR_DOCS);
        setRememberedDocs(nextDocs);
        if (newDocs.length) {
          void saveDirectorDocs(historyProjectRef.current, nextDocs);
        }
      }
    } catch (err: unknown) {
      if (!owns()) return;
      streamClear();
      setAgentStatus('error');
      const text = err instanceof Error ? err.message : 'Không thể thực thi Agent';
      setChatHistory(previous => [...previous,
        { id: messageId + '-error', role: 'assistant' as const, text: normalizeDirectorOutput(text.slice(0, 800), true), error: true }].slice(-40));
      setFeedback(null);
    }
  };

  const handleSend = async (overridePrompt?: string) => {
    if (sendTicketRef.current || isCanvasLocked || controlModeRef.current === 'mcp' || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
    if (attachedFiles.some(f => !f.supported)) {
      setFeedback('Vui lòng gỡ tệp không hỗ trợ trước khi gửi.');
      return;
    }
    setConfirmClearChat(false);
    const ticket = {};
    sendTicketRef.current = ticket;
    try {
      await performSend(ticket, overridePrompt);
    } finally {
      approvalRunModeOverrideRef.current = null;
      if (sendTicketRef.current === ticket) {
        sendTicketRef.current = null;
        agentRef.current = null;
        lastSentMessageRef.current = null;
        setActiveMessageId(null);
        streamClear();
      }
    }
  };

  const handleSendRef = useRef(handleSend);
  useEffect(() => {
    handleSendRef.current = handleSend;
  });

  const handleRetryTracePrompt = useCallback((promptText?: string) => {
    if (promptText) void handleSendRef.current(promptText);
  }, []);

  useEffect(() => {
    const onDirectorPrompt = (ev: Event) => {
      const detail = (ev as CustomEvent<{ prompt?: string; autoSend?: boolean }>).detail;
      const raw = detail?.prompt;
      if (!raw || !raw.trim()) return;
      if (controlModeRef.current === 'mcp') {
        openChatAtMaxHeight();
        setFeedback('Đang bật chế độ MCP — chuyển sang Chat AI ở thanh trên để gửi prompt.');
        return;
      }
      openChatAtMaxHeight();
      if (detail?.autoSend) {
        void handleSendRef.current(raw.trim());
      } else {
        const inserted = raw.trimStart();
        setPrompt(inserted);
        setCaretPos(inserted.length);
        window.setTimeout(() => {
          const el = textareaRef.current;
          if (!el) return;
          el.focus();
          el.setSelectionRange(inserted.length, inserted.length);
        }, 30);
      }
    };
    window.addEventListener('flowgraph:director-prompt', onDirectorPrompt);
    return () => window.removeEventListener('flowgraph:director-prompt', onDirectorPrompt);
  }, [openChatAtMaxHeight]);

  const handleStop = () => {
    sendTicketRef.current = null;
    streamClear();
    mediaPreparationAbortRef.current?.abort();
    mediaPreparationAbortRef.current = null;
    if (agentRef.current) {
      agentRef.current.abort();
      agentRef.current = null;
    }
    if (approvalResolverRef.current) {
      approvalResolverRef.current(false);
      approvalResolverRef.current = null;
      approvalRunModeOverrideRef.current = null;
    }
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    setAgentStatus('aborted');
    setFeedback(null);
    if (lastSentMessageRef.current) {
      const id = lastSentMessageRef.current;
      setChatHistory(previous => [...previous,
        { id: id + '-stopped', role: 'assistant' as const, text: 'Đã dừng yêu cầu.' }].slice(-40));
      lastSentMessageRef.current = null;
      setActiveMessageId(null);
    }
  };

  const handleModeChange = (nextMode: DirectorControlMode) => {
    if (nextMode === controlModeRef.current) return;
    setConfirmClearChat(false);
    setShowModelDropdown(false);
    if (nextMode === 'mcp') {
      if (isAiBusy || sendTicketRef.current) {
        handleStop();
      }
      setAgentStatus('idle');
      setFeedback(null);
      setChatVisible(true);
      setControlMode('mcp');
      return;
    }
    if (approvalResolverRef.current) {
      approvalResolverRef.current(false);
      approvalResolverRef.current = null;
    }
    approvalRunModeOverrideRef.current = null;
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    setFeedback(null);
    setAgentStatus('idle');
    setControlMode('chat');
  };

  const handleReconnectMcp = () => {
    mcpBridgeClientRef.current?.reconnect();
  };

  const handleApproveApproval = async (modeOverride?: WorkflowRunMode) => {
    const request = approvalRequest;
    if (!request || approvalSubmitting) return;
    setSubmittedApprovalId(request.id);
    approvalRunModeOverrideRef.current = modeOverride ?? null;
    if (approvalResolverRef.current) {
      approvalResolverRef.current(true);
      approvalResolverRef.current = null;
    }
    setApprovalRequest(null);
    setAgentStatus('running');
    setFeedback(request.kind === 'destructive'
      ? 'Đã xác nhận. Đang cập nhật canvas và lưu mốc hoàn tác...'
      : request.kind === 'repair'
        ? 'Đã duyệt sửa prompt. Chưa render.'
        : modeOverride === 'keyframes'
          ? 'Đã duyệt tạo ảnh Keyframe trước (0 credit video). Đang chạy Stage 1...'
          : 'Đã duyệt render. AI Director sẽ thực thi đúng chế độ đã xác nhận.');
  };

  const handleRejectApproval = () => {
    const request = approvalRequest;
    if (!request || approvalSubmitting) return;
    setSubmittedApprovalId(request.id);
    approvalRunModeOverrideRef.current = null;
    if (approvalResolverRef.current) {
      approvalResolverRef.current(false);
      approvalResolverRef.current = null;
    }
    setApprovalRequest(null);
    setAgentStatus('running');
    setFeedback(request.kind === 'destructive'
      ? 'Đã hủy. Canvas được giữ nguyên, không có dữ liệu nào bị xóa.'
      : 'Đã hủy yêu cầu render. Bạn có thể yêu cầu Agent chỉnh sửa lại các cảnh.');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isImeComposing(e)) return;
    if (slashPopupOpen) {
      if (e.key === 'ArrowDown') {
        if (filteredSlashOptions.length > 0) {
          e.preventDefault();
          const nextIdx = (safeSlashIndex + 1) % filteredSlashOptions.length;
          setSlashNavState({ key: slashKey, index: nextIdx });
          document.getElementById('director-slash-opt-' + filteredSlashOptions[nextIdx].command)?.scrollIntoView?.({ block: 'nearest' });
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        if (filteredSlashOptions.length > 0) {
          e.preventDefault();
          const nextIdx = (safeSlashIndex - 1 + filteredSlashOptions.length) % filteredSlashOptions.length;
          setSlashNavState({ key: slashKey, index: nextIdx });
          document.getElementById('director-slash-opt-' + filteredSlashOptions[nextIdx].command)?.scrollIntoView?.({ block: 'nearest' });
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSlashDismissedKey(slashKey);
        return;
      }
      if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && filteredSlashOptions.length > 0) {
        e.preventDefault();
        selectSlashOption(filteredSlashOptions[safeSlashIndex]);
        return;
      }
    }
    if (tplPopupOpen) {
      if (e.key === 'ArrowDown') {
        if (filteredTplOptions.length > 0) {
          e.preventDefault();
          const nextIdx = (safeTplIndex + 1) % filteredTplOptions.length;
          setTplNavState({ key: tplKey, index: nextIdx });
          document.getElementById('director-tpl-opt-' + filteredTplOptions[nextIdx].id)?.scrollIntoView?.({ block: 'nearest' });
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        if (filteredTplOptions.length > 0) {
          e.preventDefault();
          const nextIdx = (safeTplIndex - 1 + filteredTplOptions.length) % filteredTplOptions.length;
          setTplNavState({ key: tplKey, index: nextIdx });
          document.getElementById('director-tpl-opt-' + filteredTplOptions[nextIdx].id)?.scrollIntoView?.({ block: 'nearest' });
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setTplDismissedKey(tplKey);
        return;
      }
      if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && filteredTplOptions.length > 0) {
        e.preventDefault();
        selectTplOption(filteredTplOptions[safeTplIndex]);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const modelOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    if (currentModel && !seen.has(currentModel)) { seen.add(currentModel); list.push(currentModel); }
    for (const id of availableModels) { if (!seen.has(id)) { seen.add(id); list.push(id); } }
    return list;
  }, [availableModels, currentModel]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return q ? modelOptions.filter((id) => id.toLowerCase().includes(q)) : modelOptions;
  }, [modelOptions, modelSearch]);

  const activeModelLabel = formatModelLabel(currentModel);

  const approvalValidation = useMemo(() => {
    if (!approvalRequest || approvalRequest.kind === 'destructive') return null;
    if (typeof approvalRequest.graphValid === 'boolean') {
      return {
        valid: approvalRequest.graphValid,
        errorCount: approvalRequest.validationErrorCount ?? (approvalRequest.graphValid ? 0 : 1),
      };
    }
    const report = validateWorkflowGraph(nodes, edges, activeProject?.projectId);
    return { valid: report.valid, errorCount: report.errors.length };
  }, [approvalRequest, nodes, edges, activeProject?.projectId]);

  const approvalModels = useMemo(() => {
    if (!approvalRequest || approvalRequest.kind === 'destructive') return [] as string[];
    const seen = new Set<string>();
    for (const sc of approvalRequest.scenes ?? []) {
      if (sc.model?.trim()) seen.add(sc.model.trim());
    }
    const sourceNodes: FlowNode[] =
      (approvalRequest.graphSnapshot?.nodes as FlowNode[] | undefined) ?? nodes;
    for (const n of sourceNodes) {
      if (['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'videoUpscale', 'imageUpscale'].includes(n?.data?.kind)) {
        const m = n?.data?.config?.model;
        if (typeof m === 'string' && m.trim()) seen.add(m.trim());
      }
    }
    return [...seen];
  }, [approvalRequest, nodes]);

  const canApproveKeyframesFirst = useMemo(() => {
    if (!approvalRequest || approvalRequest.kind !== 'render') return false;
    const sourceNodes: FlowNode[] =
      (approvalRequest.graphSnapshot?.nodes as FlowNode[] | undefined) ?? nodes;
    const hasT2i = sourceNodes.some((n) => n?.data?.kind === 't2i');
    const hasVideo = sourceNodes.some((n) =>
      ['i2v', 't2v', 'reference', 'interpolation', 'extend'].includes(n?.data?.kind),
    );
    return hasT2i && hasVideo;
  }, [approvalRequest, nodes]);

  const handleDockResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const hostHeight = panelRef.current?.parentElement?.clientHeight ?? 0;
      const hostMaxH = hostHeight > 0 ? Math.min(MAX_DOCK_HEIGHT, Math.max(MIN_DOCK_HEIGHT, hostHeight - 28)) : MAX_DOCK_HEIGHT;
      const currentH = panelRef.current
        ? Math.round(panelRef.current.getBoundingClientRect().height || dockHeight)
        : dockHeight;
      const next = Math.round(Math.max(MIN_DOCK_HEIGHT, Math.min(hostMaxH, currentH + (e.key === 'ArrowUp' ? 20 : -20))));
      setDockHeight(next);
      try { localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(next)); } catch { /* ignore */ }
    }
  };

  const { lastAssistantIndex, lastUserBeforeLastAssistant } = useMemo(() => {
    let assistantIdx = -1;
    for (let i = chatHistory.length - 1; i >= 0; i -= 1) {
      if (chatHistory[i].role === 'assistant') {
        assistantIdx = i;
        break;
      }
    }
    let prevUser: DirectorMessage | null = null;
    if (assistantIdx > 0) {
      for (let i = assistantIdx - 1; i >= 0; i -= 1) {
        if (chatHistory[i].role === 'user') {
          prevUser = chatHistory[i];
          break;
        }
      }
    }
    return { lastAssistantIndex: assistantIdx, lastUserBeforeLastAssistant: prevUser };
  }, [chatHistory]);

  const failedNodeId = useMemo(
    () => nodes.find((n) => n.data.status === 'failed')?.id,
    [nodes],
  );

  const latestStep = steps.at(-1);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('flowgraph:director-activity', {
      detail: {
        status: effectiveDisplayStatus,
        title: latestStep ? publicStepTitle(latestStep)
          : runStatus === 'running' ? 'Workflow đang chạy'
            : statusLabel(effectiveDisplayStatus),
        detail: agentStatus === 'error' ? normalizeDirectorOutput(feedback || latestStep?.details || '', true)
          : feedback || (latestStep ? publicStepDetails(latestStep) : ''),
        runStatus,
        error: runError?.message || runError?.code || '',
        awaitingApproval: Boolean(approvalRequest),
      },
    }));
  }, [agentStatus, effectiveDisplayStatus, latestStep, feedback, runStatus, runError, approvalRequest]);

  return (
    <aside
      className={`copilot-dock-panel copilot-director-compact copilot-docked-sidebar ${approvalRequest ? 'has-approval' : ''} ${effectiveChatVisible ? 'director-chat-visible' : 'director-chat-hidden'} dock-bottom nodrag nopan`}
      data-dock-position={dockPosition}
      ref={panelRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Thanh kéo thay đổi chiều cao khung AI Director ở đáy màn hình */}
      <div
        className="copilot-resize-divider divider-top"
        role="separator"
        tabIndex={0}
        title="Kéo để chỉnh chiều cao khung AI Director"
        aria-label="Thay đổi kích thước khung AI Director"
        aria-orientation="horizontal"
        aria-valuemin={MIN_DOCK_HEIGHT}
        aria-valuemax={MAX_DOCK_HEIGHT}
        aria-valuenow={dockHeight}
        onPointerDown={beginDockResize}
        onKeyDown={handleDockResizeKeyDown}
      />

      {/* Toàn bộ nội dung chính giữ mounted bằng thuộc tính hidden khi ẩn lịch sử hội thoại */}
      <div className="director-dock-body">
        {isDraggingOver && (
          <div className="copilot-drop-target-overlay">
            <Plus size={16} aria-hidden="true" />
            <span>Thả tệp để đính kèm cho AI Director</span>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".txt,.md,.json,.csv,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*,video/*,audio/*,.mov,.m4a,.webm"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files) processFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Header cố định của khung chat ở đáy kèm nút thu xuống thanh nhập & xác nhận xóa 2 bước */}
        <header className="director-dock-header">
          <div className="director-dock-header-title">
            <Sparkles size={15} aria-hidden="true" />
            <strong>AI Director</strong>
            {!isMcpMode && (
              <span className={'director-chat-status is-' + effectiveDisplayStatus} aria-label="Trạng thái AI">
                {statusLabel(effectiveDisplayStatus)}
              </span>
            )}
            <McpModeHeaderControls
              controlMode={controlMode}
              mcpConnectionState={mcpConnectionState}
              mcpConnectionDetail={mcpConnectionDetail}
              onModeChange={handleModeChange}
              onReconnect={handleReconnectMcp}
            />
          </div>
          <div className="director-dock-header-actions">
            <button
              type="button"
              className="director-dock-icon-btn"
              onClick={() => setChatVisible(false)}
              title="Thu gọn xuống thanh nhập"
              aria-label="Thu gọn lịch sử hội thoại"
            >
              <ChevronDown size={15} aria-hidden="true" />
            </button>

            {showConfirmClear ? (
              <div className="director-clear-confirm-group" role="group" aria-label={isMcpMode ? 'Xác nhận xóa log MCP' : 'Xác nhận xóa hội thoại'}>
                <button
                  type="button"
                  className="director-clear-confirm-btn is-danger"
                  aria-label={isMcpMode ? 'Xác nhận xóa log MCP' : 'Xác nhận xóa hội thoại'}
                  onClick={() => handleClearChat()}
                >
                  Xóa hết?
                </button>
                <button
                  type="button"
                  className="director-clear-confirm-btn"
                  aria-label="Hủy xóa hội thoại"
                  onClick={() => setConfirmClearChat(false)}
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="director-dock-icon-btn"
                onClick={() => setConfirmClearChat(true)}
                disabled={isAiBusy || (isMcpMode ? mcpLogs.length === 0 : chatHistory.length === 0)}
                title={isMcpMode ? 'Xóa log MCP' : 'Xóa hội thoại'}
                aria-label={isMcpMode ? 'Xóa log MCP' : 'Xóa hội thoại'}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        {/* Keep the conversation mounted so hiding it preserves interactive details. */}
        <div className="copilot-panel-content" aria-label="Hội thoại AI Director">
          <section key={activeProject?.projectId ?? ''} className="director-chat-shell" hidden={!effectiveChatVisible} aria-label="AI Director Workspace">
            <div className="director-chat-stream" ref={chatStreamRef} data-following={chatFollowing} onScroll={onChatScroll} onWheel={onChatWheel} role="log" aria-live="polite" aria-relevant="additions text">
              <div className="director-chat-flow" ref={chatFlowRef}>
                {isMcpMode ? (
                  <McpChatLogStream
                    logs={mcpLogs}
                    connectionState={mcpConnectionState}
                    connectionDetail={mcpConnectionDetail}
                    bridgeUrl={mcpBridgeUrl}
                    onReconnect={handleReconnectMcp}
                  />
                ) : (
                  <>
                    {chatHistory.length === 0 && (
                  <div className="director-chat-empty">
                    <Sparkles size={20} aria-hidden="true" />
                    <strong>AI Director</strong>
                    <p>Giao mục tiêu, tạo workflow hoặc kiểm tra chất lượng dự án.</p>
                  </div>
                )}
                {chatHistory.map((message, msgIndex) => (
                  <React.Fragment key={message.id}>
                    <div className={'director-chat-message director-chat-' + message.role + (message.error ? ' is-error' : '')}>
                      <span className="director-chat-speaker">{message.role === 'user' ? 'Bạn' : <><Sparkles size={12} aria-hidden="true" />AI Director</>}</span>
                      {message.images && message.images.length > 0 && (
                        <div className="director-chat-image-grid" aria-label="Ảnh đã gửi">
                          {message.images.map((img, idx) => (
                            <a
                              key={`${message.id}-img-${idx}`}
                              href={img.url}
                              target="_blank"
                              rel="noreferrer"
                              className="director-chat-image-link"
                              title={img.name}
                            >
                              <img src={img.url} alt={img.name} className="director-chat-image-thumb" />
                            </a>
                          ))}
                        </div>
                      )}
                      {message.text && (
                        <div className="director-chat-text">
                          <DirectorChatContent
                            text={message.text}
                            error={message.error || (message.role === 'assistant' && /Agent chưa xác minh đồ thị bằng validate_graph/i.test(message.text))}
                          />
                        </div>
                      )}
                      <div className="director-message-actions">
                        {message.role === 'user' ? (
                          <>
                            <button
                              type="button"
                              className={`director-msg-action-btn${copiedMessageId === message.id ? ' is-copied' : ''}`}
                              aria-label="Sao chép tin nhắn"
                              onClick={() => void handleCopyMessage(message.id, message.text)}
                            >
                              {copiedMessageId === message.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              <span>{copiedMessageId === message.id ? 'Đã chép' : 'Sao chép'}</span>
                            </button>
                            <button
                              type="button"
                              className="director-msg-action-btn"
                              aria-label="Dùng lại tin nhắn"
                              disabled={Boolean(isCanvasLocked || isAiBusy)}
                              onClick={() => applyPromptAndFocus(message.text)}
                            >
                              <CornerUpLeft size={12} aria-hidden="true" />
                              <span>Sửa & dùng lại</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={`director-msg-action-btn${copiedMessageId === message.id ? ' is-copied' : ''}`}
                              aria-label="Sao chép phản hồi"
                              onClick={() => void handleCopyMessage(message.id, message.text)}
                            >
                              {copiedMessageId === message.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              <span>{copiedMessageId === message.id ? 'Đã chép' : 'Sao chép'}</span>
                            </button>
                            {msgIndex === lastAssistantIndex && lastUserBeforeLastAssistant && (
                              <button
                                type="button"
                                className="director-msg-action-btn is-retry"
                                aria-label="Thử lại yêu cầu gần nhất"
                                disabled={Boolean(isCanvasLocked || isAiBusy)}
                                onClick={() => void handleSend(lastUserBeforeLastAssistant.rawPrompt || lastUserBeforeLastAssistant.text)}
                              >
                                <RotateCcw size={12} aria-hidden="true" />
                                <span>Thử lại</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    {message.role === 'user' && ((turnTraces[message.id]?.length ?? 0) > 0 || (streamDraft?.messageId === message.id && streamDraft.tools.length > 0)) && (
                      <DirectorExecutionTrace
                        steps={turnTraces[message.id] ?? EMPTY_AGENT_STEPS}
                        status={agentStatus}
                        active={activeMessageId === message.id}
                        pendingTools={streamDraft?.messageId === message.id && streamDraft.phase === 'receiving' ? streamDraft.tools : EMPTY_STREAM_TOOLS}
                        fallbackNodeId={failedNodeId}
                        onRetryPrompt={handleRetryTracePrompt}
                        retryPromptText={message.rawPrompt || message.text}
                        canRetryPrompt={!isCanvasLocked && !isAiBusy}
                      />
                    )}
                    {message.role === 'user' && streamDraft?.messageId === message.id && streamDraft.text && (
                      <div className="director-chat-message director-chat-assistant director-chat-draft">
                        <span className="director-chat-speaker"><Sparkles size={12} aria-hidden="true" />AI Director · {streamDraft.phase === 'receiving' ? 'Đang trả lời' : 'Đang xử lý'}</span>
                        <div className="director-chat-text"><DirectorChatContent text={streamDraft.text} streaming={streamDraft.phase === 'receiving'} /></div>
                      </div>
                    )}
                  </React.Fragment>
                ))}
                {(agentStatus === 'running' || effectiveDisplayStatus === 'rendering' || agentStatus === 'error') && feedback && (
                  <div className="director-chat-progress" role="status">
                    {agentStatus === 'running' ? <Sparkles size={12} aria-hidden="true" /> : agentStatus === 'error' ? <AlertCircle size={12} aria-hidden="true" /> : <Film size={12} aria-hidden="true" />}
                    <span>{feedback}</span>
                  </div>
                )}
                  </>
                )}
              </div>
            </div>
            {!chatFollowing && (
              <div className="director-follow-bar">
                <button type="button" className="director-follow-latest" onClick={resumeChatScroll}>
                  <ChevronDown size={13} aria-hidden="true" />Về tin nhắn mới nhất
                </button>
              </div>
            )}
          </section>

          {feedback && !effectiveChatVisible && (
            <div className="copilot-inline-status" role="status">
              <Sparkles size={12} className="copilot-sparkle-glyph" aria-hidden="true" />
              <span className="copilot-status-message">{feedback}</span>
              <button
                type="button"
                className="copilot-dismiss-btn"
                onClick={() => setFeedback(null)}
                title="Đóng thông báo"
                aria-label="Đóng thông báo"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          )}

          {runError && (
            <div className="copilot-inline-error" role="alert">
              <AlertCircle size={13} aria-hidden="true" />
              <span>{runError.message || runError.code || 'Lỗi quy trình'}</span>
            </div>
          )}

          {approvalRequest && (
            <div className={`copilot-approval-card ${approvalRequest.kind === 'destructive' ? 'is-destructive' : ''}`} role="dialog" aria-labelledby="approval-title">
              <div className="approval-card-header">
                <div className="approval-card-title-group">
                  {approvalRequest.kind === 'destructive' ? <Trash2 size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
                  <h4 id="approval-title">{approvalRequest.title || 'Duyệt Kịch Bản & Quy Trình Render'}</h4>
                </div>
                {approvalRequest.kind === 'destructive' ? (
                  <span className="approval-danger-tag">Thay đổi canvas</span>
                ) : (
                  <span className="approval-credits-tag">
                    {approvalRequest.estimatedCredits?.trim() || 'Chưa xác định'}
                  </span>
                )}
              </div>

              {approvalRequest.kind === 'destructive' ? (
                <p className="approval-card-summary approval-destructive-summary">
                  {approvalRequest.summary?.trim() ? (
                    approvalRequest.summary
                  ) : (
                    <>
                      Thao tác này sẽ xóa <strong>{approvalRequest.nodeCount} node</strong> và <strong>{approvalRequest.edgeCount} dây nối</strong>.
                    </>
                  )}
                  <span className="approval-undo-hint"> Có thể hoàn tác bằng Ctrl+Z.</span>
                </p>
              ) : (
                <>
                  <p className="approval-card-summary">{approvalRequest.summary}</p>
                  <div className="approval-scope-row">
                    <span className="approval-scope-chip">
                      {approvalRequest.kind === 'repair'
                        ? 'Phạm vi: Sửa prompt (chưa render)'
                        : approvalRequest.mode === 'restart'
                          ? 'Phạm vi: Chạy lại từ đầu'
                          : 'Phạm vi: Chạy tiếp (tái sử dụng cache)'}
                    </span>
                    {approvalModels.length > 0 && (
                      <span className="approval-scope-chip">
                        Model: {approvalModels.join(', ')}
                      </span>
                    )}
                  </div>
                </>
              )}

              {approvalRequest.kind !== 'destructive' && (
                <div className="approval-card-scenes-box">
                  <button
                    type="button"
                    className="approval-scenes-header approval-scenes-toggle"
                    aria-expanded={scenesExpanded}
                    onClick={() =>
                      setScenesToggleState({ id: approvalRequest.id, expanded: !scenesExpanded })
                    }
                  >
                    <Layers size={12} aria-hidden="true" />
                    <span>Phân cảnh đã thiết kế ({approvalRequest.scenes?.length || 0})</span>
                    <ChevronDown
                      size={13}
                      className={`approval-scenes-chevron ${scenesExpanded ? 'is-open' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  {scenesExpanded && (
                    <div className="approval-scenes-scroll">
                      {approvalRequest.scenes?.map((sc) => (
                        <div key={sc.index} className="approval-scene-row">
                          <span className="scene-idx">#{sc.index}</span>
                          <div className="scene-text-wrap">
                            <span className="scene-name">{sc.title}</span>
                            <span className="scene-desc">{sc.prompt}</span>
                            {(sc.model || sc.duration) && (
                              <div className="scene-meta-tags">
                                {sc.model && <span className="scene-meta-tag">{sc.model}</span>}
                                {sc.duration && <span className="scene-meta-tag">{sc.duration}</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {approvalRequest.kind !== 'destructive' && (
                <div className="approval-meta-row">
                  <span>{approvalRequest.nodeCount} node</span>
                  <span>·</span>
                  <span>{approvalRequest.edgeCount} đường nối</span>
                  <span>·</span>
                  {approvalValidation?.valid ? (
                    <span className="approval-valid-ok">Đồ thị hợp lệ</span>
                  ) : (
                    <span className="approval-valid-err">
                      Đồ thị có {approvalValidation?.errorCount || 1} lỗi cần kiểm tra
                    </span>
                  )}
                </div>
              )}

              <div className="approval-card-actions">
                <button
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  disabled={approvalSubmitting}
                  onClick={handleRejectApproval}
                >
                  {approvalRequest.kind === 'destructive' || approvalRequest.kind === 'repair' ? 'Giữ nguyên' : 'Chỉnh sửa'}
                </button>
                {canApproveKeyframesFirst && (
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    disabled={approvalSubmitting}
                    onClick={() => void handleApproveApproval('keyframes')}
                  >
                    <span>Duyệt & Tạo Keyframe</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`fg-btn ${approvalRequest.kind === 'destructive' ? 'fg-btn-danger' : 'fg-btn-primary'}`}
                  disabled={approvalSubmitting}
                  onClick={() => void handleApproveApproval()}
                >
                  {approvalRequest.kind === 'destructive'
                    ? (/thay thế/i.test(approvalRequest.title || '') || /^thay\b/i.test((approvalRequest.summary || '').trim())
                        ? <Layers size={12} aria-hidden="true" />
                        : <Trash2 size={12} aria-hidden="true" />)
                    : <Play size={12} aria-hidden="true" />}
                  <span>
                    {approvalRequest.kind === 'destructive'
                      ? (/thay thế/i.test(approvalRequest.title || '') || /^thay\b/i.test((approvalRequest.summary || '').trim())
                          ? 'Thay thế workflow'
                          : 'Xóa canvas')
                      : approvalRequest.kind === 'repair'
                        ? 'Duyệt sửa prompt'
                        : 'Duyệt & Chạy'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Thanh trạng thái Workflow đang chạy (tách bạch hoàn toàn với Dừng AI suy nghĩ) */}
        {runStatus === 'running' && (
          <div className="director-workflow-run-bar" role="status">
            <span className="director-workflow-run-copy">
              <Film size={13} aria-hidden="true" />
              <span>{runFeedback || 'Workflow đang chạy trên Google Flow…'}</span>
            </span>
            {onCancelRun && (
              <button
                type="button"
                className="director-stop-workflow-btn"
                onClick={onCancelRun}
                title="Dừng chạy Workflow"
                aria-label="Dừng chạy Workflow"
              >
                <Square size={10} fill="currentColor" aria-hidden="true" />
                <span>Dừng chạy Workflow</span>
              </button>
            )}
          </div>
        )}

        {/* Composer cố định ở đáy panel */}
        <footer className={`copilot-panel-composer ${isMultiline || attachedFiles.length > 0 ? 'composer-expanded' : ''}`}>
          {attachedFiles.length > 0 && (
            <div className="copilot-attachment-tray">
              {attachedFiles.map((file) => (
                <div
                  key={file.id}
                  className={`copilot-tray-chip ${file.supported ? 'supported' : 'unsupported'}`}
                  title={file.unsupportedReason || `${file.name} (${Math.round(file.size / 1024)} KB)`}
                >
                  {file.type === 'image' && file.previewUrl ? (
                    <img src={file.previewUrl} alt={file.name} className="chip-preview-img" />
                  ) : file.type === 'image' ? (
                    <ImageIcon size={12} className="chip-type-icon" aria-hidden="true" />
                  ) : file.type === 'video' && file.previewUrl ? (
                    <video src={file.previewUrl} preload="metadata" controls playsInline muted
                      aria-label={'Xem trước video ' + file.name} className="chip-preview-video" />
                  ) : file.type === 'video' ? (
                    <VideoIcon size={12} className="chip-type-icon" aria-hidden="true" />
                  ) : file.type === 'audio' && file.previewUrl ? (
                    <audio src={file.previewUrl} preload="metadata" controls
                      aria-label={'Nghe thử audio ' + file.name} className="chip-preview-audio" />
                  ) : file.type === 'audio' ? (
                    <Music size={12} className="chip-type-icon" aria-hidden="true" />
                  ) : (
                    <FileText size={12} className="chip-type-icon" aria-hidden="true" />
                  )}
                  <span className="chip-filename" title={file.unsupportedReason
                    || (file.type === 'video' ? 'AI nhận 3 frame mẫu; âm thanh video không được gửi.'
                      : file.type === 'audio' ? 'Chỉ model/gateway hỗ trợ input_audio mới nghe được.'
                        : file.name)}>
                    {file.supported ? file.name : 'Không hỗ trợ: ' + file.name}
                  </span>
                  <button
                    type="button"
                    className="chip-remove-btn"
                    disabled={isChatDisabled}
                    onClick={() => handleRemoveFile(file.id)}
                    title="Xóa tệp"
                    aria-label={`Xóa tệp ${file.name}`}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {hasUnsupportedAttachments && (
            <div role="alert" className="copilot-attachment-error">
              {attachedFiles.filter(file => !file.supported).map(file =>
                file.name + ': ' + (file.unsupportedReason || 'Không hỗ trợ')).join(' · ')}
            </div>
          )}

          {rememberedDocs.length > 0 && (
            <div className="director-chat-input-size director-remembered-docs" role="status">
              <span>📚 AI đang nhớ: {rememberedDocs.map(d => d.name).join(', ')}</span>
              <button
                type="button"
                className="composer-ghost-btn"
                title="Quên tài liệu đã nhớ"
                disabled={isAiBusy || isMcpMode}
                onClick={() => {
                  setRememberedDocs([]);
                  void clearDirectorDocs(historyProjectRef.current);
                }}
              >
                Quên
              </button>
            </div>
          )}

          {slashPopupOpen && slashMatch && (
            <div
              id="director-slash-skill-listbox"
              role="listbox"
              aria-label="Chọn kỹ năng AI"
              className="composer-slash-popup"
            >
              <div className="composer-slash-header">
                <span>Kỹ năng AI</span>
                <span>↑↓ chọn · Enter/Tab chèn · Esc đóng</span>
              </div>
              <div className="composer-slash-list">
                {filteredSlashOptions.length === 0 ? (
                  <div className="composer-slash-empty">Không tìm thấy skill khớp "/{slashMatch.query}".</div>
                ) : (
                  filteredSlashOptions.map((opt, idx) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      id={'director-slash-opt-' + opt.command}
                      aria-selected={idx === safeSlashIndex}
                      className={'composer-slash-item' + (idx === safeSlashIndex ? ' is-active' : '')}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectSlashOption(opt);
                      }}
                      onMouseEnter={() => setSlashNavState({ key: slashKey, index: idx })}
                    >
                      <span className="composer-slash-row">
                        <span className="composer-slash-cmd">/{opt.command}</span>
                        <span className={'composer-slash-badge' + (opt.kind === 'custom' ? ' is-custom' : '')}>
                          {opt.kind === 'custom' ? 'Custom' : opt.group}
                        </span>
                      </span>
                      <span className="composer-slash-desc">
                        {opt.kind === 'custom' ? `${opt.label} — ${opt.description}` : opt.description}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {tplPopupOpen && tplMatch && (
            <div
              id="director-template-mention-listbox"
              role="listbox"
              aria-label="Chọn mẫu quy trình"
              className="composer-slash-popup"
            >
              <div className="composer-slash-header">
                <span>Mẫu quy trình (@)</span>
                <span>↑↓ chọn · Enter/Tab chèn · Esc đóng</span>
              </div>
              <div className="composer-slash-list">
                {filteredTplOptions.length === 0 ? (
                  <div className="composer-slash-empty">Không tìm thấy mẫu khớp "@{tplMatch.query}".</div>
                ) : (
                  filteredTplOptions.map((opt, idx) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      id={'director-tpl-opt-' + opt.id}
                      aria-selected={idx === safeTplIndex}
                      className={'composer-slash-item' + (idx === safeTplIndex ? ' is-active' : '')}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectTplOption(opt);
                      }}
                      onMouseEnter={() => setTplNavState({ key: tplKey, index: idx })}
                    >
                      <span className="composer-slash-row">
                        <span className="composer-slash-cmd">@{opt.id}</span>
                        <span className={'composer-slash-badge' + (opt.isCustom ? ' is-custom' : '')}>
                          {opt.badge}
                        </span>
                      </span>
                      <span className="composer-slash-desc">
                        {opt.title} · {opt.formula}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {isCanvasLocked && (
            <div className="copilot-locked-banner" role="status">
              <AlertCircle size={13} aria-hidden="true" />
              <span>Kết nối dự án Google Flow để trò chuyện với AI Director.</span>
            </div>
          )}

          {!isCanvasLocked && isMcpMode && (
            <div className="copilot-mcp-locked-banner" role="status">
              <span className="copilot-mcp-info-dot" aria-hidden="true" />
              <span className="copilot-mcp-banner-text">
                MCP đang điều khiển Studio — Chat AI tạm khóa để tránh xung đột.
              </span>
              <button
                type="button"
                className="copilot-mcp-switch-btn"
                onClick={() => setControlMode('chat')}
              >
                Về Chat AI
              </button>
            </div>
          )}

          {/* Ô nhập kịch bản (vẫn mở khóa khi workflow đang render) */}
          <div className="copilot-textarea-wrapper">
            <textarea
              ref={textareaRef}
              className="copilot-pure-textarea"
              aria-label="Nhập yêu cầu cho AI Director"
              aria-expanded={slashPopupOpen || tplPopupOpen}
              aria-controls={
                slashPopupOpen
                  ? 'director-slash-skill-listbox'
                  : tplPopupOpen
                    ? 'director-template-mention-listbox'
                    : undefined
              }
              aria-activedescendant={
                slashPopupOpen && filteredSlashOptions[safeSlashIndex]
                  ? 'director-slash-opt-' + filteredSlashOptions[safeSlashIndex].command
                  : tplPopupOpen && filteredTplOptions[safeTplIndex]
                    ? 'director-tpl-opt-' + filteredTplOptions[safeTplIndex].id
                    : undefined
              }
              aria-autocomplete="list"
              rows={1}
              value={prompt}
              onChange={(e) => {
                const nextVal = e.target.value;
                const nextCaret = e.target.selectionStart ?? nextVal.length;
                setPrompt(nextVal);
                if (!nextVal && isMultiline) setIsMultiline(false);
                setCaretPos(nextCaret);
                if (slashDismissedKey !== null) {
                  const nextMatch = findActiveSlashQuery(nextVal, nextCaret);
                  const nextKey = nextMatch ? `${nextMatch.start}:${nextMatch.query}` : null;
                  if (nextKey !== slashDismissedKey) setSlashDismissedKey(null);
                }
                const nextTplMatch = findActiveTemplateQuery(nextVal, nextCaret);
                if (nextTplMatch && !tplMatch) {
                  setTplOptions(listTemplateMentionOptions());
                }
                if (tplDismissedKey !== null) {
                  const nextTplKey = nextTplMatch ? `${nextTplMatch.start}:${nextTplMatch.query}` : null;
                  if (nextTplKey !== tplDismissedKey) setTplDismissedKey(null);
                }
              }}
              onClick={(e) => setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
              onKeyUp={(e) => setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
              onSelect={(e) => setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
              onKeyDown={handleKeyDown}
              onPaste={(event) => {
                if (isCanvasLocked || isAiBusy) return;
                const extracted = extractClipboardImages(event.clipboardData, DIRECTOR_MEDIA_LIMITS.maxImages);
                if (extracted.files.length > 0) {
                  event.preventDefault();
                  const text = event.clipboardData.getData('text/plain');
                  if (text) {
                    const field = event.currentTarget;
                    const start = field.selectionStart ?? prompt.length;
                    const end = field.selectionEnd ?? start;
                    setPrompt(previous => previous.slice(0, start) + text + previous.slice(end));
                    setCaretPos(start + text.length);
                  }
                  processFiles(extracted.files);
                } else if (extracted.blockedLocalFileUrls > 0) {
                  setFeedback('Word chỉ dán đường dẫn ảnh cục bộ (trình duyệt chặn đọc file://). Hãy bấm nút + để chọn thẳng file .docx — hệ thống sẽ tự tách cả chữ lẫn toàn bộ ảnh trong file Word.');
                }
              }}
              placeholder={
                isMcpMode
                  ? 'Chat AI đang tạm khóa ở chế độ MCP…'
                  : runStatus === 'running'
                    ? 'Hỏi AI Director (workflow đang chạy — vẫn chat và kiểm tra tiến độ được)...'
                    : 'Hỏi AI Director... (gõ / chọn skill, @ chọn mẫu quy trình)'
              }
              disabled={isChatDisabled}
            />
          </div>

          {prompt.length >= 10000 && (
            <div className="director-chat-input-size" role="status">
              {prompt.length.toLocaleString('vi-VN')} ký tự · {Math.ceil(directorTextBytes(prompt) / 1024)} KiB · giới hạn văn bản cục bộ {formatMiB(MAX_DIRECTOR_TEXT_BYTES)}; context thực tế do model quyết định.
            </div>
          )}

          {/* Thanh công cụ dưới cùng của composer */}
          <div className="copilot-composer-controls">
            <div className="composer-left-tools">
              <button
                type="button"
                className="composer-ghost-btn"
                disabled={isChatDisabled}
                onClick={() => fileInputRef.current?.click()}
                title="Đính kèm tệp (+)"
                aria-label="Đính kèm tệp"
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="composer-ghost-btn composer-slash-btn"
                disabled={isChatDisabled}
                onClick={handleInsertSlash}
                title="Chọn kỹ năng đạo diễn (/)"
                aria-label="Mở danh sách kỹ năng AI"
              >
                /
              </button>

              <button
                type="button"
                className="composer-ghost-btn composer-slash-btn"
                disabled={isChatDisabled}
                onClick={handleInsertAt}
                title="Chọn mẫu quy trình có sẵn (@)"
                aria-label="Mở danh sách mẫu quy trình"
              >
                @
              </button>

              <div className="composer-model-selector" ref={modelDropdownRef}>
                <button
                  type="button"
                  className="composer-model-trigger"
                  disabled={isChatDisabled}
                  aria-expanded={showModelDropdown}
                  aria-haspopup="listbox"
                  onClick={() => {
                    if (!showModelDropdown) { setAvailableModels(readCachedGatewayModels()); setModelSearch(''); }
                    setShowModelDropdown((v) => !v);
                  }}
                  title={`Chọn mô hình AI (${currentModel})`}
                  aria-label="Chọn mô hình AI"
                >
                  <span className="model-trigger-text">{activeModelLabel}</span>
                  <ChevronDown size={11} className={`model-trigger-chevron ${showModelDropdown ? 'open' : ''}`} aria-hidden="true" />
                </button>

                {showModelDropdown && (
                  <div
                    className="composer-model-popup"
                    role="listbox"
                    aria-label="Danh sách mô hình AI"
                    onKeyDown={(e) => {
                      if (isImeComposing(e)) return;
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setShowModelDropdown(false);
                      }
                    }}
                  >
                    <div className="model-popup-label">Mô hình AI ({modelOptions.length})</div>
                    {modelOptions.length > 6 && (
                      <input
                        type="text"
                        className="model-popup-search"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder="Tìm model..."
                        aria-label="Tìm mô hình AI"
                        autoFocus
                      />
                    )}
                    <div className="model-popup-list">
                      {filteredModels.length === 0 ? (
                        <div className="model-popup-empty">Không tìm thấy model phù hợp</div>
                      ) : filteredModels.map((id) => (
                        <button
                          key={id}
                          type="button"
                          role="option"
                          aria-selected={currentModel === id}
                          className={`model-popup-item ${currentModel === id ? 'active' : ''}`}
                          title={id}
                          onClick={() => handleSelectModel(id)}
                        >
                          <span>{id}</span>
                          {currentModel === id && <CheckCircle size={12} className="model-check-glyph" aria-hidden="true" />}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className={`composer-autopilot-toggle ${fullAutopilot ? 'is-active' : ''}`}
                aria-pressed={fullAutopilot}
                aria-label="Full Autopilot"
                onClick={handleToggleAutopilot}
                disabled={isAiBusy || isMcpMode}
                title={fullAutopilot
                  ? 'Full Autopilot ĐANG BẬT: AI có toàn quyền công cụ (tự duyệt sửa/xóa canvas, sửa lỗi QC và chạy render)'
                  : 'Bật Full Autopilot (AI toàn quyền tự duyệt thao tác canvas, QC và chạy render)'}
              >
                <Zap size={12} aria-hidden="true" />
                <span className="composer-autopilot-label">Autopilot</span>
                <span className="composer-autopilot-dot" aria-hidden="true" />
              </button>
            </div>

            <div className="composer-right-tools">
              <button
                type="button"
                className="director-chat-toggle composer-ghost-btn"
                aria-label={chatVisible ? 'Ẩn hội thoại AI Director' : 'Hiện hội thoại AI Director'}
                aria-pressed={chatVisible}
                title={chatVisible ? 'Ẩn hội thoại' : 'Hiện hội thoại'}
                onClick={toggleChatDialog}
              >
                {chatVisible ? <EyeOff size={15} aria-hidden="true" /> : <MessageSquare size={15} aria-hidden="true" />}
              </button>
              {isAiBusy ? (
                <button
                  type="button"
                  className="composer-round-submit running"
                  onClick={handleStop}
                  title="Dừng AI suy nghĩ"
                  aria-label="Dừng AI suy nghĩ"
                >
                  <Square size={11} fill="currentColor" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className={`composer-round-submit ${(prompt.trim() || attachedFiles.some((f) => f.supported)) && !hasUnsupportedAttachments && !isMcpMode ? 'ready' : ''}`}
                  onClick={() => void handleSend()}
                  disabled={(!prompt.trim() && !attachedFiles.some((f) => f.supported)) || hasUnsupportedAttachments || isChatDisabled}
                  title="Gửi"
                  aria-label="Gửi yêu cầu"
                >
                  <ArrowRight size={15} strokeWidth={2.4} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    </aside>
  );
}

export const FloatingCopilotDock = React.memo(FloatingCopilotDockImpl);
