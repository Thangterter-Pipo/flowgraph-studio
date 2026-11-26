import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import './copilotCompact.css';
import './museComposerSkin.css';
import './directorChatSurface.css';
import { DirectorExecutionTrace, publicToolFields } from './DirectorExecutionTrace';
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
import { classifyDirectorMedia, prepareDirectorMedia, DIRECTOR_MEDIA_LIMITS } from '../../agent/directorMedia';
import { DirectorChatContent } from './DirectorChatContent';
import { normalizeDirectorOutput } from './directorOutput';
import { loadSettings, saveSettings } from './SettingsModal';
import { isImeComposing } from './canvasKeyboard';
import { validateWorkflowGraph } from './runWorkflowExecution';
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
  PanelRight,
  PanelLeft,
  PanelBottom,
  PanelLeftClose,
  PanelRightClose,
  PanelRightOpen,
  Copy,
  CornerUpLeft,
  RotateCcw,
} from 'lucide-react';

export type CopilotDockPosition = 'right' | 'left' | 'bottom' | 'collapsed';
const DOCK_POS_STORAGE_KEY = 'flowgraph.copilotDockPosition.v1';
const DOCK_WIDTH_STORAGE_KEY = 'flowgraph.copilotDockWidth.v1';
const DOCK_HEIGHT_STORAGE_KEY = 'flowgraph.copilotDockHeight.v1';
const MIN_DOCK_WIDTH = 320;
const MAX_DOCK_WIDTH = 520;
const DEFAULT_DOCK_WIDTH = 380;
const MIN_DOCK_HEIGHT = 200;
const MAX_DOCK_HEIGHT = 480;
const DEFAULT_DOCK_HEIGHT = 280;

const DOCK_POSITION_OPTIONS: Array<{ value: CopilotDockPosition; label: string }> = [
  { value: 'right', label: 'Bên phải' },
  { value: 'left', label: 'Bên trái' },
  { value: 'bottom', label: 'Dưới đáy' },
  { value: 'collapsed', label: 'Thu gọn' },
];

function clampDockWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_DOCK_WIDTH;
  return Math.round(Math.max(MIN_DOCK_WIDTH, Math.min(MAX_DOCK_WIDTH, width)));
}

function clampDockHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_DOCK_HEIGHT;
  return Math.round(Math.max(MIN_DOCK_HEIGHT, Math.min(MAX_DOCK_HEIGHT, height)));
}

function readStoredDockPosition(): CopilotDockPosition {
  try {
    const raw = localStorage.getItem(DOCK_POS_STORAGE_KEY);
    if (raw === 'right' || raw === 'left' || raw === 'bottom' || raw === 'collapsed') {
      return raw;
    }
  } catch { /* ignore */ }
  return 'right';
}

