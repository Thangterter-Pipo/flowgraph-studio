import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Compass,
  Copy,
  Film,
  Layers,
  LayoutTemplate,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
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
  loadAllTemplates,
  saveCustomTemplate,
  updateCustomTemplate,
  type WorkflowTemplate,
} from './workflowTemplates';
import { isImeComposing } from './canvasKeyboard';
import {
  applyQuickBriefToValues,
  buildDirectorPromptFromTemplate,
  CHARACTER_SHEET_BLUEPRINT_SECTIONS,
  CHARACTER_STYLE_PRESETS,
  extractLivePromptPreview,
  extractTemplateVariables,
  extractVariablesFromText,
  resolveTemplateWithVariables,
  validateTemplateAspectRatio,
  validateTemplateDuration,
  VIDEO_TEMPLATE_VAR_GROUPS,
  VIDEO_TEMPLATE_VARIABLES,
  type VideoTemplateValues,
  type VideoTemplateVarGroup,
} from './videoTemplateVariables';
import {
  cleanupTemplatePreviewMedia,
  defaultPreviewForTemplate,
  saveUploadedTemplatePreview,
  type TemplatePreviewMedia,
} from './templatePreviewMedia';
import { TemplateMediaPreview } from './TemplateMediaPreview';
import type { FlowEdge, FlowNode } from './model';
import { ConfirmDialog, type ConfirmDialogSpec } from './ConfirmDialog';
import { AiSkillsPanel } from './AiSkillsPanel';
import './librarySkills.css';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyTemplate: (template: WorkflowTemplate) => boolean;
  onSaveAsTemplate?: () => void;
  currentNodes?: FlowNode[];
  currentEdges?: FlowEdge[];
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
}

type LibraryTab = 'templates' | 'skills';
type TemplateFilterCategory = 'all' | 'character' | 'video' | 'workflow' | 'custom';

function templateBadgeMeta(tpl: WorkflowTemplate): { className: string; label: string } {
  if (tpl.templateKind === 'character') {
    return { className: 'character', label: 'CHARACTER SHEET' };
  }
  if (tpl.templateKind === 'video') {
    return { className: 'video', label: 'VIDEO 17 BIẾN' };
  }
  if (tpl.category === 'custom') {
    return { className: 'custom', label: 'CUSTOM' };
  }
  if (tpl.category === 'cinematic') {
    return { className: 'cinematic', label: 'CINEMATIC' };
  }
  return { className: 'standard', label: 'WORKFLOW' };
}

