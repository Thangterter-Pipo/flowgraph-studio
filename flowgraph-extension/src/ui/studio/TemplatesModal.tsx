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
  getCharacterSheetBlueprintSections,
  getGoogleFlowExtendedSlots,
  getVideoTemplateVarGroups,
  getVideoTemplateVariables,
  localizeBlueprintSections,
  resolveTemplateWithVariables,
  STANDARD_FLOW_DURATION_PRESETS,
  STANDARD_FLOW_MAX_DURATION_SECONDS,
  STANDARD_FLOW_RECOMMENDED_SECONDS,
  validateTemplateAspectRatio,
  validateTemplateDuration,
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
import { t as translate, useLanguage, type AppLanguage } from '../i18n';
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

function templateBadgeMeta(tpl: WorkflowTemplate, lang: AppLanguage): { className: string; label: string } {
  if (tpl.templateKind === 'character') {
    return { className: 'character', label: translate('NHÂN VẬT', 'CHARACTER', undefined, lang) };
  }
  if (tpl.templateKind === 'video') {
    return { className: 'video', label: translate('VIDEO MẪU', 'VIDEO CLIP', undefined, lang) };
  }
  if (tpl.templateKind === 'workflow') {
    return { className: 'workflow', label: translate('QUY TRÌNH', 'WORKFLOW', undefined, lang) };
  }
  if (tpl.category === 'custom') {
    return { className: 'custom', label: translate('CỦA TÔI', 'MINE', undefined, lang) };
  }
  if (tpl.category === 'cinematic') {
    return { className: 'cinematic', label: translate('QUY TRÌNH', 'WORKFLOW', undefined, lang) };
  }
  return { className: 'standard', label: translate('QUY TRÌNH', 'WORKFLOW', undefined, lang) };
}

