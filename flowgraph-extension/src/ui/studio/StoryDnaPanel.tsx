import React, { useEffect, useMemo, useState } from 'react';
import { Dna, Lock, Unlock, Sparkles, Trash2, CheckCircle2, Layers, Bot } from 'lucide-react';
import {
  STORY_DNA_COMPONENTS,
  deleteStoryDna,
  loadStoryDnas,
  updateStoryDnaConfig,
  type StoryComponentKey,
  type UniversalStoryDna,
} from '../../agent/story/UniversalStoryEngine';

function formatFieldPreview(dna: UniversalStoryDna, key: StoryComponentKey): string {
  const val = (dna.story as Record<string, unknown>)[key];
  if (val === undefined || val === null) return '—';
  if (typeof val === 'string') return val.trim() || '—';
  if (Array.isArray(val)) {
    if (val.length === 0) return '—';
    return val
      .map((item) => (typeof item === 'object' && item !== null && 'name' in item ? String((item as any).name) : String(item)))
      .join(', ');
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) return '—';
    return entries.map(([k, v]) => `${k}: ${String(v)}`).join(' · ');
  }
  return String(val);
}

interface StoryDnaPanelProps {
  onCloseModal?: () => void;
}

export function StoryDnaPanel({ onCloseModal }: StoryDnaPanelProps) {
  const [dnas, setDnas] = useState<UniversalStoryDna[]>(() => loadStoryDnas());
  const [selectedId, setSelectedId] = useState<string | null>(() => loadStoryDnas()[0]?.id ?? null);
  const [batchCount, setBatchCount] = useState<number>(3);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = loadStoryDnas();
      setDnas(next);
      setSelectedId((prev) => (prev && next.some((d) => d.id === prev) ? prev : next[0]?.id ?? null));
    };
    window.addEventListener('flowgraph:story-dna-updated', sync);
    return () => window.removeEventListener('flowgraph:story-dna-updated', sync);
  }, []);

  const selected = useMemo(() => dnas.find((d) => d.id === selectedId) ?? dnas[0] ?? null, [dnas, selectedId]);

  const dispatchToAiDirector = (prompt: string, autoSend = true) => {
    window.dispatchEvent(new CustomEvent('flowgraph:director-prompt', { detail: { prompt, autoSend } }));
    onCloseModal?.();
  };

  const handleToggleEnabled = (key: StoryComponentKey) => {
    if (!selected) return;
    const set = new Set<StoryComponentKey>(selected.enabled_components);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    const updated = updateStoryDnaConfig(selected.id, { enabled_components: Array.from(set) });
    setDnas(loadStoryDnas());
    setStatusMsg(`${set.has(key) ? 'Đã bật' : 'Đã tắt'} thành phần “${key}” cho ${updated.id} (AI sẽ tự tuân theo).`);
  };

  const handleToggleLock = (key: StoryComponentKey) => {
    if (!selected) return;
    const locked = new Set<string>(selected.variation.locked_fields);
    const variable = new Set<string>(selected.variation.variable_fields);
    if (locked.has(key)) {
      locked.delete(key);
      variable.add(key);
    } else {
      locked.add(key);
      variable.delete(key);
    }
    const updated = updateStoryDnaConfig(selected.id, {
      locked_fields: Array.from(locked),
      variable_fields: Array.from(variable),
    });
    setDnas(loadStoryDnas());
    setStatusMsg(`${locked.has(key) ? 'Đã khóa bất biến' : 'Đã mở biến thiên'} trường “${key}” trên ${updated.id}.`);
  };

  return (
    <div className="story-dna-panel" style={{ padding: '14px 18px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Dna size={15} /> Universal Story DNA — AI Tự Động ({dnas.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, opacity: 0.72 }}>
            AI Director tự động trích xuất 20 thành phần, bật/tắt theo thể loại, kiểm tra nhân quả và sinh tập biến thể chống trùng lặp. Bạn chỉ cần xem hoặc bấm nút để AI tự chạy.
          </p>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            borderRadius: 10,
            fontSize: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            border: '1px solid #22c55e',
            background: 'rgba(34,197,94,0.12)',
          }}
        >
          <CheckCircle2 size={14} />
          <span>{statusMsg}</span>
        </div>
      )}

      {dnas.length === 0 ? (
        <div style={{ padding: 28, borderRadius: 12, border: '1px dashed var(--director-line, #334155)', textAlign: 'center', fontSize: 12.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <Bot size={28} style={{ opacity: 0.75 }} />
          <div style={{ opacity: 0.85, maxWidth: 460 }}>
            Chưa có Story DNA nào. Khi bạn trò chuyện với <b>AI Director</b> để tạo phim hoặc series, AI sẽ tự động phân tích 20 thành phần Story DNA, thiết lập khóa bất biến và lưu vào đây.
          </div>
          <button
            type="button"
            className="fg-btn fg-btn-primary"
            onClick={() => dispatchToAiDirector('Hãy đề xuất ý tưởng một series video ngắn, tự động lưu Universal Story DNA 20 thành phần phù hợp thể loại rồi dựng workflow tập 1 cho tôi.', false)}
          >
            <Sparkles size={14} /> Mở AI Director để tạo tự động
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 14, minHeight: 380, flex: 1 }}>
          {/* Left: Story DNA list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', paddingRight: 4 }}>
            {dnas.map((dna) => {
              const isSelected = selected?.id === dna.id;
              return (
                <div
                  key={dna.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(dna.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(dna.id); } }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    cursor: 'pointer',
                    border: `1px solid ${isSelected ? 'var(--accent, #38bdf8)' : 'var(--director-line, #334155)'}`,
                    background: isSelected ? 'rgba(56, 189, 248, 0.1)' : 'rgba(15, 23, 42, 0.35)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                    <strong style={{ fontSize: 12.5, lineHeight: 1.3 }}>{dna.story.theme}</strong>
                    <button
                      type="button"
                      className="fg-icon-btn"
                      title="Xóa Story DNA"
                      aria-label={`Xóa ${dna.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rest = deleteStoryDna(dna.id);
                        setDnas(rest);
                        if (selectedId === dna.id) setSelectedId(rest[0]?.id ?? null);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.72 }}>
                    {dna.structure.type} · {dna.structure.beats.length} beats · {dna.enabled_components.length}/20 bật
                  </div>
                  <div style={{ fontSize: 10.5, opacity: 0.6, wordBreak: 'break-all' }}>
                    {dna.parentId ? `Biến thể từ ${dna.parentId}` : dna.id}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Selected DNA 1-click AI automation bar + 20-component overview */}
          {selected && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', paddingRight: 4 }}>
              <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--director-line, #334155)', background: 'rgba(15, 23, 42, 0.45)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Bot size={14} /> Giao cho AI Director xử lý tự động
                  </strong>
                  <div style={{ fontSize: 11, opacity: 0.72, marginTop: 2 }}>
                    Khóa: {selected.variation.locked_fields.join(', ') || 'chưa khóa'} · Phụ thuộc: {selected.variation.dependent_fields.join(', ') || 'AI tự suy luận'}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={() =>
                      dispatchToAiDirector(
                        `Dùng Story DNA "${selected.id}" ("${selected.story.theme}"), tự động sáng tạo 1 tập biến thể mới giữ nguyên các trường đã khóa, tự đồng bộ toàn bộ trường nhân quả và kiểm tra chống trùng lặp, rồi dựng workflow lên canvas.`,
                        true,
                      )
                    }
                  >
                    <Sparkles size={13} /> AI tự tạo 1 tập & dựng workflow
                  </button>
                  <select
                    className="fg-input"
                    aria-label="Số tập biến thể AI tự sinh"
                    style={{ width: 62, padding: '4px 6px', fontSize: 12 }}
                    value={batchCount}
                    onChange={(e) => setBatchCount(Number(e.target.value))}
                  >
                    {[3, 4, 5, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>{n} tập</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="fg-btn"
                    onClick={() =>
                      dispatchToAiDirector(
                        `Dùng Story DNA "${selected.id}" ("${selected.story.theme}"), tự động thiết kế các trục biến thiên và gọi clone_story_variation chế độ batch để sinh ${batchCount} tập biến thể khác nhau, tự kiểm tra logic nhân quả và chống trùng lặp chéo, sau đó tóm tắt danh sách ${batchCount} tập để tôi chọn tập dựng workflow.`,
                        true,
                      )
                    }
                  >
                    <Layers size={13} /> AI tự sinh {batchCount} tập
                  </button>
                </div>
              </div>

              {/* 20 Components Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
                {STORY_DNA_COMPONENTS.map((comp) => {
                  const isEnabled = selected.enabled_components.includes(comp.key);
                  const isLocked = selected.variation.locked_fields.includes(comp.key);
                  const isDependent = selected.variation.dependent_fields.includes(comp.key);
                  const preview = formatFieldPreview(selected, comp.key);

                  return (
                    <div
                      key={comp.key}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: `1px solid ${isLocked ? 'rgba(245,158,11,0.55)' : 'var(--director-line, #334155)'}`,
                        opacity: isEnabled ? 1 : 0.48,
                        background: 'rgba(15, 23, 42, 0.3)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                          {comp.index}. {comp.label} <code style={{ fontSize: 10, opacity: 0.65 }}>{comp.key}</code>
                        </span>
                        {isDependent && (
                          <span style={{ fontSize: 9.5, padding: '1px 5px', borderRadius: 999, background: 'rgba(56,189,248,0.18)', color: '#38bdf8' }}>
                            Phụ thuộc
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, opacity: 0.78, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={preview}>
                        {preview}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        <label style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={() => handleToggleEnabled(comp.key)}
                          />
                          {isEnabled ? 'Bật' : 'Tắt'}
                        </label>
                        <button
                          type="button"
                          className="fg-btn"
                          style={{ padding: '2px 7px', fontSize: 10.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          disabled={!isEnabled}
                          onClick={() => handleToggleLock(comp.key)}
                          title={isLocked ? 'Bấm để mở khóa cho AI biến thiên' : 'Bấm để khóa bất biến'}
                        >
                          {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
                          {isLocked ? 'Đã khóa' : 'AI biến thiên'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
