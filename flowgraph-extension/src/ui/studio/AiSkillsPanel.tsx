import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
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
import { isSkillId, skillRegistry, type SkillId } from '../../agent/skills/registry';
import { isImeComposing } from './canvasKeyboard';
import { t as translate, useLanguage, type AppLanguage } from '../i18n';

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

const DEPARTMENT_LABELS_VI: Record<string, string> = {
  creative: 'Sáng tạo',
  'pre-production': 'Tiền kỳ',
  production: 'Sản xuất',
  'post-production': 'Hậu kỳ',
  engineering: 'Kỹ thuật',
};

const DEPARTMENT_LABELS_EN: Record<string, string> = {
  creative: 'Creative',
  'pre-production': 'Pre-production',
  production: 'Production',
  'post-production': 'Post-production',
  engineering: 'Engineering',
};

function getDepartmentLabel(department: string, lang: AppLanguage): string {
  return (lang === 'en' ? DEPARTMENT_LABELS_EN[department] : DEPARTMENT_LABELS_VI[department]) ?? department;
}

function normSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function formatSkillSaveError(err: unknown, lang: AppLanguage): string {
  const code = err instanceof Error ? err.message : '';
  switch (code) {
    case 'CUSTOM_SKILL_TITLE_AND_INSTRUCTION_REQUIRED':
      return translate(
        'Vui lòng nhập đầy đủ tên kỹ năng và nội dung hướng dẫn.',
        'Please enter both a skill name and instructions.',
        undefined,
        lang,
      );
    case 'CUSTOM_SKILL_TOO_LONG':
      return translate(
        'Hướng dẫn vượt quá giới hạn {max} ký tự.',
        'Instructions exceed the {max}-character limit.',
        { max: MAX_CUSTOM_SKILL_CHARS },
        lang,
      );
    case 'CUSTOM_SKILL_SAFETY_CONFLICT':
      return translate(
        'Nội dung chứa từ khóa bị cấm ghi đè luật an toàn hệ thống.',
        'Content contains forbidden keywords that attempt to override system safety rules.',
        undefined,
        lang,
      );
    case 'INVALID_CUSTOM_SKILL_ID':
      return translate(
        'Tên kỹ năng không tạo được mã lệnh hợp lệ.',
        'Skill name does not produce a valid command ID.',
        undefined,
        lang,
      );
    case 'INVALID_EXTENDS_CORE_SKILL':
      return translate(
        'Kỹ năng lõi kết hợp không hợp lệ.',
        'Invalid core skill to extend.',
        undefined,
        lang,
      );
    case 'CUSTOM_SKILL_LIMIT_REACHED':
      return translate(
        'Đã đạt giới hạn số lượng kỹ năng tùy biến.',
        'Maximum number of custom skills reached.',
        undefined,
        lang,
      );
    default:
      return code || translate('Không thể lưu kỹ năng.', 'Unable to save skill.', undefined, lang);
  }
}