export function TemplatesModal({
  isOpen,
  onClose,
  onApplyTemplate,
  onSaveAsTemplate,
  currentNodes = [],
  currentEdges = [],
  locked,
}: TemplatesModalProps) {
  const [activeTab, setActiveTab] = useState<LibraryTab>('templates');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<TemplateFilterCategory>('all');
  const [templates, setTemplates] = useState<WorkflowTemplate[]>(() => loadAllTemplates());
  const [rawSelectedTpl, setRawSelectedTpl] = useState<WorkflowTemplate | null>(() => templates[0] || null);
  const [varValues, setVarValues] = useState<VideoTemplateValues>(() => ({
    ...(templates[0]?.defaultValues ?? {}),
  }));
  const [touchedVars, setTouchedVars] = useState<Record<string, boolean>>({});
  const [quickBrief, setQuickBrief] = useState('');
  const [showPipeline, setShowPipeline] = useState(false);
  const [showManualVars, setShowManualVars] = useState(false);
  const [varGroupFilter, setVarGroupFilter] = useState<'all' | VideoTemplateVarGroup>('all');
  const [lightboxPreview, setLightboxPreview] = useState<TemplatePreviewMedia | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<WorkflowTemplate | null>(null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmDialogSpec | null>(null);
  const [editorDraft, setEditorDraft] = useState<TemplateEditorDraft | null>(null);
  const [uploadingPreview, setUploadingPreview] = useState(false);
  const [previewUploadError, setPreviewUploadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const templatesTabRef = useRef<HTMLButtonElement>(null);
  const skillsTabRef = useRef<HTMLButtonElement>(null);
  const editorPromptRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const tempUploadedPreviewsRef = useRef<TemplatePreviewMedia[]>([]);
  const lightboxPreviewRef = useRef<TemplatePreviewMedia | null>(null);
  const deleteCandidateRef = useRef<WorkflowTemplate | null>(null);
  const confirmSpecRef = useRef<ConfirmDialogSpec | null>(null);
  const editorDraftRef = useRef<TemplateEditorDraft | null>(null);

  useEffect(() => {
    lightboxPreviewRef.current = lightboxPreview;
    deleteCandidateRef.current = deleteCandidate;
    confirmSpecRef.current = confirmSpec;
    editorDraftRef.current = editorDraft;
  }, [lightboxPreview, deleteCandidate, confirmSpec, editorDraft]);

  useEffect(() => () => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    for (const preview of tempUploadedPreviewsRef.current) {
      void cleanupTemplatePreviewMedia(preview);
    }
    tempUploadedPreviewsRef.current = [];
  }, []);

  const closeEditorDiscardUploads = () => {
    for (const preview of tempUploadedPreviewsRef.current) {
      void cleanupTemplatePreviewMedia(preview);
    }
    tempUploadedPreviewsRef.current = [];
    setEditorDraft(null);
  };

  const selectTemplate = (tpl: WorkflowTemplate | null) => {
    setRawSelectedTpl(tpl);
    setVarValues({ ...(tpl?.defaultValues ?? {}) });
    setTouchedVars({});
    setQuickBrief('');
    setShowPipeline(false);
    setShowManualVars(false);
    setVarGroupFilter('all');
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
        else if (editorDraftRef.current) closeEditorDiscardUploads();
        else onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [
        ...dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="button"][tabindex="0"], [role="tab"][tabindex="0"]',
        ),
      ].filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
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
  }, [isOpen]);

  const reload = (selectId?: string) => {
    const list = loadAllTemplates();
    setTemplates(list);
    if (selectId) {
      const match = list.find((t) => t.id === selectId);
      if (match) selectTemplate(match);
    } else if (rawSelectedTpl && !list.some((t) => t.id === rawSelectedTpl.id)) {
      selectTemplate(list[0] || null);
    }
  };

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      setFeedback(null);
    }, 2500);
  };

  const selectTabWithFocus = (nextTab: LibraryTab) => {
    setActiveTab(nextTab);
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

  const handleOpenCreateDialog = () => {
    setPreviewUploadError(null);
    setEditorDraft({
      title: '',
      description: '',
      category: 'custom',
      templateKind: 'character',
      tagsText: 'CharacterSheet, Custom',
      promptTemplate: '',
      useCurrentCanvasGraph: currentNodes.length > 0,
      preview: undefined,
    });
  };

  const handleOpenEditDialog = (tpl: WorkflowTemplate) => {
    setPreviewUploadError(null);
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
    });
  };

  const handleUploadPreviewFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !editorDraft) return;
    setPreviewUploadError(null);
    setUploadingPreview(true);
    try {
      const savedPreview = await saveUploadedTemplatePreview(file, editorDraft.id || editorDraft.title);
      tempUploadedPreviewsRef.current.push(savedPreview);
      setEditorDraft((prev) => (prev ? { ...prev, preview: savedPreview } : prev));
    } catch (err) {
      setPreviewUploadError(
        err instanceof Error ? err.message : 'Không thể tải tệp xem trước.',
      );
    } finally {
      setUploadingPreview(false);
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
      setEditorDraft({ ...editorDraft, promptTemplate: next });
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      }, 0);
      return;
    }
    const separator = text && !text.endsWith(' ') && !text.endsWith('\n') ? ' ' : '';
    setEditorDraft({ ...editorDraft, promptTemplate: `${text}${separator}${token}` });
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

    if (editorDraft.id) {
      const existingTpl = templates.find((t) => t.id === editorDraft.id);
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
          const built = buildTemplateNodesFromPromptTemplate(trimmedPromptTemplate, existingTpl.defaultValues);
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
        const keptSrc = finalUpdates.preview?.src;
        for (const preview of tempUploadedPreviewsRef.current) {
          if (preview.src !== keptSrc) void cleanupTemplatePreviewMedia(preview);
        }
        tempUploadedPreviewsRef.current = [];
        const updated = updateCustomTemplate(editorDraft.id!, finalUpdates);
        if (updated) {
          reload(updated.id);
          showFeedback(`Đã cập nhật template “${updated.title}”.`);
        }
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
      const built = buildTemplateNodesFromPromptTemplate(trimmedPromptTemplate);
      nodesToSave = built.nodes;
      edgesToSave = built.edges;
    } else if (rawSelectedTpl?.nodes) {
      nodesToSave = JSON.parse(JSON.stringify(rawSelectedTpl.nodes));
      edgesToSave = JSON.parse(JSON.stringify(rawSelectedTpl.edges ?? []));
    }

    const created = saveCustomTemplate({
      title: editorDraft.title.trim(),
      description: editorDraft.description.trim() || 'Template do người dùng tự tạo',
      category: editorDraft.category,
      templateKind: editorDraft.templateKind,
      tags: tags.length > 0 ? tags : ['Custom'],
      nodes: nodesToSave,
      edges: edgesToSave,
      preview: editorDraft.preview,
      ...(blueprint ? { blueprintSections: blueprint } : {}),
      ...(trimmedPromptTemplate ? { promptTemplate: trimmedPromptTemplate } : {}),
      ...(detectedPromptVars.length > 0 ? { variables: detectedPromptVars } : {}),
    });

    for (const preview of tempUploadedPreviewsRef.current) {
      if (preview.src !== editorDraft.preview?.src) void cleanupTemplatePreviewMedia(preview);
    }
    tempUploadedPreviewsRef.current = [];

    reload(created.id);
    setSelectedCategory('custom');
    showFeedback(`Đã tạo template mới “${created.title}”.`);
    setEditorDraft(null);
  };

  const handleCloneTemplate = (tpl: WorkflowTemplate) => {
    const cloned = cloneAsCustomTemplate(tpl);
    reload(cloned.id);
    setSelectedCategory('custom');
    showFeedback(`Đã nhân bản “${tpl.title}” thành “${cloned.title}”.`);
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
        }
      },
    });
  };

  const counts = useMemo(
    () => ({
      character: templates.filter((t) => t.templateKind === 'character').length,
      video: templates.filter((t) => t.templateKind === 'video').length,
      workflow: templates.filter(
        (t) => t.category !== 'custom' && (!t.templateKind || t.templateKind === 'workflow'),
      ).length,
      custom: templates.filter((t) => t.category === 'custom').length,
    }),
    [templates],
  );

  const filterTemplates = (list: WorkflowTemplate[], q: string, cat: TemplateFilterCategory) =>
    list.filter((tpl) => {
      const matchesSearch = `${tpl.title} ${tpl.description} ${tpl.tags.join(' ')}`
        .toLowerCase()
        .includes(q.toLowerCase());
      if (!matchesSearch) return false;
      if (cat === 'all') return true;
      if (cat === 'character') return tpl.templateKind === 'character';
      if (cat === 'video') return tpl.templateKind === 'video';
      if (cat === 'custom') return tpl.category === 'custom';
      return tpl.category !== 'custom' && (!tpl.templateKind || tpl.templateKind === 'workflow');
    });

  const filtered = filterTemplates(templates, search, selectedCategory);

  const handleSearchChange = (nextSearch: string) => {
    setSearch(nextSearch);
    const nextFiltered = filterTemplates(templates, nextSearch, selectedCategory);
    if (nextFiltered.length > 0 && (!rawSelectedTpl || !nextFiltered.some((t) => t.id === rawSelectedTpl.id))) {
      selectTemplate(nextFiltered[0]);
    }
  };

  const handleCategoryChange = (nextCategory: TemplateFilterCategory) => {
    setSelectedCategory(nextCategory);
    const nextFiltered = filterTemplates(templates, search, nextCategory);
    if (nextFiltered.length > 0 && (!rawSelectedTpl || !nextFiltered.some((t) => t.id === rawSelectedTpl.id))) {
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
      map.set(tpl.id, {
        badge: templateBadgeMeta(tpl),
        varCount: extractTemplateVariables(tpl).length,
        preview: tpl.preview ?? defaultPreviewForTemplate(tpl),
      });
    }
    return map;
  }, [templates]);

  const selectedTemplateVars = useMemo(
    () => (rawSelectedTpl ? extractTemplateVariables(rawSelectedTpl) : []),
    [rawSelectedTpl],
  );

  const selectedBriefBinding = useMemo(
    () => (rawSelectedTpl ? applyQuickBriefToValues(rawSelectedTpl, varValues, quickBrief) : null),
    [rawSelectedTpl, varValues, quickBrief],
  );

  const selectedTpl = useMemo(
    () => (rawSelectedTpl ? resolveTemplateWithVariables(rawSelectedTpl, varValues, quickBrief) : null),
    [rawSelectedTpl, varValues, quickBrief],
  );

  const livePromptPreview = useMemo(
    () => (selectedTpl ? extractLivePromptPreview(selectedTpl) : ''),
    [selectedTpl],
  );

  const rawRatioVal = varValues['tỷ_lệ'] ?? '';
  const rawDurationVal = varValues['thời_lượng'] ?? '';
  const ratioDefault = rawSelectedTpl?.defaultValues?.['tỷ_lệ'] ?? '';
  const durationDefault = rawSelectedTpl?.defaultValues?.['thời_lượng'] ?? '';
  const ratioError = (touchedVars['tỷ_lệ'] || (rawRatioVal.trim() !== '' && rawRatioVal !== ratioDefault))
    ? validateTemplateAspectRatio(rawRatioVal)
    : null;
  const durationError = (touchedVars['thời_lượng'] || (rawDurationVal.trim() !== '' && rawDurationVal !== durationDefault))
    ? validateTemplateDuration(rawDurationVal)
    : null;
  const validationAnnouncement = [ratioError, durationError].filter(Boolean).join(' ');

  const selectedPreview = useMemo(
    () =>
      rawSelectedTpl
        ? (rawSelectedTpl.preview ?? defaultPreviewForTemplate(rawSelectedTpl))
        : null,
    [rawSelectedTpl],
  );

  const visibleVariables = useMemo(() => {
    if (varGroupFilter === 'all') return VIDEO_TEMPLATE_VARIABLES;
    return VIDEO_TEMPLATE_VARIABLES.filter((v) => v.group === varGroupFilter);
  }, [varGroupFilter]);

  const handleSendToDirector = () => {
    if (!rawSelectedTpl) return;
    const prompt = buildDirectorPromptFromTemplate(rawSelectedTpl, varValues, quickBrief);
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
    rawSelectedTpl?.blueprintSections ?? (isCharacterTpl ? CHARACTER_SHEET_BLUEPRINT_SECTIONS : []);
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
            <div className="tpl-modal-icon">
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
                onClick={() => setActiveTab('templates')}
              >
                <LayoutTemplate size={14} /> Mẫu quy trình
              </button>
              <button
                ref={skillsTabRef}
                id="lib-tab-skills"
                type="button"
                role="tab"
                aria-selected={activeTab === 'skills'}
                tabIndex={activeTab === 'skills' ? 0 : -1}
                className="lib-tab"
                onClick={() => setActiveTab('skills')}
              >
                <Sparkles size={14} /> Kỹ năng AI
              </button>
            </div>

            <button
              type="button"
              className="fg-icon-btn close-modal-btn"
              onClick={onClose}
              title="Đóng"
              aria-label="Đóng Templates Library"
            >
              <X size={16} />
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
              <div className="tpl-search-input-wrap">
                <Search size={15} />
                <input
                  ref={searchRef}
                  id="templates-search-input"
                  aria-label="Tìm kiếm mẫu workflow"
                  placeholder="Tìm mẫu Character Sheet, Video mẫu hoặc quy trình (Bimo, Veo, Omni)..."
                  value={search}
                  onChange={(e) => handleSearchChange(e.target.value)}
                />
              </div>

              <div className="tpl-category-filters">
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'all' ? 'active' : ''}`}
                  onClick={() => handleCategoryChange('all')}
                >
                  <Compass size={13} /> Tất cả ({templates.length})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'character' ? 'active' : ''}`}
                  onClick={() => handleCategoryChange('character')}
                >
                  <UserRound size={13} /> Nhân vật ({counts.character})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'video' ? 'active' : ''}`}
                  onClick={() => handleCategoryChange('video')}
                >
                  <Film size={13} /> Video mẫu ({counts.video})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'workflow' ? 'active' : ''}`}
                  onClick={() => handleCategoryChange('workflow')}
                >
                  <Layers size={13} /> Quy trình ({counts.workflow})
                </button>
                <button
                  type="button"
                  className={`tpl-cat-btn ${selectedCategory === 'custom' ? 'active' : ''}`}
                  onClick={() => handleCategoryChange('custom')}
                >
                  <Zap size={13} /> Của tôi ({counts.custom})
                </button>
              </div>

              <div className="tpl-subbar-actions">
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  onClick={onSaveAsTemplate || handleOpenCreateDialog}
                  disabled={locked}
                  title="Lưu toàn bộ graph trên Canvas hiện tại thành template"
                >
                  <BookmarkCheck size={14} /> Lưu canvas thành mẫu
                </button>
              </div>
            </div>

            {/* Templates Master-Detail Body */}
            <div className="tpl-modal-body">
              <div className="tpl-cards-grid">
                {filtered.length === 0 ? (
                  <div className="tpl-empty-showcase">
                    <BookmarkPlus size={44} color="var(--muted)" />
                    <strong>Không tìm thấy mẫu phù hợp</strong>
                    <span>Thử từ khóa khác hoặc tạo mẫu mới từ canvas.</span>
                    <button
                      type="button"
                      className="fg-btn fg-btn-primary"
                      style={{ marginTop: 12 }}
                      onClick={handleOpenCreateDialog}
                    >
                      <Plus size={14} /> Tạo mẫu mới
                    </button>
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

                        <div className="tpl-card-showcase-top">
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span className={`tpl-badge ${badge.className}`}>{badge.label}</span>
                            {rawTpl.templateKind === 'character' ? (
                              <span className="tpl-var-count-badge">6 khu vực</span>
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
                            className="fg-btn fg-btn-primary tpl-launch-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              const resolvedForApply = isSelected && selectedTpl
                                ? selectedTpl
                                : resolveTemplateWithVariables(rawTpl, rawTpl.defaultValues ?? {});
                              if (onApplyTemplate(resolvedForApply)) onClose();
                            }}
                            disabled={locked}
                          >
                            <Sparkles size={13} /> Dùng mẫu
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
                      <div className="tpl-inspector-head-row">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {selectedBadge && (
                            <span className={`tpl-badge ${selectedBadge.className}`}>
                              {selectedBadge.label}
                            </span>
                          )}
                          {isCharacterTpl ? (
                            <span className="tpl-var-count-badge">Bảng 6 khu vực</span>
                          ) : selectedTemplateVars.length > 0 ? (
                            <span className="tpl-var-count-badge">
                              {selectedTemplateVars.length} biến thay thế
                            </span>
                          ) : null}
                        </div>
                        <div className="tpl-inspector-head-actions">
                          {rawSelectedTpl.category === 'custom' ? (
                            <>
                              <button
                                type="button"
                                className="fg-btn tpl-btn-compact"
                                onClick={() => handleOpenEditDialog(rawSelectedTpl)}
                                title="Sửa tên, mô tả, ảnh/video mẫu, khung biến"
                              >
                                <Pencil size={12} /> Sửa
                              </button>
                              <button
                                type="button"
                                className="fg-btn fg-btn-danger tpl-btn-compact"
                                onClick={() => setDeleteCandidate(rawSelectedTpl)}
                                title="Xóa template"
                              >
                                <Trash2 size={12} /> Xóa
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="fg-btn tpl-btn-compact"
                              onClick={() => handleCloneTemplate(rawSelectedTpl)}
                              title="Nhân bản thành template tùy chỉnh"
                            >
                              <Copy size={12} /> Nhân bản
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
                          onOpenLightbox={() => setLightboxPreview(selectedPreview)}
                        />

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
                                ? 'VD: Nhân vật nam tên Bimo 27 tuổi, tóc đen xoăn rối, áo thun vàng mù tạt, quần short navy, hậu đậu nhưng tự tin...'
                                : rawSelectedTpl.templateKind === 'video'
                                  ? 'VD: Video hài hước về Bimo đi siêu thị mua nhầm đồ cho Naya, phong cách 3D Pixar, 30s...'
                                  : 'VD: Áp dụng quy trình này cho cảnh nhân vật mới, bối cảnh mưa đêm neon...'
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

                            {(!isCharacterTpl || rawSelectedTpl.id === 'tpl-character-sheet-to-video') && (
                              <>
                                <div className="tpl-quick-group">
                                  <label className="tpl-quick-label" htmlFor="tpl-quick-ratio">Tỷ lệ:</label>
                                  {(['9:16', '16:9', '1:1'] as const).map((ratio) => (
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

                                <div className="tpl-quick-group">
                                  <label className="tpl-quick-label" htmlFor="tpl-quick-duration">Thời lượng:</label>
                                  {(['15s', '30s', '60s'] as const).map((dur) => (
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
                                    placeholder="30s"
                                    value={rawDurationVal}
                                    onBlur={() => setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }))}
                                    onChange={(e) => {
                                      setTouchedVars((prev) => ({ ...prev, 'thời_lượng': true }));
                                      setVarValues((prev) => ({ ...prev, 'thời_lượng': e.target.value }));
                                    }}
                                  />
                                </div>
                              </>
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
                                  {VIDEO_TEMPLATE_VARIABLES.filter((v) => v.group === group.id).map((v) => (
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
                            <Workflow size={13} /> Xem cấu trúc ({selectedTpl.nodes.length} node)
                          </button>
                          <button
                            type="button"
                            className="tpl-inspector-tab"
                            aria-expanded={showManualVars}
                            onClick={() => setShowManualVars((prev) => !prev)}
                          >
                            <SlidersHorizontal size={13} /> Chỉnh tay từng biến ({VIDEO_TEMPLATE_VARIABLES.length})
                          </button>
                        </div>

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
                                <RotateCcw size={11} /> Đặt lại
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
                                      <span className="tpl-var-token">{def.token}</span>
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
                                        {def.presets.map((preset) => (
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
                              <h4>Cấu Trúc Node Pipeline ({selectedTpl.nodes.length} Nodes)</h4>
                              {rawSelectedTpl.category === 'custom' && currentNodes.length > 0 && (
                                <button
                                  type="button"
                                  className="fg-btn tpl-btn-compact"
                                  onClick={() => handleSyncCurrentCanvasIntoTemplate(rawSelectedTpl)}
                                  title="Ghi đè cấu trúc node bằng Canvas hiện tại"
                                >
                                  <RefreshCw size={11} /> Cập nhật từ Canvas ({currentNodes.length})
                                </button>
                              )}
                            </div>
                            <div className="tpl-node-flow-list">
                              {selectedTpl.nodes.map((node, index) => {
                                const cfg = node.data.config || {};
                                const metaSummary = [cfg.aspectRatio, cfg.duration].filter(Boolean).join(' · ');
                                return (
                                  <div className="tpl-flow-item" key={node.id}>
                                    <div className="tpl-flow-index">{index + 1}</div>
                                    <div className="tpl-flow-info">
                                      <strong>{node.data.title}</strong>
                                      <span>{metaSummary || node.data.subtitle || node.data.kind}</span>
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
                        disabled={locked}
                        title={locked
                          ? 'Mở khóa canvas hoặc đợi workflow hoàn thành để gửi cho AI Director'
                          : 'Gửi khuôn mẫu và mô tả ngắn cho AI Director tự điền chi tiết & dựng workflow'}
                      >
                        <Wand2 size={14} /> Tạo bằng AI (tự điền mẫu)
                      </button>
                      <button
                        type="button"
                        className="fg-btn tpl-director-apply-btn"
                        onClick={() => {
                          if (onApplyTemplate(selectedTpl)) onClose();
                        }}
                        disabled={locked}
                      >
                        <Sparkles size={14} /> Nạp vào canvas
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="tpl-inspector-empty">
                    <Workflow size={48} color="var(--muted)" />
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
                <div>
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
                      deleteCustomTemplate(deleteCandidate.id);
                      const deletedTitle = deleteCandidate.title;
                      setDeleteCandidate(null);
                      reload();
                      showFeedback(`Đã xóa template “${deletedTitle}”.`);
                    }}
                  >
                    <Trash2 size={13} /> Xóa
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* MODAL TRÌNH SOẠN THẢO THÊM / SỬA TEMPLATE */}
        {editorDraft && (
          <div
            className="tpl-editor-overlay"
            role="presentation"
            onClick={closeEditorDiscardUploads}
          >
            <div
              className="tpl-editor-card"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="tpl-editor-header">
                <h3>{editorDraft.id ? 'CHỈNH SỬA TEMPLATE' : 'TẠO TEMPLATE MỚI'}</h3>
                <button
                  type="button"
                  className="sidebar-close-btn"
                  onClick={closeEditorDiscardUploads}
                  aria-label="Đóng"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="tpl-editor-field">
                <span>Tên Template *</span>
                <input
                  type="text"
                  placeholder="Ví dụ: Character Sheet Hoạt Hình 3D"
                  value={editorDraft.title}
                  onChange={(e) => setEditorDraft({ ...editorDraft, title: e.target.value })}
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
                        <Upload size={12} /> {uploadingPreview ? 'Đang xử lý...' : 'Tải ảnh / video mẫu'}
                      </label>
                      {editorDraft.preview && (
                        <button
                          type="button"
                          className="fg-btn tpl-btn-compact"
                          onClick={() => setEditorDraft({ ...editorDraft, preview: undefined })}
                        >
                          Dùng mặc định
                        </button>
                      )}
                    </div>
                    <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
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
                <span>Mô tả</span>
                <textarea
                  rows={2}
                  placeholder="Mô tả công dụng và các bước trong quy trình..."
                  value={editorDraft.description}
                  onChange={(e) => setEditorDraft({ ...editorDraft, description: e.target.value })}
                />
              </div>

              <div className="tpl-editor-field">
                <span>Khung Prompt có biến (chọn chip bên dưới để chèn nhanh)</span>
                <textarea
                  ref={editorPromptRef}
                  rows={3}
                  placeholder="VD: {phong_cách_hình_ảnh}, {thể_loại} về {nhân_vật} tại {bối_cảnh}, {tỷ_lệ}..."
                  value={editorDraft.promptTemplate}
                  onChange={(e) =>
                    setEditorDraft({ ...editorDraft, promptTemplate: e.target.value })
                  }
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="tpl-editor-field">
                  <span>Loại mẫu</span>
                  <select
                    value={editorDraft.templateKind}
                    onChange={(e) =>
                      setEditorDraft({
                        ...editorDraft,
                        templateKind: e.target.value as TemplateEditorDraft['templateKind'],
                      })
                    }
                  >
                    <option value="character">Nhân vật (Character Sheet)</option>
                    <option value="video">Video mẫu (17 biến)</option>
                    <option value="workflow">Quy trình kỹ thuật</option>
                  </select>
                </div>

                <div className="tpl-editor-field">
                  <span>Tags (cách nhau bằng dấu phẩy)</span>
                  <input
                    type="text"
                    placeholder="CharacterSheet, Veo, 9:16"
                    value={editorDraft.tagsText}
                    onChange={(e) => setEditorDraft({ ...editorDraft, tagsText: e.target.value })}
                  />
                </div>
              </div>

              <label className="tpl-editor-checkbox">
                <input
                  type="checkbox"
                  checked={editorDraft.useCurrentCanvasGraph}
                  onChange={(e) =>
                    setEditorDraft({ ...editorDraft, useCurrentCanvasGraph: e.target.checked })
                  }
                />
                <span>
                  {editorDraft.id
                    ? `Cập nhật cấu trúc node bằng Canvas hiện tại (${currentNodes.length} Nodes)`
                    : `Sử dụng cấu trúc graph trên Canvas hiện tại (${currentNodes.length} Nodes)`}
                </span>
              </label>

              <div className="tpl-editor-actions">
                <button type="button" className="fg-btn" onClick={closeEditorDiscardUploads}>
                  Hủy
                </button>
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  disabled={!editorDraft.title.trim() || uploadingPreview}
                  onClick={handleSaveEditorDraft}
                >
                  <Save size={13} /> {editorDraft.id ? 'Lưu Thay Đổi' : 'Tạo Mẫu'}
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
                <strong>{lightboxPreview.alt}</strong>
                <button
                  type="button"
                  className="fg-icon-btn close-modal-btn"
                  onClick={() => setLightboxPreview(null)}
                  aria-label="Đóng xem lớn"
                >
                  <X size={15} />
                </button>
              </div>
              <TemplateMediaPreview preview={lightboxPreview} variant="lightbox" />
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog spec={confirmSpec} onCancel={() => setConfirmSpec(null)} />
    </div>
  );
}
