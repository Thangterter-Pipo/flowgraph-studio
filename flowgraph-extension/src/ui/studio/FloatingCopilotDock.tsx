import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import './copilotCompact.css';
import './museComposerSkin.css';
import './directorChatSurface.css';
import { DirectorExecutionTrace, publicToolFields } from './DirectorExecutionTrace';
import type { AgentStreamTool } from '../../agent/streamTypes';
import { useDirectorStream } from './useDirectorStream';
import { useDirectorFollowScroll } from './useDirectorFollowScroll';
import type { FlowEdge, FlowNode, RunStatus } from './model';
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
import { extractDocxContent, looksLikeVideoScriptDocument, MAX_DOCX_FILE_BYTES } from '../../agent/docxText';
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
import { getLocale, t as translate, useLanguage, type AppLanguage } from '../i18n';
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
  onWorkflowTitleChange?: (title: string) => void;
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

function formatModelLabel(id: string, lang?: AppLanguage): string {
  const clean = (id || '').trim();
  if (!clean) return translate('Chọn model', 'Select model', undefined, lang);
  const slash = clean.indexOf('/');
  return slash >= 0 && slash < clean.length - 1 ? clean.slice(slash + 1) : clean;
}

const TOOL_LABELS: Record<string, readonly [string, string, string]> = {
  plan_video_workflow: ['lập kế hoạch video', 'Planning video workflow', 'Planned video workflow'],
  build_planned_video: ['dựng workflow theo kế hoạch', 'Building planned workflow', 'Built planned workflow'],
  build_workflow: ['dựng workflow lên canvas', 'Building workflow on canvas', 'Built workflow on canvas'],
  get_film_bible: ['đọc hồ sơ Film Bible', 'Reading Film Bible', 'Read Film Bible'],
  update_film_bible: ['cập nhật hồ sơ Film Bible', 'Updating Film Bible', 'Updated Film Bible'],
  get_production_state: ['đọc tiến độ sản xuất', 'Reading production state', 'Read production state'],
  get_production_handbook: ['tra cứu cẩm nang sản xuất', 'Consulting production handbook', 'Consulted production handbook'],
  load_director_skills: ['nạp kỹ năng đạo diễn', 'Loading director skills', 'Loaded director skills'],
  list_custom_skills: ['đọc kỹ năng tùy chỉnh', 'Listing custom skills', 'Listed custom skills'],
  save_custom_skill: ['lưu kỹ năng tùy chỉnh', 'Saving custom skill', 'Saved custom skill'],
  save_story_dna: ['lưu cấu trúc Story DNA', 'Saving Story DNA', 'Saved Story DNA'],
  clone_story_variation: ['tạo biến thể kịch bản', 'Creating script variation', 'Created script variation'],
  generate_reference_image: ['tạo ảnh tham chiếu', 'Generating reference image', 'Generated reference image'],
  get_available_nodes: ['đọc thư viện node', 'Reading node catalog', 'Read node catalog'],
  get_qc_repair_plan: ['lập kế hoạch sửa take', 'Planning take repair', 'Planned take repair'],
  get_visual_qc_report: ['xem báo cáo QC', 'Reading visual QC report', 'Read visual QC report'],
  get_quality_action_plan: ['kiểm tra kế hoạch chất lượng', 'Checking quality action plan', 'Checked quality action plan'],
  run_autonomous_qc: ['chấm điểm QC hình ảnh', 'Running visual QC', 'Completed visual QC'],
  plan_selective_repair: ['lập phương án sửa cảnh lỗi', 'Planning selective repair', 'Planned selective repair'],
  apply_selective_repair: ['áp dụng bản sửa cảnh lỗi', 'Applying selective repair', 'Applied selective repair'],
  get_master_sources: ['kiểm tra nguồn xuất master', 'Checking master sources', 'Checked master sources'],
  prepare_master: ['chuẩn bị bản master', 'Preparing master', 'Prepared master'],
  verify_master: ['hậu kiểm bản master', 'Verifying master', 'Verified master'],
  download_master: ['tải xuống bản master', 'Downloading master', 'Downloaded master'],
  get_current_graph: ['đọc trạng thái canvas', 'Reading canvas state', 'Read canvas state'],
  add_node: ['thêm node', 'Adding node', 'Added node'],
  import_chat_image: ['nhập ảnh từ chat', 'Importing chat image', 'Imported chat image'],
  upload_media_to_canvas: ['nạp media từ MCP vào canvas', 'Uploading media from MCP to canvas', 'Uploaded media from MCP to canvas'],
  update_node_config: ['cập nhật cấu hình node', 'Updating node configuration', 'Updated node configuration'],
  connect_nodes: ['nối node', 'Connecting nodes', 'Connected nodes'],
  disconnect_edge: ['gỡ đường nối', 'Disconnecting edge', 'Disconnected edge'],
  remove_node: ['xóa node', 'Removing node', 'Removed node'],
  clear_canvas: ['làm trống canvas', 'Clearing canvas', 'Cleared canvas'],
  auto_layout: ['sắp xếp lại canvas', 'Auto-laying out canvas', 'Auto-laid out canvas'],
  validate_graph: ['kiểm tra workflow', 'Validating workflow', 'Validated workflow'],
  list_workflow_templates: ['đọc danh sách mẫu quy trình', 'Listing workflow templates', 'Listed workflow templates'],
  inspect_workflow_template: ['xem chi tiết mẫu quy trình', 'Inspecting workflow template', 'Inspected workflow template'],
  apply_workflow_template: ['áp dụng mẫu quy trình lên canvas', 'Applying workflow template to canvas', 'Applied workflow template to canvas'],
  save_workflow_template: ['lưu mẫu quy trình', 'Saving workflow template', 'Saved workflow template'],
  update_workflow_template: ['cập nhật mẫu quy trình', 'Updating workflow template', 'Updated workflow template'],
  delete_workflow_template: ['xóa mẫu quy trình', 'Deleting workflow template', 'Deleted workflow template'],
  request_render_approval: ['chuẩn bị đề xuất render', 'Preparing render approval', 'Prepared render approval'],
  analyze_youtube_video: ['phân tích video YouTube', 'Analyzing YouTube video', 'Analyzed YouTube video'],
  trigger_render: ['khởi chạy render', 'Starting render', 'Started render'],
  get_run_status: ['kiểm tra tiến độ', 'Checking run status', 'Checked run status'],
  cancel_render: ['dừng render', 'Stopping render', 'Stopped render'],
};

