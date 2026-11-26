import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Image as ImageIcon, Plus, RefreshCw, Sparkles, Trash2, UserRound, X } from 'lucide-react';
import {
  deleteFilmBibleEntry,
  readFilmBible,
  updateFilmBible,
  type BibleEntry,
  type FilmBible,
  type FilmBibleSection,
} from '../../agent/filmBible';
import { loadStoryDnas, type UniversalStoryDna } from '../../agent/story/UniversalStoryEngine';
import type { FlowNode } from './model';
import { recentUploadAsVerifiedMedia, type RecentProjectUpload } from './projectMediaUploadUi';
import { collectVerifiedGraphMedia, shortMediaId } from './mediaInputUi';
import { isImeComposing } from './canvasKeyboard';

const sections: Array<{ value: FilmBibleSection; label: string }> = [
  { value: 'project', label: 'Dự án' },
  { value: 'style', label: 'Phong cách' },
  { value: 'characters', label: 'Nhân vật' },
  { value: 'locations', label: 'Bối cảnh' },
  { value: 'shots', label: 'Cảnh quay' },
  { value: 'decisions', label: 'Quyết định' },
];

const fields: Record<'project' | 'style', Array<{ key: string; label: string }>> = {
  project: [
    { key: 'title', label: 'Tên phim' },
    { key: 'logline', label: 'Ý tưởng một câu' },
    { key: 'genre', label: 'Thể loại' },
    { key: 'targetDuration', label: 'Thời lượng' },
    { key: 'aspectRatio', label: 'Tỷ lệ khung hình' },
  ],
  style: [
    { key: 'visual', label: 'Phong cách hình ảnh' },
    { key: 'camera', label: 'Camera' },
    { key: 'lighting', label: 'Ánh sáng' },
    { key: 'pacing', label: 'Nhịp phim' },
    { key: 'audio', label: 'Âm thanh' },
  ],
};

const listSections: Array<'characters' | 'locations' | 'shots' | 'decisions'> = [
  'characters',
  'locations',
  'shots',
  'decisions',
];

function isListSection(s: FilmBibleSection): s is 'characters' | 'locations' | 'shots' | 'decisions' {
  return (listSections as string[]).includes(s);
}

type Props = {
  projectId?: string;
  projectName?: string;
  nodes?: FlowNode[];
  recentUploads?: RecentProjectUpload[];
  onClose: () => void;
  docked?: boolean;
};

