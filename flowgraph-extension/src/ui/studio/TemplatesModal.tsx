import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Compass,
  Copy,
  Download,
  FileUp,
  Film,
  Layers,
  LayoutTemplate,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UserRound,
  Wand2,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import {
  buildTemplateNodesFromPromptTemplate,
  cloneAsCustomTemplate,
  deleteCustomTemplate,
  ensureSampleCharacterOutput,
  exportTemplateToBundleJson,
  importTemplateFromBundleJson,
  loadAllTemplates,
  saveCustomTemplate,
  TEMPLATE_STORAGE_KEY,
  updateCustomTemplate,
  type SampleCharacterOutputSpec,
  type WorkflowTemplate,
} from './workflowTemplates';
import { inferDurationFormulaFromNodes } from './customTemplateStorage';
import { readFilmBible } from '../../agent/filmBible';
import { isImeComposing } from './canvasKeyboard';
import {
  applyQuickBriefToValues,
  buildDirectorPromptFromTemplate,
  CHARACTER_SHEET_BLUEPRINT_SECTIONS,
  CHARACTER_STYLE_PRESETS,
  extractLivePromptPreview,
  extractTemplateVariables,
  extractVariablesFromText,
  formatDynamicWorkflowFormula,
  GOOGLE_FLOW_EXTENDED_SLOTS,
  resolveTemplateWithVariables,
  STANDARD_FLOW_DURATION_PRESETS,
  STANDARD_FLOW_MAX_DURATION_SECONDS,
  STANDARD_FLOW_RECOMMENDED_SECONDS,
  validateTemplateAspectRatio,
  validateTemplateDuration,
  VIDEO_TEMPLATE_VAR_GROUPS,
  VIDEO_TEMPLATE_VARIABLES,
  WORKFLOW_DURATION_PRESETS,
  type GoogleFlowExtendedValues,
  type TemplateSlotLocks,
  type VideoTemplateValues,
  type VideoTemplateVarGroup,
} from './videoTemplateVariables';
import {
  cleanupTemplatePreviewMedia,
  defaultPreviewForTemplate,
  saveUploadedTemplatePreview,
  type TemplatePreviewMedia,
} from './templatePreviewMedia';
import { TemplateMediaPreview, TemplateSampleShowcase } from './TemplateMediaPreview';
import type { FlowEdge, FlowNode } from './model';
import { ConfirmDialog, type ConfirmDialogSpec } from './ConfirmDialog';
import { AiSkillsPanel } from './AiSkillsPanel';
import './librarySkills.css';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyTemplate: (template: WorkflowTemplate, options?: { mode?: 'replace' | 'append' }) => boolean;
  currentNodes?: FlowNode[];
  currentEdges?: FlowEdge[];
  activeProjectId?: string;
  locked?: boolean;
}

interface TemplateEditorDraft {
  id?: string;
  title: string;
  description: string;
  category: WorkflowTemplate['category'];
  templateKind: NonNullable<WorkflowTemplate['templateKind']>;
  tagsText: string;
  promptTemplate: string;
  useCurrentCanvasGraph: boolean;
  preview?: TemplatePreviewMedia;
  sampleCharacterName: string;
  sampleCharacterRole: string;
  sampleCharacterAppearance: string;
  sampleCharacterFormat: string;
}

type LibraryTab = 'templates' | 'skills';
type TemplateFilterCategory = 'all' | 'character' | 'video' | 'workflow' | 'custom';

const VARS_BY_GROUP = new Map(
  VIDEO_TEMPLATE_VAR_GROUPS.map((group) => [
    group.id,
    VIDEO_TEMPLATE_VARIABLES.filter((v) => v.group === group.id),
  ]),
);

function templateBadgeMeta(tpl: WorkflowTemplate): { className: string; label: string } {
  if (tpl.templateKind === 'character') {
    return { className: 'character', label: 'NHÂN VẬT' };
  }
  if (tpl.templateKind === 'video') {
    return { className: 'video', label: 'VIDEO MẪU' };
  }
  if (tpl.templateKind === 'workflow') {
    return { className: 'workflow', label: 'QUY TRÌNH' };
  }
  if (tpl.category === 'custom') {
    return { className: 'custom', label: 'CỦA TÔI' };
  }
  if (tpl.category === 'cinematic') {
    return { className: 'cinematic', label: 'QUY TRÌNH' };
  }
  return { className: 'standard', label: 'QUY TRÌNH' };
}

function foldViSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function TemplatesModal({
  isOpen,
  onClose,
  onApplyTemplate,
  currentNodes = [],
  currentEdges = [],
  activeProjectId,
  locked,
}: TemplatesModalProps) {
  const [activeTab, setActiveTab] = useState<LibraryTab>('templates');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<TemplateFilterCategory>('all');
  const [templates, setTemplates] = useState<WorkflowTemplate[]>(() => loadAllTemplates());
  const [rawSelectedTpl, setRawSelectedTpl] = useState<WorkflowTemplate | null>(() => templates[0] || null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [varValues, setVarValues] = useState<VideoTemplateValues>(() => ({
    ...(templates[0]?.defaultValues ?? {}),
  }));
  const [touchedVars, setTouchedVars] = useState<Record<string, boolean>>({});
  const [extendedValues, setExtendedValues] = useState<GoogleFlowExtendedValues>({});
  const [lockedSlots, setLockedSlots] = useState<TemplateSlotLocks>({});
  const [quickBrief, setQuickBrief] = useState('');
  const [showPipeline, setShowPipeline] = useState(false);
  const [showManualVars, setShowManualVars] = useState(false);
  const [showFlowSlots, setShowFlowSlots] = useState(false);
  const [varGroupFilter, setVarGroupFilter] = useState<'all' | VideoTemplateVarGroup>('all');
  const [lightboxPreview, setLightboxPreview] = useState<TemplatePreviewMedia | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<WorkflowTemplate | null>(null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmDialogSpec | null>(null);
  const [editorDraft, setEditorDraft] = useState<TemplateEditorDraft | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [uploadingPreview, setUploadingPreview] = useState(false);
  const [previewUploadError, setPreviewUploadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const templatesTabRef = useRef<HTMLButtonElement>(null);
  const skillsTabRef = useRef<HTMLButtonElement>(null);
  const editorPromptRef = useRef<HTMLTextAreaElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const tempUploadedPreviewsRef = useRef<TemplatePreviewMedia[]>([]);
  const mountedRef = useRef(true);
  const didInitialOpenSyncRef = useRef(false);
  const editorSessionRef = useRef(0);
  const lightboxPreviewRef = useRef<TemplatePreviewMedia | null>(null);
  const deleteCandidateRef = useRef<WorkflowTemplate | null>(null);
  const confirmSpecRef = useRef<ConfirmDialogSpec | null>(null);
  const editorDraftRef = useRef<TemplateEditorDraft | null>(null);
  const editorDirtyRef = useRef(false);

  useEffect(() => {
    lightboxPreviewRef.current = lightboxPreview;
    deleteCandidateRef.current = deleteCandidate;
    confirmSpecRef.current = confirmSpec;
    editorDraftRef.current = editorDraft;
    editorDirtyRef.current = editorDirty;
  }, [lightboxPreview, deleteCandidate, confirmSpec, editorDraft, editorDirty]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      editorSessionRef.current += 1;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      for (const preview of tempUploadedPreviewsRef.current) {
        void cleanupTemplatePreviewMedia(preview);
      }
      tempUploadedPreviewsRef.current = [];
    };
  }, []);

  const closeEditorDiscardUploads = useCallback(() => {
    editorSessionRef.current += 1;
    setUploadingPreview(false);
    for (const preview of tempUploadedPreviewsRef.current) {
      void cleanupTemplatePreviewMedia(preview);
    }
    tempUploadedPreviewsRef.current = [];
    setEditorDirty(false);
    setEditorDraft(null);
  }, []);

  const requestCloseEditor = useCallback(() => {
    if (editorDirtyRef.current) {
      setConfirmSpec({
        title: 'Hủy thay đổi mẫu chưa lưu?',
        description: 'Nội dung bạn đang soạn trong biểu mẫu này sẽ bị xóa nếu đóng ngay.',
        confirmLabel: 'Hủy thay đổi',
        cancelLabel: 'Tiếp tục sửa',
        tone: 'warning',
        onConfirm: () => closeEditorDiscardUploads(),
      });
      return;
    }
    closeEditorDiscardUploads();
  }, [closeEditorDiscardUploads]);

  const patchEditorDraft = (patch: Partial<TemplateEditorDraft>) => {
    setEditorDirty(true);
    setEditorDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const selectTemplate = useCallback((tpl: WorkflowTemplate | null) => {
    setRawSelectedTpl(tpl);
    setVarValues({ ...(tpl?.defaultValues ?? {}) });
    setTouchedVars({});
    setExtendedValues({});
    setLockedSlots({});
    setQuickBrief('');
    setShowPipeline(false);
    setShowManualVars(false);
    setShowFlowSlots(false);
    setVarGroupFilter('all');
  }, []);

  const toggleSlotLock = (slotKey: string) => {
    setLockedSlots((prev) => ({ ...prev, [slotKey]: !prev[slotKey] }));
  };

  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        if (lightboxPreviewRef.current) setLightboxPreview(null);
        else if (confirmSpecRef.current) setConfirmSpec(null);
        else if (deleteCandidateRef.current) setDeleteCandidate(null);
        else if (editorDraftRef.current) requestCloseEditor();
        else onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      if (confirmSpecRef.current) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const externalDialog = activeEl?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      const portaledLightbox = lightboxPreviewRef.current ? document.querySelector<HTMLElement>('.tpl-lightbox-card') : null;
      const portaledEditor = editorDraftRef.current ? document.querySelector<HTMLElement>('.tpl-editor-card') : null;
      if (
        externalDialog &&
        externalDialog !== dialogRef.current &&
        externalDialog !== portaledLightbox &&
        externalDialog !== portaledEditor &&
        !dialogRef.current.contains(externalDialog)
      ) {
        return;
      }
      const activeContainer =
        portaledLightbox
        || (deleteCandidateRef.current && dialogRef.current.querySelector<HTMLElement>('.tpl-inline-confirm'))
        || portaledEditor
        || dialogRef.current;
      const focusable = [
        ...activeContainer.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), video[controls], [role="button"][tabindex="0"], [role="tab"][tabindex="0"]',
        ),
      ].filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!activeEl || !activeContainer.contains(activeEl)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && activeEl === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [isOpen, requestCloseEditor]);

  const filterTemplates = useCallback(
    (list: WorkflowTemplate[], q: string, cat: TemplateFilterCategory) => {
      const needle = foldViSearch(q.trim());
      return list.filter((tpl) => {
        const matchesSearch =
          !needle ||
          foldViSearch(`${tpl.id} ${tpl.title} ${tpl.description} ${tpl.tags.join(' ')}`).includes(needle);
        if (!matchesSearch) return false;
        if (cat === 'all') return true;
        if (cat === 'character') return tpl.templateKind === 'character';
        if (cat === 'video') return tpl.templateKind === 'video';
        if (cat === 'custom') return tpl.category === 'custom';
        return tpl.templateKind === 'workflow' || (tpl.category !== 'custom' && !tpl.templateKind);
      });
    },
    [],
  );

  const reload = (selectId?: string, overrideCat?: TemplateFilterCategory) => {
    const list = loadAllTemplates();
    setTemplates(list);
    const activeCat = overrideCat ?? selectedCategory;
    if (selectId) {
      const match = list.find((t) => t.id === selectId);
      if (match) selectTemplate(match);
      return;
    }
    const nextFiltered = filterTemplates(list, search, activeCat);
    if (rawSelectedTpl && nextFiltered.some((t) => t.id === rawSelectedTpl.id)) {
      const refreshed = nextFiltered.find((t) => t.id === rawSelectedTpl.id) ?? null;
      setRawSelectedTpl(refreshed);
    } else {
      selectTemplate(nextFiltered[0] || null);
    }
  };

  useEffect(() => {
    const syncTemplatesFromStorage = () => {
      const list = loadAllTemplates();
      setTemplates(list);
      setRawSelectedTpl((prev) => {
        const nextFiltered = filterTemplates(list, search, selectedCategory);
        if (prev && nextFiltered.some((t) => t.id === prev.id)) {
          return nextFiltered.find((t) => t.id === prev.id) ?? null;
        }
        const next = nextFiltered[0] ?? null;
        setVarValues({ ...(next?.defaultValues ?? {}) });
        setTouchedVars({});
        setExtendedValues({});
        setLockedSlots({});
        setQuickBrief('');
        return next;
      });
    };
    if (isOpen) {
      if (didInitialOpenSyncRef.current) {
        syncTemplatesFromStorage();
      } else {
        didInitialOpenSyncRef.current = true;
      }
    }
    const onStorageEvent = (event: StorageEvent) => {
      if (!event.key || event.key === TEMPLATE_STORAGE_KEY) {
        syncTemplatesFromStorage();
      }
    };
    window.addEventListener('flowgraph:custom-templates-updated', syncTemplatesFromStorage);
    window.addEventListener('storage', onStorageEvent);
    return () => {
      window.removeEventListener('flowgraph:custom-templates-updated', syncTemplatesFromStorage);
      window.removeEventListener('storage', onStorageEvent);
    };
  }, [isOpen, filterTemplates, search, selectedCategory]);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      setFeedback(null);
    }, 2800);
  };

  const switchLibraryTab = (nextTab: LibraryTab) => {
    if (nextTab !== 'templates') {
      setDeleteCandidate(null);
    }
    setActiveTab(nextTab);
  };

  const selectTabWithFocus = (nextTab: LibraryTab) => {
    switchLibraryTab(nextTab);
    window.setTimeout(() => {
      if (nextTab === 'templates') templatesTabRef.current?.focus();
      else skillsTabRef.current?.focus();
    }, 0);
  };

  const handleTabListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      selectTabWithFocus(activeTab === 'templates' ? 'skills' : 'templates');
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectTabWithFocus('templates');
    } else if (event.key === 'End') {
      event.preventDefault();
      selectTabWithFocus('skills');
    }
  };

  const inferTemplateKindForDialog = (preferCanvasGraph: boolean): TemplateEditorDraft['templateKind'] => {
    if (selectedCategory === 'character') return 'character';
    if (selectedCategory === 'video') return 'video';
    if (selectedCategory === 'workflow') return 'workflow';
    if (preferCanvasGraph && currentNodes.length > 0) {
      const videoCount = currentNodes.filter((n) => ['t2v', 'i2v', 'interpolation', 'reference'].includes(n.data.kind)).length;
      const hasMulti = currentNodes.some((n) => n.data.kind === 'videoConcat' || n.data.kind === 'extend');
      if (videoCount === 1 && !hasMulti) return 'video';
      return 'workflow';
    }
    return 'video';
  };

  const handleOpenCreateDialog = (preferCanvasGraph = false) => {
    editorSessionRef.current += 1;
    setUploadingPreview(false);
    setPreviewUploadError(null);
    setEditorDirty(false);
    const kind = inferTemplateKindForDialog(preferCanvasGraph);
    setEditorDraft({
      title: '',
      description: '',
      category: 'custom',
      templateKind: kind,
      tagsText:
        kind === 'character'
          ? 'CharacterSheet, NhânVật, Custom'
          : kind === 'workflow'
            ? 'QuyTrình, Custom'
            : 'ChuẩnFlow, VideoMẫu, Custom',
      promptTemplate: '',
      useCurrentCanvasGraph: preferCanvasGraph ? currentNodes.length > 0 : false,
      preview: undefined,
      sampleCharacterName: '',
      sampleCharacterRole: '',
      sampleCharacterAppearance: '',
      sampleCharacterFormat: 'Bảng Character Sheet 6 khu vực (16:9 PNG)',
    });
  };

  const handleOpenEditDialog = (tpl: WorkflowTemplate) => {
    editorSessionRef.current += 1;
    setUploadingPreview(false);
    setPreviewUploadError(null);
    setEditorDirty(false);
    setEditorDraft({
      id: tpl.id,
      title: tpl.title,
      description: tpl.description,
      category: tpl.category,
      templateKind: tpl.templateKind ?? 'workflow',
      tagsText: tpl.tags.join(', '),
      promptTemplate: tpl.promptTemplate || '',
      useCurrentCanvasGraph: false,
      preview: tpl.preview,
      sampleCharacterName: tpl.sampleCharacterOutput?.characterName ?? '',
      sampleCharacterRole: tpl.sampleCharacterOutput?.roleSummary ?? '',
      sampleCharacterAppearance: tpl.sampleCharacterOutput?.visualAppearance ?? '',
      sampleCharacterFormat:
        tpl.sampleCharacterOutput?.outputFormat ?? 'Bảng Character Sheet 6 khu vực (16:9 PNG)',
    });
  };

  const handleUploadPreviewFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !editorDraft) return;
    const uploadSession = editorSessionRef.current;
    const draftKey = editorDraft.id || editorDraft.title;
    setPreviewUploadError(null);
    setUploadingPreview(true);
    try {
      const savedPreview = await saveUploadedTemplatePreview(file, draftKey);
      if (!mountedRef.current || editorSessionRef.current !== uploadSession) {
        void cleanupTemplatePreviewMedia(savedPreview);
        return;
      }
      tempUploadedPreviewsRef.current.push(savedPreview);
      setEditorDirty(true);
      setEditorDraft((prev) => (prev ? { ...prev, preview: savedPreview } : prev));
    } catch (err) {
      if (!mountedRef.current || editorSessionRef.current !== uploadSession) return;
      setPreviewUploadError(
        err instanceof Error ? err.message : 'Không thể tải tệp xem trước.',
      );
    } finally {
      if (mountedRef.current && editorSessionRef.current === uploadSession) {
        setUploadingPreview(false);
      }
    }
  };

  const handleInsertVariableToken = (token: string) => {
    if (!editorDraft) return;
    const el = editorPromptRef.current;
    const text = editorDraft.promptTemplate;
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = text.slice(0, start) + token + text.slice(end);
      patchEditorDraft({ promptTemplate: next });
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      }, 0);
      return;
    }
    const separator = text && !text.endsWith(' ') && !text.endsWith('\n') ? ' ' : '';
    patchEditorDraft({ promptTemplate: `${text}${separator}${token}` });
  };

  const handleSaveEditorDraft = () => {
    if (!editorDraft || !editorDraft.title.trim()) return;

    const tags = editorDraft.tagsText
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    const trimmedPromptTemplate = editorDraft.promptTemplate.trim();
    const detectedPromptVars = extractVariablesFromText(trimmedPromptTemplate);
    const blueprint =
      editorDraft.templateKind === 'character' ? CHARACTER_SHEET_BLUEPRINT_SECTIONS : undefined;

    const buildSampleCharacterDraft = (
      nodesForSample: readonly FlowNode[],
      previewForSample?: TemplatePreviewMedia,
      existingSample?: SampleCharacterOutputSpec,
      resetPreview = false,
    ): SampleCharacterOutputSpec | undefined => {
      if (editorDraft.templateKind !== 'character') return undefined;
      return ensureSampleCharacterOutput(
        {
          title: editorDraft.title.trim(),
          description: editorDraft.description.trim(),
          templateKind: 'character',
          nodes: nodesForSample,
          preview: previewForSample,
          sampleCharacterOutput: {
            characterName:
              editorDraft.sampleCharacterName.trim() ||
              existingSample?.characterName ||
              editorDraft.title.trim(),
            roleSummary:
              editorDraft.sampleCharacterRole.trim() ||
              existingSample?.roleSummary ||
              editorDraft.description.trim() ||
              'Công thức nhân vật tùy chỉnh',
            visualAppearance:
              editorDraft.sampleCharacterAppearance.trim() ||
              existingSample?.visualAppearance ||
              'Khóa nhận diện khuôn mặt, kiểu tóc, bảng màu và trang phục',
            colorPalette: existingSample?.colorPalette ?? ['#356BE6', '#F59E0B', '#1E293B', '#E2E8F0', '#F8FAFC'],
            outputFormat:
              editorDraft.sampleCharacterFormat.trim() ||
              existingSample?.outputFormat ||
              'Bảng Character Sheet 6 khu vực (16:9 PNG)',
            preview:
              previewForSample ??
              (resetPreview ? undefined : existingSample?.preview) ??
              defaultPreviewForTemplate({
                templateKind: 'character',
                title: editorDraft.title.trim(),
                nodes: nodesForSample,
              }),
            outputNodeId: existingSample?.outputNodeId,
            highlights: existingSample?.highlights ?? ['Khóa khuôn mặt & trang phục', 'Có mẫu nhân vật đầu ra'],
          },
        },
        previewForSample,
      );
    };

    if (editorDraft.id) {
      const existingTpl = templates.find((t) => t.id === editorDraft.id);
      const previewWasReset = Boolean(existingTpl?.preview && !editorDraft.preview);
      const sampleForUpdate = buildSampleCharacterDraft(
        editorDraft.useCurrentCanvasGraph && currentNodes.length > 0 ? currentNodes : (existingTpl?.nodes ?? []),
        editorDraft.preview,
        existingTpl?.sampleCharacterOutput,
        previewWasReset,
      );
      const updates: Partial<WorkflowTemplate> = {
        title: editorDraft.title.trim(),
        description: editorDraft.description.trim(),
        category: editorDraft.category,
        templateKind: editorDraft.templateKind,
        tags: tags.length > 0 ? tags : ['Custom'],
        promptTemplate: trimmedPromptTemplate || undefined,
        variables: detectedPromptVars.length > 0 ? detectedPromptVars : undefined,
        blueprintSections: blueprint,
        preview: editorDraft.preview,
        sampleCharacterOutput: sampleForUpdate,
      };

      // Đồng bộ cập nhật nodes khi người dùng sửa promptTemplate của mẫu tùy chỉnh
      // mà không bật ghi đè bằng canvas hiện tại.
      if (!editorDraft.useCurrentCanvasGraph && trimmedPromptTemplate && existingTpl) {
        const previousPrompt = (existingTpl.promptTemplate ?? '').trim();
        const existingNodes = existingTpl.nodes ?? [];
        const promptIndices = existingNodes
          .map((n, idx) => (n.data.kind === 'prompt' ? idx : -1))
          .filter((idx) => idx >= 0);

        if (promptIndices.length === 0) {
          const built = buildTemplateNodesFromPromptTemplate(
            trimmedPromptTemplate,
            existingTpl.defaultValues,
            editorDraft.templateKind,
            sampleForUpdate,
          );
          updates.nodes = built.nodes;
          updates.edges = built.edges;
        } else if (
          trimmedPromptTemplate !== previousPrompt
          || (promptIndices.length === 1 && (existingNodes[promptIndices[0]].data.config?.prompt ?? '').trim() !== trimmedPromptTemplate)
        ) {
          const targetIdx = promptIndices.length === 1
            ? promptIndices[0]
            : (promptIndices.find((idx) => (existingNodes[idx].data.config?.prompt ?? '').trim() === previousPrompt) ?? promptIndices[0]);
          const syncedNodes: FlowNode[] = JSON.parse(JSON.stringify(existingNodes));
          syncedNodes[targetIdx] = {
            ...syncedNodes[targetIdx],
            data: {
              ...syncedNodes[targetIdx].data,
              config: {
                ...(syncedNodes[targetIdx].data.config || {}),
                prompt: trimmedPromptTemplate,
              },
            },
          };
          updates.nodes = syncedNodes;
        }
      }

      const applyEditorUpdate = (finalUpdates: Partial<WorkflowTemplate>) => {
        const updated = updateCustomTemplate(editorDraft.id!, finalUpdates);
        if (!updated) {
          showFeedback('Không thể cập nhật template: bộ nhớ cục bộ đã đầy hoặc lỗi lưu trữ.');
          return;
        }
        const keptSrc = finalUpdates.preview?.src;
        for (const preview of tempUploadedPreviewsRef.current) {
          if (preview.src !== keptSrc) void cleanupTemplatePreviewMedia(preview);
        }
        tempUploadedPreviewsRef.current = [];
        editorSessionRef.current += 1;
        reload(updated.id);
        showFeedback(`Đã cập nhật template “${updated.title}”.`);
        setEditorDirty(false);
        setEditorDraft(null);
      };

      if (editorDraft.useCurrentCanvasGraph && currentNodes.length > 0) {
        setConfirmSpec({
          title: 'Ghi đè cấu trúc template?',
          description: `Thay thế toàn bộ node và dây nối của template “${editorDraft.title.trim()}” bằng canvas hiện tại.`,
          metaChips: [`${currentNodes.length} node`, `${currentEdges.length} dây nối`],
          hint: 'Không thể hoàn tác thay đổi cấu trúc bên trong template này.',
          confirmLabel: 'Cập nhật template',
          tone: 'warning',
          onConfirm: () => {
            applyEditorUpdate({
              ...updates,
              nodes: JSON.parse(JSON.stringify(currentNodes)),
              edges: JSON.parse(JSON.stringify(currentEdges)),
            });
          },
        });
        return;
      }

      applyEditorUpdate(updates);
      return;
    }

    let nodesToSave: FlowNode[] = [];
    let edgesToSave: FlowEdge[] = [];
    if (editorDraft.useCurrentCanvasGraph && currentNodes.length > 0) {
      nodesToSave = JSON.parse(JSON.stringify(currentNodes));
      edgesToSave = JSON.parse(JSON.stringify(currentEdges));
    } else if (trimmedPromptTemplate) {
      const built = buildTemplateNodesFromPromptTemplate(
        trimmedPromptTemplate,
        undefined,
        editorDraft.templateKind,
      );
      nodesToSave = built.nodes;
      edgesToSave = built.edges;
    } else {
      const starterPrompt =
        editorDraft.templateKind === 'character'
          ? `Studio Character Design Sheet for ${editorDraft.sampleCharacterName.trim() || editorDraft.title.trim()}: ${editorDraft.sampleCharacterAppearance.trim() || '{ngoại_hình}'}, {phong_cách_hình_ảnh}.`
          : `${editorDraft.description.trim() || editorDraft.title.trim()} — {nhân_vật} tại {bối_cảnh}, {câu_chuyện}, {phong_cách_hình_ảnh}.`;
      const built = buildTemplateNodesFromPromptTemplate(
        starterPrompt,
        undefined,
        editorDraft.templateKind,
      );
      nodesToSave = built.nodes;
      edgesToSave = built.edges;
    }

    const inferredBibleDefaults: VideoTemplateValues = {};
    if (editorDraft.useCurrentCanvasGraph && currentNodes.length > 0 && activeProjectId) {
      try {
        const bible = readFilmBible(activeProjectId);
        if (bible.characters[0]?.name) {
          inferredBibleDefaults['nhân_vật'] = bible.characters
            .slice(0, 2)
            .map((c) => (c.description ? `${c.name} (${c.description.slice(0, 80)})` : c.name))
            .join('; ');
        }
        if (bible.locations[0]?.name) {
          inferredBibleDefaults['bối_cảnh'] = bible.locations[0].description
            ? `${bible.locations[0].name} — ${bible.locations[0].description.slice(0, 100)}`
            : bible.locations[0].name;
        }
        if (bible.project.logline) inferredBibleDefaults['câu_chuyện'] = bible.project.logline;
        if (bible.style.visual) inferredBibleDefaults['phong_cách_hình_ảnh'] = bible.style.visual;
        if (bible.project.aspectRatio) inferredBibleDefaults['tỷ_lệ'] = bible.project.aspectRatio;
        if (bible.project.targetDuration) inferredBibleDefaults['thời_lượng'] = bible.project.targetDuration;
      } catch {
        // Ignore invalid/offline projectId when inferring FilmBible defaults
      }
    }

    const sampleForCreate = buildSampleCharacterDraft(nodesToSave, editorDraft.preview);
    const createdDurationSpec =
      editorDraft.templateKind === 'video'
        ? {
            seconds: STANDARD_FLOW_RECOMMENDED_SECONDS,
            maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
            extended: false as const,
            label: `Chuẩn Flow (${STANDARD_FLOW_RECOMMENDED_SECONDS}s)`,
          }
        : undefined;
    const createdDurationFormula =
      editorDraft.templateKind === 'workflow'
        ? inferDurationFormulaFromNodes(nodesToSave)
        : undefined;

    let created: WorkflowTemplate;
    try {
      created = saveCustomTemplate({
        title: editorDraft.title.trim(),
        description: editorDraft.description.trim() || 'Template do người dùng tự tạo',
        category: editorDraft.category,
        templateKind: editorDraft.templateKind,
        tags: tags.length > 0 ? tags : ['Custom'],
        nodes: nodesToSave,
        edges: edgesToSave,
        preview: editorDraft.preview,
        ...(Object.keys(inferredBibleDefaults).length > 0 ? { defaultValues: inferredBibleDefaults } : {}),
        ...(sampleForCreate ? { sampleCharacterOutput: sampleForCreate } : {}),
        ...(createdDurationSpec ? { durationSpec: createdDurationSpec } : {}),
        ...(createdDurationFormula ? { durationFormula: createdDurationFormula } : {}),
        ...(blueprint ? { blueprintSections: blueprint } : {}),
        ...(trimmedPromptTemplate ? { promptTemplate: trimmedPromptTemplate } : {}),
        ...(detectedPromptVars.length > 0 ? { variables: detectedPromptVars } : {}),
      });
    } catch (err) {
      const isQuota =
        err instanceof Error && (err.name === 'QuotaExceededError' || /quota/i.test(err.message));
      showFeedback(
        isQuota
          ? 'Không thể lưu template: bộ nhớ cục bộ đã đầy.'
          : 'Không thể lưu template mới.',
      );
      return;
    }

    for (const preview of tempUploadedPreviewsRef.current) {
      if (preview.src !== editorDraft.preview?.src) void cleanupTemplatePreviewMedia(preview);
    }
    tempUploadedPreviewsRef.current = [];
    editorSessionRef.current += 1;

    reload(created.id);
    if (selectedCategory === created.templateKind) {
      setSelectedCategory(created.templateKind);
    } else {
      setSelectedCategory('custom');
    }
    showFeedback(`Đã tạo template mới “${created.title}”.`);
    setEditorDirty(false);
    setEditorDraft(null);
  };

  const handleCloneTemplate = (tpl: WorkflowTemplate) => {
    try {
      const cloned = cloneAsCustomTemplate(tpl);
      reload(cloned.id);
      setSelectedCategory('custom');
      showFeedback(`Đã nhân bản “${tpl.title}” thành “${cloned.title}”.`);
    } catch (err) {
      const isQuota =
        err instanceof Error && (err.name === 'QuotaExceededError' || /quota/i.test(err.message));
      showFeedback(
        isQuota
          ? 'Không thể nhân bản template: bộ nhớ cục bộ đã đầy.'
          : 'Không thể nhân bản template.',
      );
    }
  };

  const handleSyncCurrentCanvasIntoTemplate = (tpl: WorkflowTemplate) => {
    if (currentNodes.length === 0) {
      showFeedback('Canvas hiện tại đang trống, không thể ghi đè.');
      return;
    }
    setConfirmSpec({
      title: 'Ghi đè nội dung template?',
      description: `Ghi đè nội dung template “${tpl.title}” bằng bố cục canvas hiện tại.`,
      metaChips: [`${currentNodes.length} node`, `${currentEdges.length} dây nối`],
      hint: 'Dữ liệu template trước đó sẽ không thể khôi phục bằng Ctrl+Z.',
      confirmLabel: 'Ghi đè template',
      tone: 'warning',
      onConfirm: () => {
        const updated = updateCustomTemplate(tpl.id, {
          nodes: JSON.parse(JSON.stringify(currentNodes)),
          edges: JSON.parse(JSON.stringify(currentEdges)),
        });
        if (updated) {
          reload(updated.id);
          showFeedback(`Đã đồng bộ ${currentNodes.length} nodes từ Canvas vào “${updated.title}”.`);
        } else {
          showFeedback('Không thể đồng bộ vào template: bộ nhớ cục bộ đã đầy hoặc lỗi lưu trữ.');
        }
      },
    });
  };

  const handleExportTemplate = (tpl: WorkflowTemplate) => {
    try {
      const json = exportTemplateToBundleJson(tpl);
      const safeName = tpl.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || tpl.id;
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeName}.flowtemplate.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showFeedback(`Đã xuất mẫu “${tpl.title}” (.flowtemplate.json).`);
    } catch {
      showFeedback('Không thể xuất tệp mẫu.');
    }
  };

  const handleImportTemplateFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = importTemplateFromBundleJson(text);
      setSelectedCategory('custom');
      reload(imported.id, 'custom');
      showFeedback(`Đã nhập mẫu “${imported.title}” vào mục Của tôi.`);
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'Tệp mẫu không hợp lệ (.flowtemplate.json).',
      );
    }
  };

  const counts = useMemo(
    () => ({
      character: templates.filter((t) => t.templateKind === 'character').length,
      video: templates.filter((t) => t.templateKind === 'video').length,
      workflow: templates.filter(
        (t) => t.templateKind === 'workflow' || (t.category !== 'custom' && !t.templateKind),
      ).length,
      custom: templates.filter((t) => t.category === 'custom').length,
    }),
    [templates],
  );

  const filtered = useMemo(
    () => filterTemplates(templates, search, selectedCategory),
    [templates, search, selectedCategory, filterTemplates],
  );

  const handleSearchChange = (nextSearch: string) => {
    setSearch(nextSearch);
    const nextFiltered = filterTemplates(templates, nextSearch, selectedCategory);
    if (nextFiltered.length === 0) {
      selectTemplate(null);
      setMobileInspectorOpen(false);
    } else if (!rawSelectedTpl || !nextFiltered.some((t) => t.id === rawSelectedTpl.id)) {
      selectTemplate(nextFiltered[0]);
    }
  };

  const handleCategoryChange = (nextCategory: TemplateFilterCategory) => {
    setSelectedCategory(nextCategory);
    const nextFiltered = filterTemplates(templates, search, nextCategory);
    if (nextFiltered.length === 0) {
      selectTemplate(null);
      setMobileInspectorOpen(false);
    } else if (!rawSelectedTpl || !nextFiltered.some((t) => t.id === rawSelectedTpl.id)) {
      selectTemplate(nextFiltered[0]);
    }
  };

  // Tối ưu hiệu năng: chỉ tính metadata thẻ một lần khi danh sách templates thay đổi,
  // tuyệt đối không gọi resolveTemplateWithVariables (JSON.parse/stringify) cho 16 thẻ mỗi phím gõ.
  const templateCardMeta = useMemo(() => {
    const map = new Map<
      string,
      {
        badge: { className: string; label: string };
        varCount: number;
        preview: TemplatePreviewMedia;
      }
    >();
    for (const tpl of templates) {
      const preview: TemplatePreviewMedia = tpl.sample
        ? tpl.sample.preview.kind === 'video'
          ? {
              ...tpl.sample.preview,
              poster: tpl.sample.thumbnail.src,
            }
          : tpl.sample.thumbnail
        : (tpl.preview ?? defaultPreviewForTemplate(tpl));
      map.set(tpl.id, {
        badge: templateBadgeMeta(tpl),
        varCount: extractTemplateVariables(tpl).length,
        preview,
      });
    }
    return map;
  }, [templates]);

  const selectedTemplateVars = useMemo(
    () => (rawSelectedTpl ? extractTemplateVariables(rawSelectedTpl) : []),
    [rawSelectedTpl],
  );

  const deferredVarValues = useDeferredValue(varValues);
  const deferredQuickBrief = useDeferredValue(quickBrief);

  const selectedBriefBinding = useMemo(
    () => (rawSelectedTpl ? applyQuickBriefToValues(rawSelectedTpl, varValues, quickBrief, lockedSlots) : null),
    [rawSelectedTpl, varValues, quickBrief, lockedSlots],
  );

  const selectedTpl = useMemo(
    () =>
      rawSelectedTpl
        ? resolveTemplateWithVariables(rawSelectedTpl, deferredVarValues, deferredQuickBrief, extendedValues, lockedSlots)
        : null,
    [rawSelectedTpl, deferredVarValues, deferredQuickBrief, extendedValues, lockedSlots],
  );

  const resolveSelectedTplLive = (): WorkflowTemplate | null =>
    rawSelectedTpl
      ? resolveTemplateWithVariables(rawSelectedTpl, varValues, quickBrief, extendedValues, lockedSlots)
      : null;

  const livePromptPreview = useMemo(
    () => (selectedTpl ? extractLivePromptPreview(selectedTpl) : ''),
    [selectedTpl],
  );

  const isSelectedVideoSample = rawSelectedTpl?.templateKind === 'video';
  const isSelectedWorkflow =
    rawSelectedTpl?.templateKind === 'workflow' ||
    (Boolean(rawSelectedTpl) && !rawSelectedTpl?.templateKind && rawSelectedTpl?.category !== 'custom');
  const hasVideoNodes = Boolean(
    rawSelectedTpl?.nodes.some((n) => ['t2v', 'i2v', 'interpolation', 'reference', 'extend'].includes(n.data.kind)),
  );
  const hasAspectNodes = Boolean(
    rawSelectedTpl?.nodes.some((n) =>
      ['t2i', 't2v', 'i2v', 'interpolation', 'reference', 'extend', 'storyboard9Grid'].includes(n.data.kind),
    ),
  );
  const rawRatioVal = varValues['tỷ_lệ'] ?? '';
  const rawDurationVal = varValues['thời_lượng'] ?? '';
  const ratioDefault = rawSelectedTpl?.defaultValues?.['tỷ_lệ'] ?? '';
  const durationDefault = rawSelectedTpl?.defaultValues?.['thời_lượng'] ?? '';
  const ratioError = (touchedVars['tỷ_lệ'] || (rawRatioVal.trim() !== '' && rawRatioVal !== ratioDefault))
    ? validateTemplateAspectRatio(rawRatioVal)
    : null;
  const durationError = (touchedVars['thời_lượng'] || (rawDurationVal.trim() !== '' && rawDurationVal !== durationDefault))
    ? validateTemplateDuration(
        rawDurationVal,
        isSelectedVideoSample ? { maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS } : undefined,
      )
    : null;
  const hasValidationError = Boolean(ratioError || durationError);
  const validationAnnouncement = [ratioError, durationError].filter(Boolean).join(' ');
  const activeWorkflowFormulaLabel = useMemo(
    () => (rawSelectedTpl ? formatDynamicWorkflowFormula(rawSelectedTpl, rawDurationVal) : ''),
    [rawSelectedTpl, rawDurationVal],
  );

  const selectedPreview = useMemo(
    () =>
      rawSelectedTpl
        ? (rawSelectedTpl.sample?.preview ?? rawSelectedTpl.preview ?? defaultPreviewForTemplate(rawSelectedTpl))
        : null,
    [rawSelectedTpl],
  );

  const handleOpenSelectedLightbox = useCallback(() => {
    if (selectedPreview) setLightboxPreview(selectedPreview);
  }, [selectedPreview]);

  const visibleVariables = useMemo(() => {
    if (varGroupFilter === 'all') return VIDEO_TEMPLATE_VARIABLES;
    return VIDEO_TEMPLATE_VARIABLES.filter((v) => v.group === varGroupFilter);
  }, [varGroupFilter]);

  const handleSendToDirector = () => {
    if (!rawSelectedTpl || locked || hasValidationError) return;
    const prompt = buildDirectorPromptFromTemplate(rawSelectedTpl, varValues, quickBrief, extendedValues, lockedSlots);
    window.dispatchEvent(
      new CustomEvent('flowgraph:director-prompt', {
        detail: { prompt, autoSend: false },
      }),
    );
    onClose();
  };

  if (!isOpen) return null;

  const isCharacterTpl = Boolean(
    rawSelectedTpl &&
    (rawSelectedTpl.templateKind === 'character' || rawSelectedTpl.blueprintSections?.length),
  );
  const blueprintSections =
    rawSelectedTpl?.blueprintSections ??
    (rawSelectedTpl?.category === 'custom' && rawSelectedTpl.templateKind === 'character'
      ? CHARACTER_SHEET_BLUEPRINT_SECTIONS
      : []);
  const showQuickRatio =
    (!isCharacterTpl || selectedTemplateVars.includes('tỷ_lệ')) &&
    (hasAspectNodes || selectedTemplateVars.includes('tỷ_lệ'));
  const showQuickDuration = hasVideoNodes && !isCharacterTpl && !isSelectedWorkflow;
  const videoDurationLabel =
    rawSelectedTpl?.durationSpec?.label ?? `Chuẩn Flow (${STANDARD_FLOW_RECOMMENDED_SECONDS}s)`;
  const selectedBadge = rawSelectedTpl ? templateBadgeMeta(rawSelectedTpl) : null;

  const editorEffectivePreview = editorDraft
    ? (editorDraft.preview ??
      defaultPreviewForTemplate({
        templateKind: editorDraft.templateKind,
        title: editorDraft.title || 'Mẫu mới',
        nodes: currentNodes,
      }))
    : null;

  return (
    <div className="modal-backdrop templates-modal-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="templates-modal-window"
        role="dialog"
        aria-modal="true"
        aria-label="Templates Library"
      >
        {/* Modal Header: Title + 2 Focused Tabs + Close */}
        <div className="tpl-modal-header">
          <div className="tpl-modal-title">
            <div className="tpl-modal-icon" aria-hidden="true">
              <LayoutTemplate size={18} />
            </div>
            <h2>THƯ VIỆN</h2>
          </div>

          <div className="tpl-header-actions">
            <div
              className="lib-tablist"
              role="tablist"
              aria-label="Mục thư viện"
              onKeyDown={handleTabListKeyDown}
            >
              <button
                ref={templatesTabRef}
                id="lib-tab-templates"
                type="button"
                role="tab"
                aria-selected={activeTab === 'templates'}
                tabIndex={activeTab === 'templates' ? 0 : -1}
                className="lib-tab"
                onClick={() => switchLibraryTab('templates')}
              >
                <LayoutTemplate size={14} aria-hidden="true" /> Mẫu quy trình
              </button>
              <button
                ref={skillsTabRef}
                id="lib-tab-skills"
                type="button"
                role="tab"
                aria-selected={activeTab === 'skills'}
                tabIndex={activeTab === 'skills' ? 0 : -1}
                className="lib-tab"
                onClick={() => switchLibraryTab('skills')}
              >
                <Sparkles size={14} aria-hidden="true" /> Kỹ năng AI
              </button>
            </div>

            <button
              type="button"
              className="fg-icon-btn close-modal-btn"
              onClick={onClose}
              title="Đóng"
              aria-label="Đóng Templates Library"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {feedback && (
          <div className="tpl-feedback-toast" role="status">
            <span>{feedback}</span>
          </div>
        )}

        {activeTab === 'skills' ? (
          <div className="lib-tabpanel" role="tabpanel" aria-labelledby="lib-tab-skills">
            <AiSkillsPanel onCloseModal={onClose} />
          </div>
        ) : (
          <div className="lib-tabpanel" role="tabpanel" aria-labelledby="lib-tab-templates">
            {/* Templates Sub-bar: Search, Creative Categories & Save Action */}
            <div className="tpl-modal-subbar">
              <div className="tpl-search-input-wrap" style={{ minWidth: 0 }}>
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchRef}
                  id="templates-search-input"
                  aria-label="Tìm kiếm mẫu workflow"
                  placeholder="Tìm mẫu Nhân vật, Video mẫu hoặc Quy trình (Veo, Nano Banana, Watermark)..."
                  value={search}
                  style={search ? { paddingRight: 34 } : undefined}
                  onChange={(e) => handleSearchChange(e.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    className="tpl-search-clear-btn"
                    aria-label="Xóa tìm kiếm mẫu"
                    title="Xóa tìm kiếm"
                    onClick={() => {
                      handleSearchChange('');
                      searchRef.current?.focus();
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="tpl-category-filters" role="group" aria-label="Lọc danh mục mẫu">
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'all' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'all'}
                  onClick={() => handleCategoryChange('all')}
                >
                  <Compass size={13} aria-hidden="true" /> Tất cả ({templates.length})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'character' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'character'}
                  onClick={() => handleCategoryChange('character')}
                >
                  <UserRound size={13} aria-hidden="true" /> Nhân vật ({counts.character})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'video' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'video'}
                  onClick={() => handleCategoryChange('video')}
                >
                  <Film size={13} aria-hidden="true" /> Video mẫu ({counts.video})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'workflow' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'workflow'}
                  onClick={() => handleCategoryChange('workflow')}
                >
                  <Layers size={13} aria-hidden="true" /> Quy trình ({counts.workflow})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'custom' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'custom'}
                  onClick={() => handleCategoryChange('custom')}
                >
                  <Zap size={13} aria-hidden="true" /> Của tôi ({counts.custom})
                </button>
              </div>

              <div className="tpl-subbar-actions">
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.flowtemplate.json"
                  className="tpl-sr-only"
                  aria-label="Nhập mẫu từ tệp JSON"
                  onChange={(e) => void handleImportTemplateFile(e)}
                />
                <button
                  type="button"
                  className="fg-btn tpl-import-btn"
                  onClick={() => importInputRef.current?.click()}
                  disabled={locked}
                  title="Nhập mẫu đã chia sẻ (.flowtemplate.json)"
                >
                  <FileUp size={13} aria-hidden="true" /> Nhập
                </button>
                <button
                  type="button"
                  className="fg-btn tpl-create-btn"
                  onClick={() => handleOpenCreateDialog(false)}
                  disabled={locked}
                  title="Tạo mới công thức Nhân vật, Video mẫu hoặc Quy trình tùy chỉnh"
                >
                  <Plus size={14} aria-hidden="true" /> Tạo mẫu
                </button>
                <button
                  type="button"
                  className="fg-btn tpl-save-canvas-btn"
                  onClick={() => handleOpenCreateDialog(true)}
                  disabled={locked || currentNodes.length === 0}
                  title={
                    currentNodes.length === 0
                      ? 'Canvas đang trống — hãy dựng ít nhất 1 node để lưu thành mẫu'
                      : 'Lưu toàn bộ graph trên Canvas hiện tại thành template'
                  }
                >
                  <BookmarkCheck size={14} aria-hidden="true" /> Lưu canvas thành mẫu
                </button>
              </div>
            </div>

            {/* Templates Master-Detail Body */}
            <div className={`tpl-modal-body${mobileInspectorOpen ? ' is-mobile-inspector' : ''}`}>
              <div className="tpl-cards-grid">
                {filtered.length === 0 ? (
                  <div className="tpl-empty-showcase">
                    <BookmarkPlus size={44} color="var(--muted)" aria-hidden="true" />
                    <strong>{templates.length === 0 ? 'Chưa có mẫu nào' : 'Không tìm thấy mẫu phù hợp'}</strong>
                    <span>
                      {templates.length === 0
                        ? 'Tạo mẫu mới hoặc lưu workflow đang mở trên Canvas để bắt đầu bộ mẫu riêng của bạn.'
                        : 'Thử từ khóa khác hoặc tạo mẫu mới từ canvas.'}
                    </span>
                    <div style={{ display: 'inline-flex', gap: 8, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <button
                        type="button"
                        className="fg-btn fg-btn-primary"
                        onClick={() => handleOpenCreateDialog(false)}
                        disabled={locked}
                      >
                        <Plus size={14} aria-hidden="true" /> Tạo mẫu mới
                      </button>
                      {currentNodes.length > 0 && (
                        <button
                          type="button"
                          className="fg-btn"
                          onClick={() => handleOpenCreateDialog(true)}
                          disabled={locked}
                        >
                          <BookmarkCheck size={14} aria-hidden="true" /> Lưu canvas thành mẫu
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  filtered.map((rawTpl) => {
                    const isSelected = rawSelectedTpl?.id === rawTpl.id;
                    const cardMeta = templateCardMeta.get(rawTpl.id);
                    const badge = cardMeta?.badge ?? templateBadgeMeta(rawTpl);
                    const cardVarCount = cardMeta?.varCount ?? 0;
                    const cardPreview = cardMeta?.preview ?? rawTpl.preview ?? defaultPreviewForTemplate(rawTpl);
                    return (
                      <div
                        key={rawTpl.id}
                        className={`tpl-card-showcase ${isSelected ? 'selected' : ''}`}
                        onClick={() => selectTemplate(rawTpl)}
                      >
                        <TemplateMediaPreview preview={cardPreview} variant="card" />

                        <div className="tpl-card-showcase-top" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                            <span className={`tpl-badge ${badge.className}`}>{badge.label}</span>
                            {rawTpl.category === 'custom' && rawTpl.templateKind && (
                              <span className="tpl-badge custom">CỦA TÔI</span>
                            )}
                            {rawTpl.templateKind === 'character' ? (
                              <span className="tpl-var-count-badge">
                                {rawTpl.sampleCharacterOutput ? 'Có mẫu đầu ra' : '6 khu vực'}
                              </span>
                            ) : rawTpl.templateKind === 'video' ? (
                              <span className="tpl-duration-badge">
                                {rawTpl.durationSpec?.label ?? `Chuẩn Flow (${STANDARD_FLOW_RECOMMENDED_SECONDS}s)`}
                              </span>
                            ) : rawTpl.durationFormula ? (
                              <span className="tpl-duration-badge">
                                {rawTpl.durationFormula.totalSeconds > 0
                                  ? `${rawTpl.durationFormula.shotCount} cảnh · ${rawTpl.durationFormula.totalSeconds}s`
                                  : 'Tùy biến nhanh'}
                              </span>
                            ) : cardVarCount > 0 ? (
                              <span className="tpl-var-count-badge">{cardVarCount} biến</span>
                            ) : null}
                          </div>
                          <span className="tpl-node-count">
                            {rawTpl.nodes.length} node · {rawTpl.edges.length} dây nối
                          </span>
                        </div>

                        <h3 className="tpl-card-showcase-title">
                          <button
                            type="button"
                            className="tpl-card-title-btn"
                            aria-pressed={isSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectTemplate(rawTpl);
                            }}
                          >
                            {rawTpl.title}
                          </button>
                        </h3>
                        <p className="tpl-card-showcase-desc">{rawTpl.description}</p>

                        {rawTpl.templateKind === 'character' && rawTpl.sampleCharacterOutput && (
                          <div
                            className="tpl-card-sample-caption"
                            title={`${rawTpl.sampleCharacterOutput.characterName} — ${rawTpl.sampleCharacterOutput.outputFormat}`}
                          >
                            <strong>Mẫu đầu ra:</strong> {rawTpl.sampleCharacterOutput.characterName}
                          </div>
                        )}

                        {rawTpl.tags.length > 0 && (
                          <div className="tpl-card-showcase-tags">
                            {rawTpl.tags.slice(0, 3).map((t) => (
                              <span key={t} className="tpl-tag-pill">
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="tpl-card-showcase-foot">
                          <button
                            type="button"
                            className="fg-btn tpl-card-detail-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              selectTemplate(rawTpl);
                              setMobileInspectorOpen(true);
                            }}
                          >
                            Chi tiết
                          </button>
                          <button
                            type="button"
                            className="fg-btn fg-btn-primary tpl-launch-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              const resolvedForApply = isSelected
                                ? resolveSelectedTplLive()
                                : resolveTemplateWithVariables(rawTpl, rawTpl.defaultValues ?? {});
                              if (resolvedForApply && onApplyTemplate(resolvedForApply)) onClose();
                            }}
                            disabled={locked || (isSelected && hasValidationError)}
                          >
                            <Layers size={13} aria-hidden="true" /> Dùng mẫu
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right Inspector: Sample Media Player + Visual Blueprint + Quick Brief */}
              <div className="tpl-inspector-panel">
                {selectedTpl && rawSelectedTpl && selectedPreview ? (
                  <div className="tpl-inspector-content">
                    <div className="tpl-preview-header">
                      <button
                        type="button"
                        className="fg-btn tpl-btn-compact tpl-mobile-back-btn"
                        onClick={() => setMobileInspectorOpen(false)}
                      >
                        <ArrowLeft size={13} aria-hidden="true" /> Danh sách mẫu
                      </button>
                      <div className="tpl-inspector-head-row" style={{ flexWrap: 'wrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                          {selectedBadge && (
                            <span className={`tpl-badge ${selectedBadge.className}`}>
                              {selectedBadge.label}
                            </span>
                          )}
                          {isCharacterTpl ? (
                            <span className="tpl-var-count-badge">
                              {blueprintSections.length > 0 ? 'Bảng 6 khu vực · Có mẫu đầu ra' : 'Nhân vật đồng nhất · Có mẫu đầu ra'}
                            </span>
                          ) : isSelectedVideoSample ? (
                            <span className="tpl-duration-badge">
                              {/không extend/i.test(videoDurationLabel)
                                ? videoDurationLabel
                                : `${videoDurationLabel} · Không extend`}
                            </span>
                          ) : isSelectedWorkflow ? (
                            <span className="tpl-duration-badge">
                              {activeWorkflowFormulaLabel}
                            </span>
                          ) : selectedTemplateVars.length > 0 ? (
                            <span className="tpl-var-count-badge">
                              {selectedTemplateVars.length} biến thay thế
                            </span>
                          ) : null}
                        </div>
                        <div className="tpl-inspector-head-actions">
                          <button
                            type="button"
                            className="fg-btn tpl-btn-compact"
                            onClick={() => handleExportTemplate(rawSelectedTpl)}
                            title="Xuất mẫu ra tệp .flowtemplate.json để chia sẻ"
                          >
                            <Download size={12} aria-hidden="true" /> Xuất
                          </button>
                          {rawSelectedTpl.category === 'custom' ? (
                            <>
                              <button
                                type="button"
                                className="fg-btn tpl-btn-compact"
                                onClick={() => handleOpenEditDialog(rawSelectedTpl)}
                                disabled={locked}
                                title="Sửa tên, mô tả, ảnh/video mẫu, khung biến"
                              >
                                <Pencil size={12} aria-hidden="true" /> Sửa
                              </button>
                              <button
                                type="button"
                                className="fg-btn fg-btn-danger tpl-btn-compact"
                                onClick={() => setDeleteCandidate(rawSelectedTpl)}
                                disabled={locked}
                                title="Xóa template"
                              >
                                <Trash2 size={12} aria-hidden="true" /> Xóa
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="fg-btn tpl-btn-compact"
                              onClick={() => handleCloneTemplate(rawSelectedTpl)}
                              disabled={locked}
                              title="Nhân bản thành template tùy chỉnh"
                            >
                              <Copy size={12} aria-hidden="true" /> Nhân bản
                            </button>
                          )}
                        </div>
                      </div>
                      <h3>{rawSelectedTpl.title}</h3>
                      <p>{rawSelectedTpl.description}</p>
                    </div>

                    <div className="tpl-architecture-spec">
                      <div className="tpl-inspector-scroll">
                        {/* Sample Image / Video Preview with Lightbox Zoom */}
                        <TemplateMediaPreview
                          preview={selectedPreview}
                          variant="inspector"
                          onOpenLightbox={handleOpenSelectedLightbox}
                          honestEmptyMessage={
                            rawSelectedTpl.category === 'custom'
                              ? undefined
                              : 'Chưa có mẫu thực tế cho quy trình này'
                          }
                        />

                        {rawSelectedTpl.sample && (
                          <TemplateSampleShowcase
                            sample={rawSelectedTpl.sample}
                            onOpenLightbox={setLightboxPreview}
                          />
                        )}

                        {/* Đầu ra nhân vật mẫu (bắt buộc hiển thị cho mọi công thức Nhân vật) */}
                        {isCharacterTpl && selectedTpl.sampleCharacterOutput && (
                          <div className="tpl-char-sample-card" aria-label="Đầu ra nhân vật mẫu">
                            <div className="tpl-char-sample-head">
                              <strong>Đầu ra nhân vật mẫu</strong>
                              <span className="tpl-char-output-format">
                                {selectedTpl.sampleCharacterOutput.outputFormat}
                              </span>
                            </div>
                            <div className="tpl-char-sample-name">
                              {selectedTpl.sampleCharacterOutput.characterName}
                            </div>
                            <p className="tpl-char-sample-role">
                              {selectedTpl.sampleCharacterOutput.roleSummary}
                            </p>
                            <p className="tpl-char-sample-appearance">
                              {selectedTpl.sampleCharacterOutput.visualAppearance}
                            </p>
                            <div className="tpl-char-sample-meta-row">
                              <div className="tpl-char-palette" aria-label="Bảng màu nhân vật mẫu">
                                {selectedTpl.sampleCharacterOutput.colorPalette.map((hex) => (
                                  <span
                                    key={hex}
                                    className="tpl-char-palette-swatch"
                                    style={{ backgroundColor: hex }}
                                    title={hex}
                                  />
                                ))}
                              </div>
                              <div className="tpl-char-highlights">
                                {selectedTpl.sampleCharacterOutput.highlights.map((item) => (
                                  <span key={item} className="tpl-char-highlight-chip">
                                    {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Tùy chỉnh nhanh Quy trình Phim ngắn (Nhân vật, Bối cảnh, Câu chuyện, Công thức thời lượng) */}
                        {isSelectedWorkflow && rawSelectedTpl.nodes.some(n => ['t2v', 'i2v', 'interpolation', 'reference', 'extend'].includes(n.data.kind)) && (
                          <div className="tpl-workflow-customizer" aria-label="Tùy chỉnh quy trình phim ngắn">
                            <div className="tpl-brief-head">
                              <strong>Tùy chỉnh nhanh quy trình phim ngắn</strong>
                              <span>Đổi Nhân vật, Bối cảnh, Câu chuyện & Công thức thời lượng</span>
                            </div>
                            <div className="tpl-workflow-customizer-grid">
                              <div className="tpl-quick-field">
                                <div className="tpl-slot-head-row">
                                  <span>Nhân vật</span>
                                  <button
                                    type="button"
                                    className="tpl-slot-lock-btn"
                                    aria-pressed={Boolean(lockedSlots['nhân_vật'])}
                                    onClick={() => toggleSlotLock('nhân_vật')}
                                    title={lockedSlots['nhân_vật'] ? 'Đang khóa theo mẫu gốc — bấm để mở cho phép đổi' : 'Bấm để khóa giữ nguyên nhân vật mẫu'}
                                  >
                                    {lockedSlots['nhân_vật'] ? <><Lock size={10} aria-hidden="true" /> Giữ nguyên</> : <><Unlock size={10} aria-hidden="true" /> Đổi</>}
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  className="tpl-quick-field-input"
                                  aria-label="Nhân vật quy trình"
                                  placeholder="VD: Sora, phi công tàu lượn 22 tuổi..."
                                  disabled={Boolean(lockedSlots['nhân_vật'])}
                                  value={varValues['nhân_vật'] ?? ''}
                                  onChange={(e) =>
                                    setVarValues((prev) => ({ ...prev, 'nhân_vật': e.target.value }))
                                  }
                                />
                              </div>
                              <div className="tpl-quick-field">
                                <div className="tpl-slot-head-row">
                                  <span>Bối cảnh</span>
                                  <button
                                    type="button"
                                    className="tpl-slot-lock-btn"
                                    aria-pressed={Boolean(lockedSlots['bối_cảnh'])}
                                    onClick={() => toggleSlotLock('bối_cảnh')}
                                    title={lockedSlots['bối_cảnh'] ? 'Đang khóa theo mẫu gốc — bấm để mở cho phép đổi' : 'Bấm để khóa giữ nguyên bối cảnh mẫu'}
                                  >
                                    {lockedSlots['bối_cảnh'] ? <><Lock size={10} aria-hidden="true" /> Giữ nguyên</> : <><Unlock size={10} aria-hidden="true" /> Đổi</>}
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  className="tpl-quick-field-input"
                                  aria-label="Bối cảnh quy trình"
                                  placeholder="VD: Thành phố nổi trên mây, bến cảng đêm mưa..."
                                  disabled={Boolean(lockedSlots['bối_cảnh'])}
                                  value={varValues['bối_cảnh'] ?? ''}
                                  onChange={(e) =>
                                    setVarValues((prev) => ({ ...prev, 'bối_cảnh': e.target.value }))
                                  }
                                />
                              </div>
                              <div className="tpl-quick-field is-full">
                                <div className="tpl-slot-head-row">
                                  <span>Câu chuyện</span>
                                  <button
                                    type="button"
                                    className="tpl-slot-lock-btn"
                                    aria-pressed={Boolean(lockedSlots['câu_chuyện'])}
                                    onClick={() => toggleSlotLock('câu_chuyện')}
                                    title={lockedSlots['câu_chuyện'] ? 'Đang khóa theo mẫu gốc — bấm để mở cho phép đổi' : 'Bấm để khóa giữ nguyên cốt truyện mẫu'}
                                  >
                                    {lockedSlots['câu_chuyện'] ? <><Lock size={10} aria-hidden="true" /> Giữ nguyên</> : <><Unlock size={10} aria-hidden="true" /> Đổi</>}
                                  </button>
                                </div>
                                <textarea
                                  className="tpl-quick-field-textarea"
                                  aria-label="Câu chuyện quy trình"
                                  rows={2}
                                  placeholder="VD: Hành trình giải cứu, xung đột cao trào và cái kết..."
                                  disabled={Boolean(lockedSlots['câu_chuyện'])}
                                  value={varValues['câu_chuyện'] ?? ''}
                                  onChange={(e) =>
                                    setVarValues((prev) => ({ ...prev, 'câu_chuyện': e.target.value }))
                                  }
                                />
                              </div>
                            </div>
                            <div className="tpl-workflow-formula-bar">
                              <div className="tpl-workflow-formula-head">
                                <span>Công thức thời lượng video</span>
                                <strong>{activeWorkflowFormulaLabel}</strong>
                              </div>
                              <div className="tpl-workflow-formula-presets">
                                {(rawSelectedTpl.durationFormula?.presets && rawSelectedTpl.durationFormula.presets.length > 0
                                  ? rawSelectedTpl.durationFormula.presets
                                  : WORKFLOW_DURATION_PRESETS.map((dur) => ({
                                      label: dur,
                                      totalDuration: dur,
                                      formula: dur,
                                    }))
                                ).map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    className="tpl-var-preset-btn tpl-formula-preset-btn"
                                    title={preset.formula}
                                    aria-pressed={(varValues['thời_lượng'] ?? '').trim() === preset.totalDuration}
                                    onClick={() => {
                                      setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }));
                                      setVarValues((prev) => ({ ...prev, 'thời_lượng': preset.totalDuration }));
                                    }}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                                <input
                                  id="tpl-quick-duration"
                                  type="text"
                                  className={`tpl-quick-inline-input${durationError ? ' is-invalid' : ''}`}
                                  aria-label="Nhập thời lượng video"
                                  aria-invalid={durationError ? 'true' : 'false'}
                                  aria-describedby={durationError ? 'tpl-quick-duration-error' : undefined}
                                  placeholder="30s"
                                  value={rawDurationVal}
                                  onBlur={() => setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }))}
                                  onChange={(e) => {
                                    setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }));
                                    setVarValues((prev) => ({ ...prev, 'thời_lượng': e.target.value }));
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Khu vực điền biến mẫu quan trọng & Mô tả nhanh — đặt ngay đầu Inspector */}
                        <div className="tpl-brief-box">
                          <div className="tpl-brief-head">
                            <label htmlFor="tpl-quick-brief">Mô tả nhanh & biến chính</label>
                            <span>Áp dụng trực tiếp khi Nạp vào canvas hoặc gửi AI</span>
                          </div>
                          <textarea
                            id="tpl-quick-brief"
                            className="tpl-brief-textarea"
                            aria-label="Mô tả ngắn cho AI tự điền mẫu"
                            rows={2}
                            placeholder={
                              isCharacterTpl
                                ? 'VD: Nhân vật nữ tên Linh 24 tuổi, tóc ngắn ngang vai, áo khoác denim xanh, ánh mắt tự tin...'
                                : rawSelectedTpl.templateKind === 'video'
                                  ? 'VD: Clip ngắn chuẩn Flow 8s về sản phẩm hoặc nhân vật trong bối cảnh phố đêm mưa, phong cách điện ảnh...'
                                  : 'VD: Áp dụng quy trình này cho câu chuyện mới, nhân vật mới và bối cảnh mới...'
                            }
                            value={quickBrief}
                            onChange={(e) => setQuickBrief(e.target.value)}
                          />
                          {quickBrief.trim() && selectedBriefBinding && (
                            <div className="tpl-brief-binding-hint" role="status">
                              {selectedBriefBinding.appliedToKey
                                ? `Khi nạp vào canvas, mô tả này sẽ điền trực tiếp vào biến {${selectedBriefBinding.appliedToKey}}.`
                                : 'Khi nạp vào canvas, mô tả này sẽ được gắn trực tiếp vào Prompt chính trên đồ thị.'}
                            </div>
                          )}

                          <div className="tpl-quick-chips">
                            <div className="tpl-quick-group">
                              <span className="tpl-quick-label">Phong cách:</span>
                              {CHARACTER_STYLE_PRESETS.map((style) => (
                                <button
                                  key={style}
                                  type="button"
                                  className="tpl-var-preset-btn"
                                  aria-pressed={(varValues['phong_cách_hình_ảnh'] ?? '').includes(style)}
                                  onClick={() =>
                                    setVarValues((prev) => ({
                                      ...prev,
                                      'phong_cách_hình_ảnh': style,
                                    }))
                                  }
                                >
                                  {style}
                                </button>
                              ))}
                            </div>

                            {showQuickRatio && (
                              <div className="tpl-quick-group">
                                <label className="tpl-quick-label" htmlFor="tpl-quick-ratio">Tỷ lệ:</label>
                                {(hasVideoNodes ? (['9:16', '16:9'] as const) : (['9:16', '16:9', '1:1'] as const)).map((ratio) => (
                                  <button
                                    key={ratio}
                                    type="button"
                                    className="tpl-var-preset-btn"
                                    aria-pressed={(varValues['tỷ_lệ'] ?? '').trim() === ratio}
                                    onClick={() => {
                                      setTouchedVars((prev) => ({ ...prev, 'tỷ_lệ': true }));
                                      setVarValues((prev) => ({ ...prev, 'tỷ_lệ': ratio }));
                                    }}
                                  >
                                    {ratio}
                                  </button>
                                ))}
                                <input
                                  id="tpl-quick-ratio"
                                  type="text"
                                  className={`tpl-quick-inline-input${ratioError ? ' is-invalid' : ''}`}
                                  aria-label="Nhập tỷ lệ khung hình"
                                  aria-invalid={ratioError ? 'true' : 'false'}
                                  aria-describedby={ratioError ? 'tpl-quick-ratio-error' : undefined}
                                  placeholder="16:9"
                                  value={rawRatioVal}
                                  onBlur={() => setTouchedVars((prev) => ({ ...prev, 'tỷ_lệ': true }))}
                                  onChange={(e) => {
                                    setTouchedVars((prev) => ({ ...prev, 'tỷ_lệ': true }));
                                    setVarValues((prev) => ({ ...prev, 'tỷ_lệ': e.target.value }));
                                  }}
                                />
                              </div>
                            )}

                            {showQuickDuration && (
                              <div className="tpl-quick-group">
                                <label className="tpl-quick-label" htmlFor="tpl-quick-duration">
                                  {isSelectedVideoSample ? 'Thời lượng (Chuẩn Flow):' : 'Thời lượng:'}
                                </label>
                                {(isSelectedVideoSample
                                  ? STANDARD_FLOW_DURATION_PRESETS
                                  : (['15s', '30s', '60s'] as const)
                                ).map((dur) => (
                                  <button
                                    key={dur}
                                    type="button"
                                    className="tpl-var-preset-btn"
                                    aria-pressed={(varValues['thời_lượng'] ?? '').trim() === dur}
                                    onClick={() => {
                                      setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }));
                                      setVarValues((prev) => ({ ...prev, 'thời_lượng': dur }));
                                    }}
                                  >
                                    {dur}
                                  </button>
                                ))}
                                <input
                                  id="tpl-quick-duration"
                                  type="text"
                                  className={`tpl-quick-inline-input${durationError ? ' is-invalid' : ''}`}
                                  aria-label="Nhập thời lượng video"
                                  aria-invalid={durationError ? 'true' : 'false'}
                                  aria-describedby={durationError ? 'tpl-quick-duration-error' : undefined}
                                  placeholder={isSelectedVideoSample ? '8s' : '30s'}
                                  value={rawDurationVal}
                                  onBlur={() => setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }))}
                                  onChange={(e) => {
                                    setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }));
                                    setVarValues((prev) => ({ ...prev, 'thời_lượng': e.target.value }));
                                  }}
                                />
                              </div>
                            )}
                          </div>

                          {ratioError && (
                            <p id="tpl-quick-ratio-error" className="tpl-var-validation-warning" role="alert">
                              {ratioError}
                            </p>
                          )}
                          {durationError && (
                            <p id="tpl-quick-duration-error" className="tpl-var-validation-warning" role="alert">
                              {durationError}
                            </p>
                          )}
                          <div className="tpl-sr-only" aria-live="polite">{validationAnnouncement}</div>

                          {/* Xem trước Prompt trực tiếp (Live Prompt Preview) */}
                          {livePromptPreview && (
                            <div className="tpl-live-prompt-preview" aria-label="Xem trước Prompt trực tiếp">
                              <div className="tpl-live-prompt-head">
                                <strong>Xem trước Prompt trực tiếp</strong>
                                <span>Cập nhật theo biến & mô tả nhanh</span>
                              </div>
                              <pre className="tpl-live-prompt-body">{livePromptPreview}</pre>
                            </div>
                          )}
                        </div>

                        {/* Visual Blueprint Anatomy */}
                        {isCharacterTpl && blueprintSections.length > 0 ? (
                          <div className="tpl-blueprint-grid" aria-label="Cấu trúc Character Sheet">
                            {blueprintSections.map((sec) => (
                              <div key={sec.title} className="tpl-blueprint-cell">
                                <strong>{sec.title}</strong>
                                <span>{sec.detail}</span>
                              </div>
                            ))}
                          </div>
                        ) : (rawSelectedTpl.templateKind === 'video' || selectedTemplateVars.length > 0) && (
                          <div className="tpl-blueprint-grid" aria-label="Cấu trúc 17 biến Video Template">
                            {VIDEO_TEMPLATE_VAR_GROUPS.map((group) => (
                              <div key={group.id} className="tpl-blueprint-cell">
                                <strong>{group.label}</strong>
                                <div className="tpl-var-chip-row">
                                  {(VARS_BY_GROUP.get(group.id) ?? []).map((v) => (
                                    <span key={v.key} className="tpl-var-token" title={v.meaning}>
                                      {v.token}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Collapsible Drawers (collapsed by default) */}
                        <div className="tpl-drawer-toggles">
                          <button
                            type="button"
                            className="tpl-inspector-tab"
                            aria-expanded={showPipeline}
                            onClick={() => setShowPipeline((prev) => !prev)}
                          >
                            <Workflow size={13} aria-hidden="true" /> Xem cấu trúc ({selectedTpl.nodes.length} node)
                          </button>
                          <button
                            type="button"
                            className="tpl-inspector-tab"
                            aria-expanded={showManualVars}
                            onClick={() => setShowManualVars((prev) => !prev)}
                          >
                            <SlidersHorizontal size={13} aria-hidden="true" /> Chỉnh tay từng biến ({VIDEO_TEMPLATE_VARIABLES.length})
                          </button>
                          <button
                            type="button"
                            className="tpl-inspector-tab"
                            aria-expanded={showFlowSlots}
                            onClick={() => setShowFlowSlots((prev) => !prev)}
                          >
                            <Sparkles size={13} aria-hidden="true" /> Thành phần Google Flow ({GOOGLE_FLOW_EXTENDED_SLOTS.length})
                          </button>
                        </div>

                        {showFlowSlots && (
                          <div className="tpl-collapsible-section" aria-label="Tùy chỉnh thủ công thành phần Google Flow">
                            <div className="tpl-var-toolbar">
                              <span className="tpl-quick-label">
                                Đổi riêng 1 vài thành phần (món ăn, đạo cụ, ánh sáng, thoại, âm thanh) — bấm Khóa để giữ nguyên
                              </span>
                              <button
                                type="button"
                                className="fg-btn tpl-btn-compact"
                                onClick={() => setExtendedValues({})}
                                title="Xóa các tùy chỉnh Google Flow mở rộng"
                              >
                                <RotateCcw size={11} aria-hidden="true" /> Đặt lại
                              </button>
                            </div>
                            <div className="tpl-var-list">
                              {GOOGLE_FLOW_EXTENDED_SLOTS.map((slot) => {
                                const inputId = `tpl-flow-slot-${slot.key}`;
                                const isLocked = Boolean(lockedSlots[slot.key]);
                                const val = extendedValues[slot.key] ?? '';
                                return (
                                  <div key={slot.key} className="tpl-var-field is-full">
                                    <div className="tpl-var-label-row">
                                      <label className="tpl-var-label" htmlFor={inputId}>
                                        {slot.label}
                                      </label>
                                      <button
                                        type="button"
                                        className="tpl-slot-lock-btn"
                                        aria-pressed={isLocked}
                                        onClick={() => toggleSlotLock(slot.key)}
                                      >
                                        {isLocked ? <><Lock size={10} aria-hidden="true" /> Giữ nguyên</> : <><Unlock size={10} aria-hidden="true" /> Đổi</>}
                                      </button>
                                    </div>
                                    <p className="tpl-flow-slot-rule">{slot.googleFlowRule}</p>
                                    <input
                                      id={inputId}
                                      type="text"
                                      className="tpl-var-input"
                                      disabled={isLocked}
                                      placeholder={slot.meaning}
                                      value={val}
                                      onChange={(e) =>
                                        setExtendedValues((prev) => ({ ...prev, [slot.key]: e.target.value }))
                                      }
                                    />
                                    <div className="tpl-var-presets">
                                      {slot.presets.map((preset) => (
                                        <button
                                          key={preset}
                                          type="button"
                                          className="tpl-var-preset-btn"
                                          disabled={isLocked}
                                          aria-pressed={val.trim() === preset}
                                          onClick={() =>
                                            setExtendedValues((prev) => ({ ...prev, [slot.key]: preset }))
                                          }
                                        >
                                          {preset}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {showManualVars && (
                          <div className="tpl-collapsible-section">
                            <div className="tpl-var-toolbar">
                              <div className="tpl-var-groups" role="group" aria-label="Nhóm biến template">
                                <button
                                  type="button"
                                  className="tpl-var-group-btn"
                                  aria-pressed={varGroupFilter === 'all'}
                                  onClick={() => setVarGroupFilter('all')}
                                >
                                  Tất cả ({VIDEO_TEMPLATE_VARIABLES.length})
                                </button>
                                {VIDEO_TEMPLATE_VAR_GROUPS.map((g) => (
                                  <button
                                    key={g.id}
                                    type="button"
                                    className="tpl-var-group-btn"
                                    aria-pressed={varGroupFilter === g.id}
                                    onClick={() => setVarGroupFilter(g.id)}
                                  >
                                    {g.label}
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                className="fg-btn tpl-btn-compact"
                                onClick={() => setVarValues({ ...(rawSelectedTpl.defaultValues ?? {}) })}
                                title="Khôi phục giá trị mặc định của mẫu"
                              >
                                <RotateCcw size={11} aria-hidden="true" /> Đặt lại
                              </button>
                            </div>

                            <div className="tpl-var-list">
                              {visibleVariables.map((def) => {
                                const inputId = `tpl-var-${def.key}`;
                                const errorId = `tpl-var-err-${def.key}`;
                                const val = varValues[def.key] ?? '';
                                const isBound = selectedTemplateVars.includes(def.key);
                                const fieldError = def.key === 'tỷ_lệ'
                                  ? ratioError
                                  : def.key === 'thời_lượng'
                                    ? durationError
                                    : null;
                                return (
                                  <div
                                    key={def.key}
                                    className={`tpl-var-field${def.multiline ? ' is-full' : ''}${isBound ? ' is-bound' : ''}${fieldError ? ' is-invalid' : ''}`}
                                  >
                                    <div className="tpl-var-label-row">
                                      <label className="tpl-var-label" htmlFor={inputId}>
                                        {def.label}
                                      </label>
                                      <span className="tpl-var-token" title={def.token}>{def.token}</span>
                                    </div>

                                    {def.multiline ? (
                                      <textarea
                                        id={inputId}
                                        className="tpl-var-textarea"
                                        rows={2}
                                        placeholder={def.placeholder}
                                        value={val}
                                        onChange={(e) =>
                                          setVarValues((prev) => ({ ...prev, [def.key]: e.target.value }))
                                        }
                                      />
                                    ) : (
                                      <input
                                        id={inputId}
                                        type="text"
                                        className={`tpl-var-input${fieldError ? ' is-invalid' : ''}`}
                                        aria-invalid={fieldError ? 'true' : 'false'}
                                        aria-describedby={fieldError ? errorId : undefined}
                                        placeholder={def.placeholder}
                                        value={val}
                                        onBlur={() => setTouchedVars((prev) => ({ ...prev, [def.key]: true }))}
                                        onChange={(e) => {
                                          setTouchedVars((prev) => ({ ...prev, [def.key]: true }));
                                          setVarValues((prev) => ({ ...prev, [def.key]: e.target.value }));
                                        }}
                                      />
                                    )}

                                    {fieldError && (
                                      <p id={errorId} className="tpl-var-validation-warning" role="alert">
                                        {fieldError}
                                      </p>
                                    )}

                                    {def.presets && (
                                      <div className="tpl-var-presets">
                                        {(def.key === 'thời_lượng' && isSelectedVideoSample
                                          ? STANDARD_FLOW_DURATION_PRESETS
                                          : def.key === 'thời_lượng' && isSelectedWorkflow && rawSelectedTpl.durationFormula?.presets?.length
                                            ? rawSelectedTpl.durationFormula.presets.map((p) => p.totalDuration)
                                            : def.presets
                                        ).map((preset) => (
                                          <button
                                            key={preset}
                                            type="button"
                                            className="tpl-var-preset-btn"
                                            aria-pressed={val.trim() === preset}
                                            onClick={() => {
                                              setTouchedVars((prev) => ({ ...prev, [def.key]: true }));
                                              setVarValues((prev) => ({ ...prev, [def.key]: preset }));
                                            }}
                                          >
                                            {preset}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {showPipeline && (
                          <div className="tpl-collapsible-section">
                            <div className="tpl-arch-head-row">
                              <h4 style={{ fontVariantNumeric: 'tabular-nums' }}>Cấu Trúc Node Pipeline ({selectedTpl.nodes.length} Nodes)</h4>
                              {rawSelectedTpl.category === 'custom' && currentNodes.length > 0 && (
                                <button
                                  type="button"
                                  className="fg-btn tpl-btn-compact"
                                  onClick={() => handleSyncCurrentCanvasIntoTemplate(rawSelectedTpl)}
                                  disabled={locked}
                                  title="Ghi đè cấu trúc node bằng Canvas hiện tại"
                                >
                                  <RefreshCw size={11} aria-hidden="true" /> Cập nhật từ Canvas ({currentNodes.length})
                                </button>
                              )}
                            </div>
                            <div className="tpl-node-flow-list">
                              {selectedTpl.nodes.map((node, index) => {
                                const cfg = node.data.config || {};
                                const metaSummary = [cfg.aspectRatio, cfg.duration].filter(Boolean).join(' · ');
                                const flowMetaText = metaSummary || node.data.subtitle || node.data.kind;
                                return (
                                  <div className="tpl-flow-item" key={node.id}>
                                    <div className="tpl-flow-index">{index + 1}</div>
                                    <div className="tpl-flow-info">
                                      <strong title={node.data.title}>{node.data.title}</strong>
                                      <span title={flowMetaText} style={{ fontVariantNumeric: 'tabular-nums' }}>{flowMetaText}</span>
                                      {node.data.kind === 'prompt' && cfg.prompt && (
                                        <div className="tpl-flow-prompt-preview">{cfg.prompt}</div>
                                      )}
                                    </div>
                                    <span className={`node-kind-tag ${node.data.tone || 'purple'}`}>
                                      {node.data.kind.toUpperCase()}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="tpl-inspector-actions">
                      <button
                        type="button"
                        className="fg-btn fg-btn-primary tpl-primary-apply-btn"
                        onClick={handleSendToDirector}
                        disabled={locked || hasValidationError}
                        title={
                          hasValidationError
                            ? 'Vui lòng sửa định dạng Tỷ lệ hoặc Thời lượng trước khi gửi'
                            : locked
                              ? 'Mở khóa canvas hoặc đợi workflow hoàn thành để gửi cho AI Director'
                              : 'Gửi khuôn mẫu và mô tả ngắn cho AI Director tự điền chi tiết & dựng workflow'
                        }
                      >
                        <Wand2 size={14} aria-hidden="true" /> Tạo bằng AI (tự điền mẫu)
                      </button>
                      <button
                        type="button"
                        className="fg-btn tpl-director-apply-btn"
                        onClick={() => {
                          const liveTpl = resolveSelectedTplLive();
                          if (liveTpl && onApplyTemplate(liveTpl, { mode: 'replace' })) onClose();
                        }}
                        disabled={locked || hasValidationError}
                        title={
                          hasValidationError
                            ? 'Vui lòng sửa định dạng Tỷ lệ hoặc Thời lượng trước khi nạp'
                            : 'Nạp mẫu vào canvas'
                        }
                      >
                        <Layers size={14} aria-hidden="true" /> Nạp vào canvas
                      </button>
                      {currentNodes.length > 0 && (
                        <button
                          type="button"
                          className="fg-btn tpl-append-apply-btn"
                          onClick={() => {
                            const liveTpl = resolveSelectedTplLive();
                            if (liveTpl && onApplyTemplate(liveTpl, { mode: 'append' })) onClose();
                          }}
                          disabled={locked || hasValidationError}
                          title={
                            hasValidationError
                              ? 'Vui lòng sửa định dạng Tỷ lệ hoặc Thời lượng trước khi chèn'
                              : 'Chèn thêm mẫu này vào cạnh các node đang có trên canvas'
                          }
                        >
                          <Plus size={14} aria-hidden="true" /> Chèn thêm
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="tpl-inspector-empty">
                    <Workflow size={48} color="var(--muted)" aria-hidden="true" />
                    <span>Chọn một mẫu bên trái để xem cấu trúc và tạo nhanh</span>
                  </div>
                )}
              </div>
            </div>

            {deleteCandidate && (
              <div
                className="tpl-inline-confirm"
                role="alertdialog"
                aria-modal="true"
                aria-label="Xác nhận xóa template"
              >
                <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <strong>Xóa template “{deleteCandidate.title}”?</strong>
                  <span>Thao tác này chỉ xóa template tùy chỉnh đã lưu trên máy.</span>
                </div>
                <div className="tpl-inline-confirm-actions">
                  <button
                    type="button"
                    className="fg-btn"
                    onClick={() => setDeleteCandidate(null)}
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-danger"
                    onClick={() => {
                      const deletedTitle = deleteCandidate.title;
                      const deleted = deleteCustomTemplate(deleteCandidate.id);
                      setDeleteCandidate(null);
                      reload();
                      showFeedback(
                        deleted
                          ? `Đã xóa template “${deletedTitle}”.`
                          : `Không thể xóa template “${deletedTitle}” (lỗi lưu trữ cục bộ).`,
                      );
                    }}
                  >
                    <Trash2 size={13} aria-hidden="true" /> Xóa
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      </div>

      {/* MODAL TRÌNH SOẠN THẢO THÊM / SỬA TEMPLATE */}
      {editorDraft && (
        <div
          className="tpl-editor-overlay"
          role="presentation"
          onClick={requestCloseEditor}
        >
          <div
            className="tpl-editor-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tpl-editor-heading"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tpl-editor-header">
              <h3 id="tpl-editor-heading">{editorDraft.id ? 'CHỈNH SỬA TEMPLATE' : 'TẠO TEMPLATE MỚI'}</h3>
              <button
                type="button"
                className="fg-icon-btn close-modal-btn"
                onClick={requestCloseEditor}
                aria-label="Đóng"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="tpl-editor-field">
              <label htmlFor="tpl-editor-title">Tên Template *</label>
              <input
                id="tpl-editor-title"
                type="text"
                placeholder="Ví dụ: Character Sheet Hoạt Hình 3D"
                value={editorDraft.title}
                onChange={(e) => patchEditorDraft({ title: e.target.value })}
                autoFocus
              />
            </div>

            <div className="tpl-editor-field">
              <span>Ảnh mẫu hoặc Video mẫu</span>
              <div className="tpl-editor-preview-row">
                {editorEffectivePreview && (
                  <div className="tpl-editor-preview-thumb">
                    <TemplateMediaPreview preview={editorEffectivePreview} variant="card" />
                  </div>
                )}
                <div className="tpl-editor-upload-actions">
                  <input
                    id="tpl-editor-file-upload"
                    type="file"
                    accept="image/*,video/*"
                    className="tpl-sr-only"
                    aria-label="Tải ảnh hoặc video mẫu"
                    onChange={(e) => void handleUploadPreviewFile(e)}
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <label htmlFor="tpl-editor-file-upload" className="fg-btn tpl-btn-compact">
                      <Upload size={12} aria-hidden="true" /> {uploadingPreview ? 'Đang xử lý...' : 'Tải ảnh / video mẫu'}
                    </label>
                    {editorDraft.preview && (
                      <button
                        type="button"
                        className="fg-btn tpl-btn-compact"
                        onClick={() => patchEditorDraft({ preview: undefined })}
                      >
                        Dùng mặc định
                      </button>
                    )}
                  </div>
                  <span className="tpl-editor-help">
                    Hỗ trợ PNG, JPG, WebP hoặc MP4/WebM (tối đa 15 MB).
                  </span>
                  {previewUploadError && (
                    <div className="sk-error" role="alert">
                      {previewUploadError}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="tpl-editor-field">
              <label htmlFor="tpl-editor-description">Mô tả</label>
              <textarea
                id="tpl-editor-description"
                rows={2}
                placeholder="Mô tả công dụng và các bước trong quy trình..."
                value={editorDraft.description}
                onChange={(e) => patchEditorDraft({ description: e.target.value })}
              />
            </div>

            <div className="tpl-editor-field">
              <label htmlFor="tpl-editor-prompt">Khung Prompt có biến (chọn chip bên dưới để chèn nhanh)</label>
              <textarea
                id="tpl-editor-prompt"
                ref={editorPromptRef}
                rows={3}
                placeholder="VD: {phong_cách_hình_ảnh}, {thể_loại} về {nhân_vật} tại {bối_cảnh}, {tỷ_lệ}..."
                value={editorDraft.promptTemplate}
                onChange={(e) => patchEditorDraft({ promptTemplate: e.target.value })}
              />
              <div className="tpl-editor-var-chips">
                {VIDEO_TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    className="tpl-editor-var-chip"
                    title={v.meaning}
                    onClick={() => handleInsertVariableToken(v.token)}
                  >
                    {v.token}
                  </button>
                ))}
              </div>
            </div>

            <div className="tpl-editor-grid-2">
              <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                <label htmlFor="tpl-editor-kind">Loại mẫu</label>
                <select
                  id="tpl-editor-kind"
                  value={editorDraft.templateKind}
                  onChange={(e) =>
                    patchEditorDraft({
                      templateKind: e.target.value as TemplateEditorDraft['templateKind'],
                    })
                  }
                >
                  <option value="character">Nhân vật (Công thức tạo nhân vật + mẫu đầu ra)</option>
                  <option value="video">Video mẫu (Chuẩn Google Flow, không extend)</option>
                  <option value="workflow">Quy trình (Phim ngắn hoàn chỉnh, tái sử dụng)</option>
                </select>
              </div>

              <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                <label htmlFor="tpl-editor-tags">Tags (cách nhau bằng dấu phẩy)</label>
                <input
                  id="tpl-editor-tags"
                  type="text"
                  placeholder="CharacterSheet, Veo, 9:16"
                  value={editorDraft.tagsText}
                  onChange={(e) => patchEditorDraft({ tagsText: e.target.value })}
                />
              </div>
            </div>

            {editorDraft.templateKind === 'video' &&
              editorDraft.useCurrentCanvasGraph &&
              (currentNodes.some((n) => n.data.kind === 'extend' || n.data.kind === 'videoConcat') ||
                currentNodes.filter((n) => ['t2v', 'i2v', 'interpolation', 'reference'].includes(n.data.kind)).length > 1) && (
                <div className="tpl-editor-video-guard-note" role="status">
                  <span>
                    Canvas hiện có node extend hoặc ghép nhiều cảnh — vượt giới hạn 1 clip chuẩn Google Flow của mục Video mẫu. Nên lưu sang mục Quy trình.
                  </span>
                  <button
                    type="button"
                    className="fg-btn tpl-btn-compact"
                    onClick={() => patchEditorDraft({ templateKind: 'workflow' })}
                  >
                    Chuyển sang Quy trình
                  </button>
                </div>
              )}

            {editorDraft.templateKind === 'character' && (
              <div className="tpl-editor-sample-box">
                <div className="tpl-editor-sample-title">Đầu ra nhân vật mẫu (hiển thị trong Nhân vật & khi nạp vào canvas)</div>
                <div className="tpl-editor-grid-2">
                  <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                    <label htmlFor="tpl-editor-sample-name">Tên nhân vật mẫu đầu ra</label>
                    <input
                      id="tpl-editor-sample-name"
                      type="text"
                      placeholder="VD: Luna · Pháp sư Ánh Sao"
                      value={editorDraft.sampleCharacterName}
                      onChange={(e) => patchEditorDraft({ sampleCharacterName: e.target.value })}
                    />
                  </div>
                  <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                    <label htmlFor="tpl-editor-sample-format">Định dạng đầu ra mẫu</label>
                    <input
                      id="tpl-editor-sample-format"
                      type="text"
                      placeholder="Bảng Character Sheet 6 khu vực (16:9 PNG)"
                      value={editorDraft.sampleCharacterFormat}
                      onChange={(e) => patchEditorDraft({ sampleCharacterFormat: e.target.value })}
                    />
                  </div>
                </div>
                <div className="tpl-editor-field">
                  <label htmlFor="tpl-editor-sample-appearance">Ngoại hình & đặc điểm đầu ra mẫu</label>
                  <textarea
                    id="tpl-editor-sample-appearance"
                    rows={2}
                    placeholder="VD: Tóc bạch kim dài, áo choàng xanh đêm đính sao vàng, mắt xanh phát sáng..."
                    value={editorDraft.sampleCharacterAppearance}
                    onChange={(e) => patchEditorDraft({ sampleCharacterAppearance: e.target.value })}
                  />
                </div>
              </div>
            )}

            <label className={`tpl-editor-checkbox${currentNodes.length === 0 ? ' is-disabled' : ''}`}>
              <input
                type="checkbox"
                disabled={currentNodes.length === 0}
                checked={editorDraft.useCurrentCanvasGraph}
                onChange={(e) => patchEditorDraft({ useCurrentCanvasGraph: e.target.checked })}
              />
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                {editorDraft.id
                  ? `Cập nhật cấu trúc node bằng Canvas hiện tại (${currentNodes.length} Nodes)`
                  : `Sử dụng cấu trúc graph trên Canvas hiện tại (${currentNodes.length} Nodes)`}
              </span>
            </label>

            <div className="tpl-editor-actions">
              <button type="button" className="fg-btn" onClick={requestCloseEditor}>
                Hủy
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                disabled={!editorDraft.title.trim() || uploadingPreview}
                onClick={handleSaveEditorDraft}
              >
                <Save size={13} aria-hidden="true" /> {editorDraft.id ? 'Lưu Thay Đổi' : 'Tạo Mẫu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX XEM MẪU KÍCH THƯỚC LỚN */}
      {lightboxPreview && (
        <div
          className="tpl-lightbox-backdrop"
          role="presentation"
          onClick={() => setLightboxPreview(null)}
        >
          <div
            className="tpl-lightbox-card"
            role="dialog"
            aria-modal="true"
            aria-label="Xem mẫu kích thước lớn"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tpl-lightbox-head">
              <strong title={lightboxPreview.alt}>{lightboxPreview.alt}</strong>
              <button
                type="button"
                className="fg-icon-btn close-modal-btn"
                onClick={() => setLightboxPreview(null)}
                aria-label="Đóng xem lớn"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <TemplateMediaPreview preview={lightboxPreview} variant="lightbox" />
          </div>
        </div>
      )}
      <ConfirmDialog spec={confirmSpec} onCancel={() => setConfirmSpec(null)} />
    </div>
  );
}