function compactText(value: unknown, maxLength = 220): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function toolCallLabel(toolName?: string, lang?: AppLanguage): string {
  const entry = toolName ? TOOL_LABELS[toolName] : undefined;
  return translate(
    `Đang ${entry ? entry[0] : 'xử lý công cụ'}`,
    entry ? entry[1] : 'Running tool',
    undefined,
    lang,
  );
}

function toolResultLabel(toolName?: string, lang?: AppLanguage): string {
  const entry = toolName ? TOOL_LABELS[toolName] : undefined;
  return translate(
    `Đã ${entry ? entry[0] : 'xử lý công cụ'}`,
    entry ? entry[2] : 'Finished tool',
    undefined,
    lang,
  );
}

function statusLabel(status: AgentStatus, lang?: AppLanguage): string {
  switch (status) {
    case 'running': return translate('Đang xử lý', 'Processing', undefined, lang);
    case 'awaiting_approval': return translate('Chờ xác nhận', 'Awaiting approval', undefined, lang);
    case 'rendering': return translate('Đang render', 'Rendering', undefined, lang);
    case 'success': return translate('Hoàn tất', 'Done', undefined, lang);
    case 'error': return translate('Có lỗi', 'Error', undefined, lang);
    case 'aborted': return translate('Đã dừng', 'Stopped', undefined, lang);
    default: return translate('Sẵn sàng', 'Ready', undefined, lang);
  }
}

export function publicStepTitle(step: AgentStep, lang?: AppLanguage): string {
  if (step.type === 'thought') {
    if (step.title.startsWith('Director OS · chat')) return translate('Đang suy luận', 'Thinking', undefined, lang);
    if (step.title.startsWith('Director OS · production')) return translate('Đang lên kịch bản & cấu trúc workflow', 'Planning script & workflow structure', undefined, lang);
    if (step.title.startsWith('Director OS · repair')) return translate('Đang chẩn đoán lỗi workflow', 'Diagnosing workflow issues', undefined, lang);
    if (step.title.startsWith('Director OS · inspect')) return translate('Đang phân tích yêu cầu', 'Analyzing request', undefined, lang);
    if (step.title.startsWith('Director OS · execute')) return translate('Đang chuẩn bị thực thi workflow', 'Preparing workflow execution', undefined, lang);
    return translate('Đang suy luận', 'Thinking', undefined, lang);
  }
  if (step.type === 'tool_call') return toolCallLabel(step.toolName, lang);
  if (step.type === 'tool_result') return toolResultLabel(step.toolName, lang);
  if (step.type === 'approval_required') return translate('Cần bạn xác nhận trước khi render', 'Confirmation needed before rendering', undefined, lang);
  if (step.type === 'render_started') return translate('Đã khởi chạy render', 'Render started', undefined, lang);
  if (step.type === 'error') return translate('Có lỗi khi thực hiện tác vụ', 'Error executing task', undefined, lang);
  return translate('Đã hoàn tất quy trình', 'Workflow completed', undefined, lang);
}