function formatVideoDurationBadge(tpl: WorkflowTemplate, lang: AppLanguage): string {
  if (lang === 'en') {
    const sec = tpl.durationSpec?.seconds ?? STANDARD_FLOW_RECOMMENDED_SECONDS;
    return `Flow Standard (${sec}s)`;
  }
  return tpl.durationSpec?.label ?? `Chuẩn Flow (${STANDARD_FLOW_RECOMMENDED_SECONDS}s)`;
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
  const { lang, t } = useLanguage();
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
  const searchValRef = useRef(search);
  const selectedCategoryRef = useRef(selectedCategory);
  const rawSelectedTplRef = useRef(rawSelectedTpl);
  const touchedVarsRef = useRef(touchedVars);
  const lightboxReturnFocusRef = useRef<HTMLElement | null>(null);
  const deleteReturnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    lightboxPreviewRef.current = lightboxPreview;
    deleteCandidateRef.current = deleteCandidate;
    confirmSpecRef.current = confirmSpec;
    editorDraftRef.current = editorDraft;
    editorDirtyRef.current = editorDirty;
    searchValRef.current = search;
    selectedCategoryRef.current = selectedCategory;
    rawSelectedTplRef.current = rawSelectedTpl;
    touchedVarsRef.current = touchedVars;
  }, [
    lightboxPreview,
    deleteCandidate,
    confirmSpec,
    editorDraft,
    editorDirty,
    search,
    selectedCategory,
    rawSelectedTpl,
    touchedVars,
  ]);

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
        title: t('Hủy thay đổi mẫu chưa lưu?', 'Discard unsaved template changes?'),
        description: t(
          'Nội dung bạn đang soạn trong biểu mẫu này sẽ bị xóa nếu đóng ngay.',
          'Any content you entered in this form will be lost if you close now.',
        ),
        confirmLabel: t('Hủy thay đổi', 'Discard changes'),
        cancelLabel: t('Tiếp tục sửa', 'Keep editing'),
        tone: 'warning',
        onConfirm: () => closeEditorDiscardUploads(),
      });
      return;
    }
    closeEditorDiscardUploads();
  }, [closeEditorDiscardUploads, t]);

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

  const reload = (selectId?: string, overrideCat?: TemplateFilterCategory, overrideSearch?: string) => {
    const list = loadAllTemplates();
    setTemplates(list);
    const activeCat = overrideCat ?? selectedCategoryRef.current;
    const activeSearch = overrideSearch ?? searchValRef.current;
    if (selectId) {
      const match = list.find((t) => t.id === selectId);
      if (match) selectTemplate(match);
      return;
    }
    const nextFiltered = filterTemplates(list, activeSearch, activeCat);
    const currentSelected = rawSelectedTplRef.current;
    if (currentSelected && nextFiltered.some((t) => t.id === currentSelected.id)) {
      const refreshed = nextFiltered.find((t) => t.id === currentSelected.id) ?? null;
      setRawSelectedTpl(refreshed);
    } else {
      selectTemplate(nextFiltered[0] || null);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      editorSessionRef.current += 1;
      for (const preview of tempUploadedPreviewsRef.current) {
        void cleanupTemplatePreviewMedia(preview);
      }
      tempUploadedPreviewsRef.current = [];
      let active = true;
      queueMicrotask(() => {
        if (!active) return;
        setUploadingPreview(false);
        setPreviewUploadError(null);
        setEditorDirty(false);
        setEditorDraft(null);
        setLightboxPreview(null);
        setDeleteCandidate(null);
        setConfirmSpec(null);
      });
      return () => {
        active = false;
      };
    }

    const syncTemplatesFromStorage = () => {
      const list = loadAllTemplates();
      setTemplates(list);
      const nextFiltered = filterTemplates(list, searchValRef.current, selectedCategoryRef.current);
      const currentPrev = rawSelectedTplRef.current;
      if (currentPrev && nextFiltered.some((t) => t.id === currentPrev.id)) {
        const refreshed = nextFiltered.find((t) => t.id === currentPrev.id) ?? null;
        setRawSelectedTpl(refreshed);
        if (refreshed?.defaultValues) {
          const touched = touchedVarsRef.current;
          setVarValues((prevVars) => {
            const mergedVars: VideoTemplateValues = { ...refreshed.defaultValues };
            for (const [k, v] of Object.entries(prevVars) as Array<[keyof VideoTemplateValues, string | undefined]>) {
              if (touched[k] && v !== undefined) mergedVars[k] = v;
            }
            return mergedVars;
          });
        }
        return;
      }
      selectTemplate(nextFiltered[0] ?? null);
    };

    if (didInitialOpenSyncRef.current) {
      syncTemplatesFromStorage();
    } else {
      didInitialOpenSyncRef.current = true;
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
  }, [isOpen, filterTemplates, selectTemplate]);

  useEffect(() => {
    if (lightboxPreview) {
      if (!lightboxReturnFocusRef.current && document.activeElement instanceof HTMLElement) {
        lightboxReturnFocusRef.current = document.activeElement;
      }
      window.setTimeout(() => {
        document.querySelector<HTMLButtonElement>('.tpl-lightbox-card .close-modal-btn')?.focus();
      }, 0);
    } else if (lightboxReturnFocusRef.current) {
      lightboxReturnFocusRef.current.focus();
      lightboxReturnFocusRef.current = null;
    }
  }, [lightboxPreview]);

  useEffect(() => {
    if (deleteCandidate) {
      if (!deleteReturnFocusRef.current && document.activeElement instanceof HTMLElement) {
        deleteReturnFocusRef.current = document.activeElement;
      }
      window.setTimeout(() => {
        dialogRef.current?.querySelector<HTMLButtonElement>('.tpl-inline-confirm button')?.focus();
      }, 0);
    } else if (deleteReturnFocusRef.current) {
      deleteReturnFocusRef.current.focus();
      deleteReturnFocusRef.current = null;
    }
  }, [deleteCandidate]);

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
      sampleCharacterFormat: t(
        'Bảng Character Sheet 6 khu vực (16:9 PNG)',
        '6-Section Character Sheet (16:9 PNG)',
      ),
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
        tpl.sampleCharacterOutput?.outputFormat ??
        t('Bảng Character Sheet 6 khu vực (16:9 PNG)', '6-Section Character Sheet (16:9 PNG)'),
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
        err instanceof Error ? err.message : t('Không thể tải tệp xem trước.', 'Unable to upload preview file.'),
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
              t('Công thức nhân vật tùy chỉnh', 'Custom character recipe'),
            visualAppearance:
              editorDraft.sampleCharacterAppearance.trim() ||
              existingSample?.visualAppearance ||
              t(
                'Khóa nhận diện khuôn mặt, kiểu tóc, bảng màu và trang phục',
                'Locks face identity, hairstyle, color palette, and wardrobe',
              ),
            colorPalette: existingSample?.colorPalette ?? ['#356BE6', '#F59E0B', '#1E293B', '#E2E8F0', '#F8FAFC'],
            outputFormat:
              editorDraft.sampleCharacterFormat.trim() ||
              existingSample?.outputFormat ||
              t('Bảng Character Sheet 6 khu vực (16:9 PNG)', '6-Section Character Sheet (16:9 PNG)'),
            preview:
              previewForSample ??
              (resetPreview ? undefined : existingSample?.preview) ??
              defaultPreviewForTemplate({
                templateKind: 'character',
                title: editorDraft.title.trim(),
                nodes: nodesForSample,
              }),
            outputNodeId: existingSample?.outputNodeId,
            highlights: existingSample?.highlights ?? [
              t('Khóa khuôn mặt & trang phục', 'Locks face & wardrobe'),
              t('Có mẫu nhân vật đầu ra', 'Includes sample character output'),
            ],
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
      } else if (!editorDraft.useCurrentCanvasGraph && !trimmedPromptTemplate && existingTpl && (existingTpl.promptTemplate ?? '').trim()) {
        const previousPrompt = (existingTpl.promptTemplate ?? '').trim();
        const existingNodes = existingTpl.nodes ?? [];
        const promptIndices = existingNodes
          .map((n, idx) => (n.data.kind === 'prompt' ? idx : -1))
          .filter((idx) => idx >= 0);
        if (promptIndices.length > 0) {
          const targetIdx = promptIndices.length === 1
            ? promptIndices[0]
            : promptIndices.find((idx) => (existingNodes[idx].data.config?.prompt ?? '').trim() === previousPrompt);
          if (targetIdx !== undefined) {
            const syncedNodes: FlowNode[] = JSON.parse(JSON.stringify(existingNodes));
            syncedNodes[targetIdx] = {
              ...syncedNodes[targetIdx],
              data: {
                ...syncedNodes[targetIdx].data,
                config: {
                  ...(syncedNodes[targetIdx].data.config || {}),
                  prompt: '',
                },
              },
            };
            updates.nodes = syncedNodes;
          }
        }
      }

      const applyEditorUpdate = (finalUpdates: Partial<WorkflowTemplate>) => {
        const updated = updateCustomTemplate(editorDraft.id!, finalUpdates);
        if (!updated) {
          showFeedback(
            t(
              'Không thể cập nhật template: bộ nhớ cục bộ đã đầy hoặc lỗi lưu trữ.',
              'Unable to update template: local storage is full or unavailable.',
            ),
          );
          return;
        }
        const keptSrc = finalUpdates.preview?.src;
        for (const preview of tempUploadedPreviewsRef.current) {
          if (preview.src !== keptSrc) void cleanupTemplatePreviewMedia(preview);
        }
        tempUploadedPreviewsRef.current = [];
        editorSessionRef.current += 1;
        const nextCat =
          selectedCategory === 'all' || selectedCategory === 'custom' || selectedCategory === updated.templateKind
            ? selectedCategory
            : 'custom';
        if (nextCat !== selectedCategory) setSelectedCategory(nextCat);
        setSearch('');
        reload(updated.id, nextCat, '');
        const hasUploadNode = updated.nodes.some((n) => n.data.kind === 'uploadImage' && !n.data.config?.mediaId);
        showFeedback(
          hasUploadNode
            ? t(
                'Đã cập nhật “{title}” (lưu ý: node ảnh tải lên cần chọn lại ảnh khi nạp sang dự án khác).',
                'Updated "{title}" (note: uploaded image nodes need to be re-selected when loaded into another project).',
                { title: updated.title },
              )
            : t('Đã cập nhật template “{title}”.', 'Updated template "{title}".', { title: updated.title }),
        );
        setEditorDirty(false);
        setEditorDraft(null);
      };

      if (editorDraft.useCurrentCanvasGraph && currentNodes.length > 0) {
        setConfirmSpec({
          title: t('Ghi đè cấu trúc template?', 'Overwrite template structure?'),
          description: t(
            'Thay thế toàn bộ node và dây nối của template “{title}” bằng canvas hiện tại.',
            'Replace all nodes and connections in template "{title}" with the current canvas.',
            { title: editorDraft.title.trim() },
          ),
          metaChips: [
            t('{count} node', '{count} nodes', { count: currentNodes.length }),
            t('{count} dây nối', '{count} edges', { count: currentEdges.length }),
          ],
          hint: t(
            'Không thể hoàn tác thay đổi cấu trúc bên trong template này.',
            'Structural changes inside this template cannot be undone.',
          ),
          confirmLabel: t('Cập nhật template', 'Update template'),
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
            label: t('Chuẩn Flow ({sec}s)', 'Flow Standard ({sec}s)', { sec: STANDARD_FLOW_RECOMMENDED_SECONDS }),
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
        description: editorDraft.description.trim() || t('Template do người dùng tự tạo', 'User-created custom template'),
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
          ? t('Không thể lưu template: bộ nhớ cục bộ đã đầy.', 'Unable to save template: local storage is full.')
          : t('Không thể lưu template mới.', 'Unable to save new template.'),
      );
      return;
    }

    for (const preview of tempUploadedPreviewsRef.current) {
      if (preview.src !== editorDraft.preview?.src) void cleanupTemplatePreviewMedia(preview);
    }
    tempUploadedPreviewsRef.current = [];
    editorSessionRef.current += 1;

    const nextCat: TemplateFilterCategory =
      selectedCategory === created.templateKind ? created.templateKind : 'custom';
    setSearch('');
    setSelectedCategory(nextCat);
    reload(created.id, nextCat, '');
    const hasUploadNode = created.nodes.some((n) => n.data.kind === 'uploadImage' && !n.data.config?.mediaId);
    showFeedback(
      hasUploadNode
        ? t(
            'Đã tạo template “{title}” (lưu ý: node ảnh tải lên cần chọn lại ảnh khi nạp sang dự án khác).',
            'Created template "{title}" (note: uploaded image nodes need to be re-selected when loaded into another project).',
            { title: created.title },
          )
        : t('Đã tạo template mới “{title}”.', 'Created new template "{title}".', { title: created.title }),
    );
    setEditorDirty(false);
    setEditorDraft(null);
  };

  const handleCloneTemplate = (tpl: WorkflowTemplate) => {
    try {
      const cloned = cloneAsCustomTemplate(tpl);
      setSearch('');
      setSelectedCategory('custom');
      reload(cloned.id, 'custom', '');
      showFeedback(
        t('Đã nhân bản “{src}” thành “{dst}”.', 'Cloned "{src}" as "{dst}".', {
          src: tpl.title,
          dst: cloned.title,
        }),
      );
    } catch (err) {
      const isQuota =
        err instanceof Error && (err.name === 'QuotaExceededError' || /quota/i.test(err.message));
      showFeedback(
        isQuota
          ? t('Không thể nhân bản template: bộ nhớ cục bộ đã đầy.', 'Unable to clone template: local storage is full.')
          : t('Không thể nhân bản template.', 'Unable to clone template.'),
      );
    }
  };

  const handleSyncCurrentCanvasIntoTemplate = (tpl: WorkflowTemplate) => {
    if (currentNodes.length === 0) {
      showFeedback(
        t('Canvas hiện tại đang trống, không thể ghi đè.', 'Current canvas is empty and cannot overwrite the template.'),
      );
      return;
    }
    setConfirmSpec({
      title: t('Ghi đè nội dung template?', 'Overwrite template contents?'),
      description: t(
        'Ghi đè nội dung template “{title}” bằng bố cục canvas hiện tại.',
        'Overwrite template "{title}" with the current canvas layout.',
        { title: tpl.title },
      ),
      metaChips: [
        t('{count} node', '{count} nodes', { count: currentNodes.length }),
        t('{count} dây nối', '{count} edges', { count: currentEdges.length }),
      ],
      hint: t(
        'Dữ liệu template trước đó sẽ không thể khôi phục bằng Ctrl+Z.',
        'Previous template data cannot be restored with Ctrl+Z.',
      ),
      confirmLabel: t('Ghi đè template', 'Overwrite template'),
      tone: 'warning',
      onConfirm: () => {
        const updated = updateCustomTemplate(tpl.id, {
          nodes: JSON.parse(JSON.stringify(currentNodes)),
          edges: JSON.parse(JSON.stringify(currentEdges)),
        });
        if (updated) {
          reload(updated.id);
          showFeedback(
            t(
              'Đã đồng bộ {count} nodes từ Canvas vào “{title}”.',
              'Synced {count} nodes from Canvas into "{title}".',
              { count: currentNodes.length, title: updated.title },
            ),
          );
        } else {
          showFeedback(
            t(
              'Không thể đồng bộ vào template: bộ nhớ cục bộ đã đầy hoặc lỗi lưu trữ.',
              'Unable to sync into template: local storage is full or unavailable.',
            ),
          );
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
      showFeedback(
        t('Đã xuất mẫu “{title}” (.flowtemplate.json).', 'Exported template "{title}" (.flowtemplate.json).', {
          title: tpl.title,
        }),
      );
    } catch {
      showFeedback(t('Không thể xuất tệp mẫu.', 'Unable to export template file.'));
    }
  };

  const handleImportTemplateFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = importTemplateFromBundleJson(text);
      setSearch('');
      setSelectedCategory('custom');
      reload(imported.id, 'custom', '');
      showFeedback(
        t('Đã nhập mẫu “{title}” vào mục Của tôi.', 'Imported template "{title}" into Mine.', {
          title: imported.title,
        }),
      );
    } catch (err) {
      showFeedback(
        err instanceof Error
          ? err.message
          : t('Tệp mẫu không hợp lệ (.flowtemplate.json).', 'Invalid template file (.flowtemplate.json).'),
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

  const localizedVarGroups = useMemo(() => getVideoTemplateVarGroups(lang), [lang]);
  const localizedVariables = useMemo(() => getVideoTemplateVariables(lang), [lang]);
  const localizedFlowSlots = useMemo(() => getGoogleFlowExtendedSlots(lang), [lang]);
  const localizedVarsByGroup = useMemo(
    () =>
      new Map(
        localizedVarGroups.map((group) => [
          group.id,
          localizedVariables.filter((v) => v.group === group.id),
        ]),
      ),
    [localizedVarGroups, localizedVariables],
  );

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
        badge: templateBadgeMeta(tpl, lang),
        varCount: extractTemplateVariables(tpl).length,
        preview,
      });
    }
    return map;
  }, [templates, lang]);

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
        ? resolveTemplateWithVariables(rawSelectedTpl, deferredVarValues, deferredQuickBrief, undefined, lockedSlots)
        : null,
    [rawSelectedTpl, deferredVarValues, deferredQuickBrief, lockedSlots],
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
    ? validateTemplateAspectRatio(rawRatioVal, lang)
    : null;
  const durationError = (touchedVars['thời_lượng'] || (rawDurationVal.trim() !== '' && rawDurationVal !== durationDefault))
    ? validateTemplateDuration(
        rawDurationVal,
        isSelectedVideoSample ? { maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS } : undefined,
        lang,
      )
    : null;
  const hasValidationError = Boolean(ratioError || durationError);
  const validationAnnouncement = [ratioError, durationError].filter(Boolean).join(' ');
  const activeWorkflowFormulaLabel = useMemo(
    () => (rawSelectedTpl ? formatDynamicWorkflowFormula(rawSelectedTpl, rawDurationVal, lang) : ''),
    [rawSelectedTpl, rawDurationVal, lang],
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
    if (varGroupFilter === 'all') return localizedVariables;
    return localizedVariables.filter((v) => v.group === varGroupFilter);
  }, [varGroupFilter, localizedVariables]);

  const handleSendToDirector = () => {
    if (!rawSelectedTpl || locked || hasValidationError) return;
    const prompt = buildDirectorPromptFromTemplate(
      rawSelectedTpl,
      varValues,
      quickBrief,
      extendedValues,
      lockedSlots,
      lang,
    );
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
  const rawBlueprintSections =
    rawSelectedTpl?.blueprintSections ??
    (rawSelectedTpl?.category === 'custom' && rawSelectedTpl.templateKind === 'character'
      ? getCharacterSheetBlueprintSections(lang)
      : []);
  const blueprintSections = localizeBlueprintSections(rawBlueprintSections, lang);
  const showQuickRatio =
    (!isCharacterTpl || selectedTemplateVars.includes('tỷ_lệ')) &&
    (hasAspectNodes || selectedTemplateVars.includes('tỷ_lệ'));
  const showQuickDuration = hasVideoNodes && !isCharacterTpl && !isSelectedWorkflow;
  const videoDurationLabel = rawSelectedTpl
    ? formatVideoDurationBadge(rawSelectedTpl, lang)
    : t('Chuẩn Flow ({sec}s)', 'Flow Standard ({sec}s)', { sec: STANDARD_FLOW_RECOMMENDED_SECONDS });
  const selectedBadge = rawSelectedTpl ? templateBadgeMeta(rawSelectedTpl, lang) : null;

  const editorEffectivePreview = editorDraft
    ? (editorDraft.preview ??
      defaultPreviewForTemplate({
        templateKind: editorDraft.templateKind,
        title: editorDraft.title || t('Mẫu mới', 'New template'),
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
            <h2>{t('THƯ VIỆN', 'LIBRARY')}</h2>
          </div>

          <div className="tpl-header-actions">
            <div
              className="lib-tablist"
              role="tablist"
              aria-label={t('Mục thư viện', 'Library sections')}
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
                <LayoutTemplate size={14} aria-hidden="true" /> {t('Mẫu quy trình', 'Templates')}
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
                <Sparkles size={14} aria-hidden="true" /> {t('Kỹ năng AI', 'AI Skills')}
              </button>
            </div>

            <button
              type="button"
              className="fg-icon-btn close-modal-btn"
              onClick={onClose}
              title={t('Đóng', 'Close')}
              aria-label={t('Đóng Templates Library', 'Close Templates Library')}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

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
                  aria-label={t('Tìm kiếm mẫu workflow', 'Search workflow templates')}
                  placeholder={t(
                    'Tìm mẫu Nhân vật, Video mẫu hoặc Quy trình (Veo, Nano Banana, Watermark)...',
                    'Search Characters, Video Clips, or Workflows (Veo, Nano Banana, Watermark)...',
                  )}
                  value={search}
                  style={search ? { paddingRight: 34 } : undefined}
                  onChange={(e) => handleSearchChange(e.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    className="tpl-search-clear-btn"
                    aria-label={t('Xóa tìm kiếm mẫu', 'Clear template search')}
                    title={t('Xóa tìm kiếm', 'Clear search')}
                    onClick={() => {
                      handleSearchChange('');
                      searchRef.current?.focus();
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="tpl-category-filters" role="group" aria-label={t('Lọc danh mục mẫu', 'Filter template categories')}>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'all' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'all'}
                  onClick={() => handleCategoryChange('all')}
                >
                  <Compass size={13} aria-hidden="true" /> {t('Tất cả ({count})', 'All ({count})', { count: templates.length })}
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'character' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'character'}
                  onClick={() => handleCategoryChange('character')}
                >
                  <UserRound size={13} aria-hidden="true" /> {t('Nhân vật ({count})', 'Characters ({count})', { count: counts.character })}
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'video' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'video'}
                  onClick={() => handleCategoryChange('video')}
                >
                  <Film size={13} aria-hidden="true" /> {t('Video mẫu ({count})', 'Video Clips ({count})', { count: counts.video })}
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'workflow' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'workflow'}
                  onClick={() => handleCategoryChange('workflow')}
                >
                  <Layers size={13} aria-hidden="true" /> {t('Quy trình ({count})', 'Workflows ({count})', { count: counts.workflow })}
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'custom' ? 'active' : ''}`}
                  aria-pressed={selectedCategory === 'custom'}
                  onClick={() => handleCategoryChange('custom')}
                >
                  <Zap size={13} aria-hidden="true" /> {t('Của tôi ({count})', 'Mine ({count})', { count: counts.custom })}
                </button>
              </div>

              <div className="tpl-subbar-actions">
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.flowtemplate.json"
                  tabIndex={-1}
                  className="tpl-sr-only"
                  aria-label={t('Nhập mẫu từ tệp JSON', 'Import template from JSON file')}
                  onChange={(e) => void handleImportTemplateFile(e)}
                />
                <button
                  type="button"
                  className="fg-btn tpl-import-btn"
                  onClick={() => importInputRef.current?.click()}
                  disabled={locked}
                  title={t('Nhập mẫu đã chia sẻ (.flowtemplate.json)', 'Import shared template (.flowtemplate.json)')}
                >
                  <FileUp size={13} aria-hidden="true" /> {t('Nhập', 'Import')}
                </button>
                <button
                  type="button"
                  className="fg-btn tpl-create-btn"
                  onClick={() => handleOpenCreateDialog(false)}
                  disabled={locked}
                  title={t(
                    'Tạo mới công thức Nhân vật, Video mẫu hoặc Quy trình tùy chỉnh',
                    'Create a custom Character, Video Clip, or Workflow template',
                  )}
                >
                  <Plus size={14} aria-hidden="true" /> {t('Tạo mẫu', 'New template')}
                </button>
                <button
                  type="button"
                  className="fg-btn tpl-save-canvas-btn"
                  onClick={() => handleOpenCreateDialog(true)}
                  disabled={locked || currentNodes.length === 0}
                  title={
                    currentNodes.length === 0
                      ? t(
                          'Canvas đang trống — hãy dựng ít nhất 1 node để lưu thành mẫu',
                          'Canvas is empty — add at least 1 node to save as a template',
                        )
                      : t(
                          'Lưu toàn bộ graph trên Canvas hiện tại thành template',
                          'Save the entire current Canvas graph as a template',
                        )
                  }
                >
                  <BookmarkCheck size={14} aria-hidden="true" /> {t('Lưu canvas thành mẫu', 'Save canvas as template')}
                </button>
              </div>
            </div>

            {/* Templates Master-Detail Body */}
            <div className={`tpl-modal-body${mobileInspectorOpen ? ' is-mobile-inspector' : ''}`}>
              <div className="tpl-cards-grid">
                {filtered.length === 0 ? (
                  <div className="tpl-empty-showcase">
                    <BookmarkPlus size={44} color="var(--muted)" aria-hidden="true" />
                    <strong>
                      {templates.length === 0
                        ? t('Chưa có mẫu nào', 'No templates yet')
                        : t('Không tìm thấy mẫu phù hợp', 'No matching templates found')}
                    </strong>
                    <span>
                      {templates.length === 0
                        ? t(
                            'Tạo mẫu mới hoặc lưu workflow đang mở trên Canvas để bắt đầu bộ mẫu riêng của bạn.',
                            'Create a new template or save the open Canvas workflow to start your own collection.',
                          )
                        : t(
                            'Thử từ khóa khác hoặc tạo mẫu mới từ canvas.',
                            'Try another keyword or create a new template from the canvas.',
                          )}
                    </span>
                    <div style={{ display: 'inline-flex', gap: 8, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <button
                        type="button"
                        className="fg-btn fg-btn-primary"
                        onClick={() => handleOpenCreateDialog(false)}
                        disabled={locked}
                      >
                        <Plus size={14} aria-hidden="true" /> {t('Tạo mẫu mới', 'Create new template')}
                      </button>
                      {currentNodes.length > 0 && (
                        <button
                          type="button"
                          className="fg-btn"
                          onClick={() => handleOpenCreateDialog(true)}
                          disabled={locked}
                        >
                          <BookmarkCheck size={14} aria-hidden="true" /> {t('Lưu canvas thành mẫu', 'Save canvas as template')}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  filtered.map((rawTpl) => {
                    const isSelected = rawSelectedTpl?.id === rawTpl.id;
                    const cardMeta = templateCardMeta.get(rawTpl.id);
                    const badge = cardMeta?.badge ?? templateBadgeMeta(rawTpl, lang);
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
                              <span className="tpl-badge custom">{t('CỦA TÔI', 'MINE')}</span>
                            )}
                            {rawTpl.templateKind === 'character' ? (
                              <span className="tpl-var-count-badge">
                                {rawTpl.sampleCharacterOutput
                                  ? t('Có mẫu đầu ra', 'Sample output')
                                  : t('6 khu vực', '6 sections')}
                              </span>
                            ) : rawTpl.templateKind === 'video' ? (
                              <span className="tpl-duration-badge">
                                {formatVideoDurationBadge(rawTpl, lang)}
                              </span>
                            ) : rawTpl.durationFormula ? (
                              <span className="tpl-duration-badge">
                                {rawTpl.durationFormula.totalSeconds > 0
                                  ? t('{shots} cảnh · {total}s', '{shots} scenes · {total}s', {
                                      shots: rawTpl.durationFormula.shotCount,
                                      total: rawTpl.durationFormula.totalSeconds,
                                    })
                                  : t('Tùy biến nhanh', 'Quick customize')}
                              </span>
                            ) : cardVarCount > 0 ? (
                              <span className="tpl-var-count-badge">
                                {t('{count} biến', '{count} vars', { count: cardVarCount })}
                              </span>
                            ) : null}
                          </div>
                          <span className="tpl-node-count">
                            {t('{nodes} node · {edges} dây nối', '{nodes} nodes · {edges} edges', {
                              nodes: rawTpl.nodes.length,
                              edges: rawTpl.edges.length,
                            })}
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
                            <strong>{t('Mẫu đầu ra:', 'Sample output:')}</strong> {rawTpl.sampleCharacterOutput.characterName}
                          </div>
                        )}

                        {rawTpl.tags.length > 0 && (
                          <div className="tpl-card-showcase-tags">
                            {rawTpl.tags.slice(0, 3).map((tag) => (
                              <span key={tag} className="tpl-tag-pill">
                                #{tag}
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
                            {t('Chi tiết', 'Details')}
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
                            <Layers size={13} aria-hidden="true" /> {t('Dùng mẫu', 'Use template')}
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
                        <ArrowLeft size={13} aria-hidden="true" /> {t('Danh sách mẫu', 'Template list')}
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
                              {blueprintSections.length > 0
                                ? t('Bảng 6 khu vực · Có mẫu đầu ra', '6-section sheet · Sample output')
                                : t('Nhân vật đồng nhất · Có mẫu đầu ra', 'Consistent character · Sample output')}
                            </span>
                          ) : isSelectedVideoSample ? (
                            <span className="tpl-duration-badge">
                              {lang === 'en'
                                ? `${videoDurationLabel} · No extend`
                                : /không extend/i.test(videoDurationLabel)
                                  ? videoDurationLabel
                                  : `${videoDurationLabel} · Không extend`}
                            </span>
                          ) : isSelectedWorkflow ? (
                            <span className="tpl-duration-badge">
                              {activeWorkflowFormulaLabel}
                            </span>
                          ) : selectedTemplateVars.length > 0 ? (
                            <span className="tpl-var-count-badge">
                              {t('{count} biến thay thế', '{count} template variables', {
                                count: selectedTemplateVars.length,
                              })}
                            </span>
                          ) : null}
                        </div>
                        <div className="tpl-inspector-head-actions">
                          <button
                            type="button"
                            className="fg-btn tpl-btn-compact"
                            onClick={() => handleExportTemplate(rawSelectedTpl)}
                            title={t(
                              'Xuất mẫu ra tệp .flowtemplate.json để chia sẻ',
                              'Export template to a .flowtemplate.json file to share',
                            )}
                          >
                            <Download size={12} aria-hidden="true" /> {t('Xuất', 'Export')}
                          </button>
                          {rawSelectedTpl.category === 'custom' ? (
                            <>
                              <button
                                type="button"
                                className="fg-btn tpl-btn-compact"
                                onClick={() => handleOpenEditDialog(rawSelectedTpl)}
                                disabled={locked}
                                title={t(
                                  'Sửa tên, mô tả, ảnh/video mẫu, khung biến',
                                  'Edit name, description, preview media, and variable template',
                                )}
                              >
                                <Pencil size={12} aria-hidden="true" /> {t('Sửa', 'Edit')}
                              </button>
                              <button
                                type="button"
                                className="fg-btn fg-btn-danger tpl-btn-compact"
                                onClick={() => setDeleteCandidate(rawSelectedTpl)}
                                disabled={locked}
                                title={t('Xóa template', 'Delete template')}
                              >
                                <Trash2 size={12} aria-hidden="true" /> {t('Xóa', 'Delete')}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="fg-btn tpl-btn-compact"
                              onClick={() => handleCloneTemplate(rawSelectedTpl)}
                              disabled={locked}
                              title={t('Nhân bản thành template tùy chỉnh', 'Clone as a custom template')}
                            >
                              <Copy size={12} aria-hidden="true" /> {t('Nhân bản', 'Clone')}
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
                              : t(
                                  'Chưa có mẫu thực tế cho quy trình này',
                                  'No live sample available for this workflow yet',
                                )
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
                          <div
                            className="tpl-char-sample-card"
                            aria-label={t('Đầu ra nhân vật mẫu', 'Sample character output')}
                          >
                            <div className="tpl-char-sample-head">
                              <strong>{t('Đầu ra nhân vật mẫu', 'Sample character output')}</strong>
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
                              <div
                                className="tpl-char-palette"
                                aria-label={t('Bảng màu nhân vật mẫu', 'Sample character color palette')}
                              >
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
                          <div
                            className="tpl-workflow-customizer"
                            aria-label={t('Tùy chỉnh quy trình phim ngắn', 'Customize short-film workflow')}
                          >
                            <div className="tpl-brief-head">
                              <strong>{t('Tùy chỉnh nhanh quy trình phim ngắn', 'Quick short-film workflow customizer')}</strong>
                              <span>
                                {t(
                                  'Đổi Nhân vật, Bối cảnh, Câu chuyện & Công thức thời lượng',
                                  'Swap Character, Setting, Story & Duration formula',
                                )}
                              </span>
                            </div>
                            <div className="tpl-workflow-customizer-grid">
                              <div className="tpl-quick-field">
                                <div className="tpl-slot-head-row">
                                  <span>{t('Nhân vật', 'Character')}</span>
                                  <button
                                    type="button"
                                    className="tpl-slot-lock-btn"
                                    aria-pressed={Boolean(lockedSlots['nhân_vật'])}
                                    onClick={() => toggleSlotLock('nhân_vật')}
                                    title={
                                      lockedSlots['nhân_vật']
                                        ? t(
                                            'Đang khóa theo mẫu gốc — bấm để mở cho phép đổi',
                                            'Locked to template default — click to unlock for editing',
                                          )
                                        : t(
                                            'Bấm để khóa giữ nguyên nhân vật mẫu',
                                            'Click to lock and keep the template character',
                                          )
                                    }
                                  >
                                    {lockedSlots['nhân_vật'] ? (
                                      <>
                                        <Lock size={10} aria-hidden="true" /> {t('Giữ nguyên', 'Locked')}
                                      </>
                                    ) : (
                                      <>
                                        <Unlock size={10} aria-hidden="true" /> {t('Đổi', 'Editable')}
                                      </>
                                    )}
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  className="tpl-quick-field-input"
                                  aria-label={t('Nhân vật quy trình', 'Workflow character')}
                                  placeholder={t(
                                    'VD: Sora, phi công tàu lượn 22 tuổi...',
                                    'e.g., Sora, 22-year-old glider pilot...',
                                  )}
                                  disabled={Boolean(lockedSlots['nhân_vật'])}
                                  value={varValues['nhân_vật'] ?? ''}
                                  onChange={(e) =>
                                    setVarValues((prev) => ({ ...prev, 'nhân_vật': e.target.value }))
                                  }
                                />
                              </div>
                              <div className="tpl-quick-field">
                                <div className="tpl-slot-head-row">
                                  <span>{t('Bối cảnh', 'Setting')}</span>
                                  <button
                                    type="button"
                                    className="tpl-slot-lock-btn"
                                    aria-pressed={Boolean(lockedSlots['bối_cảnh'])}
                                    onClick={() => toggleSlotLock('bối_cảnh')}
                                    title={
                                      lockedSlots['bối_cảnh']
                                        ? t(
                                            'Đang khóa theo mẫu gốc — bấm để mở cho phép đổi',
                                            'Locked to template default — click to unlock for editing',
                                          )
                                        : t(
                                            'Bấm để khóa giữ nguyên bối cảnh mẫu',
                                            'Click to lock and keep the template setting',
                                          )
                                    }
                                  >
                                    {lockedSlots['bối_cảnh'] ? (
                                      <>
                                        <Lock size={10} aria-hidden="true" /> {t('Giữ nguyên', 'Locked')}
                                      </>
                                    ) : (
                                      <>
                                        <Unlock size={10} aria-hidden="true" /> {t('Đổi', 'Editable')}
                                      </>
                                    )}
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  className="tpl-quick-field-input"
                                  aria-label={t('Bối cảnh quy trình', 'Workflow setting')}
                                  placeholder={t(
                                    'VD: Thành phố nổi trên mây, bến cảng đêm mưa...',
                                    'e.g., Floating cloud city, rainy night harbor...',
                                  )}
                                  disabled={Boolean(lockedSlots['bối_cảnh'])}
                                  value={varValues['bối_cảnh'] ?? ''}
                                  onChange={(e) =>
                                    setVarValues((prev) => ({ ...prev, 'bối_cảnh': e.target.value }))
                                  }
                                />
                              </div>
                              <div className="tpl-quick-field is-full">
                                <div className="tpl-slot-head-row">
                                  <span>{t('Câu chuyện', 'Story')}</span>
                                  <button
                                    type="button"
                                    className="tpl-slot-lock-btn"
                                    aria-pressed={Boolean(lockedSlots['câu_chuyện'])}
                                    onClick={() => toggleSlotLock('câu_chuyện')}
                                    title={
                                      lockedSlots['câu_chuyện']
                                        ? t(
                                            'Đang khóa theo mẫu gốc — bấm để mở cho phép đổi',
                                            'Locked to template default — click to unlock for editing',
                                          )
                                        : t(
                                            'Bấm để khóa giữ nguyên cốt truyện mẫu',
                                            'Click to lock and keep the template story',
                                          )
                                    }
                                  >
                                    {lockedSlots['câu_chuyện'] ? (
                                      <>
                                        <Lock size={10} aria-hidden="true" /> {t('Giữ nguyên', 'Locked')}
                                      </>
                                    ) : (
                                      <>
                                        <Unlock size={10} aria-hidden="true" /> {t('Đổi', 'Editable')}
                                      </>
                                    )}
                                  </button>
                                </div>
                                <textarea
                                  className="tpl-quick-field-textarea"
                                  aria-label={t('Câu chuyện quy trình', 'Workflow story')}
                                  rows={2}
                                  placeholder={t(
                                    'VD: Hành trình giải cứu, xung đột cao trào và cái kết...',
                                    'e.g., Rescue journey, climactic conflict, and resolution...',
                                  )}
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
                                <span>{t('Công thức thời lượng video', 'Video duration formula')}</span>
                                <strong>{activeWorkflowFormulaLabel}</strong>
                              </div>
                              <div className="tpl-workflow-formula-presets">
                                {(Array.isArray(rawSelectedTpl.durationFormula?.presets) &&
                                rawSelectedTpl.durationFormula.presets.length > 0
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
                                  aria-label={t('Nhập thời lượng video', 'Enter video duration')}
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
                            <label htmlFor="tpl-quick-brief">{t('Mô tả nhanh & biến chính', 'Quick brief & core variables')}</label>
                            <span>
                              {t(
                                'Áp dụng trực tiếp khi Nạp vào canvas hoặc gửi AI',
                                'Applied directly when loading onto canvas or sending to AI',
                              )}
                            </span>
                          </div>
                          <textarea
                            id="tpl-quick-brief"
                            className="tpl-brief-textarea"
                            aria-label={t('Mô tả ngắn cho AI tự điền mẫu', 'Short brief for AI to auto-fill template')}
                            rows={2}
                            placeholder={
                              isCharacterTpl
                                ? t(
                                    'VD: Nhân vật nữ tên Linh 24 tuổi, tóc ngắn ngang vai, áo khoác denim xanh, ánh mắt tự tin...',
                                    'e.g., Female character named Linh, 24, shoulder-length hair, blue denim jacket, confident gaze...',
                                  )
                                : rawSelectedTpl.templateKind === 'video'
                                  ? t(
                                      'VD: Clip ngắn chuẩn Flow 8s về sản phẩm hoặc nhân vật trong bối cảnh phố đêm mưa, phong cách điện ảnh...',
                                      'e.g., Standard 8s Flow clip featuring a product or character on a rainy night street, cinematic style...',
                                    )
                                  : t(
                                      'VD: Áp dụng quy trình này cho câu chuyện mới, nhân vật mới và bối cảnh mới...',
                                      'e.g., Apply this workflow to a new story, new character, and new setting...',
                                    )
                            }
                            value={quickBrief}
                            onChange={(e) => setQuickBrief(e.target.value)}
                          />
                          {quickBrief.trim() && selectedBriefBinding && (
                            <div className="tpl-brief-binding-hint" role="status">
                              {selectedBriefBinding.appliedToKey
                                ? t(
                                    'Khi nạp vào canvas, mô tả này sẽ điền trực tiếp vào biến {token}.',
                                    'When loaded onto the canvas, this brief will directly fill variable {token}.',
                                    { token: `{${selectedBriefBinding.appliedToKey}}` },
                                  )
                                : t(
                                    'Khi nạp vào canvas, mô tả này sẽ được gắn trực tiếp vào Prompt chính trên đồ thị.',
                                    'When loaded onto the canvas, this brief will be attached directly to the primary Prompt node in the graph.',
                                  )}
                            </div>
                          )}

                          <div className="tpl-quick-chips">
                            <div className="tpl-quick-group">
                              <span className="tpl-quick-label">{t('Phong cách:', 'Style:')}</span>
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
                                <label className="tpl-quick-label" htmlFor="tpl-quick-ratio">
                                  {t('Tỷ lệ:', 'Aspect ratio:')}
                                </label>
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
                                  aria-label={t('Nhập tỷ lệ khung hình', 'Enter aspect ratio')}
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
                                  {isSelectedVideoSample
                                    ? t('Thời lượng (Chuẩn Flow):', 'Duration (Flow Standard):')
                                    : t('Thời lượng:', 'Duration:')}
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
                                  aria-label={t('Nhập thời lượng video', 'Enter video duration')}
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
                            <div
                              className="tpl-live-prompt-preview"
                              aria-label={t('Xem trước Prompt trực tiếp', 'Live Prompt Preview')}
                            >
                              <div className="tpl-live-prompt-head">
                                <strong>{t('Xem trước Prompt trực tiếp', 'Live Prompt Preview')}</strong>
                                <span>{t('Cập nhật theo biến & mô tả nhanh', 'Updates with variables & quick brief')}</span>
                              </div>
                              <pre className="tpl-live-prompt-body">{livePromptPreview}</pre>
                            </div>
                          )}
                        </div>

                        {/* Visual Blueprint Anatomy */}
                        {isCharacterTpl && blueprintSections.length > 0 ? (
                          <div
                            className="tpl-blueprint-grid"
                            aria-label={t('Cấu trúc Character Sheet', 'Character Sheet structure')}
                          >
                            {blueprintSections.map((sec) => (
                              <div key={sec.title} className="tpl-blueprint-cell">
                                <strong>{sec.title}</strong>
                                <span>{sec.detail}</span>
                              </div>
                            ))}
                          </div>
                        ) : (rawSelectedTpl.templateKind === 'video' || selectedTemplateVars.length > 0) && (
                          <div
                            className="tpl-blueprint-grid"
                            aria-label={t('Cấu trúc 17 biến Video Template', '17-variable Video Template structure')}
                          >
                            {localizedVarGroups.map((group) => (
                              <div key={group.id} className="tpl-blueprint-cell">
                                <strong>{group.label}</strong>
                                <div className="tpl-var-chip-row">
                                  {(localizedVarsByGroup.get(group.id) ?? []).map((v) => (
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
                            <Workflow size={13} aria-hidden="true" />{' '}
                            {t('Xem cấu trúc ({count} node)', 'View structure ({count} nodes)', {
                              count: selectedTpl.nodes.length,
                            })}
                          </button>
                          <button
                            type="button"
                            className="tpl-inspector-tab"
                            aria-expanded={showManualVars}
                            onClick={() => setShowManualVars((prev) => !prev)}
                          >
                            <SlidersHorizontal size={13} aria-hidden="true" />{' '}
                            {t('Chỉnh tay từng biến ({count})', 'Edit variables manually ({count})', {
                              count: localizedVariables.length,
                            })}
                          </button>
                          <button
                            type="button"
                            className="tpl-inspector-tab"
                            aria-expanded={showFlowSlots}
                            onClick={() => setShowFlowSlots((prev) => !prev)}
                          >
                            <Sparkles size={13} aria-hidden="true" />{' '}
                            {t('Thành phần Google Flow ({count})', 'Google Flow slots ({count})', {
                              count: localizedFlowSlots.length,
                            })}
                          </button>
                        </div>

                        {showFlowSlots && (
                          <div
                            className="tpl-collapsible-section"
                            aria-label={t(
                              'Tùy chỉnh thủ công thành phần Google Flow',
                              'Manually customize Google Flow slots',
                            )}
                          >
                            <div className="tpl-var-toolbar">
                              <span className="tpl-quick-label">
                                {t(
                                  'Đổi riêng 1 vài thành phần (món ăn, đạo cụ, ánh sáng, thoại, âm thanh) — bấm Khóa để giữ nguyên',
                                  'Override individual elements (food/product, props, lighting, dialogue, audio) — click Lock to keep original',
                                )}
                              </span>
                              <button
                                type="button"
                                className="fg-btn tpl-btn-compact"
                                onClick={() => setExtendedValues({})}
                                title={t(
                                  'Xóa các tùy chỉnh Google Flow mở rộng',
                                  'Clear extended Google Flow overrides',
                                )}
                              >
                                <RotateCcw size={11} aria-hidden="true" /> {t('Đặt lại', 'Reset')}
                              </button>
                            </div>
                            <div className="tpl-var-list">
                              {localizedFlowSlots.map((slot) => {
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
                                        {isLocked ? (
                                          <>
                                            <Lock size={10} aria-hidden="true" /> {t('Giữ nguyên', 'Locked')}
                                          </>
                                        ) : (
                                          <>
                                            <Unlock size={10} aria-hidden="true" /> {t('Đổi', 'Editable')}
                                          </>
                                        )}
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
                              <div className="tpl-var-groups" role="group" aria-label={t('Nhóm biến template', 'Template variable groups')}>
                                <button
                                  type="button"
                                  className="tpl-var-group-btn"
                                  aria-pressed={varGroupFilter === 'all'}
                                  onClick={() => setVarGroupFilter('all')}
                                >
                                  {t('Tất cả ({count})', 'All ({count})', { count: localizedVariables.length })}
                                </button>
                                {localizedVarGroups.map((g) => (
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
                                title={t('Khôi phục giá trị mặc định của mẫu', 'Restore template default values')}
                              >
                                <RotateCcw size={11} aria-hidden="true" /> {t('Đặt lại', 'Reset')}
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
                              <h4 style={{ fontVariantNumeric: 'tabular-nums' }}>
                                {t('Cấu Trúc Node Pipeline ({count} Nodes)', 'Node Pipeline Structure ({count} Nodes)', {
                                  count: selectedTpl.nodes.length,
                                })}
                              </h4>
                              {rawSelectedTpl.category === 'custom' && currentNodes.length > 0 && (
                                <button
                                  type="button"
                                  className="fg-btn tpl-btn-compact"
                                  onClick={() => handleSyncCurrentCanvasIntoTemplate(rawSelectedTpl)}
                                  disabled={locked}
                                  title={t(
                                    'Ghi đè cấu trúc node bằng Canvas hiện tại',
                                    'Overwrite node structure with the current Canvas',
                                  )}
                                >
                                  <RefreshCw size={11} aria-hidden="true" />{' '}
                                  {t('Cập nhật từ Canvas ({count})', 'Update from Canvas ({count})', {
                                    count: currentNodes.length,
                                  })}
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
                            ? t(
                                'Vui lòng sửa định dạng Tỷ lệ hoặc Thời lượng trước khi gửi',
                                'Please fix the Aspect Ratio or Duration format before sending',
                              )
                            : locked
                              ? t(
                                  'Mở khóa canvas hoặc đợi workflow hoàn thành để gửi cho AI Director',
                                  'Unlock the canvas or wait for the workflow to finish before sending to AI Director',
                                )
                              : t(
                                  'Gửi khuôn mẫu và mô tả ngắn cho AI Director tự điền chi tiết & dựng workflow',
                                  'Send template and quick brief to AI Director to auto-fill details & build the workflow',
                                )
                        }
                      >
                        <Wand2 size={14} aria-hidden="true" /> {t('Tạo bằng AI (tự điền mẫu)', 'Generate with AI (auto-fill)')}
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
                            ? t(
                                'Vui lòng sửa định dạng Tỷ lệ hoặc Thời lượng trước khi nạp',
                                'Please fix the Aspect Ratio or Duration format before loading',
                              )
                            : t('Nạp mẫu vào canvas', 'Load template onto canvas')
                        }
                      >
                        <Layers size={14} aria-hidden="true" /> {t('Nạp vào canvas', 'Load onto canvas')}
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
                              ? t(
                                  'Vui lòng sửa định dạng Tỷ lệ hoặc Thời lượng trước khi chèn',
                                  'Please fix the Aspect Ratio or Duration format before appending',
                                )
                              : t(
                                  'Chèn thêm mẫu này vào cạnh các node đang có trên canvas',
                                  'Append this template beside existing nodes on the canvas',
                                )
                          }
                        >
                          <Plus size={14} aria-hidden="true" /> {t('Chèn thêm', 'Append')}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="tpl-inspector-empty">
                    <Workflow size={48} color="var(--muted)" aria-hidden="true" />
                    <span>
                      {t(
                        'Chọn một mẫu bên trái để xem cấu trúc và tạo nhanh',
                        'Select a template on the left to inspect its structure and get started',
                      )}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {deleteCandidate && (
              <div
                className="tpl-inline-confirm"
                role="alertdialog"
                aria-modal="true"
                aria-label={t('Xác nhận xóa template', 'Confirm delete template')}
              >
                <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <strong>
                    {t('Xóa template “{title}”?', 'Delete template "{title}"?', {
                      title: deleteCandidate.title,
                    })}
                  </strong>
                  <span>
                    {t(
                      'Thao tác này chỉ xóa template tùy chỉnh đã lưu trên máy.',
                      'This only deletes the custom template saved on this device.',
                    )}
                  </span>
                </div>
                <div className="tpl-inline-confirm-actions">
                  <button
                    type="button"
                    className="fg-btn"
                    onClick={() => setDeleteCandidate(null)}
                  >
                    {t('Hủy', 'Cancel')}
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
                          ? t('Đã xóa template “{title}”.', 'Deleted template "{title}".', {
                              title: deletedTitle,
                            })
                          : t(
                              'Không thể xóa template “{title}” (lỗi lưu trữ cục bộ).',
                              'Unable to delete template "{title}" (local storage error).',
                              { title: deletedTitle },
                            ),
                      );
                    }}
                  >
                    <Trash2 size={13} aria-hidden="true" /> {t('Xóa', 'Delete')}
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
              <h3 id="tpl-editor-heading">
                {editorDraft.id
                  ? t('CHỈNH SỬA TEMPLATE', 'EDIT TEMPLATE')
                  : t('TẠO TEMPLATE MỚI', 'CREATE NEW TEMPLATE')}
              </h3>
              <button
                type="button"
                className="fg-icon-btn close-modal-btn"
                onClick={requestCloseEditor}
                aria-label={t('Đóng', 'Close')}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="tpl-editor-field">
              <label htmlFor="tpl-editor-title">{t('Tên Template *', 'Template Name *')}</label>
              <input
                id="tpl-editor-title"
                type="text"
                placeholder={t('Ví dụ: Character Sheet Hoạt Hình 3D', 'e.g., 3D Animated Character Sheet')}
                value={editorDraft.title}
                onChange={(e) => patchEditorDraft({ title: e.target.value })}
                autoFocus
              />
            </div>

            <div className="tpl-editor-field">
              <span>{t('Ảnh mẫu hoặc Video mẫu', 'Sample Image or Video')}</span>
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
                    disabled={uploadingPreview}
                    className="tpl-sr-only"
                    aria-label={t('Tải ảnh hoặc video mẫu', 'Upload sample image or video')}
                    onChange={(e) => void handleUploadPreviewFile(e)}
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <label htmlFor="tpl-editor-file-upload" className="fg-btn tpl-btn-compact">
                      <Upload size={12} aria-hidden="true" />{' '}
                      {uploadingPreview
                        ? t('Đang xử lý...', 'Processing...')
                        : t('Tải ảnh / video mẫu', 'Upload sample image / video')}
                    </label>
                    {editorDraft.preview && (
                      <button
                        type="button"
                        className="fg-btn tpl-btn-compact"
                        onClick={() => patchEditorDraft({ preview: undefined })}
                      >
                        {t('Dùng mặc định', 'Use default')}
                      </button>
                    )}
                  </div>
                  <span className="tpl-editor-help">
                    {t(
                      'Hỗ trợ PNG, JPG, WebP hoặc MP4/WebM (tối đa 15 MB).',
                      'Supports PNG, JPG, WebP, or MP4/WebM (up to 15 MB).',
                    )}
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
              <label htmlFor="tpl-editor-description">{t('Mô tả', 'Description')}</label>
              <textarea
                id="tpl-editor-description"
                rows={2}
                placeholder={t(
                  'Mô tả công dụng và các bước trong quy trình...',
                  'Describe the purpose and steps in this workflow...',
                )}
                value={editorDraft.description}
                onChange={(e) => patchEditorDraft({ description: e.target.value })}
              />
            </div>

            <div className="tpl-editor-field">
              <label htmlFor="tpl-editor-prompt">
                {t(
                  'Khung Prompt có biến (chọn chip bên dưới để chèn nhanh)',
                  'Prompt template with variables (click chips below to insert)',
                )}
              </label>
              <textarea
                id="tpl-editor-prompt"
                ref={editorPromptRef}
                rows={3}
                placeholder={t(
                  'VD: {phong_cách_hình_ảnh}, {thể_loại} về {nhân_vật} tại {bối_cảnh}, {tỷ_lệ}...',
                  'e.g., {phong_cách_hình_ảnh}, {thể_loại} about {nhân_vật} at {bối_cảnh}, {tỷ_lệ}...',
                )}
                value={editorDraft.promptTemplate}
                onChange={(e) => patchEditorDraft({ promptTemplate: e.target.value })}
              />
              <div className="tpl-editor-var-chips">
                {localizedVariables.map((v) => (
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
                <label htmlFor="tpl-editor-kind">{t('Loại mẫu', 'Template type')}</label>
                <select
                  id="tpl-editor-kind"
                  value={editorDraft.templateKind}
                  onChange={(e) =>
                    patchEditorDraft({
                      templateKind: e.target.value as TemplateEditorDraft['templateKind'],
                    })
                  }
                >
                  <option value="character">
                    {t(
                      'Nhân vật (Công thức tạo nhân vật + mẫu đầu ra)',
                      'Characters (Character recipe + sample output)',
                    )}
                  </option>
                  <option value="video">
                    {t(
                      'Video mẫu (Chuẩn Google Flow, không extend)',
                      'Video Clips (Google Flow standard, no extend)',
                    )}
                  </option>
                  <option value="workflow">
                    {t(
                      'Quy trình (Phim ngắn hoàn chỉnh, tái sử dụng)',
                      'Workflows (Complete reusable short films)',
                    )}
                  </option>
                </select>
              </div>

              <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                <label htmlFor="tpl-editor-tags">{t('Tags (cách nhau bằng dấu phẩy)', 'Tags (comma-separated)')}</label>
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
                    {t(
                      'Canvas hiện có node extend hoặc ghép nhiều cảnh — vượt giới hạn 1 clip chuẩn Google Flow của mục Video mẫu. Nên lưu sang mục Quy trình.',
                      'The canvas contains extend or multi-scene stitch nodes — exceeding the 1-clip Google Flow standard for Video Clips. Save it under Workflows instead.',
                    )}
                  </span>
                  <button
                    type="button"
                    className="fg-btn tpl-btn-compact"
                    onClick={() => patchEditorDraft({ templateKind: 'workflow' })}
                  >
                    {t('Chuyển sang Quy trình', 'Switch to Workflows')}
                  </button>
                </div>
              )}

            {editorDraft.templateKind === 'character' && (
              <div className="tpl-editor-sample-box">
                <div className="tpl-editor-sample-title">
                  {t(
                    'Đầu ra nhân vật mẫu (hiển thị trong Nhân vật & khi nạp vào canvas)',
                    'Sample character output (shown in Characters & when loaded onto canvas)',
                  )}
                </div>
                <div className="tpl-editor-grid-2">
                  <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                    <label htmlFor="tpl-editor-sample-name">
                      {t('Tên nhân vật mẫu đầu ra', 'Sample character output name')}
                    </label>
                    <input
                      id="tpl-editor-sample-name"
                      type="text"
                      placeholder={t('VD: Luna · Pháp sư Ánh Sao', 'e.g., Luna · Starlight Mage')}
                      value={editorDraft.sampleCharacterName}
                      onChange={(e) => patchEditorDraft({ sampleCharacterName: e.target.value })}
                    />
                  </div>
                  <div className="tpl-editor-field" style={{ minWidth: 0 }}>
                    <label htmlFor="tpl-editor-sample-format">
                      {t('Định dạng đầu ra mẫu', 'Sample output format')}
                    </label>
                    <input
                      id="tpl-editor-sample-format"
                      type="text"
                      placeholder={t(
                        'Bảng Character Sheet 6 khu vực (16:9 PNG)',
                        '6-Section Character Sheet (16:9 PNG)',
                      )}
                      value={editorDraft.sampleCharacterFormat}
                      onChange={(e) => patchEditorDraft({ sampleCharacterFormat: e.target.value })}
                    />
                  </div>
                </div>
                <div className="tpl-editor-field">
                  <label htmlFor="tpl-editor-sample-role">
                    {t('Vai trò & tính cách tóm tắt', 'Role & personality summary')}
                  </label>
                  <input
                    id="tpl-editor-sample-role"
                    type="text"
                    placeholder={t(
                      'VD: Pháp sư dẫn chuyện, điềm tĩnh và tò mò',
                      'e.g., Storyteller mage, calm and curious',
                    )}
                    value={editorDraft.sampleCharacterRole}
                    onChange={(e) => patchEditorDraft({ sampleCharacterRole: e.target.value })}
                  />
                </div>
                <div className="tpl-editor-field">
                  <label htmlFor="tpl-editor-sample-appearance">
                    {t('Ngoại hình & đặc điểm đầu ra mẫu', 'Sample output appearance & visual traits')}
                  </label>
                  <textarea
                    id="tpl-editor-sample-appearance"
                    rows={2}
                    placeholder={t(
                      'VD: Tóc bạch kim dài, áo choàng xanh đêm đính sao vàng, mắt xanh phát sáng...',
                      'e.g., Long silver-white hair, midnight blue cloak with gold stars, glowing blue eyes...',
                    )}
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
                  ? t(
                      'Cập nhật cấu trúc node bằng Canvas hiện tại ({count} Nodes)',
                      'Update node structure from current Canvas ({count} Nodes)',
                      { count: currentNodes.length },
                    )
                  : t(
                      'Sử dụng cấu trúc graph trên Canvas hiện tại ({count} Nodes)',
                      'Use graph structure from current Canvas ({count} Nodes)',
                      { count: currentNodes.length },
                    )}
              </span>
            </label>

            <div className="tpl-editor-actions">
              <button type="button" className="fg-btn" onClick={requestCloseEditor}>
                {t('Hủy', 'Cancel')}
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                disabled={!editorDraft.title.trim() || uploadingPreview}
                onClick={handleSaveEditorDraft}
              >
                <Save size={13} aria-hidden="true" />{' '}
                {editorDraft.id ? t('Lưu Thay Đổi', 'Save Changes') : t('Tạo Mẫu', 'Create Template')}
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
            aria-label={t('Xem mẫu kích thước lớn', 'View full-size preview')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tpl-lightbox-head">
              <strong title={lightboxPreview.alt}>{lightboxPreview.alt}</strong>
              <button
                type="button"
                className="fg-icon-btn close-modal-btn"
                onClick={() => setLightboxPreview(null)}
                aria-label={t('Đóng xem lớn', 'Close full-size preview')}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <TemplateMediaPreview preview={lightboxPreview} variant="lightbox" />
          </div>
        </div>
      )}
      {feedback && (
        <div className="tpl-feedback-toast" role="status">
          <span>{feedback}</span>
        </div>
      )}
      <ConfirmDialog spec={confirmSpec} onCancel={() => setConfirmSpec(null)} />
    </div>
  );
}
