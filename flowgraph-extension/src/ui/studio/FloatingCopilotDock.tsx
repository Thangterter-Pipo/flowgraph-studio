import React, { useState, useRef, useEffect, useCallback , useMemo } from 'react';
import './copilotCompact.css';
import './museComposerSkin.css';
import './directorChatSurface.css';
import {DirectorExecutionTrace,publicToolFields} from './DirectorExecutionTrace';
import {useDirectorStream} from './useDirectorStream';
import {useDirectorFollowScroll} from './useDirectorFollowScroll';
import type { FlowEdge, FlowNode } from './model';
import type { WorkflowTemplate } from './workflowTemplates';
import type { RunStatus } from './model';
import type { WorkflowRunMode } from './workflowRunMode';
import { FlowGraphAgent } from '../../agent/FlowGraphAgent';
import { classifyDirectorMedia, prepareDirectorMedia, DIRECTOR_MEDIA_LIMITS } from '../../agent/directorMedia';
import { DirectorChatContent } from './DirectorChatContent';
import { normalizeDirectorOutput } from './directorOutput';
import { loadSettings, saveSettings } from './SettingsModal';
import type {
  AgentApprovalRequest,
  AgentStatus,
  AgentStep,
} from '../../agent/types';


// Persisted collapse state for the floating AI Director dock.
import {
  ArrowRight,
  Sparkles,
  X,
  Play,
  Square,
  CheckCircle,
  AlertCircle,
  ChevronDown,
  Film,
  Layers,
  RotateCcw,
  Plus,
  Trash2,
  FileText,
  Image as ImageIcon,
  Video as VideoIcon,
  Music,
  MessageSquare,
  EyeOff,
} from 'lucide-react';

type DirectorMessage = { id: string; role: 'user' | 'assistant'; text: string; error?: boolean };
const MAX_DIRECTOR_TEXT_BYTES=512*1024;
const directorTextBytes=(text:string)=>new TextEncoder().encode(text).byteLength;
function boundedDirectorHistory(messages:DirectorMessage[]):DirectorMessage[]{
  const kept:DirectorMessage[]=[];let bytes=0;
  for(const message of messages.slice(-40).reverse()){
    const cost=directorTextBytes(JSON.stringify(message));
    if(bytes+cost>2*1024*1024)break;
    kept.unshift(message);bytes+=cost;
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
      && typeof entry.text === 'string'
    ).slice(-40);
  } catch { return []; }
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
  activeProject?: { projectId: string } | null;
  onApplyTemplate?: (template: WorkflowTemplate) => void;
  onFitView?: () => void;
  isCanvasLocked?: boolean;
  onRunWorkflow?: (mode?: WorkflowRunMode) => Promise<void>;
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
}

