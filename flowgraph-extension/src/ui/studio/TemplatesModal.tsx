import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Compass,
  Copy,
  Dna,
  Film,
  Layers,
  LayoutTemplate,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import {
  cloneAsCustomTemplate,
  deleteCustomTemplate,
  loadAllTemplates,
  saveCustomTemplate,
  updateCustomTemplate,
  type WorkflowTemplate,
} from './workflowTemplates';
import type { FlowEdge, FlowNode } from './model';
import { ConfirmDialog, type ConfirmDialogSpec } from './ConfirmDialog';
import { AiSkillsPanel } from './AiSkillsPanel';
import { StoryDnaPanel } from './StoryDnaPanel';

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
  category: 'custom' | 'standard' | 'cinematic';
  tagsText: string;
  useCurrentCanvasGraph: boolean;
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
  const [activeTab, setActiveTab] = useState<'templates' | 'skills' | 'story_dna'>('templates');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [templates, setTemplates] = useState<WorkflowTemplate[]>(() => loadAllTemplates());
  const [selectedTpl, setSelectedTpl] = useState<WorkflowTemplate | null>(() => templates[0] || null);
  const [deleteCandidate, setDeleteCandidate] = useState<WorkflowTemplate | null>(null);
  const [confirmSpec, setConfirmSpec] = useState<ConfirmDialogSpec | null>(null);
  const [editorDraft, setEditorDraft] = useState<TemplateEditorDraft | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const deleteCandidateRef = useRef<WorkflowTemplate | null>(null);
  deleteCandidateRef.current = deleteCandidate;
  const confirmSpecRef = useRef<ConfirmDialogSpec | null>(null);
  confirmSpecRef.current = confirmSpec;

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (confirmSpecRef.current) setConfirmSpec(null);
        else if (deleteCandidateRef.current) setDeleteCandidate(null);
        else onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [role="button"][tabindex="0"]',
      )].filter((element) => element.offsetParent !== null);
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
  }, [isOpen, onClose, editorDraft, deleteCandidate]);

  const reload = (selectId?: string) => {
    const list = loadAllTemplates();
    setTemplates(list);
    if (selectId) {
      const match = list.find((t) => t.id === selectId);
      if (match) setSelectedTpl(match);
    } else if (selectedTpl && !list.some((t) => t.id === selectedTpl.id)) {
      setSelectedTpl(list[0] || null);
    }
  };

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 2500);
  };

  const handleOpenCreateDialog = () => {
    setEditorDraft({
      title: '',
      description: '',
      category: 'custom',
      tagsText: 'Custom, Pipeline',
      useCurrentCanvasGraph: currentNodes.length > 0,
    });
  };

  const handleOpenEditDialog = (tpl: WorkflowTemplate) => {
    setEditorDraft({
      id: tpl.id,
      title: tpl.title,
      description: tpl.description,
      category: tpl.category as any,
      tagsText: tpl.tags.join(', '),
      useCurrentCanvasGraph: false,
    });
  };

  const handleSaveEditorDraft = () => {
    if (!editorDraft || !editorDraft.title.trim()) return;

    const tags = editorDraft.tagsText
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);

    if (editorDraft.id) {
      const updates: Partial<WorkflowTemplate> = {
        title: editorDraft.title.trim(),
        description: editorDraft.description.trim(),
        category: editorDraft.category,
        tags: tags.length > 0 ? tags : ['Custom'],
      };

      const applyEditorUpdate = (finalUpdates: Partial<WorkflowTemplate>) => {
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
    } else {
      const nodesToSave = editorDraft.useCurrentCanvasGraph && currentNodes.length > 0
        ? JSON.parse(JSON.stringify(currentNodes))
        : (selectedTpl?.nodes ? JSON.parse(JSON.stringify(selectedTpl.nodes)) : []);

      const edgesToSave = editorDraft.useCurrentCanvasGraph && currentEdges.length > 0
        ? JSON.parse(JSON.stringify(currentEdges))
        : (selectedTpl?.edges ? JSON.parse(JSON.stringify(selectedTpl.edges)) : []);

      const created = saveCustomTemplate({
        title: editorDraft.title.trim(),
        description: editorDraft.description.trim() || 'Template do người dùng tự tạo',
        category: editorDraft.category,
        tags: tags.length > 0 ? tags : ['Custom'],
        nodes: nodesToSave,
        edges: edgesToSave,
      });

      reload(created.id);
      setSelectedCategory('custom');
      showFeedback(`Đã tạo template mới “${created.title}”.`);
    }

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

  const filtered = templates.filter((tpl) => {
    const matchesSearch = `${tpl.title} ${tpl.description} ${tpl.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase());
    const matchesCat = selectedCategory === 'all' || tpl.category === selectedCategory;
    return matchesSearch && matchesCat;
  });

  // Tự động chọn template đầu tiên khi chuyển danh mục hoặc tìm kiếm để panel Inspector luôn đồng bộ
  useEffect(() => {
    if (filtered.length > 0 && (!selectedTpl || !filtered.some((t) => t.id === selectedTpl.id))) {
      setSelectedTpl(filtered[0]);
    }
  }, [selectedCategory, search, templates]);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop templates-modal-backdrop" role="presentation">
      <div ref={dialogRef} className="templates-modal-window" role="dialog" aria-modal="true" aria-label="Templates Library">
        {/* Modal Header */}
        <div className="tpl-modal-header">
          <div className="tpl-modal-title">
            <div className="tpl-modal-icon">
              <LayoutTemplate size={20} />
            </div>
            <div>
              <h2>THƯ VIỆN MẪU & KỸ NĂNG AI</h2>
              <p>Quản lý mẫu workflow cốt lõi và kho kỹ năng tự học của AI Director</p>
            </div>
          </div>
          <div className="tpl-header-actions">
            <div role="tablist" aria-label="Chuyển mục thư viện" style={{ display: 'inline-flex', gap: 4, marginRight: 8 }}>
              <button type="button" role="tab" aria-selected={activeTab === 'templates'} className={`fg-btn ${activeTab === 'templates' ? 'fg-btn-primary' : ''}`} onClick={() => setActiveTab('templates')}><LayoutTemplate size={13} /> Mẫu quy trình</button>
              <button type="button" role="tab" aria-selected={activeTab === 'story_dna'} className={`fg-btn ${activeTab === 'story_dna' ? 'fg-btn-primary' : ''}`} onClick={() => setActiveTab('story_dna')}><Dna size={13} /> Story DNA</button>
              <button type="button" role="tab" aria-selected={activeTab === 'skills'} className={`fg-btn ${activeTab === 'skills' ? 'fg-btn-primary' : ''}`} onClick={() => setActiveTab('skills')}><Sparkles size={13} /> Kỹ năng AI</button>
            </div>
            <button
              className="fg-btn"
              onClick={handleOpenCreateDialog}
              title="Tạo template mới từ đầu"
            >
              <Plus size={14} /> Tạo mẫu mới
            </button>
            <button
              className="fg-btn fg-btn-primary"
              onClick={onSaveAsTemplate || handleOpenCreateDialog}
              disabled={locked}
              title="Lưu toàn bộ graph trên Canvas hiện tại thành template"
            >
              <BookmarkCheck size={14} /> Lưu canvas thành mẫu
            </button>
            <button className="fg-icon-btn close-modal-btn" onClick={onClose} title="Đóng" aria-label="Đóng Templates Library">
              <X size={16} />
            </button>
          </div>
        </div>

        {feedback && (
          <div className="tpl-feedback-toast" role="status">
            <span>{feedback}</span>
          </div>
        )}

        {activeTab === 'skills' ? <AiSkillsPanel /> : activeTab === 'story_dna' ? <StoryDnaPanel onCloseModal={onClose} /> : <>
        {/* Modal Sub-bar: Search & Categories */}
        <div className="tpl-modal-subbar">
          <div className="tpl-search-input-wrap">
            <Search size={15} />
            <input
              ref={searchRef}
              id="templates-search-input"
              aria-label="Tìm kiếm mẫu workflow"
              placeholder="Tìm kiếm mẫu workflow, hashtags, mô hình (Veo, Omni, Banana)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="tpl-category-filters">
            <button
              className={`tpl-cat-btn ${selectedCategory === 'all' ? 'active' : ''}`}
              onClick={() => setSelectedCategory('all')}
            >
              <Compass size={13} /> Tất cả ({templates.length})
            </button>
            <button
              className={`tpl-cat-btn ${selectedCategory === 'cinematic' ? 'active' : ''}`}
              onClick={() => setSelectedCategory('cinematic')}
            >
              <Film size={13} /> Mẫu điện ảnh
            </button>
            <button
              className={`tpl-cat-btn ${selectedCategory === 'standard' ? 'active' : ''}`}
              onClick={() => setSelectedCategory('standard')}
            >
              <Layers size={13} /> Quy trình tiêu chuẩn
            </button>
            <button
              className={`tpl-cat-btn ${selectedCategory === 'custom' ? 'active' : ''}`}
              onClick={() => setSelectedCategory('custom')}
            >
              <Zap size={13} /> Mẫu của tôi ({templates.filter((t) => t.category === 'custom').length})
            </button>
          </div>
        </div>

        {/* Modal Body: Left Grid Cards & Right Live Inspector */}
        <div className="tpl-modal-body">
          {/* Left Grid: Cards Showcase */}
          <div className="tpl-cards-grid">
            {filtered.length === 0 ? (
              <div className="tpl-empty-showcase">
                <BookmarkPlus size={44} color="var(--muted)" />
                <strong>Không tìm thấy mẫu phù hợp</strong>
                <span>Hãy thử từ khóa khác hoặc tạo mẫu mới.</span>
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
              filtered.map((tpl) => {
                const isSelected = selectedTpl?.id === tpl.id;
                const isCustom = tpl.category === 'custom';
                return (
                  <div
                    key={tpl.id}
                    className={`tpl-card-showcase ${isSelected ? 'selected' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedTpl(tpl)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedTpl(tpl);
                      }
                    }}
                  >
                    <div className="tpl-card-showcase-top">
                      <span className={`tpl-badge ${tpl.category}`}>
                        {tpl.category === 'cinematic' ? 'CINEMATIC' : isCustom ? 'CUSTOM' : 'STANDARD'}
                      </span>
                      <span className="tpl-node-count">{tpl.nodes.length} node · {tpl.edges.length} dây nối</span>
                    </div>

                    <h3 className="tpl-card-showcase-title">{tpl.title}</h3>
                    <p className="tpl-card-showcase-desc">{tpl.description}</p>

                    <div className="tpl-card-showcase-tags">
                      {tpl.tags.map((t) => (
                        <span key={t} className="tpl-tag-pill">#{t}</span>
                      ))}
                    </div>

                    <div className="tpl-card-showcase-foot">
                      <button
                        className="fg-btn fg-btn-primary tpl-launch-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onApplyTemplate(tpl)) onClose();
                        }}
                        disabled={locked}
                      >
                        <Sparkles size={13} /> Dùng mẫu
                      </button>

                      <div className="tpl-card-actions" onClick={(e) => e.stopPropagation()}>
                        {isCustom ? (
                          <>
                            <button
                              type="button"
                              className="tpl-action-icon-btn"
                              onClick={() => handleOpenEditDialog(tpl)}
                              title="Chỉnh sửa thông tin template"
                              aria-label={`Sửa ${tpl.title}`}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="tpl-action-icon-btn danger"
                              onClick={() => setDeleteCandidate(tpl)}
                              title="Xóa template này"
                              aria-label={`Xóa ${tpl.title}`}
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="tpl-action-icon-btn"
                            onClick={() => handleCloneTemplate(tpl)}
                            title="Tạo bản sao để tùy chỉnh"
                            aria-label={`Nhân bản ${tpl.title}`}
                          >
                            <Copy size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Right Panel: Selected Template Inspector & Architecture Details */}
          <div className="tpl-inspector-panel">
            {selectedTpl ? (
              <div className="tpl-inspector-content">
                <div className="tpl-preview-header">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className={`tpl-badge ${selectedTpl.category}`}>{selectedTpl.category.toUpperCase()}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {selectedTpl.category === 'custom' ? (
                        <>
                          <button
                            type="button"
                            className="fg-btn"
                            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                            onClick={() => handleOpenEditDialog(selectedTpl)}
                            title="Sửa tên, mô tả, tags"
                          >
                            <Pencil size={12} /> Sửa
                          </button>
                          <button
                            type="button"
                            className="fg-btn fg-btn-danger"
                            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                            onClick={() => setDeleteCandidate(selectedTpl)}
                            title="Xóa template"
                          >
                            <Trash2 size={12} /> Xóa
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="fg-btn"
                          style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                          onClick={() => handleCloneTemplate(selectedTpl)}
                          title="Nhân bản thành template tùy chỉnh"
                        >
                          <Copy size={12} /> Nhân bản
                        </button>
                      )}
                    </div>
                  </div>
                  <h3>{selectedTpl.title}</h3>
                  <p>{selectedTpl.description}</p>
                </div>

                <div className="tpl-architecture-spec">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <h4>Cấu Trúc Node Pipeline ({selectedTpl.nodes.length} Nodes)</h4>
                    {selectedTpl.category === 'custom' && currentNodes.length > 0 && (
                      <button
                        type="button"
                        className="fg-btn"
                        style={{ height: 22, padding: '0 6px', fontSize: 10 }}
                        onClick={() => handleSyncCurrentCanvasIntoTemplate(selectedTpl)}
                        title="Ghi đè cấu trúc node bằng Canvas hiện tại"
                      >
                        <RefreshCw size={11} /> Cập nhật từ Canvas ({currentNodes.length})
                      </button>
                    )}
                  </div>
                  <div className="tpl-node-flow-list">
                    {selectedTpl.nodes.map((node, index) => (
                      <div className="tpl-flow-item" key={node.id}>
                        <div className="tpl-flow-index">{index + 1}</div>
                        <div className="tpl-flow-info">
                          <strong>{node.data.title}</strong>
                          <span>{node.data.subtitle || node.data.kind}</span>
                        </div>
                        <span className={`node-kind-tag ${node.data.tone || 'purple'}`}>
                          {node.data.kind.toUpperCase()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="tpl-inspector-actions">
                  <button
                    className="fg-btn fg-btn-primary tpl-primary-apply-btn"
                    onClick={() => {
                      if (onApplyTemplate(selectedTpl)) onClose();
                    }}
                    disabled={locked}
                  >
                    <Sparkles size={15} /> Nạp vào canvas
                  </button>
                </div>
              </div>
            ) : (
              <div className="tpl-inspector-empty">
                <Workflow size={48} color="var(--muted)" />
                <span>Chọn một template bên trái để xem cấu trúc chi tiết</span>
              </div>
            )}
          </div>
        </div>

        {deleteCandidate && (
          <div className="tpl-inline-confirm" role="alertdialog" aria-modal="true" aria-label="Xác nhận xóa template">
            <div>
              <strong>Xóa template “{deleteCandidate.title}”?</strong>
              <span>Thao tác này chỉ xóa template tùy chỉnh đã lưu trên máy.</span>
            </div>
            <div className="tpl-inline-confirm-actions">
              <button type="button" className="fg-btn" onClick={() => setDeleteCandidate(null)}>Hủy</button>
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

        {/* MODAL TRÌNH SOẠN THẢO THÊM / SỬA TEMPLATE */}
        </>}
        {editorDraft && (
          <div className="tpl-editor-overlay" role="presentation" onClick={() => setEditorDraft(null)}>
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
                  onClick={() => setEditorDraft(null)}
                  aria-label="Đóng"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="tpl-editor-field">
                <span>Tên Template *</span>
                <input
                  type="text"
                  placeholder="Ví dụ: Cyberpunk Neon Action Pipeline"
                  value={editorDraft.title}
                  onChange={(e) => setEditorDraft({ ...editorDraft, title: e.target.value })}
                  autoFocus
                />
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="tpl-editor-field">
                  <span>Phân loại</span>
                  <select
                    value={editorDraft.category}
                    onChange={(e) => setEditorDraft({ ...editorDraft, category: e.target.value as any })}
                  >
                    <option value="custom">Mẫu của tôi (Custom)</option>
                    <option value="cinematic">Mẫu điện ảnh</option>
                    <option value="standard">Standard Pipeline</option>
                  </select>
                </div>

                <div className="tpl-editor-field">
                  <span>Tags (cách nhau bằng dấu phẩy)</span>
                  <input
                    type="text"
                    placeholder="T2I, Veo, Action, 8K"
                    value={editorDraft.tagsText}
                    onChange={(e) => setEditorDraft({ ...editorDraft, tagsText: e.target.value })}
                  />
                </div>
              </div>

              <label className="tpl-editor-checkbox">
                <input
                  type="checkbox"
                  checked={editorDraft.useCurrentCanvasGraph}
                  onChange={(e) => setEditorDraft({ ...editorDraft, useCurrentCanvasGraph: e.target.checked })}
                />
                <span>
                  {editorDraft.id
                    ? `Cập nhật cấu trúc node bằng Canvas hiện tại (${currentNodes.length} Nodes)`
                    : `Sử dụng cấu trúc graph trên Canvas hiện tại (${currentNodes.length} Nodes)`}
                </span>
              </label>

              <div className="tpl-editor-actions">
                <button type="button" className="fg-btn" onClick={() => setEditorDraft(null)}>Hủy</button>
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  disabled={!editorDraft.title.trim()}
                  onClick={handleSaveEditorDraft}
                >
                  <Save size={13} /> {editorDraft.id ? 'Lưu Thay Đổi' : 'Tạo Mẫu'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog spec={confirmSpec} onCancel={() => setConfirmSpec(null)} />
    </div>
  );
}