export function publicStepDetails(step: AgentStep, lang?: AppLanguage): string {
  if (step.type === 'thought') {
    if (step.title.startsWith('Director OS · chat')) return translate('Đang suy luận', 'Thinking', undefined, lang);
    if (step.title.startsWith('Director OS · production')) return translate('Đang lên kịch bản & cấu trúc workflow', 'Planning script & workflow structure', undefined, lang);
    if (step.title.startsWith('Director OS · repair')) return translate('Đang chẩn đoán lỗi workflow', 'Diagnosing workflow issues', undefined, lang);
    if (step.title.startsWith('Director OS · inspect')) return translate('Đang phân tích yêu cầu', 'Analyzing request', undefined, lang);
    if (step.title.startsWith('Director OS · execute')) return translate('Đang chuẩn bị thực thi workflow', 'Preparing workflow execution', undefined, lang);
    if (/youtube|storyboard/i.test(step.title)) return translate('Đang phân tích video YouTube', 'Analyzing YouTube video', undefined, lang);
    if (step.title.includes('Autopilot tự động chấp thuận')) return translate('Đang tự động duyệt bước thực thi', 'Auto-approving execution step', undefined, lang);
    return '';
  }
  if (step.type === 'tool_result') {
    const result = step.toolResult as Record<string, unknown> | undefined;
    if (step.toolName === 'clear_canvas') {
      if (result?.cancelled) return translate('Canvas được giữ nguyên theo lựa chọn của bạn.', 'Canvas kept unchanged per your choice.', undefined, lang);
      if (result?.changed === false) return translate('Canvas đã trống, không có dữ liệu nào bị thay đổi.', 'Canvas is already empty; nothing was changed.', undefined, lang);
      if (result?.success) {
        return translate(
          'Đã xóa {nodes} node và {edges} đường nối. Bạn có thể hoàn tác bằng Ctrl+Z.',
          'Removed {nodes} nodes and {edges} edges. You can undo with Ctrl+Z.',
          { nodes: Number(result.removedNodeCount ?? 0), edges: Number(result.removedEdgeCount ?? 0) },
          lang,
        );
      }
    }
    return '';
  }
  if (step.type === 'tool_call') return toolCallLabel(step.toolName, lang);
  if (step.type === 'error') return compactText(step.details) || translate('Vui lòng kiểm tra lại yêu cầu hoặc thử lại.', 'Please check your request or try again.', undefined, lang);
  if (step.type === 'success') return compactText(step.details) || translate('Đã hoàn tất xử lý.', 'Completed.', undefined, lang);
  if (step.type === 'approval_required') return translate('Kiểm tra nội dung và xác nhận khi bạn đã sẵn sàng.', 'Review the details and confirm when ready.', undefined, lang);
  if (step.type === 'render_started') return compactText(step.details) || translate('Quá trình render đang được thực hiện.', 'Rendering is in progress.', undefined, lang);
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
  onWorkflowTitleChange,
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
  const { lang, t } = useLanguage();
  const locale = getLocale(lang);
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
    onWorkflowTitleChange,
    onFitView,
    onBeforeGraphMutation,
    onRunWorkflow,
    onCancelRun,
  });
  useEffect(() => {
    studioCallbacksRef.current = {
      setNodes,
      setEdges,
      onWorkflowTitleChange,
      onFitView,
      onBeforeGraphMutation,
      onRunWorkflow,
      onCancelRun,
    };
  }, [setNodes, setEdges, onWorkflowTitleChange, onFitView, onBeforeGraphMutation, onRunWorkflow, onCancelRun]);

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
        onWorkflowTitleChange: (title: string) => {
          if (isOwner()) studioCallbacksRef.current.onWorkflowTitleChange?.(title);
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
              summary: translate(
                '⚡ MCP Full Access tự động duyệt: {summary}',
                '⚡ MCP Full Access auto-approved: {summary}',
                { summary: summarizeMcpPayload(request.title || request.summary || translate('Thao tác MCP', 'MCP action'), 140) },
              ),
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
        ? translate('File DOCX quá 50 MB.', 'DOCX file exceeds 50 MB.')
        : translate('Tài liệu quá {size}.', 'Document exceeds {size}.', { size: formatMiB(MAX_DIRECTOR_TEXT_FILE_BYTES) });
      const unsupportedReason = classified?.error
        || (tooLarge ? tooLargeReason : !classified && !isDocument
          ? translate(
            'Định dạng không hỗ trợ. Chọn ảnh, video, audio hoặc TXT/MD/JSON/CSV/DOCX.',
            'Unsupported format. Choose image, video, audio, or TXT/MD/JSON/CSV/DOCX.',
          )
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
            ? { ...f, supported: false, unsupportedReason: translate('Không thể đọc tài liệu.', 'Unable to read document.') } : f));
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
                ? {
                  ...f,
                  supported: false,
                  unsupportedReason: translate(
                    'Văn bản trong DOCX vượt {size}.',
                    'Text inside DOCX exceeds {size}.',
                    { size: formatMiB(MAX_DIRECTOR_TEXT_BYTES) },
                  ),
                }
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
              ? { ...f, supported: false, unsupportedReason: error instanceof Error ? error.message : translate('Không thể đọc file DOCX.', 'Unable to read DOCX file.') }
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
          unsupportedReason: translate(
            'Tối đa {max} tệp media mỗi lần gửi.',
            'Maximum {max} media files per message.',
            { max: DIRECTOR_MEDIA_LIMITS.maxFiles },
          ),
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
      setFeedback(translate('Vui lòng gỡ tệp không hỗ trợ trước khi gửi.', 'Please remove unsupported files before sending.'));
      return;
    }
    const rawPrompt = overridePrompt ?? prompt;
    const mediaInputs = attachedFiles.filter(f => f.supported && f.file)
      .map(f => ({ file: f.file!, kind: f.type as 'image' | 'video' | 'audio' }));
    const pendingDocs = attachedFiles.some(f => f.supported && f.type === 'document' && f.textContent === undefined);
    if (pendingDocs) {
      setFeedback(translate('Tài liệu đang được đọc, hãy gửi lại sau khi đọc xong.', 'Document is still loading, please send again once ready.'));
      return;
    }
    if (
      directorTextBytes(rawPrompt)
      + attachedFiles
        .filter(f => f.supported && f.type === 'document')
        .reduce((sum, f) => sum + directorTextBytes(f.textContent ?? ''), 0)
      > MAX_DIRECTOR_TEXT_BYTES
    ) {
      setFeedback(translate(
        'Tổng văn bản vượt giới hạn cục bộ {size}. Hãy rút gọn hoặc chia thành các phần theo nhiệm vụ. Nội dung chưa được gửi và vẫn nằm trong ô nhập.',
        'Total text exceeds the local limit of {size}. Please shorten or split into smaller tasks. Your message was not sent and remains in the input.',
        { size: formatMiB(MAX_DIRECTOR_TEXT_BYTES) },
      ));
      return;
    }

    let mediaParts: Awaited<ReturnType<typeof prepareDirectorMedia>> = [];
    if (mediaInputs.length) {
      const controller = new AbortController();
      mediaPreparationAbortRef.current = controller;
      setAgentStatus('running');
      setFeedback(translate('Đang trích dữ liệu ảnh/video/audio thật để gửi AI…', 'Preparing media data for AI…'));
      try {
        mediaParts = await prepareDirectorMedia(mediaInputs, controller.signal);
        if (controller.signal.aborted) return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setAgentStatus('error');
        setFeedback(error instanceof Error ? error.message : translate('Không thể chuẩn bị media để gửi AI.', 'Failed to prepare media for AI.'));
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
    const rawDocContent = attachedFiles
      .filter((f) => f.supported && f.textContent)
      .map((f) => f.textContent as string)
      .join('\n\n');
    const isScriptDocAttached = Boolean(rawDocContent) && looksLikeVideoScriptDocument(rawDocContent);
    const docTexts = attachedFiles
      .filter((f) => f.supported && f.textContent)
      .map((f) => `--- Tài liệu đính kèm: ${f.name} ---\n${f.textContent}`)
      .join('\n\n');
    const autoScriptRequest = !currentTurnRequest && isScriptDocAttached
      ? (turnImageAttachments.length > 0
        ? 'Tạo và dựng workflow video hoàn chỉnh trên canvas từ tài liệu kịch bản và ảnh tham chiếu đính kèm (chỉ dựng workflow và validate_graph, không render). Bắt buộc gọi import_chat_image để nhập các ảnh đính kèm thành node uploadImage trước rồi gắn trực tiếp nodeId vào entities[].referenceNodeId (đối chiếu đúng thẻ [Ảnh: <tên_file>] trong từng phân cảnh), không tạo mới DNA Sheet/Hero Ref hay entity bối cảnh; giữ nguyên văn nội dung prompt và lời thoại từng phân cảnh trong tài liệu; tối đa 3 strict entityIds mỗi cảnh; dùng strategy="reference" và boundary="hard_cut" (không crossfade nếu cảnh có lời thoại).'
        : 'Tạo và dựng workflow video hoàn chỉnh trên canvas từ tài liệu kịch bản đính kèm (chỉ dựng workflow và validate_graph, không render); giữ nguyên văn nội dung prompt và lời thoại từng phân cảnh trong tài liệu.')
      : '';
    if (autoScriptRequest) {
      currentTurnRequest = autoScriptRequest;
    }
    if (docTexts) {
      const scriptDocGuidance = isScriptDocAttached
        ? ' — Đây là tài liệu kịch bản/prompt phân cảnh: giữ NGUYÊN VĂN mô tả và lời thoại từng cảnh, đối chiếu chính xác thẻ [Ảnh: <tên_file>] với ảnh đính kèm, nhập ảnh bằng import_chat_image trước plan_video_workflow và gắn entities[].referenceNodeId (không tạo DNA Sheet/Hero Ref mới hay entity bối cảnh).'
        : '';
      const prefixedDocTexts =
        `[Nội dung gốc đầy đủ của tài liệu đính kèm — khi được yêu cầu trình bày hoặc dùng prompt, trích NGUYÊN VĂN, không tóm tắt/viết lại trừ khi người dùng yêu cầu${scriptDocGuidance}]\n`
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
      const imageNote = `[Ảnh người dùng đính kèm trong chat: ${imageManifest}. Khi dựng workflow dùng ảnh này, BẮT BUỘC gọi công cụ import_chat_image (với attachmentId hoặc index) TRƯỚC plan_video_workflow để tạo node uploadImage cục bộ hợp lệ rồi truyền nodeId trả về vào entities[].referenceNodeId (đối chiếu theo thẻ [Ảnh: <tên_file>] nếu có trong tài liệu; không tạo mới DNA Sheet/Hero Ref cho nhân vật đã có ảnh).]`;
      currentTurnRequest = currentTurnRequest ? `${currentTurnRequest}\n\n${imageNote}` : imageNote;
    }
    const routingUserRequest = rawPrompt.trim() || autoScriptRequest || (mediaParts.length ? currentTurnRequest : '');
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
      || (sentImages.length > 0 ? '' : translate('Yêu cầu mới', 'New request'));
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
    setFeedback(translate('Đang suy luận', 'Thinking'));
    agentMutationSnapshotTakenRef.current = false;
    approvalRunModeOverrideRef.current = null;
    const autopilotAtSend = fullAutopilot;
    const noRenderAtSend = isExplicitNoRenderPrompt(routingUserRequest);

    let lastStreamedText = '';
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
        onStream: update => {
          if (!owns()) return;
          if (update.text.trim()) lastStreamedText = update.text;
          streamPush(messageId, update);
        },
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
          } else if (step.type === 'tool_result') {
            setFeedback(translate('Đang tổng hợp phản hồi', 'Synthesizing response'));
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
      const streamedPrefix = String(res.summary || lastStreamedText).trim();
      const responseText = res.success
        ? String(res.summary || lastStreamedText || translate('Đã xử lý yêu cầu.', 'Request completed.')).trim()
        : String(res.error || translate('Không thể hoàn thành yêu cầu.', 'Unable to complete the request.')).trim();
      setChatHistory(previous => {
        const additions: DirectorMessage[] = [];
        if (!res.success && streamedPrefix && streamedPrefix !== responseText) {
          additions.push({ id: messageId + '-partial', role: 'assistant' as const, text: normalizeDirectorOutput(streamedPrefix, false) });
        }
        additions.push({ id: messageId + '-reply', role: 'assistant' as const, text: normalizeDirectorOutput(responseText, !res.success), error: !res.success });
        return [...previous, ...additions].slice(-40);
      });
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
      const text = err instanceof Error ? err.message : translate('Không thể thực thi Agent', 'Unable to execute Agent');
      const preserved = lastStreamedText.trim();
      setChatHistory(previous => {
        const additions: DirectorMessage[] = [];
        if (preserved && preserved !== text) {
          additions.push({ id: messageId + '-partial', role: 'assistant' as const, text: normalizeDirectorOutput(preserved, false) });
        }
        additions.push({ id: messageId + '-error', role: 'assistant' as const, text: normalizeDirectorOutput(text.slice(0, 800), true), error: true });
        return [...previous, ...additions].slice(-40);
      });
      setFeedback(null);
    }
  };

  const handleSend = async (overridePrompt?: string) => {
    if (sendTicketRef.current || isCanvasLocked || controlModeRef.current === 'mcp' || agentStatus === 'running' || agentStatus === 'awaiting_approval') return;
    if (attachedFiles.some(f => !f.supported)) {
      setFeedback(translate('Vui lòng gỡ tệp không hỗ trợ trước khi gửi.', 'Please remove unsupported files before sending.'));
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
        setFeedback(translate(
          'Đang bật chế độ MCP — chuyển sang Chat AI ở thanh trên để gửi prompt.',
          'MCP mode is active — switch to Chat AI in the top bar to send prompts.',
        ));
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
        { id: id + '-stopped', role: 'assistant' as const, text: translate('Đã dừng yêu cầu.', 'Request stopped.') }].slice(-40));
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
      ? translate('Đã xác nhận. Đang cập nhật canvas và lưu mốc hoàn tác...', 'Confirmed. Updating canvas and saving undo point...')
      : request.kind === 'repair'
        ? translate('Đã duyệt sửa prompt. Chưa render.', 'Prompt fix approved. Not rendering yet.')
        : modeOverride === 'keyframes'
          ? translate('Đã duyệt tạo ảnh Keyframe trước (0 credit video). Đang chạy Stage 1...', 'Approved Keyframe images first (0 video credits). Running Stage 1...')
          : translate('Đã duyệt render. AI Director sẽ thực thi đúng chế độ đã xác nhận.', 'Render approved. AI Director will execute in the confirmed mode.'));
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
      ? translate('Đã hủy. Canvas được giữ nguyên, không có dữ liệu nào bị xóa.', 'Cancelled. Canvas preserved; nothing was deleted.')
      : translate('Đã hủy yêu cầu render. Bạn có thể yêu cầu Agent chỉnh sửa lại các cảnh.', 'Render request cancelled. You can ask the Agent to revise the scenes.'));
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

  const activeModelLabel = formatModelLabel(currentModel, lang);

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
        title: latestStep ? publicStepTitle(latestStep, lang)
          : runStatus === 'running' ? t('Workflow đang chạy', 'Workflow running')
            : statusLabel(effectiveDisplayStatus, lang),
        detail: agentStatus === 'error' ? normalizeDirectorOutput(feedback || latestStep?.details || '', true, lang)
          : feedback || (latestStep ? publicStepDetails(latestStep, lang) : ''),
        runStatus,
        error: runError?.message || runError?.code || '',
        awaitingApproval: Boolean(approvalRequest),
      },
    }));
  }, [agentStatus, effectiveDisplayStatus, latestStep, feedback, runStatus, runError, approvalRequest, lang, t]);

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
        title={t('Kéo để chỉnh chiều cao khung AI Director', 'Drag to resize AI Director panel height')}
        aria-label={t('Thay đổi kích thước khung AI Director', 'Resize AI Director panel')}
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
            <span>{t('Thả tệp để đính kèm cho AI Director', 'Drop files to attach for AI Director')}</span>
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
              <span className={'director-chat-status is-' + effectiveDisplayStatus} aria-label={t('Trạng thái AI', 'AI status')}>
                {statusLabel(effectiveDisplayStatus, lang)}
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
              title={t('Thu gọn xuống thanh nhập', 'Collapse to input bar')}
              aria-label={t('Thu gọn lịch sử hội thoại', 'Collapse conversation history')}
            >
              <ChevronDown size={15} aria-hidden="true" />
            </button>

            {showConfirmClear ? (
              <div className="director-clear-confirm-group" role="group" aria-label={isMcpMode ? t('Xác nhận xóa log MCP', 'Confirm clear MCP logs') : t('Xác nhận xóa hội thoại', 'Confirm clear conversation')}>
                <button
                  type="button"
                  className="director-clear-confirm-btn is-danger"
                  aria-label={isMcpMode ? t('Xác nhận xóa log MCP', 'Confirm clear MCP logs') : t('Xác nhận xóa hội thoại', 'Confirm clear conversation')}
                  onClick={() => handleClearChat()}
                >
                  {t('Xóa hết?', 'Clear all?')}
                </button>
                <button
                  type="button"
                  className="director-clear-confirm-btn"
                  aria-label={t('Hủy xóa hội thoại', 'Cancel clear conversation')}
                  onClick={() => setConfirmClearChat(false)}
                >
                  {t('Hủy', 'Cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="director-dock-icon-btn"
                onClick={() => setConfirmClearChat(true)}
                disabled={isAiBusy || (isMcpMode ? mcpLogs.length === 0 : chatHistory.length === 0)}
                title={isMcpMode ? t('Xóa log MCP', 'Clear MCP logs') : t('Xóa hội thoại', 'Clear conversation')}
                aria-label={isMcpMode ? t('Xóa log MCP', 'Clear MCP logs') : t('Xóa hội thoại', 'Clear conversation')}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        {/* Keep the conversation mounted so hiding it preserves interactive details. */}
        <div className="copilot-panel-content" aria-label={t('Hội thoại AI Director', 'AI Director conversation')}>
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
                    <p>{t('Giao mục tiêu, tạo workflow hoặc kiểm tra chất lượng dự án.', 'Set a goal, build a workflow, or inspect project quality.')}</p>
                  </div>
                )}
                {chatHistory.map((message, msgIndex) => (
                  <React.Fragment key={message.id}>
                    <div className={'director-chat-message director-chat-' + message.role + (message.error ? ' is-error' : '')}>
                      <span className="director-chat-speaker">{message.role === 'user' ? t('Bạn', 'You') : <><Sparkles size={12} aria-hidden="true" />AI Director</>}</span>
                      {message.images && message.images.length > 0 && (
                        <div className="director-chat-image-grid" aria-label={t('Ảnh đã gửi', 'Sent images')}>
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
                              aria-label={t('Sao chép tin nhắn', 'Copy message')}
                              onClick={() => void handleCopyMessage(message.id, message.text)}
                            >
                              {copiedMessageId === message.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              <span>{copiedMessageId === message.id ? t('Đã chép', 'Copied') : t('Sao chép', 'Copy')}</span>
                            </button>
                            <button
                              type="button"
                              className="director-msg-action-btn"
                              aria-label={t('Dùng lại tin nhắn', 'Reuse message')}
                              disabled={Boolean(isCanvasLocked || isAiBusy)}
                              onClick={() => applyPromptAndFocus(message.text)}
                            >
                              <CornerUpLeft size={12} aria-hidden="true" />
                              <span>{t('Sửa & dùng lại', 'Edit & reuse')}</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={`director-msg-action-btn${copiedMessageId === message.id ? ' is-copied' : ''}`}
                              aria-label={t('Sao chép phản hồi', 'Copy response')}
                              onClick={() => void handleCopyMessage(message.id, message.text)}
                            >
                              {copiedMessageId === message.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              <span>{copiedMessageId === message.id ? t('Đã chép', 'Copied') : t('Sao chép', 'Copy')}</span>
                            </button>
                            {msgIndex === lastAssistantIndex && lastUserBeforeLastAssistant && (
                              <button
                                type="button"
                                className="director-msg-action-btn is-retry"
                                aria-label={t('Thử lại yêu cầu gần nhất', 'Retry last request')}
                                disabled={Boolean(isCanvasLocked || isAiBusy)}
                                onClick={() => void handleSend(lastUserBeforeLastAssistant.rawPrompt || lastUserBeforeLastAssistant.text)}
                              >
                                <RotateCcw size={12} aria-hidden="true" />
                                <span>{t('Thử lại', 'Retry')}</span>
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
                        <span className="director-chat-speaker"><Sparkles size={12} aria-hidden="true" />AI Director · {streamDraft.phase === 'receiving' ? t('Đang trả lời', 'Responding') : t('Đang xử lý', 'Processing')}</span>
                        <div className="director-chat-text"><DirectorChatContent text={streamDraft.text} streaming={streamDraft.phase === 'receiving'} /></div>
                      </div>
                    )}
                  </React.Fragment>
                ))}
                {(() => {
                  const isActiveStream = Boolean(streamDraft && streamDraft.messageId === activeMessageId && streamDraft.phase === 'receiving');
                  const activeStreamTool = isActiveStream && streamDraft && streamDraft.tools.length > 0
                    ? streamDraft.tools[streamDraft.tools.length - 1]
                    : null;
                  const isStreamingProseOnly = Boolean(isActiveStream && streamDraft?.text && !activeStreamTool);
                  const showProgressRow =
                    (agentStatus === 'running' && !isStreamingProseOnly)
                    || ((effectiveDisplayStatus === 'rendering' || agentStatus === 'error') && Boolean(feedback));
                  if (!showProgressRow) return null;
                  const runningLabel = activeStreamTool
                    ? toolCallLabel(activeStreamTool.name, lang)
                    : (feedback || t('Đang suy luận', 'Thinking')).replace(/(?:…|\.{3})$/u, '');
                  return (
                    <div
                      className={`director-chat-progress ${agentStatus === 'running' ? 'is-thinking' : ''}`}
                      role="status"
                      aria-live="polite"
                    >
                      {agentStatus === 'running'
                        ? <Sparkles size={12} className="director-thinking-icon" aria-hidden="true" />
                        : agentStatus === 'error'
                          ? <AlertCircle size={12} aria-hidden="true" />
                          : <Film size={12} aria-hidden="true" />}
                      <span className={agentStatus === 'running' ? 'director-thinking-label' : undefined}>
                        {agentStatus === 'running' ? runningLabel : (feedback || t('Đang suy luận', 'Thinking'))}
                      </span>
                      {agentStatus === 'running' && (
                        <span className="director-thinking-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                    </div>
                  );
                })()}
                  </>
                )}
              </div>
            </div>
            {!chatFollowing && (
              <div className="director-follow-bar">
                <button type="button" className="director-follow-latest" onClick={resumeChatScroll}>
                  <ChevronDown size={13} aria-hidden="true" />{t('Về tin nhắn mới nhất', 'Jump to latest')}
                </button>
              </div>
            )}
          </section>

          {(feedback || agentStatus === 'running') && !effectiveChatVisible && (() => {
            const isActiveStream = Boolean(streamDraft && streamDraft.messageId === activeMessageId && streamDraft.phase === 'receiving');
            const activeStreamTool = isActiveStream && streamDraft && streamDraft.tools.length > 0
              ? streamDraft.tools[streamDraft.tools.length - 1]
              : null;
            const collapsedLabel = agentStatus === 'running'
              ? (activeStreamTool
                ? toolCallLabel(activeStreamTool.name, lang)
                : isActiveStream && streamDraft?.text
                  ? t('Đang trả lời', 'Responding')
                  : (feedback || t('Đang suy luận', 'Thinking')).replace(/(?:…|\.{3})$/u, ''))
              : (feedback || t('Đang suy luận', 'Thinking'));
            return (
              <div className={`copilot-inline-status ${agentStatus === 'running' ? 'is-thinking' : ''}`} role="status" aria-live="polite">
                <Sparkles
                  size={12}
                  className={agentStatus === 'running' ? 'copilot-sparkle-glyph director-thinking-icon' : 'copilot-sparkle-glyph'}
                  aria-hidden="true"
                />
                <span className={`copilot-status-message ${agentStatus === 'running' ? 'director-thinking-label' : ''}`}>
                  {collapsedLabel}
                </span>
                {agentStatus === 'running' && (
                  <span className="director-thinking-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
                {feedback && agentStatus !== 'running' && (
                  <button
                    type="button"
                    className="copilot-dismiss-btn"
                    onClick={() => setFeedback(null)}
                    title={t('Đóng thông báo', 'Dismiss notice')}
                    aria-label={t('Đóng thông báo', 'Dismiss notice')}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })()}

          {runError && (
            <div className="copilot-inline-error" role="alert">
              <AlertCircle size={13} aria-hidden="true" />
              <span>{runError.message || runError.code || t('Lỗi quy trình', 'Workflow error')}</span>
            </div>
          )}

          {approvalRequest && (
            <div className={`copilot-approval-card ${approvalRequest.kind === 'destructive' ? 'is-destructive' : ''}`} role="dialog" aria-labelledby="approval-title">
              <div className="approval-card-header">
                <div className="approval-card-title-group">
                  {approvalRequest.kind === 'destructive' ? <Trash2 size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
                  <h4 id="approval-title">{approvalRequest.title || t('Duyệt Kịch Bản & Quy Trình Render', 'Approve Script & Render Workflow')}</h4>
                </div>
                {approvalRequest.kind === 'destructive' ? (
                  <span className="approval-danger-tag">{t('Thay đổi canvas', 'Canvas change')}</span>
                ) : (
                  <span className="approval-credits-tag">
                    {approvalRequest.estimatedCredits?.trim() || t('Chưa xác định', 'Unknown')}
                  </span>
                )}
              </div>

              {approvalRequest.kind === 'destructive' ? (
                <p className="approval-card-summary approval-destructive-summary">
                  {approvalRequest.summary?.trim() ? (
                    approvalRequest.summary
                  ) : lang === 'en' ? (
                    <>
                      This action will delete <strong>{approvalRequest.nodeCount} nodes</strong> and <strong>{approvalRequest.edgeCount} edges</strong>.
                    </>
                  ) : (
                    <>
                      Thao tác này sẽ xóa <strong>{approvalRequest.nodeCount} node</strong> và <strong>{approvalRequest.edgeCount} dây nối</strong>.
                    </>
                  )}
                  <span className="approval-undo-hint"> {t('Có thể hoàn tác bằng Ctrl+Z.', 'You can undo with Ctrl+Z.')}</span>
                </p>
              ) : (
                <>
                  <p className="approval-card-summary">{approvalRequest.summary}</p>
                  <div className="approval-scope-row">
                    <span className="approval-scope-chip">
                      {approvalRequest.kind === 'repair'
                        ? t('Phạm vi: Sửa prompt (chưa render)', 'Scope: Prompt fix (no render yet)')
                        : approvalRequest.mode === 'restart'
                          ? t('Phạm vi: Chạy lại từ đầu', 'Scope: Restart from scratch')
                          : t('Phạm vi: Chạy tiếp (tái sử dụng cache)', 'Scope: Continue (reuse cache)')}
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
                    <span>{t('Phân cảnh đã thiết kế ({count})', 'Designed scenes ({count})', { count: approvalRequest.scenes?.length || 0 })}</span>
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
                  <span>{t('{count} node', '{count} nodes', { count: approvalRequest.nodeCount })}</span>
                  <span>·</span>
                  <span>{t('{count} đường nối', '{count} edges', { count: approvalRequest.edgeCount })}</span>
                  <span>·</span>
                  {approvalValidation?.valid ? (
                    <span className="approval-valid-ok">{t('Đồ thị hợp lệ', 'Valid graph')}</span>
                  ) : (
                    <span className="approval-valid-err">
                      {t('Đồ thị có {count} lỗi cần kiểm tra', 'Graph has {count} error(s) to check', { count: approvalValidation?.errorCount || 1 })}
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
                  {approvalRequest.kind === 'destructive' || approvalRequest.kind === 'repair'
                    ? t('Giữ nguyên', 'Keep as is')
                    : t('Chỉnh sửa', 'Edit')}
                </button>
                {canApproveKeyframesFirst && (
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    disabled={approvalSubmitting}
                    onClick={() => void handleApproveApproval('keyframes')}
                  >
                    <span>{t('Duyệt & Tạo Keyframe', 'Approve & Generate Keyframes')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`fg-btn ${approvalRequest.kind === 'destructive' ? 'fg-btn-danger' : 'fg-btn-primary'}`}
                  disabled={approvalSubmitting}
                  onClick={() => void handleApproveApproval()}
                >
                  {approvalRequest.kind === 'destructive'
                    ? (/thay thế|replace/i.test(approvalRequest.title || '') || /^(?:thay|replace)\b/i.test((approvalRequest.summary || '').trim())
                        ? <Layers size={12} aria-hidden="true" />
                        : <Trash2 size={12} aria-hidden="true" />)
                    : <Play size={12} aria-hidden="true" />}
                  <span>
                    {approvalRequest.kind === 'destructive'
                      ? (/thay thế|replace/i.test(approvalRequest.title || '') || /^(?:thay|replace)\b/i.test((approvalRequest.summary || '').trim())
                          ? t('Thay thế workflow', 'Replace workflow')
                          : t('Xóa canvas', 'Clear canvas'))
                      : approvalRequest.kind === 'repair'
                        ? t('Duyệt sửa prompt', 'Approve prompt fix')
                        : t('Duyệt & Chạy', 'Approve & Run')}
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
              <span>{runFeedback || t('Workflow đang chạy trên Google Flow…', 'Workflow is running on Google Flow…')}</span>
            </span>
            {onCancelRun && (
              <button
                type="button"
                className="director-stop-workflow-btn"
                onClick={onCancelRun}
                title={t('Dừng chạy Workflow', 'Stop Workflow')}
                aria-label={t('Dừng chạy Workflow', 'Stop Workflow')}
              >
                <Square size={10} fill="currentColor" aria-hidden="true" />
                <span>{t('Dừng chạy Workflow', 'Stop Workflow')}</span>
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
                      aria-label={t('Xem trước video {name}', 'Preview video {name}', { name: file.name })} className="chip-preview-video" />
                  ) : file.type === 'video' ? (
                    <VideoIcon size={12} className="chip-type-icon" aria-hidden="true" />
                  ) : file.type === 'audio' && file.previewUrl ? (
                    <audio src={file.previewUrl} preload="metadata" controls
                      aria-label={t('Nghe thử audio {name}', 'Preview audio {name}', { name: file.name })} className="chip-preview-audio" />
                  ) : file.type === 'audio' ? (
                    <Music size={12} className="chip-type-icon" aria-hidden="true" />
                  ) : (
                    <FileText size={12} className="chip-type-icon" aria-hidden="true" />
                  )}
                  <span className="chip-filename" title={file.unsupportedReason
                    || (file.type === 'video' ? t('AI nhận 3 frame mẫu; âm thanh video không được gửi.', 'AI receives 3 sample frames; video audio is not sent.')
                      : file.type === 'audio' ? t('Chỉ model/gateway hỗ trợ input_audio mới nghe được.', 'Only models/gateways supporting input_audio can hear audio.')
                        : file.name)}>
                    {file.supported ? file.name : t('Không hỗ trợ: {name}', 'Unsupported: {name}', { name: file.name })}
                  </span>
                  <button
                    type="button"
                    className="chip-remove-btn"
                    disabled={isChatDisabled}
                    onClick={() => handleRemoveFile(file.id)}
                    title={t('Xóa tệp', 'Remove file')}
                    aria-label={t('Xóa tệp {name}', 'Remove file {name}', { name: file.name })}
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
                file.name + ': ' + (file.unsupportedReason || t('Không hỗ trợ', 'Unsupported'))).join(' · ')}
            </div>
          )}

          {rememberedDocs.length > 0 && (
            <div className="director-chat-input-size director-remembered-docs" role="status">
              <span>{t('📚 AI đang nhớ: {names}', '📚 AI remembers: {names}', { names: rememberedDocs.map(d => d.name).join(', ') })}</span>
              <button
                type="button"
                className="composer-ghost-btn"
                title={t('Quên tài liệu đã nhớ', 'Forget remembered documents')}
                disabled={isAiBusy || isMcpMode}
                onClick={() => {
                  setRememberedDocs([]);
                  void clearDirectorDocs(historyProjectRef.current);
                }}
              >
                {t('Quên', 'Forget')}
              </button>
            </div>
          )}

          {slashPopupOpen && slashMatch && (
            <div
              id="director-slash-skill-listbox"
              role="listbox"
              aria-label={t('Chọn kỹ năng AI', 'Select AI skill')}
              className="composer-slash-popup"
            >
              <div className="composer-slash-header">
                <span>{t('Kỹ năng AI', 'AI Skills')}</span>
                <span>{t('↑↓ chọn · Enter/Tab chèn · Esc đóng', '↑↓ navigate · Enter/Tab insert · Esc close')}</span>
              </div>
              <div className="composer-slash-list">
                {filteredSlashOptions.length === 0 ? (
                  <div className="composer-slash-empty">{t('Không tìm thấy skill khớp "/{query}".', 'No skills matching "/{query}".', { query: slashMatch.query })}</div>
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
              aria-label={t('Chọn mẫu quy trình', 'Select workflow template')}
              className="composer-slash-popup"
            >
              <div className="composer-slash-header">
                <span>{t('Mẫu quy trình (@)', 'Workflow templates (@)')}</span>
                <span>{t('↑↓ chọn · Enter/Tab chèn · Esc đóng', '↑↓ navigate · Enter/Tab insert · Esc close')}</span>
              </div>
              <div className="composer-slash-list">
                {filteredTplOptions.length === 0 ? (
                  <div className="composer-slash-empty">{t('Không tìm thấy mẫu khớp "@{query}".', 'No templates matching "@{query}".', { query: tplMatch.query })}</div>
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
              <span>{t('Kết nối dự án Google Flow để trò chuyện với AI Director.', 'Connect a Google Flow project to chat with AI Director.')}</span>
            </div>
          )}

          {!isCanvasLocked && isMcpMode && (
            <div className="copilot-mcp-locked-banner" role="status">
              <span className="copilot-mcp-info-dot" aria-hidden="true" />
              <span className="copilot-mcp-banner-text">
                {t('MCP đang điều khiển Studio — Chat AI tạm khóa để tránh xung đột.', 'MCP is controlling Studio — Chat AI is temporarily locked to avoid conflicts.')}
              </span>
              <button
                type="button"
                className="copilot-mcp-switch-btn"
                onClick={() => setControlMode('chat')}
              >
                {t('Về Chat AI', 'Back to Chat AI')}
              </button>
            </div>
          )}

          {/* Ô nhập kịch bản (vẫn mở khóa khi workflow đang render) */}
          <div className="copilot-textarea-wrapper">
            <textarea
              ref={textareaRef}
              className="copilot-pure-textarea"
              aria-label={t('Nhập yêu cầu cho AI Director', 'Enter a prompt for AI Director')}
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
                  setFeedback(t(
                    'Word chỉ dán đường dẫn ảnh cục bộ (trình duyệt chặn đọc file://). Hãy bấm nút + để chọn thẳng file .docx — hệ thống sẽ tự tách cả chữ lẫn toàn bộ ảnh trong file Word.',
                    'Word only pastes local image paths (browsers block file:// reads). Click the + button to attach the .docx file directly — text and embedded images will be extracted automatically.',
                  ));
                }
              }}
              placeholder={
                isMcpMode
                  ? t('Chat AI đang tạm khóa ở chế độ MCP…', 'Chat AI is locked in MCP mode…')
                  : runStatus === 'running'
                    ? t('Hỏi AI Director (workflow đang chạy — vẫn chat và kiểm tra tiến độ được)...', 'Ask AI Director (workflow running — you can still chat and check progress)...')
                    : t('Hỏi AI Director... (gõ / chọn skill, @ chọn mẫu quy trình)', 'Ask AI Director... (type / for skills, @ for templates)')
              }
              disabled={isChatDisabled}
            />
          </div>

          {prompt.length >= 10000 && (
            <div className="director-chat-input-size" role="status">
              {t(
                '{chars} ký tự · {kib} KiB · giới hạn văn bản cục bộ {max}; context thực tế do model quyết định.',
                '{chars} chars · {kib} KiB · local text limit {max}; actual context depends on the model.',
                {
                  chars: prompt.length.toLocaleString(locale),
                  kib: Math.ceil(directorTextBytes(prompt) / 1024),
                  max: formatMiB(MAX_DIRECTOR_TEXT_BYTES),
                },
              )}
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
                title={t('Đính kèm tệp (+)', 'Attach files (+)')}
                aria-label={t('Đính kèm tệp', 'Attach files')}
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="composer-ghost-btn composer-slash-btn"
                disabled={isChatDisabled}
                onClick={handleInsertSlash}
                title={t('Chọn kỹ năng đạo diễn (/)', 'Select director skill (/)')}
                aria-label={t('Mở danh sách kỹ năng AI', 'Open AI skills list')}
              >
                /
              </button>

              <button
                type="button"
                className="composer-ghost-btn composer-slash-btn"
                disabled={isChatDisabled}
                onClick={handleInsertAt}
                title={t('Chọn mẫu quy trình có sẵn (@)', 'Select workflow template (@)')}
                aria-label={t('Mở danh sách mẫu quy trình', 'Open workflow templates list')}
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
                  title={t('Chọn mô hình AI ({model})', 'Select AI model ({model})', { model: currentModel })}
                  aria-label={t('Chọn mô hình AI', 'Select AI model')}
                >
                  <span className="model-trigger-text">{activeModelLabel}</span>
                  <ChevronDown size={11} className={`model-trigger-chevron ${showModelDropdown ? 'open' : ''}`} aria-hidden="true" />
                </button>

                {showModelDropdown && (
                  <div
                    className="composer-model-popup"
                    role="listbox"
                    aria-label={t('Danh sách mô hình AI', 'AI model list')}
                    onKeyDown={(e) => {
                      if (isImeComposing(e)) return;
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setShowModelDropdown(false);
                      }
                    }}
                  >
                    <div className="model-popup-label">{t('Mô hình AI ({count})', 'AI Models ({count})', { count: modelOptions.length })}</div>
                    {modelOptions.length > 6 && (
                      <input
                        type="text"
                        className="model-popup-search"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder={t('Tìm model...', 'Search models...')}
                        aria-label={t('Tìm mô hình AI', 'Search AI models')}
                        autoFocus
                      />
                    )}
                    <div className="model-popup-list">
                      {filteredModels.length === 0 ? (
                        <div className="model-popup-empty">{t('Không tìm thấy model phù hợp', 'No matching models found')}</div>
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
                  ? t(
                    'Full Autopilot ĐANG BẬT: AI có toàn quyền công cụ (tự duyệt sửa/xóa canvas, sửa lỗi QC và chạy render)',
                    'Full Autopilot ON: AI has full tool access (auto-approves canvas edits/clears, QC fixes, and renders)',
                  )
                  : t(
                    'Bật Full Autopilot (AI toàn quyền tự duyệt thao tác canvas, QC và chạy render)',
                    'Enable Full Autopilot (AI auto-approves canvas changes, QC fixes, and renders)',
                  )}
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
                aria-label={chatVisible ? t('Ẩn hội thoại AI Director', 'Hide AI Director conversation') : t('Hiện hội thoại AI Director', 'Show AI Director conversation')}
                aria-pressed={chatVisible}
                title={chatVisible ? t('Ẩn hội thoại', 'Hide conversation') : t('Hiện hội thoại', 'Show conversation')}
                onClick={toggleChatDialog}
              >
                {chatVisible ? <EyeOff size={15} aria-hidden="true" /> : <MessageSquare size={15} aria-hidden="true" />}
              </button>
              {isAiBusy ? (
                <button
                  type="button"
                  className="composer-round-submit running"
                  onClick={handleStop}
                  title={t('Dừng AI suy nghĩ', 'Stop AI')}
                  aria-label={t('Dừng AI suy nghĩ', 'Stop AI')}
                >
                  <Square size={11} fill="currentColor" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className={`composer-round-submit ${(prompt.trim() || attachedFiles.some((f) => f.supported)) && !hasUnsupportedAttachments && !isMcpMode ? 'ready' : ''}`}
                  onClick={() => void handleSend()}
                  disabled={(!prompt.trim() && !attachedFiles.some((f) => f.supported)) || hasUnsupportedAttachments || isChatDisabled}
                  title={t('Gửi', 'Send')}
                  aria-label={t('Gửi yêu cầu', 'Send prompt')}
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
