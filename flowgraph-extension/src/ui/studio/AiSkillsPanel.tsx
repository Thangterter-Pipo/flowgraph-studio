import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Github,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  deleteCustomSkill,
  loadCustomSkills,
  MAX_CUSTOM_SKILL_CHARS,
  saveCustomSkill,
  toCustomSkillId,
  toggleCustomSkill,
  type CustomSkill,
} from '../../agent/skills/CustomSkillStore';
import { inspectAndInstallGitHubSkill } from '../../agent/skills/GitHubSkillImporter';
import { isSkillId, skillRegistry, type SkillId } from '../../agent/skills/registry';
import { isImeComposing } from './canvasKeyboard';

export interface AiSkillsPanelProps {
  onCloseModal?: () => void;
}

type SkillScopeFilter = 'all' | 'custom' | 'core';

interface SkillListItem {
  id: string;
  kind: 'custom' | 'core';
  command: string;
  title: string;
  department?: string;
  departmentLabel: string;
  extendsId?: SkillId;
  triggers: string[];
  instruction: string;
  enabled: boolean;
  source?: 'ai' | 'user';
}

interface SkillEditDraft {
  id?: string;
  title: string;
  extendsId: string;
  triggersText: string;
  instruction: string;
}

const CORE_SKILL_IDS = Object.keys(skillRegistry) as SkillId[];

const DEPARTMENT_LABELS: Record<string, string> = {
  creative: 'Sáng tạo',
  'pre-production': 'Tiền kỳ',
  production: 'Sản xuất',
  'post-production': 'Hậu kỳ',
  engineering: 'Kỹ thuật',
};

function normSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function formatSkillSaveError(err: unknown): string {
  const code = err instanceof Error ? err.message : '';
  switch (code) {
    case 'CUSTOM_SKILL_TITLE_AND_INSTRUCTION_REQUIRED':
      return 'Vui lòng nhập đầy đủ tên kỹ năng và nội dung hướng dẫn.';
    case 'CUSTOM_SKILL_TOO_LONG':
      return `Hướng dẫn vượt quá giới hạn ${MAX_CUSTOM_SKILL_CHARS} ký tự.`;
    case 'CUSTOM_SKILL_SAFETY_CONFLICT':
      return 'Nội dung chứa từ khóa bị cấm ghi đè luật an toàn hệ thống.';
    case 'INVALID_CUSTOM_SKILL_ID':
      return 'Tên kỹ năng không tạo được mã lệnh hợp lệ.';
    case 'INVALID_EXTENDS_CORE_SKILL':
      return 'Kỹ năng lõi kết hợp không hợp lệ.';
    case 'CUSTOM_SKILL_LIMIT_REACHED':
      return 'Đã đạt giới hạn số lượng kỹ năng tùy biến.';
    default:
      return code || 'Không thể lưu kỹ năng.';
  }
}