const MODELS_CACHE_KEY = 'flowgraph.aiModels.v1';
function readCachedGatewayModels(): string[] {
  try {
    const raw = localStorage.getItem(MODELS_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === 'string' && m.trim().length > 0) : [];
  } catch { return []; }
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

export function FloatingCopilotDock({
  nodes = [],
  edges = [],
  setNodes,
  setEdges,
  activeProject,
  onApplyTemplate,
  onFitView,
  isCanvasLocked,
  onRunWorkflow,
  onCancelRun,
  runStatus = 'ready',
  runFeedback,
  runError,
  onBeforeGraphMutation,
}: FloatingCopilotDockProps) {
  const panelRef = useRef<HTMLElement>(null);
  // AI Director is permanently anchored at the center-bottom of the canvas.
  useEffect(() => {
    const host = panelRef.current?.parentElement;
    if (host) {
      host.dataset.copilotDock = 'bottom';
      delete host.dataset.dockPreview;
    }
  }, []);

  const [prompt, setPrompt] = useState('');
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('idle');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const stream=useDirectorStream();
  const sendTicketRef=useRef<object|null>(null);
  const skipHistoryWriteRef=useRef(false);
  const [turnTraces,setTurnTraces]=useState<Record<string,AgentStep[]>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [approvalRequest, setApprovalRequest] = useState<AgentApprovalRequest | null>(null);
  // Model AI hiện tại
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
  const [isMultiline, setIsMultiline] = useState(false);
  const [chatVisible, setChatVisible] = useState(true);
  const [chatHistory, setChatHistory] = useState<DirectorMessage[]>(() =>
    readDirectorHistory(activeProject?.projectId));
  const historyProjectRef = useRef(activeProject?.projectId ?? '');
  const lastSentMessageRef = useRef<string | null>(null);


  // Quản lý tệp đính kèm
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  // This Set is the sole owner of temporary UI blob URLs. Revoke on removal,
  // successful send, project change and unmount. Never persist an object URL.
  const attachmentObjectUrlsRef = useRef<Set<string>>(new Set());
  const mediaPreparationAbortRef=useRef<AbortController|null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const chatScroll=useDirectorFollowScroll(chatVisible,activeProject?.projectId);
  useEffect(() => {
    const key = activeProject?.projectId ?? '';
    if (historyProjectRef.current === key) return;
    historyProjectRef.current = key;
    skipHistoryWriteRef.current=true;
    sendTicketRef.current=null;
    agentRef.current?.abort();agentRef.current=null;
    approvalResolverRef.current?.(false);approvalResolverRef.current=null;
    lastSentMessageRef.current=null;
    stream.clear();setApprovalRequest(null);setAgentStatus('idle');setFeedback(null);
    mediaPreparationAbortRef.current?.abort();
    for(const url of attachmentObjectUrlsRef.current)URL.revokeObjectURL(url);
    attachmentObjectUrlsRef.current.clear();
    setAttachedFiles([]);
    setPrompt('');
    setChatHistory(readDirectorHistory(key));
    setTurnTraces({});
    setSteps([]);
    setChatVisible(true);
  }, [activeProject?.projectId]);

  useEffect(() => {
    if(skipHistoryWriteRef.current){skipHistoryWriteRef.current=false;return;}
    try {
      localStorage.setItem(chatStorageKey(historyProjectRef.current),
        JSON.stringify(boundedDirectorHistory(chatHistory)));
    } catch { /* History is best-effort, never required to send messages. */ }
  }, [chatHistory]);



  const agentRef = useRef<FlowGraphAgent | null>(null);
  const approvalResolverRef = useRef<((approved: boolean) => void) | null>(null);
  const agentMutationSnapshotTakenRef = useRef(false);

  const nodesRef = useRef<FlowNode[]>(nodes);
  const edgesRef = useRef<FlowEdge[]>(edges);
  const activeProjectRef = useRef(activeProject);
  const runStatusRef=useRef(runStatus);runStatusRef.current=runStatus;
  const runFeedbackRef=useRef(runFeedback);runFeedbackRef.current=runFeedback;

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
      const detail = (ev as CustomEvent<{ aiModel?: string }>).detail;
      const next = detail?.aiModel ?? loadSettings().aiModel;
      if (next) setCurrentModel(next);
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
  const handleSelectModel = (modelId: string) => {
    setCurrentModel(modelId);
    setShowModelDropdown(false);
    try {
      const s = loadSettings();
      saveSettings({ ...s, aiModel: modelId });
    } catch {}
  };

  // Tự co giãn textarea theo nội dung
  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      const sh = el.scrollHeight;
      el.style.height = `${Math.min(sh, 160)}px`;
      setIsMultiline(prompt.includes('\n') || sh > 36);
    }
  }, [prompt]);

  const releaseFilePreviews = (files: AttachedFile[]) => {
    for (const file of files) if(file.previewUrl && attachmentObjectUrlsRef.current.delete(file.previewUrl))
      URL.revokeObjectURL(file.previewUrl);
  };

  useEffect(() => () => {
    sendTicketRef.current=null;agentRef.current?.abort();agentRef.current=null;
    approvalResolverRef.current?.(false);approvalResolverRef.current=null;
    mediaPreparationAbortRef.current?.abort();
    for(const url of attachmentObjectUrlsRef.current) URL.revokeObjectURL(url);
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
      const isText = ['txt','md','json','csv'].includes(ext || '');
      const type:AttachedFile['type'] = classified?.kind || 'document';
      const tooLarge = isText && file.size > 512 * 1024;
      const unsupportedReason = classified?.error
        || (tooLarge ? 'Tài liệu quá 512 KB.' : !classified && !isText
          ? 'Định dạng không hỗ trợ. Chọn ảnh, video, audio hoặc TXT/MD/JSON/CSV.'
          : undefined);
      const item:AttachedFile = {
        id,name:file.name,size:file.size,type,
        supported:!unsupportedReason,unsupportedReason,
        ...(classified && !unsupportedReason ? {file} : {}),
        ...(['image','video','audio'].includes(classified?.kind||'') && !unsupportedReason
          ? {previewUrl:URL.createObjectURL(file)} : {}),
      };
      if(item.previewUrl)attachmentObjectUrlsRef.current.add(item.previewUrl);
      accepted.push(item);
      if(isText && item.supported) {
        const reader=new FileReader();
        reader.onload=()=>{
          if(typeof reader.result!=='string')return;
          setAttachedFiles(prev=>prev.map(f=>f.id===id?{...f,textContent:reader.result as string}:f));
        };
        reader.onerror=()=>{
          setAttachedFiles(prev=>prev.map(f=>f.id===id
            ? {...f,supported:false,unsupportedReason:'Không thể đọc tài liệu.'}:f));
        };
        reader.readAsText(file);
      }
    }
    setAttachedFiles(prev=>{
      const mediaCount=prev.filter(f=>f.supported&&f.file).length;
      let nextMedia=mediaCount;
      const merged=accepted.map(file=>{
        if(!file.file)return file;
        nextMedia++;
        if(nextMedia<=DIRECTOR_MEDIA_LIMITS.maxFiles)return file;
        if(file.previewUrl && attachmentObjectUrlsRef.current.delete(file.previewUrl))
          URL.revokeObjectURL(file.previewUrl);
        return {...file,file:undefined,previewUrl:undefined,supported:false,
          unsupportedReason:'Tối đa 4 tệp media mỗi lần gửi.'};
      });
      return [...prev,...merged];
    });
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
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
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (fileId: string) => {
    releaseFilePreviews(attachedFiles.filter(f=>f.id===fileId));
    setAttachedFiles(prev=>prev.filter(f=>f.id!==fileId));
  };

  const handleClearChat = () => {
    if (sendTicketRef.current||agentStatus==='running'||agentStatus==='awaiting_approval') return;
    mediaPreparationAbortRef.current?.abort();
    setSteps([]);
    setFeedback(null);
    setApprovalRequest(null);
    releaseFilePreviews(attachedFiles);
    setAttachedFiles([]);
    setPrompt('');
    setChatHistory([]);
    setTurnTraces({});stream.clear();
    lastSentMessageRef.current = null;
  };

  const handleSend = async (overridePrompt?: string) => {
    if(sendTicketRef.current||isCanvasLocked||agentStatus==='running'||agentStatus==='awaiting_approval')return;
    const ticket={};sendTicketRef.current=ticket;
    try{await performSend(ticket,overridePrompt);}finally{if(sendTicketRef.current===ticket){sendTicketRef.current=null;agentRef.current=null;lastSentMessageRef.current=null;stream.clear();}}
  };
  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;
  useEffect(() => {
    const onDirectorPrompt = (ev: Event) => {
      const detail = (ev as CustomEvent<{ prompt?: string; autoSend?: boolean }>).detail;
      const text = detail?.prompt?.trim();
      if (!text) return;
      setChatVisible(true);
      if (detail?.autoSend) {
        void handleSendRef.current(text);
      } else {
        setPrompt(text);
        window.setTimeout(() => textareaRef.current?.focus(), 30);
      }
    };
    window.addEventListener('flowgraph:director-prompt', onDirectorPrompt);
    return () => window.removeEventListener('flowgraph:director-prompt', onDirectorPrompt);
  }, []);
  const performSend = async (ticket:object, overridePrompt?: string) => {
    const requestProject=historyProjectRef.current;
    const owns=()=>sendTicketRef.current===ticket&&historyProjectRef.current===requestProject;
    // Media is decoded only after explicit Send. Blobs and base64 never enter
    // persisted chat history, logs, a node config, or Film Bible.
    if(isCanvasLocked || agentStatus==='running' || agentStatus==='awaiting_approval')return;
    const rawPrompt = overridePrompt ?? prompt;
    const mediaInputs=attachedFiles.filter(f=>f.supported&&f.file)
      .map(f=>({file:f.file!,kind:f.type as 'image'|'video'|'audio'}));
    const pendingDocs=attachedFiles.some(f=>f.supported&&f.type==='document'&&f.textContent===undefined);
    if(pendingDocs){setFeedback('Tài liệu đang được đọc, hãy gửi lại sau khi đọc xong.');return;}
    if(directorTextBytes(rawPrompt)+attachedFiles.filter(f=>f.supported&&f.type==='document').reduce((sum,f)=>sum+directorTextBytes(f.textContent??''),0)>MAX_DIRECTOR_TEXT_BYTES){setFeedback('Tổng văn bản vượt giới hạn cục bộ 512 KiB. Hãy rút gọn hoặc chia thành các phần theo nhiệm vụ. Nội dung chưa được gửi và vẫn nằm trong ô nhập.');return;}
    let mediaParts:Awaited<ReturnType<typeof prepareDirectorMedia>>=[];
    if(mediaInputs.length) {
      const controller=new AbortController();
      mediaPreparationAbortRef.current=controller;
      setAgentStatus('running');
      setFeedback('Đang trích dữ liệu ảnh/video/audio thật để gửi AI…');
      try {
        mediaParts=await prepareDirectorMedia(mediaInputs,controller.signal);
        if(controller.signal.aborted)return;
      } catch(error) {
        if(controller.signal.aborted)return;
        setAgentStatus('error');
        setFeedback(error instanceof Error?error.message:'Không thể chuẩn bị media để gửi AI.');
        return;
      } finally {
        if(mediaPreparationAbortRef.current===controller)mediaPreparationAbortRef.current=null;
      }
    }
    let fullPrompt = rawPrompt.trim();
    const docTexts = attachedFiles
      .filter((f) => f.supported && f.textContent)
      .map((f) => `--- Tài liệu đính kèm: ${f.name} ---\n${f.textContent}`)
      .join('\n\n');

    if (docTexts) {
      fullPrompt = fullPrompt ? `${fullPrompt}\n\n${docTexts}` : docTexts;
    }

    if(!fullPrompt && mediaParts.length) fullPrompt='Hãy phân tích media người dùng vừa đính kèm; mô tả rõ những gì có thể quan sát/nghe được, giới hạn bằng chứng và hỏi mục tiêu nếu chưa rõ. Không tự ý chỉnh workflow.';
    if(!owns())return;
    const hasContent = Boolean(fullPrompt || mediaParts.length);
    if (!hasContent || isCanvasLocked) {
      if(mediaInputs.length)setAgentStatus('idle');
      return;
    }

    // Supply bounded multi-turn context. Display/history storage never includes
    // attachment data or raw tool traces. The agent still sees the newest
    // request last so follow-up instructions override older conversation.
    const precedingDialogue = chatHistory.filter(message => !message.error).slice(-8)
      .map(message => `${message.role === 'user' ? 'Người dùng' : 'AI Director'}: ${message.text.slice(0, 700)}`)
      .join('\n');
    if (precedingDialogue && fullPrompt) {
      fullPrompt = `[Ngữ cảnh hội thoại trước, chỉ để tham khảo]
${precedingDialogue}
[Hết ngữ cảnh]

[Yêu cầu hiện tại]
${fullPrompt}`;
    }

    const messageId = crypto.randomUUID();
    lastSentMessageRef.current = messageId;
    chatScroll.resume();
    const fileLabels=attachedFiles.filter(f=>f.supported)
      .map(f=>'📎 '+f.name.replace(/[\r\n]/g,' ').slice(0,90)).join(', ');
    const displayedPrompt = [rawPrompt.trim(),fileLabels].filter(Boolean).join(' ') || 'Yêu cầu mới';
    setChatHistory(previous => [...previous,
      { id: messageId, role: 'user' as const, text: displayedPrompt }].slice(-40));
    setChatVisible(true);
    setApprovalRequest(null);
    setSteps([]);stream.clear();
    // The submitted prompt is already captured in this turn and history.
    // Consume it at acceptance, not only on successful completion.
    setPrompt('');

    setAgentStatus('running');setFeedback('Đang xử lý yêu cầu…');
    agentMutationSnapshotTakenRef.current = false;

    const agent = new FlowGraphAgent(
      {
        getAudioAttachments:()=>attachedFiles.filter(f=>f.supported&&f.type==='audio'&&f.file).map(f=>({id:f.id,file:f.file!})),
        getNodes: () => nodesRef.current,
        setNodes: (updater) => {
          if (owns()&&setNodes) {
            const next=updater(nodesRef.current);
            nodesRef.current=next;
            setNodes(()=>next);
            setTimeout(() => onFitView?.(), 100);
          }
        },
        getEdges: () => edgesRef.current,
        setEdges: (updater) => {
          if (owns()&&setEdges) {
            const next=updater(edgesRef.current);
            edgesRef.current=next;
            setEdges(()=>next);
          }
        },
        commitGraph:(nextNodes,nextEdges)=>{
          if(!owns()||!setNodes||!setEdges)return false;
          nodesRef.current=nextNodes;edgesRef.current=nextEdges;
          setNodes(()=>nextNodes);setEdges(()=>nextEdges);
          setTimeout(()=>onFitView?.(),100);
          return true;
        },
        getActiveProject: () => activeProjectRef.current || null,
        onBeforeGraphMutation: () => {
          if (!owns()||agentMutationSnapshotTakenRef.current) return;
          agentMutationSnapshotTakenRef.current = true;
          onBeforeGraphMutation?.();
        },
        onRequestApproval: (request: AgentApprovalRequest) => {
          if(!owns())return Promise.resolve(false);
          setApprovalRequest(request);
          setAgentStatus('awaiting_approval');

          return new Promise<boolean>((resolve) => {
            approvalResolverRef.current = resolve;
          });
        },
        onRunWorkflow: (mode) => {
          if (owns()&&onRunWorkflow) {
            return onRunWorkflow(mode || 'continue');
          }
        },
        getRunStatus: () => runStatusRef.current || 'idle',
        getRunFeedback: () => runFeedbackRef.current || '',
        onCancelRun: () => {
          if (onCancelRun) {
            onCancelRun();
          }
        },
      },
      {
        maxTurns: 20,
        onStatusChange: (status) => {if(owns())setAgentStatus(status);},
        onStream:update=>{if(owns())stream.push(messageId,update);},
        onStep: (step) => {
          if(!owns())return;
          if(step.type==='tool_result'&&['plan_video_workflow','build_workflow','build_planned_video','validate_graph'].includes(step.toolName||'')){
            const diagnostic=publicToolFields(step.toolResult);
            const failed=diagnostic.success===false||diagnostic.valid===false||!!diagnostic.error;
            (failed?console.warn:console.info)('[FlowGraph][Director][Workflow]',{tool:step.toolName,...diagnostic});
          }
          setSteps((prev) => [...prev, step]);
          if(step.type!=='thought')setTurnTraces(prev=>{
            const next={...prev,[messageId]:[...(prev[messageId]||[]),{id:step.id,timestamp:step.timestamp,type:step.type,title:'',toolName:step.toolName,toolArgs:publicToolFields(step.toolArgs),toolResult:publicToolFields(step.toolResult)}].slice(-100)};
            return Object.fromEntries(Object.entries(next).slice(-8));
          });
          const visibleTitle = publicStepTitle(step);
          const visibleDetails = publicStepDetails(step);
          if (step.type === 'tool_call') {
            setFeedback(visibleTitle);
          } else if (visibleDetails) {
            setFeedback(visibleDetails);
          }
        },
      }
    );

    agentRef.current = agent;

    try {
      const res = await agent.runPrompt(fullPrompt, mediaParts, prompt.trim());
      if(!owns())return;
      stream.clear();setAgentStatus(res.success?'success':'error');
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
      if(!owns())return;
      stream.clear();setAgentStatus('error');
      const text = err instanceof Error ? err.message : 'Không thể thực thi Agent';
      setChatHistory(previous => [...previous,
        { id: messageId + '-error', role: 'assistant' as const, text: normalizeDirectorOutput(text.slice(0, 800), true), error: true }].slice(-40));
      setFeedback(null);
    }
  };

  const handleStop = () => {
    sendTicketRef.current=null;stream.clear();setPrompt('');
    mediaPreparationAbortRef.current?.abort();
    mediaPreparationAbortRef.current=null;
    if (agentRef.current) {
      agentRef.current.abort();
      agentRef.current = null;
    }
    if (approvalResolverRef.current) {
      approvalResolverRef.current(false);
      approvalResolverRef.current = null;
    }
    setApprovalRequest(null);
    setAgentStatus('aborted');
    setFeedback(null);
    if (lastSentMessageRef.current) {
      const id = lastSentMessageRef.current;
      setChatHistory(previous => [...previous,
        { id: id + '-stopped', role: 'assistant' as const, text: 'Đã dừng yêu cầu.' }].slice(-40));
      lastSentMessageRef.current = null;
    }
  };

  const handleApproveApproval = async () => {
    const request = approvalRequest;
    if (!request) return;
    if (approvalResolverRef.current) {
      approvalResolverRef.current(true);
      approvalResolverRef.current = null;
    }
    setApprovalRequest(null);

    // Approval is a decision receipt, not execution. The awaiting tool owns
    // graph mutation or one-time dispatch after revalidating its bound plan/mode.
    setAgentStatus('running');
    setFeedback(request.kind === 'destructive'
      ? 'Đã xác nhận. Đang cập nhật canvas và lưu mốc hoàn tác...'
      : request.kind === 'repair'
        ? 'Đã duyệt sửa prompt. Chưa render.'
        : 'Đã duyệt render. AI Director sẽ thực thi đúng chế độ đã xác nhận.');
  };

  const handleRejectApproval = () => {
    const request = approvalRequest;
    if (approvalResolverRef.current) {
      approvalResolverRef.current(false);
      approvalResolverRef.current = null;
    }
    setApprovalRequest(null);
    setAgentStatus('running');
    setFeedback(request?.kind === 'destructive'
      ? 'Đã hủy. Canvas được giữ nguyên, không có dữ liệu nào bị xóa.'
      : 'Đã hủy yêu cầu render. Bạn có thể yêu cầu Agent chỉnh sửa lại các cảnh.');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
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

  // The canvas owns activity/status presentation. The chat remains a compact
  // prompt composer; approvals remain explicitly actionable in the dock.
  const latestStep = steps.at(-1);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('flowgraph:director-activity', {
      detail: {
        status: agentStatus,
        title: latestStep ? publicStepTitle(latestStep)
          : runStatus === 'running' ? 'Workflow đang chạy'
          : statusLabel(agentStatus),
        detail: agentStatus === 'error' ? normalizeDirectorOutput(feedback || latestStep?.details || '', true)
          : feedback || (latestStep ? publicStepDetails(latestStep) : ''),
        runStatus,
        error: runError?.message || runError?.code || '',
        awaitingApproval: Boolean(approvalRequest),
      },
    }));
  }, [agentStatus, latestStep, feedback, runStatus, runError, approvalRequest]);

  return (
    <aside
      className={`copilot-dock-panel copilot-director-compact director-fixed ${approvalRequest ? 'has-approval' : ''} ${chatVisible ? 'director-chat-visible' : 'director-chat-hidden'} ${'has-chat-options'} dock-bottom nodrag nopan`}
      ref={panelRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Overlay khi Drag & Drop tệp */}
      {isDraggingOver && (
        <div className="copilot-drop-target-overlay">
          <Plus size={16} />
          <span>Thả tệp</span>
        </div>
      )}

      {/* Input File ẩn */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".txt,.md,.json,.csv,image/*,video/*,audio/*,.mov,.m4a,.webm"
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) processFiles(e.target.files);
          e.target.value='';
        }}
      />

      {/* Keep the conversation mounted so hiding it preserves interactive details. */}
      <div className="copilot-panel-content" aria-label="Hội thoại AI Director">
          <section key={activeProject?.projectId ?? ''} className="director-chat-shell" hidden={!chatVisible} aria-label="AI Director Workspace">
            <header className="director-chat-header">
              <div className="director-chat-avatar"><Sparkles size={17}/></div>
              <div className="director-chat-heading-group"><strong>AI Director</strong><small>{activeModelLabel}</small></div>
              <span className={'director-chat-status is-'+agentStatus} aria-label="Trạng thái AI">{statusLabel(agentStatus)}</span>
            </header>
            <div className="director-chat-stream" ref={chatScroll.streamRef} data-following={chatScroll.following} onScroll={chatScroll.onScroll} onWheel={chatScroll.onWheel} role="log" aria-live="polite" aria-relevant="additions text">
              <div className="director-chat-flow" ref={chatScroll.flowRef}>
              {chatHistory.length===0&&<div className="director-chat-empty"><Sparkles size={20}/><strong>AI Director</strong><p>Giao mục tiêu, tạo workflow hoặc kiểm tra chất lượng dự án.</p></div>}
              {chatHistory.map(message => (
                <React.Fragment key={message.id}>
                  <div className={'director-chat-message director-chat-'+message.role+(message.error?' is-error':'')}>
                    <span className="director-chat-speaker">{message.role === 'user' ? 'Bạn' : <><Sparkles size={12}/>AI Director</>}</span>
                    <div className="director-chat-text"><DirectorChatContent text={message.text} error={message.error || (message.role === 'assistant' && /Agent chưa xác minh đồ thị bằng validate_graph/i.test(message.text))} /></div>
                  </div>
                  {message.role==='user'&&((turnTraces[message.id]?.length??0)>0||(stream.draft?.messageId===message.id&&stream.draft.tools.length>0))&&<DirectorExecutionTrace steps={turnTraces[message.id]??[]} status={agentStatus} active={lastSentMessageRef.current===message.id} pendingTools={stream.draft?.messageId===message.id&&stream.draft.phase==='receiving'?stream.draft.tools:[]}/>}
                  {message.role==='user'&&stream.draft?.messageId===message.id&&stream.draft.text&&<div className="director-chat-message director-chat-assistant director-chat-draft"><span className="director-chat-speaker"><Sparkles size={12}/>AI Director · {stream.draft.phase==='receiving'?'Đang trả lời':'Đang xử lý'}</span><div className="director-chat-text"><DirectorChatContent text={stream.draft.text} streaming={stream.draft.phase==='receiving'}/></div></div>}
                </React.Fragment>
              ))}
              {(agentStatus==='running'||agentStatus==='rendering'||agentStatus==='error')&&feedback&&<div className="director-chat-progress" role="status">{agentStatus==='running'?<Sparkles size={12}/>:agentStatus==='error'?<AlertCircle size={12}/>:<Film size={12}/>}<span>{feedback}</span></div>}
              </div>
            </div>
            {!chatScroll.following&&<div className="director-follow-bar"><button type="button" className="director-follow-latest" onClick={chatScroll.resume}><ChevronDown size={13}/>Về tin nhắn mới nhất</button></div>}
          </section>
        {/* Phản hồi trạng thái / Toast */}
        {feedback && !chatVisible && approvalRequest && (
          <div className="copilot-inline-status" role="status">
            <Sparkles size={12} className="copilot-sparkle-glyph" />
            <span className="copilot-status-message">{feedback}</span>
            <button
              type="button"
              className="copilot-dismiss-btn"
              onClick={() => setFeedback(null)}
              title="Đóng thông báo"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {/* Lỗi thực thi nếu có */}
        {runError && (
          <div className="copilot-inline-error">
            <AlertCircle size={13} />
            <span>{runError.message || runError.code || 'Lỗi quy trình'}</span>
          </div>
        )}

        {/* Card xác nhận render hoặc thao tác phá hủy */}
        {approvalRequest && (
          <div className={`copilot-approval-card ${approvalRequest.kind === 'destructive' ? 'is-destructive' : ''}`} role="dialog" aria-modal="true" aria-labelledby="approval-title">
            <div className="approval-card-header">
              <div className="approval-card-title-group">
                {approvalRequest.kind === 'destructive' ? <Trash2 size={14} /> : <Film size={14} />}
                <h4 id="approval-title">{approvalRequest.title || 'Duyệt Kịch Bản & Quy Trình Render'}</h4>
              </div>
              {approvalRequest.kind === 'destructive' ? (
                <span className="approval-danger-tag">Thay đổi canvas</span>
              ) : (
                <span className="approval-credits-tag">
                  {approvalRequest.estimatedCredits || 'Tiêu chuẩn'}
                </span>
              )}
            </div>

            {approvalRequest.kind === 'destructive' ? (
              <p className="approval-card-summary approval-destructive-summary">
                Thao tác này sẽ xóa <strong>{approvalRequest.nodeCount} node</strong> và <strong>{approvalRequest.edgeCount} dây nối</strong>.
                <span className="approval-undo-hint"> Có thể hoàn tác bằng Ctrl+Z.</span>
              </p>
            ) : <p className="approval-card-summary">{approvalRequest.summary}</p>}

            {approvalRequest.kind !== 'destructive' && (
              <div className="approval-card-scenes-box">
                <div className="approval-scenes-header">
                  <Layers size={12} />
                  <span>Phân cảnh đã thiết kế ({approvalRequest.scenes?.length || 0}):</span>
                </div>
                <div className="approval-scenes-scroll">
                  {approvalRequest.scenes?.map((sc) => (
                    <div key={sc.index} className="approval-scene-row">
                      <span className="scene-idx">#{sc.index}</span>
                      <div className="scene-text-wrap">
                        <span className="scene-name">{sc.title}</span>
                        <span className="scene-desc">{sc.prompt}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {approvalRequest.kind !== 'destructive' && (
              <div className="approval-meta-row">
                <span>{approvalRequest.nodeCount} node</span>
                <span>·</span>
                <span>{approvalRequest.edgeCount} đường nối</span>
                <span>·</span><span>Đồ thị hợp lệ</span>
              </div>
            )}

            <div className="approval-card-actions">
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                onClick={handleRejectApproval}
              >
                {approvalRequest.kind === 'destructive' || approvalRequest.kind === 'repair' ? 'Giữ nguyên' : 'Chỉnh sửa'}
              </button>
              <button
                type="button"
                className={`fg-btn ${approvalRequest.kind === 'destructive' ? 'fg-btn-danger' : 'fg-btn-primary'}`}
                onClick={() => void handleApproveApproval()}
              >
                {approvalRequest.kind === 'destructive' ? <Trash2 size={12} /> : <Play size={12} />}
                <span>{approvalRequest.kind === 'destructive' ? 'Xóa canvas' : approvalRequest.kind === 'repair' ? 'Duyệt sửa prompt' : 'Duyệt & Chạy'}</span>
              </button>
            </div>
          </div>
        )}

      </div>

      {/* Composer cố định ở đáy panel */}
      <footer className={`copilot-panel-composer ${isMultiline || attachedFiles.length > 0 ? 'composer-expanded' : ''}`}>

        {/* Khay tệp đính kèm */}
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
                  <ImageIcon size={12} className="chip-type-icon" />
                ) : file.type === 'video' && file.previewUrl ? (
                  <video src={file.previewUrl} preload="metadata" controls playsInline muted
                    aria-label={'Xem trước video '+file.name} className="chip-preview-video" />
                ) : file.type === 'video' ? (
                  <VideoIcon size={12} className="chip-type-icon" />
                ) : file.type === 'audio' && file.previewUrl ? (
                  <audio src={file.previewUrl} preload="metadata" controls
                    aria-label={'Nghe thử audio '+file.name} className="chip-preview-audio" />
                ) : file.type === 'audio' ? (
                  <Music size={12} className="chip-type-icon" />
                ) : (
                  <FileText size={12} className="chip-type-icon" />
                )}
                <span className="chip-filename" title={file.unsupportedReason
                  || (file.type==='video' ? 'AI nhận 3 frame mẫu; âm thanh video không được gửi.'
                    : file.type==='audio' ? 'Chỉ model/gateway hỗ trợ input_audio mới nghe được.'
                      : file.name)}>
                  {file.supported ? file.name : 'Không hỗ trợ: '+file.name}
                </span>
                <button
                  type="button"
                  className="chip-remove-btn"
                  onClick={() => handleRemoveFile(file.id)}
                  title="Xóa tệp"
                >
                  <X size={10} />
                </button>
              </div>
            ))}
          </div>
        )}
        {attachedFiles.some(file=>!file.supported) && (
          <div role="alert" className="copilot-attachment-error">
            {attachedFiles.filter(file=>!file.supported).map(file=>
              file.name+': '+(file.unsupportedReason||'Không hỗ trợ')).join(' · ')}
          </div>
        )}

        {/* Ô nhập kịch bản */}
        <div className="copilot-textarea-wrapper">
          <textarea
            ref={textareaRef}
            className="copilot-pure-textarea"
            aria-label="Nhập yêu cầu cho AI Director"
            rows={1}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              const field = e.currentTarget;
              field.style.height = 'auto';
              field.style.height = `${Math.min(field.scrollHeight, 104)}px`;
            }}
            onKeyDown={handleKeyDown}
            onPaste={(event)=>{
              const files=Array.from(event.clipboardData.files);
              if(files.some(f=>classifyDirectorMedia(f))) {
                event.preventDefault();
                const text=event.clipboardData.getData('text/plain');
                if(text){const field=event.currentTarget;const start=field.selectionStart??prompt.length;const end=field.selectionEnd??start;setPrompt(previous=>previous.slice(0,start)+text+previous.slice(end));}
                processFiles(files);
              }
            }}
            placeholder="Hỏi AI Director..."
            disabled={isCanvasLocked || agentStatus === 'running' || agentStatus === 'awaiting_approval'}
          />
        </div>

        {prompt.length>=10000&&<div className="director-chat-input-size" role="status">{prompt.length.toLocaleString('vi-VN')} ký tự · {Math.ceil(directorTextBytes(prompt)/1024)} KiB · giới hạn văn bản cục bộ 512 KiB; giới hạn model có thể thấp hơn.</div>}
        {/* Thanh công cụ dưới cùng của composer */}
        <div className="copilot-composer-controls">
          <div className="composer-left-tools">
            <button
              type="button"
              className="composer-ghost-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Đính kèm tệp (+)"
              aria-label="Đính kèm tệp"
            >
              <Plus size={14} strokeWidth={1.75} />
            </button>

            {/* Model Selector kết nối trực tiếp Settings Store */}
            <div className="composer-model-selector" ref={modelDropdownRef}>
              <button
                type="button"
                className="composer-model-trigger"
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
                <ChevronDown size={11} className={`model-trigger-chevron ${showModelDropdown ? 'open' : ''}`} />
              </button>

              {showModelDropdown && (
                <div
                  className="composer-model-popup"
                  role="listbox"
                  aria-label="Danh sách mô hình AI"
                  onKeyDown={(e) => { if (e.key === 'Escape') setShowModelDropdown(false); }}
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
                        {currentModel === id && <CheckCircle size={12} className="model-check-glyph" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="composer-right-tools">
            <button type="button" className="director-chat-toggle composer-ghost-btn"
              aria-label={chatVisible ? 'Ẩn hội thoại AI Director' : 'Hiện hội thoại AI Director'}
              aria-pressed={chatVisible}
              title={chatVisible ? 'Ẩn hội thoại' : 'Hiện hội thoại'}
              onClick={() => setChatVisible(visible => !visible)}>
              {chatVisible ? <EyeOff size={16} /> : <MessageSquare size={16} />}
            </button>
            {agentStatus === 'running' ? (
              <button
                type="button"
                className="composer-round-submit running"
                onClick={handleStop}
                title="Dừng"
              >
                <Square size={11} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className={`composer-round-submit ${prompt.trim() || attachedFiles.some((f) => f.supported) ? 'ready' : ''}`}
                onClick={() => void handleSend()}
                disabled={(!prompt.trim() && !attachedFiles.some((f) => f.supported)) || isCanvasLocked || agentStatus === 'awaiting_approval'}
                title="Gửi"
              >
                <ArrowRight size={15} strokeWidth={2.4} />
              </button>
            )}
          </div>
        </div>
      </footer>
    </aside>
  );
}