function readStoredDockWidth(): number {
  try {
    const raw = Number(localStorage.getItem(DOCK_WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw > 0) return clampDockWidth(raw);
  } catch { /* ignore */ }
  return DEFAULT_DOCK_WIDTH;
}

function readStoredDockHeight(): number {
  try {
    const raw = Number(localStorage.getItem(DOCK_HEIGHT_STORAGE_KEY));
    if (Number.isFinite(raw) && raw > 0) return clampDockHeight(raw);
  } catch { /* ignore */ }
  return DEFAULT_DOCK_HEIGHT;
}

type DirectorMessage = { id: string; role: 'user' | 'assistant'; text: string; error?: boolean };
const MAX_DIRECTOR_TEXT_BYTES = 512 * 1024;
const directorTextBytes = (text: string) => new TextEncoder().encode(text).byteLength;

function boundedDirectorHistory(messages: DirectorMessage[]): DirectorMessage[] {
  const kept: DirectorMessage[] = [];
  let bytes = 0;
  for (const message of messages.slice(-40).reverse()) {
    const cost = directorTextBytes(JSON.stringify(message));
    if (bytes + cost > 2 * 1024 * 1024) break;
    kept.unshift(message);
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
  onUndo?: () => void;
  canUndo?: boolean;
  onRedo?: () => void;
  canRedo?: boolean;
  onAutoLayout?: () => void;
  onReset?: () => void;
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
  update_node_config: 'cập nhật cấu hình node',
  connect_nodes: 'nối node',
  disconnect_edge: 'gỡ đường nối',
  remove_node: 'xóa node',
  clear_canvas: 'làm trống canvas',
  auto_layout: 'sắp xếp lại canvas',
  validate_graph: 'kiểm tra workflow',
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
  const [dockPosition, setDockPosition] = useState<CopilotDockPosition>(readStoredDockPosition);
  const [lastExpandedDock, setLastExpandedDock] = useState<'right' | 'left' | 'bottom'>(() => {
    const initial = readStoredDockPosition();
    return initial === 'collapsed' ? 'right' : initial;
  });
  const [dockWidth, setDockWidth] = useState<number>(readStoredDockWidth);
  const [dockHeight, setDockHeight] = useState<number>(readStoredDockHeight);
  const [chatVisible, setChatVisible] = useState(true);
  const effectiveChatVisible = dockPosition === 'bottom' ? chatVisible : true;
  const [showDockMenu, setShowDockMenu] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const copyMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dockMenuRef = useRef<HTMLDivElement>(null);
  const dockMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const dockResizeAbortRef = useRef<AbortController | null>(null);
  const dockPositionRef = useRef(dockPosition);
  const lastExpandedDockRef = useRef(lastExpandedDock);

  useEffect(() => () => dockResizeAbortRef.current?.abort(), []);

  useLayoutEffect(() => {
    dockPositionRef.current = dockPosition;
    lastExpandedDockRef.current = lastExpandedDock;
    const host = panelRef.current?.parentElement;
    if (!host) return;
    host.dataset.copilotDock = dockPosition;
    host.dataset.copilotChatVisible = effectiveChatVisible ? 'true' : 'false';
    host.style.setProperty('--copilot-width', `${dockWidth}px`);
    host.style.setProperty('--copilot-height', `${dockHeight}px`);
    delete host.dataset.dockPreview;
  }, [dockPosition, lastExpandedDock, effectiveChatVisible, dockWidth, dockHeight]);

  const selectDockPosition = useCallback((next: CopilotDockPosition, restoreTriggerFocus = false) => {
    if (next !== 'collapsed') {
      setLastExpandedDock(next);
    }
    if (next === 'right' || next === 'left') {
      setChatVisible(true);
    }
    setDockPosition(next);
    setShowDockMenu(false);
    try {
      localStorage.setItem(DOCK_POS_STORAGE_KEY, next);
    } catch { /* ignore */ }
    if (restoreTriggerFocus) {
      window.requestAnimationFrame(() => dockMenuTriggerRef.current?.focus());
    }
  }, []);

  const toggleDockCollapsed = useCallback(() => {
    const next: CopilotDockPosition =
      dockPositionRef.current === 'collapsed' ? lastExpandedDockRef.current : 'collapsed';
    selectDockPosition(next);
  }, [selectDockPosition]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('flowgraph:director-dock-changed', {
        detail: { dockPosition },
      }),
    );
  }, [dockPosition]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        toggleDockCollapsed();
      }
    };
    const onToggleEvent = () => {
      toggleDockCollapsed();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('flowgraph:toggle-director-dock', onToggleEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('flowgraph:toggle-director-dock', onToggleEvent);
    };
  }, [toggleDockCollapsed]);

  const beginDockResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dockPosition === 'collapsed') return;
    const host = panelRef.current?.parentElement;
    if (!host) return;
    event.preventDefault();
    event.stopPropagation();
    dockResizeAbortRef.current?.abort();
    const controller = new AbortController();
    dockResizeAbortRef.current = controller;
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = dockWidth;
    const startHeight = dockHeight;
    let latestWidth = startWidth;
    let latestHeight = startHeight;

    const onMove = (moveEvent: PointerEvent) => {
      if (dockPosition === 'bottom') {
        const maxH = Math.min(MAX_DOCK_HEIGHT, Math.max(MIN_DOCK_HEIGHT, host.clientHeight * 0.6));
        latestHeight = Math.round(Math.max(MIN_DOCK_HEIGHT, Math.min(maxH, startHeight + (startY - moveEvent.clientY))));
        setDockHeight(latestHeight);
      } else {
        const delta = dockPosition === 'left' ? moveEvent.clientX - startX : startX - moveEvent.clientX;
        const maxW = Math.min(MAX_DOCK_WIDTH, Math.max(MIN_DOCK_WIDTH, host.clientWidth * 0.55));
        latestWidth = Math.round(Math.max(MIN_DOCK_WIDTH, Math.min(maxW, startWidth + delta)));
        setDockWidth(latestWidth);
      }
    };
    const onDone = () => {
      controller.abort();
      try {
        if (dockPosition === 'bottom') {
          localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(latestHeight));
        } else {
          localStorage.setItem(DOCK_WIDTH_STORAGE_KEY, String(latestWidth));
        }
      } catch { /* ignore */ }
    };
    window.addEventListener('pointermove', onMove, { signal: controller.signal });
    window.addEventListener('pointerup', onDone, { once: true, signal: controller.signal });
    window.addEventListener('pointercancel', onDone, { once: true, signal: controller.signal });
  }, [dockHeight, dockPosition, dockWidth]);

  useEffect(() => {
    if (!showDockMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (dockMenuRef.current && !dockMenuRef.current.contains(e.target as Node)) {
        setShowDockMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showDockMenu]);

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
    if (dockPosition !== 'bottom' || !chatVisible || approvalRequest || agentStatus === 'running') return;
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
  }, [dockPosition, chatVisible, approvalRequest, agentStatus]);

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

  const showConfirmClear = confirmClearChat && !isAiBusy && chatHistory.length > 0;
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

  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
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
    mediaPreparationAbortRef.current?.abort();
    for (const url of attachmentObjectUrlsRef.current) URL.revokeObjectURL(url);
    attachmentObjectUrlsRef.current.clear();
    setAttachedFiles([]);
    setPrompt('');
    setIsMultiline(false);
    setChatHistory(readDirectorHistory(key));
    setTurnTraces({});
    setSteps([]);
    setChatVisible(true);
  }, [activeProject?.projectId, streamClear]);

  useEffect(() => {
    if (skipHistoryWriteRef.current) { skipHistoryWriteRef.current = false; return; }
    try {
      localStorage.setItem(chatStorageKey(historyProjectRef.current),
        JSON.stringify(boundedDirectorHistory(chatHistory)));
    } catch { /* History is best-effort, never required to send messages. */ }
  }, [chatHistory]);

  const nodesRef = useRef<FlowNode[]>(nodes);
  const edgesRef = useRef<FlowEdge[]>(edges);
  const activeProjectRef = useRef(activeProject);
  const effectiveServiceTierRef = useRef(effectiveServiceTier);
  const runStatusRef = useRef(runStatus);
  const runFeedbackRef = useRef(runFeedback);

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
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

  useEffect(() => {
    const onSettings = (ev: Event) => {
      const detail = (ev as CustomEvent<{ aiModel?: string; directorFullAutopilot?: boolean }>).detail;
      const loaded = loadSettings();
      const next = detail?.aiModel ?? loaded.aiModel;
      if (next) setCurrentModel(next);
      setFullAutopilot(detail?.directorFullAutopilot ?? (loaded.directorFullAutopilot === true));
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

  const handleSelectModel = (modelId: string) => {
    setCurrentModel(modelId);
    setShowModelDropdown(false);
    try {
      const s = loadSettings();
      saveSettings({ ...s, aiModel: modelId });
    } catch { /* ignore */ }
  };

  const handleToggleAutopilot = () => {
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

  useEffect(() => () => {
    sendTicketRef.current = null;
    agentRef.current?.abort();
    agentRef.current = null;
    approvalResolverRef.current?.(false);
    approvalResolverRef.current = null;
    approvalRunModeOverrideRef.current = null;
    mediaPreparationAbortRef.current?.abort();
    if (copyMsgTimerRef.current) clearTimeout(copyMsgTimerRef.current);
    for (const url of attachmentObjectUrlsRef.current) URL.revokeObjectURL(url);
    attachmentObjectUrlsRef.current.clear();
  }, []);

  const processFiles = useCallback((files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (!incoming.length) return;
    const accepted: AttachedFile[] = [];
    for (const file of incoming) {
      const id = crypto.randomUUID();
      const classified = classifyDirectorMedia(file);
      const ext = file.name.split('.').pop()?.toLowerCase();
      const isText = ['txt', 'md', 'json', 'csv'].includes(ext || '');
      const type: AttachedFile['type'] = classified?.kind || 'document';
      const tooLarge = isText && file.size > 512 * 1024;
      const unsupportedReason = classified?.error
        || (tooLarge ? 'Tài liệu quá 512 KB.' : !classified && !isText
          ? 'Định dạng không hỗ trợ. Chọn ảnh, video, audio hoặc TXT/MD/JSON/CSV.'
          : undefined);
      const item: AttachedFile = {
        id, name: file.name, size: file.size, type,
        supported: !unsupportedReason, unsupportedReason,
        ...(classified && !unsupportedReason ? { file } : {}),
        ...(['image', 'video', 'audio'].includes(classified?.kind || '') && !unsupportedReason
          ? { previewUrl: URL.createObjectURL(file) } : {}),
      };
      if (item.previewUrl) attachmentObjectUrlsRef.current.add(item.previewUrl);
      accepted.push(item);
      if (isText && item.supported) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result !== 'string') return;
          setAttachedFiles(prev => prev.map(f => f.id === id ? { ...f, textContent: reader.result as string } : f));
        };
        reader.onerror = () => {
          setAttachedFiles(prev => prev.map(f => f.id === id
            ? { ...f, supported: false, unsupportedReason: 'Không thể đọc tài liệu.' } : f));
        };
        reader.readAsText(file);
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
          unsupportedReason: 'Tối đa 4 tệp media mỗi lần gửi.',
        };
      });
      return [...prev, ...merged];
    });
  }, []);

  const hasUnsupportedAttachments = attachedFiles.some((f) => !f.supported);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isCanvasLocked || isAiBusy) return;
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
    if (isCanvasLocked || isAiBusy) return;
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (fileId: string) => {
    if (isCanvasLocked || isAiBusy) return;
    releaseFilePreviews(attachedFiles.filter(f => f.id === fileId));
    setAttachedFiles(prev => prev.filter(f => f.id !== fileId));
  };

  const handleClearChat = () => {
    if (sendTicketRef.current || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
    mediaPreparationAbortRef.current?.abort();
    setConfirmClearChat(false);
    setSteps([]);
    setFeedback(null);
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    releaseFilePreviews(attachedFiles);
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
      setCopiedMessageId(messageId);
      copyMsgTimerRef.current = setTimeout(() => {
        setCopiedMessageId((current) => (current === messageId ? null : current));
      }, 2000);
    } catch {
      setCopiedMessageId(null);
    }
  };

  const applyPromptAndFocus = (nextText: string) => {
    if (isCanvasLocked || isAiBusy) return;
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
    if (isCanvasLocked || isAiBusy) return;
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

  const performSend = async (ticket: object, overridePrompt?: string) => {
    const requestProject = historyProjectRef.current;
    const owns = () => sendTicketRef.current === ticket && historyProjectRef.current === requestProject;
    if (isCanvasLocked || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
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
      setFeedback('Tổng văn bản vượt giới hạn cục bộ 512 KiB. Hãy rút gọn hoặc chia thành các phần theo nhiệm vụ. Nội dung chưa được gửi và vẫn nằm trong ô nhập.');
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
    const docTexts = attachedFiles
      .filter((f) => f.supported && f.textContent)
      .map((f) => `--- Tài liệu đính kèm: ${f.name} ---\n${f.textContent}`)
      .join('\n\n');
    if (docTexts) {
      currentTurnRequest = currentTurnRequest ? `${currentTurnRequest}\n\n${docTexts}` : docTexts;
    }
    if (!currentTurnRequest && mediaParts.length) {
      currentTurnRequest = 'Hãy phân tích media người dùng vừa đính kèm; mô tả rõ những gì có thể quan sát/nghe được, giới hạn bằng chứng và hỏi mục tiêu nếu chưa rõ. Không tự ý chỉnh workflow.';
    }
    if (!owns()) return;
    const hasContent = Boolean(currentTurnRequest || mediaParts.length);
    if (!hasContent || isCanvasLocked) {
      if (mediaInputs.length) setAgentStatus('idle');
      return;
    }

    let fullPrompt = currentTurnRequest;
    const precedingDialogue = chatHistory.filter(message => !message.error).slice(-8)
      .map(message => `${message.role === 'user' ? 'Người dùng' : 'AI Director'}: ${message.text.slice(0, 700)}`)
      .join('\n');
    if (precedingDialogue && fullPrompt) {
      fullPrompt = `[Ngữ cảnh hội thoại trước, chỉ để tham khảo]\n${precedingDialogue}\n[Hết ngữ cảnh]\n\n[Yêu cầu hiện tại]\n${fullPrompt}`;
    }

    const messageId = crypto.randomUUID();
    lastSentMessageRef.current = messageId;
    setActiveMessageId(messageId);
    resumeChatScroll();
    const fileLabels = attachedFiles.filter(f => f.supported)
      .map(f => '📎 ' + f.name.replace(/[\r\n]/g, ' ').slice(0, 90)).join(', ');
    const displayedPrompt = [rawPrompt.trim(), fileLabels].filter(Boolean).join(' ') || 'Yêu cầu mới';
    setChatHistory(previous => [...previous,
      { id: messageId, role: 'user' as const, text: displayedPrompt }].slice(-40));
    setChatVisible(true);
    setApprovalRequest(null);
    setSubmittedApprovalId(null);
    setSteps([]);
    streamClear();
    setPrompt('');
    setIsMultiline(false);

    setAgentStatus('running');
    setFeedback('Đang xử lý yêu cầu…');
    agentMutationSnapshotTakenRef.current = false;
    const autopilotAtSend = fullAutopilot;
    const noRenderAtSend = isExplicitNoRenderPrompt(currentTurnRequest);

    const agent = new FlowGraphAgent(
      {
        getAudioAttachments: () =>
          attachedFiles
            .filter(f => f.supported && f.type === 'audio' && f.file)
            .map(f => ({ id: f.id, file: f.file! })),
        getNodes: () => nodesRef.current,
        setNodes: (updater) => {
          if (owns() && setNodes) {
            const next = updater(nodesRef.current);
            nodesRef.current = next;
            setNodes(() => next);
            setTimeout(() => onFitView?.(), 100);
          }
        },
        getEdges: () => edgesRef.current,
        setEdges: (updater) => {
          if (owns() && setEdges) {
            const next = updater(edgesRef.current);
            edgesRef.current = next;
            setEdges(() => next);
          }
        },
        commitGraph: (nextNodes, nextEdges) => {
          if (!owns() || !setNodes || !setEdges) return false;
          nodesRef.current = nextNodes;
          edgesRef.current = nextEdges;
          setNodes(() => nextNodes);
          setEdges(() => nextEdges);
          setTimeout(() => onFitView?.(), 100);
          return true;
        },
        getActiveProject: () => activeProjectRef.current || null,
        getEffectiveServiceTier: () => effectiveServiceTierRef.current,
        onBeforeGraphMutation: () => {
          if (!owns() || agentMutationSnapshotTakenRef.current) return;
          agentMutationSnapshotTakenRef.current = true;
          onBeforeGraphMutation?.();
        },
        onRequestApproval: (request: AgentApprovalRequest) => {
          if (!owns()) return Promise.resolve(false);
          if (
            autopilotAtSend &&
            request.kind !== 'destructive' &&
            !(request.kind === 'render' && noRenderAtSend)
          ) {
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
          if (dockPositionRef.current === 'collapsed') {
            selectDockPosition(lastExpandedDockRef.current);
          }
          return new Promise<boolean>((resolve) => {
            approvalResolverRef.current = resolve;
          });
        },
        onRunWorkflow: (mode) => {
          const overrideMode = approvalRunModeOverrideRef.current;
          approvalRunModeOverrideRef.current = null;
          if (owns() && onRunWorkflow) {
            return onRunWorkflow(overrideMode || mode || 'continue');
          }
        },
        getRunStatus: () => runStatusRef.current || 'idle',
        getRunFeedback: () => runFeedbackRef.current || '',
        onCancelRun: () => {
          onCancelRun?.();
        },
      },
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
            (failed ? console.warn : console.info)('[FlowGraph][Director][Workflow]', { tool: step.toolName, ...diagnostic });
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
      const res = await agent.runPrompt(fullPrompt, mediaParts, currentTurnRequest);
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
        releaseFilePreviews(attachedFiles);
        setAttachedFiles([]);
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
    if (sendTicketRef.current || isCanvasLocked || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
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

  useEffect(() => {
    const onDirectorPrompt = (ev: Event) => {
      const detail = (ev as CustomEvent<{ prompt?: string; autoSend?: boolean }>).detail;
      const raw = detail?.prompt;
      if (!raw || !raw.trim()) return;
      setDockPosition((current) => (current === 'collapsed' ? lastExpandedDockRef.current : current));
      setChatVisible(true);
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
  }, []);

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
      if (['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extendVideo', 'videoUpscale', 'imageUpscale'].includes(n?.data?.kind)) {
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
    if (dockPosition === 'bottom') {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = clampDockHeight(dockHeight + (e.key === 'ArrowUp' ? 20 : -20));
        setDockHeight(next);
        try { localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(next)); } catch { /* ignore */ }
      }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = dockPosition === 'left'
        ? (e.key === 'ArrowRight' ? 20 : -20)
        : (e.key === 'ArrowLeft' ? 20 : -20);
      const next = clampDockWidth(dockWidth + delta);
      setDockWidth(next);
      try { localStorage.setItem(DOCK_WIDTH_STORAGE_KEY, String(next)); } catch { /* ignore */ }
    }
  };

  const handleDockMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setShowDockMenu(false);
      dockMenuTriggerRef.current?.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not(:disabled)')];
    if (!items.length) return;
    e.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? items.length - 1
        : (current + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  };

  const emptySuggestions = useMemo(() => {
    if (nodes.length === 0) {
      return [
        {
          label: 'Lên kịch bản & dựng chuỗi cảnh',
          prompt: 'Hãy lên bảng phân cảnh chi tiết và dựng workflow video cho ý tưởng: ',
        },
        {
          label: 'Biến ảnh thành chuỗi video',
          prompt: 'Biến ảnh đính kèm thành chuỗi cảnh video điện ảnh mượt mà: ',
        },
        {
          label: 'Phân tích video YouTube',
          prompt: 'Hãy phân tích cấu trúc nhịp điệu và góc máy của video YouTube này: ',
        },
        {
          label: 'Thiết lập Hồ sơ Nhân vật',
          prompt: '/character-consistency ',
        },
      ];
    }
    const list: Array<{ label: string; prompt: string }> = [];
    if (nodes.some((n) => n.data.status === 'failed')) {
      list.push({
        label: 'Chẩn đoán & sửa cảnh lỗi',
        prompt: 'Hãy kiểm tra các node đang bị lỗi trên canvas và đề xuất phương án sửa.',
      });
    }
    list.push(
      {
        label: 'Kiểm tra & tối ưu toàn bộ prompt',
        prompt: 'Hãy đọc đồ thị hiện tại và tối ưu hóa điện ảnh cho toàn bộ prompt.',
      },
      {
        label: 'Thêm cảnh tiếp nối mạch truyện',
        prompt: 'Hãy thiết kế và nối thêm cảnh tiếp theo khớp mạch truyện hiện tại: ',
      },
      {
        label: 'Kiểm tra QC & ghép Master',
        prompt: 'Hãy kiểm tra chất lượng workflow và hướng dẫn ghép bản Master hoàn chỉnh.',
      },
    );
    return list;
  }, [nodes]);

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

  const DockPosIcon = dockPosition === 'left'
    ? PanelLeft
    : dockPosition === 'bottom'
      ? PanelBottom
      : PanelRight;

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
      className={`copilot-dock-panel copilot-director-compact copilot-docked-sidebar ${approvalRequest ? 'has-approval' : ''} ${effectiveChatVisible ? 'director-chat-visible' : 'director-chat-hidden'} ${dockPosition === 'collapsed' ? 'copilot-dock-collapsed' : ''} dock-${dockPosition} nodrag nopan`}
      data-dock-position={dockPosition}
      ref={panelRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Thanh kéo thay đổi kích thước (320px–520px cho sidebar, 200px–480px cho đáy) */}
      {dockPosition !== 'collapsed' && (
        <div
          className={`copilot-resize-divider ${dockPosition === 'right'
            ? 'divider-left'
            : dockPosition === 'left'
              ? 'divider-right'
              : 'divider-top'
          }`}
          role="separator"
          tabIndex={0}
          aria-label="Thay đổi kích thước khung AI Director"
          aria-orientation={dockPosition === 'bottom' ? 'horizontal' : 'vertical'}
          aria-valuemin={dockPosition === 'bottom' ? MIN_DOCK_HEIGHT : MIN_DOCK_WIDTH}
          aria-valuemax={dockPosition === 'bottom' ? MAX_DOCK_HEIGHT : MAX_DOCK_WIDTH}
          aria-valuenow={dockPosition === 'bottom' ? dockHeight : dockWidth}
          onPointerDown={beginDockResize}
          onKeyDown={handleDockResizeKeyDown}
        />
      )}

      {/* Thanh thu gọn dạng rail (không unmount nội dung để giữ nguyên draft, tệp & cuộn) */}
      {dockPosition === 'collapsed' && (
        <div className="director-collapsed-rail">
          <button
            type="button"
            className="director-collapsed-expand-btn"
            onClick={() => selectDockPosition(lastExpandedDock)}
            title="Mở khung AI Director"
            aria-label="Mở khung AI Director"
          >
            <PanelRightOpen size={16} aria-hidden="true" />
          </button>
          <span
            className={`director-collapsed-dot is-${effectiveDisplayStatus}`}
            title={`AI Director: ${statusLabel(effectiveDisplayStatus)}`}
          />
          <span className="director-collapsed-label">AI Director</span>
        </div>
      )}

      {/* Toàn bộ nội dung chính giữ mounted bằng thuộc tính hidden khi thu gọn */}
      <div className="director-dock-body" hidden={dockPosition === 'collapsed'}>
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
          accept=".txt,.md,.json,.csv,image/*,video/*,audio/*,.mov,.m4a,.webm"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files) processFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Header cố định của Docked Sidebar kèm menu chọn vị trí & xác nhận xóa 2 bước */}
        <header className="director-dock-header">
          <div className="director-dock-header-title">
            <Sparkles size={15} aria-hidden="true" />
            <strong>AI Director</strong>
            <span className={'director-chat-status is-' + effectiveDisplayStatus} aria-label="Trạng thái AI">
              {statusLabel(effectiveDisplayStatus)}
            </span>
          </div>
          <div className="director-dock-header-actions">
            {dockPosition === 'bottom' && (
              <button
                type="button"
                className="director-dock-icon-btn"
                onClick={() => setChatVisible(false)}
                title="Thu gọn xuống thanh nhập"
                aria-label="Thu gọn lịch sử hội thoại"
              >
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            )}

            {showConfirmClear ? (
              <div className="director-clear-confirm-group" role="group" aria-label="Xác nhận xóa hội thoại">
                <button
                  type="button"
                  className="director-clear-confirm-btn is-danger"
                  aria-label="Xác nhận xóa hội thoại"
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
                disabled={isAiBusy || chatHistory.length === 0}
                title="Xóa hội thoại"
                aria-label="Xóa hội thoại"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}

            <div className="director-dock-menu-wrap" ref={dockMenuRef}>
              <button
                ref={dockMenuTriggerRef}
                type="button"
                className="director-dock-icon-btn"
                aria-haspopup="menu"
                aria-expanded={showDockMenu}
                aria-label="Vị trí khung AI Director"
                title="Đổi vị trí khung AI Director"
                onClick={() => setShowDockMenu((v) => !v)}
              >
                <DockPosIcon size={15} aria-hidden="true" />
              </button>
              {showDockMenu && (
                <div
                  role="menu"
                  aria-label="Chọn vị trí khung AI Director"
                  className="director-dock-position-menu"
                  onKeyDown={handleDockMenuKeyDown}
                >
                  {DOCK_POSITION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={dockPosition === opt.value}
                      className="director-dock-position-item"
                      onClick={() => selectDockPosition(opt.value, opt.value !== 'collapsed')}
                    >
                      {opt.value === 'right' ? (
                        <PanelRight size={13} aria-hidden="true" />
                      ) : opt.value === 'left' ? (
                        <PanelLeft size={13} aria-hidden="true" />
                      ) : opt.value === 'bottom' ? (
                        <PanelBottom size={13} aria-hidden="true" />
                      ) : (
                        <PanelRightClose size={13} aria-hidden="true" />
                      )}
                      <span>{opt.label}</span>
                      {dockPosition === opt.value && (
                        <Check size={12} className="director-dock-position-check" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              className="director-dock-icon-btn"
              onClick={() => selectDockPosition('collapsed')}
              title="Thu gọn AI Director (Ctrl+J)"
              aria-label="Thu gọn khung AI Director"
            >
              {dockPosition === 'left' ? (
                <PanelLeftClose size={15} aria-hidden="true" />
              ) : (
                <PanelRightClose size={15} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {/* Keep the conversation mounted so hiding it preserves interactive details. */}
        <div className="copilot-panel-content" aria-label="Hội thoại AI Director">
          <section key={activeProject?.projectId ?? ''} className="director-chat-shell" hidden={!effectiveChatVisible} aria-label="AI Director Workspace">
            <div className="director-chat-stream" ref={chatStreamRef} data-following={chatFollowing} onScroll={onChatScroll} onWheel={onChatWheel} role="log" aria-live="polite" aria-relevant="additions text">
              <div className="director-chat-flow" ref={chatFlowRef}>
                {chatHistory.length === 0 && (
                  <div className="director-chat-empty">
                    <Sparkles size={20} aria-hidden="true" />
                    <strong>AI Director</strong>
                    <p>Giao mục tiêu, tạo workflow hoặc kiểm tra chất lượng dự án.</p>
                    <div className="director-empty-suggestions" role="group" aria-label="Gợi ý nhanh">
                      {emptySuggestions.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          className="director-starter-chip"
                          disabled={Boolean(isCanvasLocked || isAiBusy)}
                          onClick={() => applyPromptAndFocus(item.prompt)}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {chatHistory.map((message, msgIndex) => (
                  <React.Fragment key={message.id}>
                    <div className={'director-chat-message director-chat-' + message.role + (message.error ? ' is-error' : '')}>
                      <span className="director-chat-speaker">{message.role === 'user' ? 'Bạn' : <><Sparkles size={12} aria-hidden="true" />AI Director</>}</span>
                      <div className="director-chat-text">
                        <DirectorChatContent
                          text={message.text}
                          error={message.error || (message.role === 'assistant' && /Agent chưa xác minh đồ thị bằng validate_graph/i.test(message.text))}
                        />
                      </div>
                      <div className="director-message-actions">
                        {message.role === 'user' ? (
                          <>
                            <button
                              type="button"
                              className="director-msg-action-btn"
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
                              className="director-msg-action-btn"
                              aria-label="Sao chép phản hồi"
                              onClick={() => void handleCopyMessage(message.id, message.text)}
                            >
                              {copiedMessageId === message.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              <span>{copiedMessageId === message.id ? 'Đã chép' : 'Sao chép'}</span>
                            </button>
                            {msgIndex === lastAssistantIndex && lastUserBeforeLastAssistant && (
                              <button
                                type="button"
                                className="director-msg-action-btn"
                                aria-label="Thử lại yêu cầu gần nhất"
                                disabled={Boolean(isCanvasLocked || isAiBusy)}
                                onClick={() => void handleSend(lastUserBeforeLastAssistant.text)}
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
                        steps={turnTraces[message.id] ?? []}
                        status={agentStatus}
                        active={activeMessageId === message.id}
                        pendingTools={streamDraft?.messageId === message.id && streamDraft.phase === 'receiving' ? streamDraft.tools : []}
                        fallbackNodeId={nodes.find((n) => n.data.status === 'failed')?.id}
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
                  Thao tác này sẽ xóa <strong>{approvalRequest.nodeCount} node</strong> và <strong>{approvalRequest.edgeCount} dây nối</strong>.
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
                  {approvalRequest.kind === 'destructive' ? <Trash2 size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                  <span>{approvalRequest.kind === 'destructive' ? 'Xóa canvas' : approvalRequest.kind === 'repair' ? 'Duyệt sửa prompt' : 'Duyệt & Chạy'}</span>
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
                    disabled={isCanvasLocked || isAiBusy}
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

          {isCanvasLocked && (
            <div className="copilot-locked-banner" role="status">
              <AlertCircle size={13} aria-hidden="true" />
              <span>Kết nối dự án Google Flow hoặc chọn Làm việc Cục bộ (Offline) để trò chuyện với AI Director.</span>
            </div>
          )}

          {/* Ô nhập kịch bản (vẫn mở khóa khi workflow đang render) */}
          <div className="copilot-textarea-wrapper">
            <textarea
              ref={textareaRef}
              className="copilot-pure-textarea"
              aria-label="Nhập yêu cầu cho AI Director"
              aria-expanded={slashPopupOpen}
              aria-controls={slashPopupOpen ? 'director-slash-skill-listbox' : undefined}
              aria-activedescendant={
                slashPopupOpen && filteredSlashOptions[safeSlashIndex]
                  ? 'director-slash-opt-' + filteredSlashOptions[safeSlashIndex].command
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
              }}
              onClick={(e) => setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
              onKeyUp={(e) => setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
              onSelect={(e) => setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
              onKeyDown={handleKeyDown}
              onPaste={(event) => {
                if (isCanvasLocked || isAiBusy) return;
                const files = Array.from(event.clipboardData.files);
                if (files.some(f => classifyDirectorMedia(f))) {
                  event.preventDefault();
                  const text = event.clipboardData.getData('text/plain');
                  if (text) {
                    const field = event.currentTarget;
                    const start = field.selectionStart ?? prompt.length;
                    const end = field.selectionEnd ?? start;
                    setPrompt(previous => previous.slice(0, start) + text + previous.slice(end));
                    setCaretPos(start + text.length);
                  }
                  processFiles(files);
                }
              }}
              placeholder={runStatus === 'running' ? 'Hỏi AI Director (workflow đang chạy — vẫn chat và kiểm tra tiến độ được)...' : 'Hỏi AI Director... (gõ / để chọn skill)'}
              disabled={isCanvasLocked || isAiBusy}
            />
          </div>

          {prompt.length >= 10000 && (
            <div className="director-chat-input-size" role="status">
              {prompt.length.toLocaleString('vi-VN')} ký tự · {Math.ceil(directorTextBytes(prompt) / 1024)} KiB · giới hạn văn bản cục bộ 512 KiB; giới hạn model có thể thấp hơn.
            </div>
          )}

          {/* Thanh công cụ dưới cùng của composer */}
          <div className="copilot-composer-controls">
            <div className="composer-left-tools">
              <button
                type="button"
                className="composer-ghost-btn"
                disabled={isCanvasLocked || isAiBusy}
                onClick={() => fileInputRef.current?.click()}
                title="Đính kèm tệp (+)"
                aria-label="Đính kèm tệp"
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="composer-ghost-btn composer-slash-btn"
                disabled={isCanvasLocked || isAiBusy}
                onClick={handleInsertSlash}
                title="Chọn kỹ năng đạo diễn (/)"
                aria-label="Mở danh sách kỹ năng AI"
              >
                /
              </button>

              <div className="composer-model-selector" ref={modelDropdownRef}>
                <button
                  type="button"
                  className="composer-model-trigger"
                  disabled={isCanvasLocked || isAiBusy}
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
                disabled={isAiBusy}
                title={fullAutopilot
                  ? 'Full Autopilot ĐANG BẬT: AI mở toàn bộ công cụ và tự duyệt chạy render (xóa canvas vẫn cần bạn xác nhận)'
                  : 'Bật Full Autopilot (tự duyệt chạy render; thao tác xóa canvas vẫn yêu cầu xác nhận)'}
              >
                <Zap size={12} aria-hidden="true" />
                <span className="composer-autopilot-label">Autopilot</span>
                <span className="composer-autopilot-dot" aria-hidden="true" />
              </button>
            </div>

            <div className="composer-right-tools">
              {dockPosition === 'bottom' && (
                <button
                  type="button"
                  className="director-chat-toggle composer-ghost-btn"
                  aria-label={chatVisible ? 'Ẩn hội thoại AI Director' : 'Hiện hội thoại AI Director'}
                  aria-pressed={chatVisible}
                  title={chatVisible ? 'Ẩn hội thoại' : 'Hiện hội thoại'}
                  onClick={() => setChatVisible(visible => !visible)}
                >
                  {chatVisible ? <EyeOff size={15} aria-hidden="true" /> : <MessageSquare size={15} aria-hidden="true" />}
                </button>
              )}
              {agentStatus === 'running' ? (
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
                  className={`composer-round-submit ${(prompt.trim() || attachedFiles.some((f) => f.supported)) && !hasUnsupportedAttachments ? 'ready' : ''}`}
                  onClick={() => void handleSend()}
                  disabled={(!prompt.trim() && !attachedFiles.some((f) => f.supported)) || hasUnsupportedAttachments || isCanvasLocked || isAiBusy}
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