export function AiSkillsPanel({ onCloseModal }: AiSkillsPanelProps = {}) {
  const [customSkills, setCustomSkills] = useState<CustomSkill[]>(() => loadCustomSkills());
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<SkillScopeFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SkillEditDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [showGithubImport, setShowGithubImport] = useState(false);
  const [githubUrl, setGithubUrl] = useState('');
  const [importingGithub, setImportingGithub] = useState(false);
  const [githubStatus, setGithubStatus] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const sync = () => setCustomSkills(loadCustomSkills());
    window.addEventListener('flowgraph:custom-skills-updated', sync);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('flowgraph:custom-skills-updated', sync);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!editing && !pendingDeleteId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (pendingDeleteId) {
        setPendingDeleteId(null);
      } else if (editing) {
        setEditing(null);
        setError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editing, pendingDeleteId]);

  const allItems = useMemo<SkillListItem[]>(() => {
    const customItems: SkillListItem[] = customSkills.map((s) => {
      const slug = s.id.replace(/^custom:/, '');
      const command = isSkillId(slug) ? s.id : slug;
      return {
        id: s.id,
        kind: 'custom',
        command,
        title: s.title,
        departmentLabel: 'Tùy biến',
        extendsId: s.extends,
        triggers: s.triggers,
        instruction: s.instruction,
        enabled: s.enabled,
        source: s.source,
      };
    });

    const coreItems: SkillListItem[] = (
      Object.entries(skillRegistry) as Array<[SkillId, (typeof skillRegistry)[SkillId]]>
    ).map(([id, meta]) => ({
      id,
      kind: 'core',
      command: id,
      title: id,
      department: meta.department,
      departmentLabel: DEPARTMENT_LABELS[meta.department] ?? meta.department,
      triggers: [],
      instruction: meta.instruction,
      enabled: true,
    }));

    return [...customItems, ...coreItems];
  }, [customSkills]);

  const filteredItems = useMemo(() => {
    const query = normSearch(search.trim());
    return allItems.filter((item) => {
      if (scopeFilter === 'custom' && item.kind !== 'custom') return false;
      if (scopeFilter === 'core' && item.kind !== 'core') return false;
      if (!query) return true;
      const haystack = normSearch(
        `/${item.command} ${item.title} ${item.departmentLabel} ${item.extendsId ?? ''} ${item.triggers.join(' ')} ${item.instruction}`,
      );
      return haystack.includes(query);
    });
  }, [allItems, scopeFilter, search]);

  const selectedItem = useMemo(() => {
    if (!filteredItems.length) return null;
    if (selectedId) {
      const exact = filteredItems.find((item) => item.id === selectedId);
      if (exact) return exact;
    }
    return filteredItems[0];
  }, [filteredItems, selectedId]);

  const handleSelectItem = (id: string) => {
    setSelectedId(id);
    setEditing(null);
    setError(null);
    setPendingDeleteId(null);
  };

  const handleOpenCreate = () => {
    setError(null);
    setPendingDeleteId(null);
    setEditing({
      title: '',
      extendsId: 'prompt-engineering',
      triggersText: '',
      instruction: '',
    });
  };

  const handleOpenEdit = (item: SkillListItem) => {
    setError(null);
    setPendingDeleteId(null);
    setEditing({
      id: item.id,
      title: item.title,
      extendsId: item.extendsId || '',
      triggersText: item.triggers.join(', '),
      instruction: item.instruction,
    });
  };

  const handleSave = () => {
    if (!editing) return;
    setError(null);
    try {
      if (!editing.id) {
        const candidateId = toCustomSkillId(editing.title);
        if (customSkills.some((s) => s.id === candidateId)) {
          setError(
            `Đã tồn tại kỹ năng tùy biến với lệnh /${candidateId.replace(/^custom:/, '')}. Hãy chọn tên khác hoặc mở sửa kỹ năng hiện có.`,
          );
          return;
        }
      }
      const saved = saveCustomSkill({
        id: editing.id,
        title: editing.title,
        extends: editing.extendsId || undefined,
        triggers: editing.triggersText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        instruction: editing.instruction,
        source: 'user',
      });
      setCustomSkills(loadCustomSkills());
      setSelectedId(saved.skill.id);
      setScopeFilter((prev) => (prev === 'core' ? 'all' : prev));
      setEditing(null);
    } catch (e) {
      setError(formatSkillSaveError(e));
    }
  };

  const handleImportGitHub = async () => {
    const url = githubUrl.trim();
    if (!url || importingGithub) return;
    setImportingGithub(true);
    setGithubStatus(null);
    try {
      const res = await inspectAndInstallGitHubSkill(url, { autoInstall: true });
      const latest = loadCustomSkills();
      setCustomSkills(latest);
      if (res.installed) {
        setGithubUrl('');
        setGithubStatus({ tone: 'ok', text: res.summary });
        if (res.installedSkills[0]?.skill.id) {
          setSelectedId(res.installedSkills[0].skill.id);
          setScopeFilter((prev) => (prev === 'core' ? 'all' : prev));
          setEditing(null);
        }
      } else {
        setGithubStatus({ tone: 'warn', text: res.summary });
      }
    } catch (e) {
      setGithubStatus({
        tone: 'err',
        text: e instanceof Error ? e.message : 'Không thể kiểm tra repo GitHub.',
      });
    } finally {
      setImportingGithub(false);
    }
  };

  const handleUseInChat = (item: SkillListItem) => {
    if (!item.enabled) return;
    window.dispatchEvent(
      new CustomEvent('flowgraph:director-prompt', {
        detail: { prompt: `/${item.command} `, autoSend: false },
      }),
    );
    onCloseModal?.();
  };

  const handleCopyCommand = async (command: string) => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(`/${command} `);
      if (!mountedRef.current) return;
      setCopiedCommand(command);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopiedCommand(null);
      }, 1800);
    } catch {
      if (mountedRef.current) setCopiedCommand(null);
    }
  };

  const confirmDeleteActive = Boolean(
    selectedItem && selectedItem.kind === 'custom' && pendingDeleteId === selectedItem.id,
  );

  return (
    <div className="sk-workspace">
      {/* Compact single-row toolbar */}
      <div className="sk-toolbar">
        <div className="sk-search-wrap" style={{ minWidth: 0 }}>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            className="sk-search-input"
            aria-label="Tìm kiếm kỹ năng AI"
            placeholder="Tìm theo /lệnh, phòng ban hoặc nội dung..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="sk-filter-group" role="group" aria-label="Lọc loại kỹ năng">
          <button
            type="button"
            className="sk-filter-btn"
            aria-pressed={scopeFilter === 'all'}
            onClick={() => setScopeFilter('all')}
          >
            Tất cả ({allItems.length})
          </button>
          <button
            type="button"
            className="sk-filter-btn"
            aria-pressed={scopeFilter === 'custom'}
            onClick={() => setScopeFilter('custom')}
          >
            Tùy biến ({customSkills.length})
          </button>
          <button
            type="button"
            className="sk-filter-btn"
            aria-pressed={scopeFilter === 'core'}
            onClick={() => setScopeFilter('core')}
          >
            Lõi ({CORE_SKILL_IDS.length})
          </button>
        </div>

        <div className="sk-toolbar-actions">
          <button
            type="button"
            className="fg-btn"
            aria-expanded={showGithubImport}
            onClick={() => setShowGithubImport((prev) => !prev)}
          >
            <Github size={14} aria-hidden="true" /> Nhập GitHub
          </button>
          <button type="button" className="fg-btn fg-btn-primary" onClick={handleOpenCreate}>
            <Plus size={14} aria-hidden="true" /> Tạo kỹ năng
          </button>
        </div>
      </div>

      {/* Collapsible GitHub skill import drawer (hidden unless toggled) */}
      {showGithubImport && (
        <div className="sk-github-drawer">
          <div className="sk-github-row" style={{ minWidth: 0 }}>
            <Github size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            <input
              type="url"
              className="sk-input"
              style={{ minWidth: 0 }}
              aria-label="Link GitHub skill"
              placeholder="Dán link repo/file GitHub skill (tự kiểm tra domain video & an toàn trước khi cài)..."
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleImportGitHub();
                }
              }}
            />
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              style={{ flexShrink: 0 }}
              disabled={importingGithub || !githubUrl.trim()}
              onClick={() => void handleImportGitHub()}
            >
              {importingGithub ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
              Kiểm tra & cài
            </button>
          </div>
          {githubStatus && (
            <div className={`sk-status is-${githubStatus.tone}`} role="status" style={{ overflowWrap: 'anywhere' }}>
              {githubStatus.text}
            </div>
          )}
        </div>
      )}

      {/* 2-Column Master-Detail Body */}
      <div className="sk-body">
        <div className="sk-list" aria-label="Danh sách kỹ năng AI">
          {filteredItems.length === 0 ? (
            <div className="sk-empty">
              <Sparkles size={28} aria-hidden="true" />
              <strong>Không tìm thấy kỹ năng phù hợp</strong>
              <span>Thử từ khóa khác hoặc tạo kỹ năng tùy biến mới.</span>
              {(search || scopeFilter !== 'all') && (
                <button
                  type="button"
                  className="fg-btn"
                  onClick={() => {
                    setSearch('');
                    setScopeFilter('all');
                  }}
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
          ) : (
            filteredItems.map((item) => {
              const isSelected = !editing && selectedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`sk-row${item.enabled ? '' : ' is-disabled'}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectItem(item.id)}
                >
                  <div className="sk-row-top">
                    <span className="sk-row-cmd" title={`/${item.command}`}>/{item.command}</span>
                    <span className="sk-row-badges">
                      {!item.enabled && <span className="sk-badge is-off">Đang tắt</span>}
                      <span className={`sk-badge${item.kind === 'custom' ? ' is-custom' : ''}`}>
                        {item.departmentLabel}
                      </span>
                    </span>
                  </div>
                  {item.kind === 'custom' && <div className="sk-row-title" title={item.title}>{item.title}</div>}
                  <div className="sk-row-preview">{item.instruction}</div>
                </button>
              );
            })
          )}
        </div>

        <div className="sk-inspector" aria-label="Chi tiết kỹ năng AI">
          {editing ? (
            <div className="sk-form">
              <div className="sk-detail-head">
                <h3 className="sk-detail-title">
                  {editing.id ? 'Chỉnh sửa kỹ năng tùy biến' : 'Tạo kỹ năng tùy biến mới'}
                </h3>
                <span className="sk-badge is-custom">custom:*</span>
              </div>

              <div className="sk-form-grid">
                <label className="sk-field">
                  <span className="sk-field-label">Tên kỹ năng *</span>
                  <input
                    type="text"
                    className="sk-input"
                    aria-label="Tên kỹ năng"
                    placeholder="VD: Ánh sáng quay món ăn"
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    autoFocus
                  />
                </label>

                <label className="sk-field">
                  <span className="sk-field-label">Kết hợp kỹ năng lõi</span>
                  <select
                    className="sk-select"
                    aria-label="Kết hợp với kỹ năng lõi"
                    value={editing.extendsId}
                    onChange={(e) => setEditing({ ...editing, extendsId: e.target.value })}
                  >
                    <option value="">Độc lập (không gắn lõi)</option>
                    {CORE_SKILL_IDS.map((id) => (
                      <option key={id} value={id}>
                        Kết hợp: {id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="sk-field">
                <span className="sk-field-label">Từ khóa tự kích hoạt (cách nhau dấu phẩy)</span>
                <input
                  type="text"
                  className="sk-input"
                  aria-label="Từ khóa tự kích hoạt"
                  placeholder="VD: nấu ăn, ẩm thực, macro, món ăn"
                  value={editing.triggersText}
                  onChange={(e) => setEditing({ ...editing, triggersText: e.target.value })}
                />
              </label>

              <label className="sk-field">
                <span className="sk-field-label">Hướng dẫn kỹ thuật cho AI *</span>
                <textarea
                  className="sk-textarea"
                  aria-label="Hướng dẫn kỹ thuật cho AI"
                  rows={6}
                  maxLength={MAX_CUSTOM_SKILL_CHARS}
                  placeholder={`Mô tả phong cách/kỹ thuật ngắn gọn (tối đa ${MAX_CUSTOM_SKILL_CHARS} ký tự, không ghi đè luật an toàn)...`}
                  value={editing.instruction}
                  onChange={(e) => setEditing({ ...editing, instruction: e.target.value })}
                />
              </label>

              {error && (
                <div className="sk-error" role="alert">
                  {error}
                </div>
              )}

              <div className="sk-form-foot">
                <span className="sk-char-count">
                  {editing.instruction.length}/{MAX_CUSTOM_SKILL_CHARS} ký tự
                </span>
                <div className="sk-detail-actions">
                  <button
                    type="button"
                    className="fg-btn"
                    onClick={() => {
                      setEditing(null);
                      setError(null);
                    }}
                  >
                    Hủy
                  </button>
                  <button type="button" className="fg-btn fg-btn-primary" onClick={handleSave}>
                    Lưu kỹ năng
                  </button>
                </div>
              </div>
            </div>
          ) : selectedItem ? (
            <>
              <div className="sk-detail-head">
                <div className="sk-detail-meta">
                  <span className="sk-cmd-pill" title={`/${selectedItem.command}`}>/{selectedItem.command}</span>
                  {selectedItem.kind === 'core' ? (
                    <span className="sk-badge">
                      <ShieldCheck size={11} aria-hidden="true" />
                      Kỹ năng lõi · Chỉ đọc ({selectedItem.departmentLabel})
                    </span>
                  ) : (
                    <span className="sk-badge is-custom">
                      {selectedItem.source === 'ai' ? 'AI tự học' : 'Thủ công'}
                    </span>
                  )}
                  {selectedItem.extendsId && (
                    <span className="sk-badge is-ext" title={`Kết hợp: ${selectedItem.extendsId}`}>
                      Kết hợp: {selectedItem.extendsId}
                    </span>
                  )}
                  {!selectedItem.enabled && <span className="sk-badge is-off">Đang tắt</span>}
                </div>

                {selectedItem.kind === 'custom' && (
                  <div className="sk-detail-actions">
                    <button
                      type="button"
                      className="fg-btn"
                      aria-pressed={selectedItem.enabled}
                      onClick={() => {
                        setError(null);
                        try {
                          setCustomSkills(toggleCustomSkill(selectedItem.id, !selectedItem.enabled));
                        } catch (e) {
                          setError(formatSkillSaveError(e));
                        }
                      }}
                    >
                      {selectedItem.enabled ? 'Tắt' : 'Bật'}
                    </button>
                    <button
                      type="button"
                      className="fg-btn"
                      onClick={() => handleOpenEdit(selectedItem)}
                    >
                      <Pencil size={13} aria-hidden="true" /> Sửa
                    </button>
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger"
                      onClick={() => setPendingDeleteId(selectedItem.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" /> Xóa
                    </button>
                  </div>
                )}
              </div>

              {selectedItem.kind === 'custom' ? (
                <h3 className="sk-detail-title">{selectedItem.title}</h3>
              ) : (
                <h3 className="sk-detail-title">Kỹ năng lõi /{selectedItem.command}</h3>
              )}

              {error && (
                <div className="sk-error" role="alert">
                  {error}
                </div>
              )}

              {confirmDeleteActive && (
                <div className="sk-inline-confirm" role="alertdialog" aria-label="Xác nhận xóa kỹ năng">
                  <span>Xóa kỹ năng “{selectedItem.title}” khỏi máy?</span>
                  <div className="sk-inline-confirm-actions">
                    <button
                      type="button"
                      className="fg-btn"
                      onClick={() => setPendingDeleteId(null)}
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger"
                      onClick={() => {
                        setError(null);
                        try {
                          setCustomSkills(deleteCustomSkill(selectedItem.id));
                          setPendingDeleteId(null);
                        } catch (e) {
                          setError(formatSkillSaveError(e));
                        }
                      }}
                    >
                      <Trash2 size={13} aria-hidden="true" /> Xác nhận xóa
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div className="sk-section-label">Hướng dẫn đang nạp cho AI Director</div>
                <pre className="sk-instruction-box">{selectedItem.instruction}</pre>
              </div>

              {selectedItem.triggers.length > 0 && (
                <div>
                  <div className="sk-section-label">Từ khóa tự kích hoạt</div>
                  <div className="sk-trigger-list">
                    {selectedItem.triggers.map((t) => (
                      <span key={t} className="sk-trigger-chip">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="sk-inspector-foot">
                <span className="sk-usage-hint">
                  {selectedItem.enabled
                    ? `Gọi nhanh trong chat bằng /${selectedItem.command} + yêu cầu.`
                    : 'Bật kỹ năng này để dùng trong chat hoặc tự kích hoạt.'}
                </span>
                <div className="sk-inspector-foot-actions">
                  <button
                    type="button"
                    className="fg-btn"
                    onClick={() => void handleCopyCommand(selectedItem.command)}
                  >
                    {copiedCommand === selectedItem.command ? (
                      <>
                        <Check size={13} aria-hidden="true" /> Đã chép
                      </>
                    ) : (
                      <>
                        <Copy size={13} aria-hidden="true" /> Sao chép lệnh
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    disabled={!selectedItem.enabled}
                    title={`Chèn /${selectedItem.command} vào ô chat AI Director`}
                    onClick={() => handleUseInChat(selectedItem)}
                  >
                    <MessageSquarePlus size={14} aria-hidden="true" /> Dùng trong chat
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="sk-empty">
              <Sparkles size={32} aria-hidden="true" />
              <strong>Chọn một kỹ năng để xem chi tiết</strong>
              <span>Bạn có thể xem toàn bộ hướng dẫn kỹ năng lõi hoặc tạo kỹ năng tùy biến mới.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
