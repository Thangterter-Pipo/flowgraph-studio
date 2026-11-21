import React, { useEffect, useMemo, useState } from 'react';
import { Dna, Lock, Unlock, Plus, Sparkles, Trash2, AlertTriangle, CheckCircle2, Layers } from 'lucide-react';
import {
  STORY_DNA_COMPONENTS,
  createStoryVariation,
  createStoryVariationBatch,
  deleteStoryDna,
  loadStoryDnas,
  saveStoryDna,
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

export function StoryDnaPanel() {
  const [dnas, setDnas] = useState<UniversalStoryDna[]>(() => loadStoryDnas());
  const [selectedId, setSelectedId] = useState<string | null>(() => loadStoryDnas()[0]?.id ?? null);
  const [settingInput, setSettingInput] = useState('');
  const [objectsInput, setObjectsInput] = useState('');
  const [outcomeInput, setOutcomeInput] = useState('');
  const [batchCount, setBatchCount] = useState<number>(3);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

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

  const handleCreateStarterDna = () => {
    const starter = saveStoryDna({
      id: 'dna:meo-dau-bep-series',
      story: {
        theme: 'Mèo đầu bếp khám phá ẩm thực',
        genre: 'slice_of_life',
        characters: [{ id: 'cat', name: 'Mèo Cam', role: 'protagonist', traits: 'Mèo cam mập mặc tạp dề trắng, tỉ mỉ' }],
        world: 'Thế giới ẩm thực thu nhỏ ấm áp',
        setting: 'Căn bếp gỗ bên cửa sổ',
        time: 'Buổi sáng nắng nhẹ',
        initial_state: 'Mèo Cam bày nguyên liệu tươi lên bàn gỗ',
        actions: ['Sơ chế nguyên liệu', 'Nấu chậm trên bếp nhỏ', 'Trang trí món ăn'],
        objects: ['chảo gang', 'cá hồi tươi', 'thảo mộc'],
        interactions: ['Mèo ngửi mùi thơm từ chảo nóng'],
        outcome: 'Món ăn nóng hổi bốc khói hoàn tất',
        final_state: 'Mèo Cam mỉm cười thưởng thức món ăn',
      },
      disabled_components: ['obstacles', 'turning_points', 'climax'],
      structure: {
        type: 'slice_of_life',
        beats: [
          { id: 'b1', phase: 'initial', summary: 'Mèo Cam chuẩn bị nguyên liệu trong căn bếp gỗ' },
          { id: 'b2', phase: 'progression', summary: 'Mèo tỉ mỉ nấu món ăn trên chảo gang' },
          { id: 'b3', phase: 'outcome', summary: 'Món ăn hoàn thành bốc khói thơm lừng' },
        ],
      },
      variation: {
        locked_fields: ['characters', 'roles', 'traits'],
        variable_fields: ['setting', 'time', 'objects', 'outcome'],
        dependent_fields: ['actions', 'interactions'],
        consistency_rules: ['Giữ nguyên ngoại hình Mèo Cam mặc tạp dề trắng'],
      },
    });
    const next = loadStoryDnas();
    setDnas(next);
    setSelectedId(starter.id);
    setStatusMsg({ tone: 'ok', text: `Đã tạo Story DNA mẫu “${starter.story.theme}”.` });
  };

  const handleToggleEnabled = (key: StoryComponentKey) => {
    if (!selected) return;
    const set = new Set<StoryComponentKey>(selected.enabled_components);
    if (set.has(key)) set.delete(key);
    else set.add(key);
    const updated = updateStoryDnaConfig(selected.id, { enabled_components: Array.from(set) });
    setDnas(loadStoryDnas());
    setStatusMsg({
      tone: 'ok',
      text: `${set.has(key) ? 'Đã bật' : 'Đã tắt'} thành phần “${key}” cho ${updated.id}.`,
    });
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
    setStatusMsg({
      tone: 'ok',
      text: `${locked.has(key) ? 'Đã khóa bất biến' : 'Đã mở biến thiên'} trường “${key}” trên ${updated.id}.`,
    });
  };

  const handleQuickGenerate = (mode: 'single' | 'batch') => {
    if (!selected) return;
    setStatusMsg(null);
    const settings = settingInput.split('|').map((s) => s.trim()).filter(Boolean);
    const objects = objectsInput.split('|').map((s) => s.trim()).filter(Boolean);
    const outcomes = outcomeInput.split('|').map((s) => s.trim()).filter(Boolean);

    try {
      if (mode === 'batch') {
        const axes: Partial<Record<StoryComponentKey, any[]>> = {};
        if (settings.length > 0) axes.setting = settings;
        if (objects.length > 0) axes.objects = objects.map((o) => o.split(',').map((x) => x.trim()).filter(Boolean));
        if (outcomes.length > 0) axes.outcome = outcomes;

        if (Object.keys(axes).length === 0) {
          axes.setting = ['Chợ đêm ven biển', 'Rừng thông sương sớm', 'Tàu hỏa xuyên đêm', 'Góc phố mưa thu'];
          axes.outcome = ['Nồi lẩu hải sản bốc khói', 'Bánh mì bơ tỏi nướng giòn', 'Tô mì ramen nóng hổi', 'Trà gừng mật ong ấm áp'];
        }

        const res = createStoryVariationBatch(selected.id, { axes, count: batchCount }, selected.projectId);
        const next = loadStoryDnas();
        setDnas(next);
        if (res.created[0]) setSelectedId(res.created[0].dna.id);
        const warnCount = res.created.reduce((acc, item) => acc + item.causalWarnings.length, 0);
        setStatusMsg({
          tone: warnCount > 0 ? 'warn' : 'ok',
          text: `Đã sinh ${res.created.length} tập biến thể (không gian tổ hợp ${res.theoreticalCombinations}, bỏ qua ${res.skippedDuplicates} trùng lặp${warnCount > 0 ? `, ${warnCount} cảnh báo nhân quả cần rà soát` : ''}).`,
        });
      } else {
        const storyPatch: Record<string, any> = {};
        if (settings[0]) storyPatch.setting = settings[0];
        if (objects[0]) storyPatch.objects = objects[0].split(',').map((x) => x.trim()).filter(Boolean);
        if (outcomes[0]) storyPatch.outcome = outcomes[0];
        if (Object.keys(storyPatch).length === 0) {
          storyPatch.setting = `${selected.story.setting} — phiên bản mới ${new Date().toLocaleTimeString('vi-VN')}`;
          storyPatch.outcome = `${selected.story.outcome} (biến thể mới)`;
        }
        const res = createStoryVariation(selected.id, { story: storyPatch }, selected.projectId);
        const next = loadStoryDnas();
        setDnas(next);
        setSelectedId(res.dna.id);
        setStatusMsg({
          tone: res.causalWarnings.length > 0 ? 'warn' : 'ok',
          text: `Đã tạo tập mới ${res.dna.id} (độ tương đồng Jaccard: ${res.similarity}${res.causalWarnings.length > 0 ? ` · Cần rà soát: ${res.requiredUpdates.join(', ')}` : ''}).`,
        });
      }
    } catch (e) {
      setStatusMsg({ tone: 'err', text: e instanceof Error ? e.message : 'Không thể sinh biến thể.' });
    }
  };

  return (
    <div className="story-dna-panel" style={{ padding: '14px 18px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Dna size={15} /> Universal Story DNA ({dnas.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, opacity: 0.72 }}>
            20 thành phần co giãn · Tích khóa/mở trường bất biến, bật/tắt thành phần và sinh nhanh 1 hoặc hàng loạt tập biến thể chống trùng lặp.
          </p>
        </div>
        <button type="button" className="fg-btn fg-btn-primary" onClick={handleCreateStarterDna}>
          <Plus size={14} /> Tạo DNA mẫu nhanh
        </button>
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
            border: `1px solid ${statusMsg.tone === 'err' ? '#ef4444' : statusMsg.tone === 'warn' ? '#f59e0b' : '#22c55e'}`,
            background: statusMsg.tone === 'err' ? 'rgba(239,68,68,0.12)' : statusMsg.tone === 'warn' ? 'rgba(245,158,11,0.12)' : 'rgba(34,197,94,0.12)',
          }}
        >
          {statusMsg.tone === 'ok' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {dnas.length === 0 ? (
        <div style={{ padding: 24, borderRadius: 12, border: '1px dashed var(--director-line, #334155)', textAlign: 'center', fontSize: 12.5, opacity: 0.78 }}>
          Chưa có Story DNA nào được lưu. Bạn có thể bấm <b>Tạo DNA mẫu nhanh</b> ở trên hoặc yêu cầu AI Director lưu Story DNA cho series của bạn.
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

          {/* Right: Selected DNA 20-component editor + quick variation generator */}
          {selected && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', paddingRight: 4 }}>
              {/* Quick Variation Generator */}
              <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--director-line, #334155)', background: 'rgba(15, 23, 42, 0.45)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={14} /> Tạo nhanh tập biến thể từ “{selected.story.theme}”
                  </strong>
                  <span style={{ fontSize: 11, opacity: 0.7 }}>
                    Khóa: {selected.variation.locked_fields.length} · Phụ thuộc: {selected.variation.dependent_fields.join(', ') || 'không'}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  <input
                    className="fg-input"
                    placeholder="Bối cảnh mới (dùng | cho batch)"
                    value={settingInput}
                    onChange={(e) => setSettingInput(e.target.value)}
                  />
                  <input
                    className="fg-input"
                    placeholder="Đối tượng mới (dùng | cho batch)"
                    value={objectsInput}
                    onChange={(e) => setObjectsInput(e.target.value)}
                  />
                  <input
                    className="fg-input"
                    placeholder="Kết quả mới (dùng | cho batch)"
                    value={outcomeInput}
                    onChange={(e) => setOutcomeInput(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: 0.85 }}>
                    Số tập batch:
                    <select
                      className="fg-input"
                      style={{ width: 64, padding: '2px 6px' }}
                      value={batchCount}
                      onChange={(e) => setBatchCount(Number(e.target.value))}
                    >
                      {[3, 4, 5, 6, 8, 10].map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="fg-btn" onClick={() => handleQuickGenerate('single')}>
                      <Sparkles size={13} /> Tạo 1 tập mới
                    </button>
                    <button type="button" className="fg-btn fg-btn-primary" onClick={() => handleQuickGenerate('batch')}>
                      <Layers size={13} /> Tạo nhanh {batchCount} tập (Batch)
                    </button>
                  </div>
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
                          title={isLocked ? 'Bấm để mở khóa biến thiên' : 'Bấm để khóa bất biến'}
                        >
                          {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
                          {isLocked ? 'Đã khóa' : 'Biến thiên'}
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