export function AiSkillsPanel({ onCloseModal }: AiSkillsPanelProps = {}) {
  const { lang, t } = useLanguage();
  const [customSkills, setCustomSkills] = useState<CustomSkill[]>(() => loadCustomSkills());
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<SkillScopeFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SkillEditDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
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
        departmentLabel: translate('Tùy biến', 'Custom', undefined, lang),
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
      departmentLabel: getDepartmentLabel(meta.department, lang),
      triggers: [],
      instruction: meta.instruction,
      enabled: true,
    }));

    return [...customItems, ...coreItems];
  }, [customSkills, lang]);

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
          const cmd = candidateId.replace(/^custom:/, '');
          setError(
            t(
              'Đã tồn tại kỹ năng tùy biến với lệnh /{cmd}. Hãy chọn tên khác hoặc mở sửa kỹ năng hiện có.',
              'A custom skill with command /{cmd} already exists. Choose another name or edit the existing skill.',
              { cmd },
            ),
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
      setError(formatSkillSaveError(e, lang));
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
            aria-label={t('Tìm kiếm kỹ năng AI', 'Search AI skills')}
            placeholder={t('Tìm theo /lệnh, phòng ban hoặc nội dung...', 'Search by /command, department, or instruction...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="sk-filter-group" role="group" aria-label={t('Lọc loại kỹ năng', 'Filter skill types')}>
          <button
            type="button"
            className="sk-filter-btn"
            aria-pressed={scopeFilter === 'all'}
            onClick={() => setScopeFilter('all')}
          >
            {t('Tất cả ({count})', 'All ({count})', { count: allItems.length })}
          </button>
          <button
            type="button"
            className="sk-filter-btn"
            aria-pressed={scopeFilter === 'custom'}
            onClick={() => setScopeFilter('custom')}
          >
            {t('Tùy biến ({count})', 'Custom ({count})', { count: customSkills.length })}
          </button>
          <button
            type="button"
            className="sk-filter-btn"
            aria-pressed={scopeFilter === 'core'}
            onClick={() => setScopeFilter('core')}
          >
            {t('Lõi ({count})', 'Core ({count})', { count: CORE_SKILL_IDS.length })}
          </button>
        </div>

        <div className="sk-toolbar-actions">
          <button type="button" className="fg-btn fg-btn-primary" onClick={handleOpenCreate}>
            <Plus size={14} aria-hidden="true" /> {t('Tạo kỹ năng', 'New skill')}
          </button>
        </div>
      </div>

      {/* 2-Column Master-Detail Body */}
      <div className="sk-body">
        <div className="sk-list" aria-label={t('Danh sách kỹ năng AI', 'AI skills list')}>
          {filteredItems.length === 0 ? (
            <div className="sk-empty">
              <Sparkles size={28} aria-hidden="true" />
              <strong>{t('Không tìm thấy kỹ năng phù hợp', 'No matching skills found')}</strong>
              <span>{t('Thử từ khóa khác hoặc tạo kỹ năng tùy biến mới.', 'Try another keyword or create a new custom skill.')}</span>
              {(search || scopeFilter !== 'all') && (
                <button
                  type="button"
                  className="fg-btn"
                  onClick={() => {
                    setSearch('');
                    setScopeFilter('all');
                  }}
                >
                  {t('Xóa bộ lọc', 'Clear filters')}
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
                      {!item.enabled && <span className="sk-badge is-off">{t('Đang tắt', 'Disabled')}</span>}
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

        <div className="sk-inspector" aria-label={t('Chi tiết kỹ năng AI', 'AI skill details')}>
          {editing ? (
            <div className="sk-form">
              <div className="sk-detail-head">
                <h3 className="sk-detail-title">
                  {editing.id
                    ? t('Chỉnh sửa kỹ năng tùy biến', 'Edit custom skill')
                    : t('Tạo kỹ năng tùy biến mới', 'Create new custom skill')}
                </h3>
                <span className="sk-badge is-custom">custom:*</span>
              </div>

              <div className="sk-form-grid">
                <label className="sk-field">
                  <span className="sk-field-label">{t('Tên kỹ năng *', 'Skill name *')}</span>
                  <input
                    type="text"
                    className="sk-input"
                    aria-label={t('Tên kỹ năng', 'Skill name')}
                    placeholder={t('VD: Ánh sáng quay món ăn', 'e.g., Food cinematography lighting')}
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    autoFocus
                  />
                </label>

                <label className="sk-field">
                  <span className="sk-field-label">{t('Kết hợp kỹ năng lõi', 'Extend core skill')}</span>
                  <select
                    className="sk-select"
                    aria-label={t('Kết hợp với kỹ năng lõi', 'Extend core skill')}
                    value={editing.extendsId}
                    onChange={(e) => setEditing({ ...editing, extendsId: e.target.value })}
                  >
                    <option value="">{t('Độc lập (không gắn lõi)', 'Standalone (no core skill)')}</option>
                    {CORE_SKILL_IDS.map((id) => (
                      <option key={id} value={id}>
                        {t('Kết hợp: {id}', 'Extends: {id}', { id })}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="sk-field">
                <span className="sk-field-label">
                  {t('Từ khóa tự kích hoạt (cách nhau dấu phẩy)', 'Auto-trigger keywords (comma-separated)')}
                </span>
                <input
                  type="text"
                  className="sk-input"
                  aria-label={t('Từ khóa tự kích hoạt', 'Auto-trigger keywords')}
                  placeholder={t('VD: nấu ăn, ẩm thực, macro, món ăn', 'e.g., cooking, food, macro, culinary')}
                  value={editing.triggersText}
                  onChange={(e) => setEditing({ ...editing, triggersText: e.target.value })}
                />
              </label>

              <label className="sk-field">
                <span className="sk-field-label">{t('Hướng dẫn kỹ thuật cho AI *', 'Technical instructions for AI *')}</span>
                <textarea
                  className="sk-textarea"
                  aria-label={t('Hướng dẫn kỹ thuật cho AI', 'Technical instructions for AI')}
                  rows={6}
                  maxLength={MAX_CUSTOM_SKILL_CHARS}
                  placeholder={t(
                    'Mô tả phong cách/kỹ thuật ngắn gọn (tối đa {max} ký tự, không ghi đè luật an toàn)...',
                    'Briefly describe style/techniques (max {max} characters, do not override safety rules)...',
                    { max: MAX_CUSTOM_SKILL_CHARS },
                  )}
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
                  {t('{count}/{max} ký tự', '{count}/{max} chars', {
                    count: editing.instruction.length,
                    max: MAX_CUSTOM_SKILL_CHARS,
                  })}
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
                    {t('Hủy', 'Cancel')}
                  </button>
                  <button type="button" className="fg-btn fg-btn-primary" onClick={handleSave}>
                    {t('Lưu kỹ năng', 'Save skill')}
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
                      {t('Kỹ năng lõi · Chỉ đọc ({dept})', 'Core skill · Read-only ({dept})', {
                        dept: selectedItem.departmentLabel,
                      })}
                    </span>
                  ) : (
                    <span className="sk-badge is-custom">
                      {selectedItem.source === 'ai' ? t('AI tự học', 'AI-learned') : t('Thủ công', 'Manual')}
                    </span>
                  )}
                  {selectedItem.extendsId && (
                    <span
                      className="sk-badge is-ext"
                      title={t('Kết hợp: {id}', 'Extends: {id}', { id: selectedItem.extendsId })}
                    >
                      {t('Kết hợp: {id}', 'Extends: {id}', { id: selectedItem.extendsId })}
                    </span>
                  )}
                  {!selectedItem.enabled && <span className="sk-badge is-off">{t('Đang tắt', 'Disabled')}</span>}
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
                          setError(formatSkillSaveError(e, lang));
                        }
                      }}
                    >
                      {selectedItem.enabled ? t('Tắt', 'Disable') : t('Bật', 'Enable')}
                    </button>
                    <button
                      type="button"
                      className="fg-btn"
                      onClick={() => handleOpenEdit(selectedItem)}
                    >
                      <Pencil size={13} aria-hidden="true" /> {t('Sửa', 'Edit')}
                    </button>
                    <button
                      type="button"
                      className="fg-btn fg-btn-danger"
                      onClick={() => setPendingDeleteId(selectedItem.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" /> {t('Xóa', 'Delete')}
                    </button>
                  </div>
                )}
              </div>

              {selectedItem.kind === 'custom' ? (
                <h3 className="sk-detail-title">{selectedItem.title}</h3>
              ) : (
                <h3 className="sk-detail-title">
                  {t('Kỹ năng lõi /{cmd}', 'Core skill /{cmd}', { cmd: selectedItem.command })}
                </h3>
              )}

              {error && (
                <div className="sk-error" role="alert">
                  {error}
                </div>
              )}

              {confirmDeleteActive && (
                <div
                  className="sk-inline-confirm"
                  role="alertdialog"
                  aria-label={t('Xác nhận xóa kỹ năng', 'Confirm delete skill')}
                >
                  <span>
                    {t('Xóa kỹ năng “{title}” khỏi máy?', 'Delete skill "{title}" from this device?', {
                      title: selectedItem.title,
                    })}
                  </span>
                  <div className="sk-inline-confirm-actions">
                    <button
                      type="button"
                      className="fg-btn"
                      onClick={() => setPendingDeleteId(null)}
                    >
                      {t('Hủy', 'Cancel')}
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
                          setError(formatSkillSaveError(e, lang));
                        }
                      }}
                    >
                      <Trash2 size={13} aria-hidden="true" /> {t('Xác nhận xóa', 'Confirm delete')}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div className="sk-section-label">
                  {t('Hướng dẫn đang nạp cho AI Director', 'Instructions loaded into AI Director')}
                </div>
                <pre className="sk-instruction-box">{selectedItem.instruction}</pre>
              </div>

              {selectedItem.triggers.length > 0 && (
                <div>
                  <div className="sk-section-label">{t('Từ khóa tự kích hoạt', 'Auto-trigger keywords')}</div>
                  <div className="sk-trigger-list">
                    {selectedItem.triggers.map((trigger) => (
                      <span key={trigger} className="sk-trigger-chip">
                        {trigger}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="sk-inspector-foot">
                <span className="sk-usage-hint">
                  {selectedItem.enabled
                    ? t('Gọi nhanh trong chat bằng /{cmd} + yêu cầu.', 'Invoke in chat with /{cmd} + your request.', {
                        cmd: selectedItem.command,
                      })
                    : t(
                        'Bật kỹ năng này để dùng trong chat hoặc tự kích hoạt.',
                        'Enable this skill to use it in chat or auto-triggering.',
                      )}
                </span>
                <div className="sk-inspector-foot-actions">
                  <button
                    type="button"
                    className="fg-btn"
                    onClick={() => void handleCopyCommand(selectedItem.command)}
                  >
                    {copiedCommand === selectedItem.command ? (
                      <>
                        <Check size={13} aria-hidden="true" /> {t('Đã chép', 'Copied')}
                      </>
                    ) : (
                      <>
                        <Copy size={13} aria-hidden="true" /> {t('Sao chép lệnh', 'Copy command')}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    disabled={!selectedItem.enabled}
                    title={t('Chèn /{cmd} vào ô chat AI Director', 'Insert /{cmd} into AI Director chat', {
                      cmd: selectedItem.command,
                    })}
                    onClick={() => handleUseInChat(selectedItem)}
                  >
                    <MessageSquarePlus size={14} aria-hidden="true" /> {t('Dùng trong chat', 'Use in chat')}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="sk-empty">
              <Sparkles size={32} aria-hidden="true" />
              <strong>{t('Chọn một kỹ năng để xem chi tiết', 'Select a skill to view details')}</strong>
              <span>
                {t(
                  'Bạn có thể xem toàn bộ hướng dẫn kỹ năng lõi hoặc tạo kỹ năng tùy biến mới.',
                  'Browse built-in core skill instructions or create a new custom skill.',
                )}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