export function FilmBiblePanel({
  projectId = '',
  projectName,
  nodes = [],
  recentUploads = [],
  onClose,
  docked = false,
}: Props) {
  const hasProject = Boolean(projectId && /^[a-zA-Z0-9_-]{1,128}$/.test(projectId));
  const [bible, setBible] = useState<FilmBible | null>(() => (hasProject ? readFilmBible(projectId) : null));
  const [section, setSection] = useState<FilmBibleSection>('project');
  const [entryId, setEntryId] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [storyDnas, setStoryDnas] = useState<UniversalStoryDna[]>(() =>
    hasProject ? loadStoryDnas(projectId) : [],
  );

  const list: BibleEntry[] = bible && isListSection(section) ? bible[section] : [];

  // Verified project image references (from canvas nodes and recent project uploads)
  const verifiedImages = useMemo(() => {
    if (!hasProject) return [];
    const seen = new Set<string>();
    const combined = [
      ...collectVerifiedGraphMedia(nodes, projectId),
      ...recentUploads
        .map((item) => recentUploadAsVerifiedMedia(item, projectId))
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    ];
    return combined.filter((item) => {
      if (item.mediaType !== 'IMAGE' || !item.mediaId || seen.has(item.mediaId)) return false;
      seen.add(item.mediaId);
      return true;
    });
  }, [hasProject, nodes, projectId, recentUploads]);

  const previewByMediaId = useMemo(() => {
    const nodeTitleById = new Map<string, string>(
      nodes.map((n) => [n.id, n.data.title || n.data.kind]),
    );
    const map = new Map<string, { previewUrl?: string; label: string }>();
    for (const item of verifiedImages) {
      const label = (item.sourceNodeId ? nodeTitleById.get(item.sourceNodeId) : undefined) || shortMediaId(item.mediaId);
      map.set(item.mediaId, { previewUrl: item.previewUrl, label });
    }
    return map;
  }, [nodes, verifiedImages]);

  useEffect(() => {
    if (!hasProject) {
      setBible(null);
      setStoryDnas([]);
      setEntryId('');
      setPendingDeleteId(null);
      setMessage('');
      return;
    }
    setBible(readFilmBible(projectId));
    setStoryDnas(loadStoryDnas(projectId));
    setSection('project');
    setEntryId('');
    setPendingDeleteId(null);
    setMessage('');
  }, [hasProject, projectId]);

  useEffect(() => {
    if (!bible) return;
    if (section === 'project' || section === 'style') {
      setDraft({ ...bible[section] });
    } else {
      const item = list.find((x) => x.id === entryId);
      setDraft(
        item
          ? {
              name: item.name,
              description: item.description,
              referenceMediaId: item.referenceMediaId ?? '',
            }
          : { name: '', description: '', referenceMediaId: '' },
      );
    }
  }, [bible, section, entryId]);

  const reloadAll = () => {
    if (!hasProject) return;
    setBible(readFilmBible(projectId));
    setStoryDnas(loadStoryDnas(projectId));
    setPendingDeleteId(null);
    setMessage('Đã tải lại dữ liệu.');
  };

  if (!hasProject || !bible) {
    return (
      <section
        className={`director-bible-panel ${docked ? 'studio-dock-side-panel' : ''}`}
        role={docked ? 'region' : 'dialog'}
        aria-modal={docked ? undefined : 'false'}
        aria-label="Film Bible dự án"
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="director-bible-heading">
          <span>
            <BookOpen size={16} aria-hidden="true" /> Hồ sơ Phim (Film Bible)
          </span>
          <button type="button" title="Đóng Film Bible" aria-label="Đóng Film Bible" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="director-bible-meta">
          Chọn hoặc mở một dự án Google Flow để xem và quản lý Nhân vật cố định (Character DNA), Bối cảnh và Phong cách riêng cho dự án đó.
        </div>
      </section>
    );
  }

  const save = () => {
    try {
      const fieldsToSave =
        section === 'project' || section === 'style'
          ? Object.fromEntries(fields[section].map((f) => [f.key, draft[f.key] || '']))
          : {
              name: draft.name || '',
              description: draft.description || '',
              ...(draft.referenceMediaId ? { referenceMediaId: draft.referenceMediaId } : {}),
            };
      const updated = updateFilmBible(projectId, {
        section,
        expectedRevision: bible.revision,
        ...(isListSection(section) ? { id: entryId.trim() } : {}),
        fields: fieldsToSave,
      });
      setBible(updated);
      setPendingDeleteId(null);
      setMessage('Đã lưu · revision ' + updated.revision);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'SAVE_FAILED';
      if (code === 'STALE_FILM_BIBLE_REVISION') {
        setBible(readFilmBible(projectId));
        setMessage('Film Bible đã thay đổi ở nơi khác. Dữ liệu mới được nạp lại; kiểm tra trước khi lưu tiếp.');
      } else {
        setMessage('Không thể lưu: ' + code);
      }
    }
  };

  const confirmDelete = (targetId: string) => {
    if (!isListSection(section)) return;
    try {
      const updated = deleteFilmBibleEntry(projectId, {
        section,
        expectedRevision: bible.revision,
        id: targetId,
      });
      setBible(updated);
      if (entryId === targetId) setEntryId('');
      setPendingDeleteId(null);
      setMessage(`Đã xóa mục "${targetId}" · revision ${updated.revision}`);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'DELETE_FAILED';
      if (code === 'STALE_FILM_BIBLE_REVISION') {
        setBible(readFilmBible(projectId));
        setPendingDeleteId(null);
        setMessage('Film Bible đã thay đổi ở nơi khác. Dữ liệu mới được nạp lại; hãy kiểm tra lại.');
      } else {
        setMessage('Không thể xóa: ' + code);
      }
    }
  };

  const selectedRefPreview = draft.referenceMediaId ? previewByMediaId.get(draft.referenceMediaId.trim()) : undefined;
  const existingEntry = isListSection(section) ? list.find((x) => x.id === entryId) : undefined;

  return (
    <section
      className={`director-bible-panel ${docked ? 'studio-dock-side-panel' : ''}`}
      role={docked ? 'region' : 'dialog'}
      aria-modal={docked ? undefined : 'false'}
      aria-label="Film Bible dự án"
      onKeyDown={(e) => {
        if (isImeComposing(e)) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          if (pendingDeleteId) setPendingDeleteId(null);
          else onClose();
        }
      }}
    >
      <div className="director-bible-heading">
        <span>
          <BookOpen size={16} aria-hidden="true" /> Hồ sơ Phim
        </span>
        <button type="button" title="Đóng Film Bible" aria-label="Đóng Film Bible" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="director-bible-meta">
        {projectName ? `${projectName} · ` : 'Chỉ dự án hiện tại · '}
        Bản {bible.revision} · {bible.characters.length} nhân vật · {bible.locations.length} bối cảnh
      </div>

      {/* Section quick switcher tabs + accessible select preserved */}
      <label className="director-bible-label">
        Thành phần
        <select
          aria-label="Chọn phần Film Bible"
          value={section}
          onChange={(e) => {
            setSection(e.target.value as FilmBibleSection);
            setEntryId('');
            setPendingDeleteId(null);
            setMessage('');
          }}
        >
          {sections.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      {section === 'project' || section === 'style' ? (
        fields[section].map((f) => (
          <label key={f.key} className="director-bible-label">
            {f.label}
            <textarea
              rows={f.key === 'logline' || f.key === 'visual' ? 2 : 1}
              maxLength={1600}
              value={draft[f.key] ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
            />
          </label>
        ))
      ) : (
        <>
          <div className="director-bible-list-header">
            <span className="director-bible-subhead">
              Danh sách {sections.find((s) => s.value === section)?.label.toLowerCase()} ({list.length})
            </span>
            <button
              type="button"
              className="director-bible-mini-btn"
              onClick={() => {
                setEntryId('');
                setPendingDeleteId(null);
                setMessage('');
              }}
            >
              <Plus size={12} aria-hidden="true" /> Thêm mới
            </button>
          </div>

          {list.length > 0 && (
            <div className="director-bible-cards" role="list" aria-label="Danh sách mục đã lưu">
              {list.map((item) => {
                const refInfo = item.referenceMediaId ? previewByMediaId.get(item.referenceMediaId) : undefined;
                const isSelected = item.id === entryId;
                const isConfirming = pendingDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    role="listitem"
                    className={`director-bible-card ${isSelected ? 'is-selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="director-bible-card-main"
                      onClick={() => {
                        setEntryId(item.id);
                        setPendingDeleteId(null);
                        setMessage('');
                      }}
                    >
                      <div className="director-bible-card-thumb" aria-hidden="true">
                        {refInfo?.previewUrl ? (
                          <img src={refInfo.previewUrl} alt="" />
                        ) : section === 'characters' ? (
                          <UserRound size={15} />
                        ) : (
                          <ImageIcon size={15} />
                        )}
                      </div>
                      <div className="director-bible-card-copy">
                        <strong>{item.name}</strong>
                        <code>{item.id}</code>
                        <span>{item.description}</span>
                      </div>
                    </button>
                    <div className="director-bible-card-actions">
                      {isConfirming ? (
                        <div className="director-bible-confirm-row" role="alertdialog" aria-label={`Xác nhận xóa ${item.name}`}>
                          <button
                            type="button"
                            className="director-bible-mini-btn"
                            onClick={() => setPendingDeleteId(null)}
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            className="director-bible-mini-btn is-danger"
                            onClick={() => confirmDelete(item.id)}
                          >
                            Xác nhận xóa
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="director-bible-icon-btn"
                          title={`Xóa ${item.name}`}
                          aria-label={`Xóa ${item.name}`}
                          onClick={() => setPendingDeleteId(item.id)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <label className="director-bible-label">
            Mục đã lưu
            <select
              value={entryId}
              aria-label="Chọn mục Film Bible"
              onChange={(e) => {
                setEntryId(e.target.value);
                setPendingDeleteId(null);
                setMessage('');
              }}
            >
              <option value="">Tạo mới</option>
              {list.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="director-bible-label">
            Mã duy nhất
            <input
              aria-label="Mã mục Film Bible"
              placeholder="vd: main_character"
              maxLength={64}
              disabled={Boolean(existingEntry)}
              value={entryId}
              onChange={(e) => setEntryId(e.target.value)}
            />
          </label>
          <label className="director-bible-label">
            Tên
            <input
              aria-label="Tên mục Film Bible"
              maxLength={120}
              value={draft.name ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            />
          </label>
          <label className="director-bible-label">
            Mô tả nhất quán
            <textarea
              rows={3}
              aria-label="Mô tả mục Film Bible"
              maxLength={1600}
              value={draft.description ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
            />
          </label>
          <label className="director-bible-label">
            Media ID tham chiếu (tùy chọn)
            <input
              aria-label="Media ID tham chiếu"
              maxLength={150}
              value={draft.referenceMediaId ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, referenceMediaId: e.target.value }))}
            />
          </label>

          {selectedRefPreview?.previewUrl && (
            <div className="director-bible-ref-preview">
              <img src={selectedRefPreview.previewUrl} alt={`Ảnh tham chiếu ${draft.name || entryId}`} />
              <span>{selectedRefPreview.label}</span>
            </div>
          )}

          {verifiedImages.length > 0 && (
            <div className="director-bible-ref-picker">
              <span className="director-bible-subhead">Chọn nhanh từ ảnh đã xác minh trong dự án:</span>
              <div className="director-bible-ref-grid">
                {verifiedImages.slice(0, 8).map((img) => {
                  const active = draft.referenceMediaId?.trim() === img.mediaId;
                  const imgLabel = previewByMediaId.get(img.mediaId)?.label || shortMediaId(img.mediaId);
                  return (
                    <button
                      key={img.mediaId}
                      type="button"
                      className={`director-bible-ref-thumb ${active ? 'is-active' : ''}`}
                      title={`Gán ảnh tham chiếu ${imgLabel}`}
                      aria-label={`Chọn ảnh tham chiếu ${imgLabel}`}
                      aria-pressed={active}
                      onClick={() => setDraft((d) => ({ ...d, referenceMediaId: active ? '' : img.mediaId }))}
                    >
                      {img.previewUrl ? (
                        <img src={img.previewUrl} alt="" />
                      ) : (
                        <ImageIcon size={14} aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {storyDnas.length > 0 && (
        <details className="director-story-dna-box">
          <summary>
            <Sparkles size={13} aria-hidden="true" /> Story DNA đã lưu ({storyDnas.length})
          </summary>
          <div className="director-story-dna-list">
            {storyDnas.slice(0, 5).map((dna) => (
              <article key={dna.id} className="director-story-dna-item">
                <strong>{dna.story.theme || dna.id}</strong>
                <span className="director-bible-meta">
                  {dna.story.genre} · {dna.structure.type} · {dna.structure.beats.length} nhịp
                </span>
                {dna.story.characters.length > 0 && (
                  <p className="director-story-dna-chars">
                    Nhân vật DNA: {dna.story.characters.map((c) => c.name).join(', ')}
                  </p>
                )}
              </article>
            ))}
          </div>
        </details>
      )}

      {message && (
        <div role="status" className="director-bible-status">
          {message}
        </div>
      )}
      <div className="director-bible-actions">
        <button type="button" onClick={reloadAll}>
          <RefreshCw size={12} aria-hidden="true" /> Tải lại
        </button>
        <button type="button" className="primary" onClick={save}>
          Lưu thay đổi
        </button>
      </div>
    </section>
  );
}
