import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, Trash2, Pencil, ShieldCheck } from 'lucide-react';
import { deleteCustomSkill, loadCustomSkills, MAX_CUSTOM_SKILL_CHARS, saveCustomSkill, toggleCustomSkill, type CustomSkill } from '../../agent/skills/CustomSkillStore';
import { skillRegistry, type SkillId } from '../../agent/skills/registry';

const CORE_SKILL_IDS = Object.keys(skillRegistry) as SkillId[];

export function AiSkillsPanel() {
  const [skills, setSkills] = useState<CustomSkill[]>(() => loadCustomSkills());
  const [editing, setEditing] = useState<{ id?: string; title: string; extendsId: string; triggersText: string; instruction: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setSkills(loadCustomSkills());
    window.addEventListener('flowgraph:custom-skills-updated', sync);
    return () => window.removeEventListener('flowgraph:custom-skills-updated', sync);
  }, []);

  const handleSave = () => {
    if (!editing) return;
    setError(null);
    try {
      saveCustomSkill({
        id: editing.id,
        title: editing.title,
        extends: editing.extendsId || undefined,
        triggers: editing.triggersText.split(',').map((t) => t.trim()).filter(Boolean),
        instruction: editing.instruction,
        source: 'user',
      });
      setSkills(loadCustomSkills());
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu kỹ năng.');
    }
  };

  return (
    <div className="ai-skills-panel" style={{ padding: '16px 20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={15} /> Kỹ năng tự học & tùy biến ({skills.length})</h3>
          <p style={{ margin: '4px 0 0', fontSize: 12, opacity: 0.72 }}>AI tự đúc kết hoặc bạn tự thêm vào namespace <code>custom:*</code>. Tự động kết hợp cùng 27 kỹ năng lõi, không ghi đè luật an toàn.</p>
        </div>
        <button type="button" className="fg-btn fg-btn-primary" onClick={() => { setError(null); setEditing({ title: '', extendsId: 'prompt-engineering', triggersText: '', instruction: '' }); }}>
          <Plus size={14} /> Thêm kỹ năng
        </button>
      </div>

      {editing && (
        <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--director-line, #334155)', background: 'rgba(15, 23, 42, 0.45)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 220px', gap: 10 }}>
            <input className="fg-input" placeholder="Tên kỹ năng (VD: Ánh sáng quay món ăn)" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            <select className="fg-input" aria-label="Kết hợp với kỹ năng lõi" value={editing.extendsId} onChange={(e) => setEditing({ ...editing, extendsId: e.target.value })}>
              <option value="">Độc lập (không gắn lõi)</option>
              {CORE_SKILL_IDS.map((id) => <option key={id} value={id}>Kết hợp: {id}</option>)}
            </select>
          </div>
          <input className="fg-input" placeholder="Từ khóa kích hoạt (cách nhau dấu phẩy, VD: nấu ăn, ẩm thực, món ăn)" value={editing.triggersText} onChange={(e) => setEditing({ ...editing, triggersText: e.target.value })} />
          <textarea className="fg-input" rows={3} maxLength={MAX_CUSTOM_SKILL_CHARS} placeholder="Hướng dẫn ngắn gọn cho AI (tối đa 500 ký tự, chỉ mô tả phong cách/kỹ thuật)..." value={editing.instruction} onChange={(e) => setEditing({ ...editing, instruction: e.target.value })} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, opacity: 0.7 }}>{editing.instruction.length}/{MAX_CUSTOM_SKILL_CHARS} ký tự{error ? ' · Lỗi: ' + error : ''}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="fg-btn" onClick={() => setEditing(null)}>Hủy</button>
              <button type="button" className="fg-btn fg-btn-primary" onClick={handleSave}>Lưu kỹ năng</button>
            </div>
          </div>
        </div>
      )}

      {skills.length === 0 ? (
        <div style={{ padding: 20, borderRadius: 12, border: '1px dashed var(--director-line, #334155)', textAlign: 'center', fontSize: 12.5, opacity: 0.75 }}>
          Chưa có kỹ năng tùy biến nào. Bạn có thể bấm <b>Thêm kỹ năng</b> hoặc yêu cầu AI Director ghi nhớ phong cách riêng để tái sử dụng.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 10 }}>
          {skills.map((s) => (
            <div key={s.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--director-line, #334155)', opacity: s.enabled ? 1 : 0.55, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 13 }}>{s.title}</strong>
                  <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>{s.source === 'ai' ? 'AI tự học' : 'Thủ công'}{s.extends ? ' · Kết hợp: ' + s.extends : ''}</div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="fg-btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setSkills(toggleCustomSkill(s.id, !s.enabled))}>{s.enabled ? 'Đang bật' : 'Đang tắt'}</button>
                  <button type="button" className="fg-icon-btn" title="Sửa" onClick={() => { setError(null); setEditing({ id: s.id, title: s.title, extendsId: s.extends || '', triggersText: s.triggers.join(', '), instruction: s.instruction }); }}><Pencil size={13} /></button>
                  <button type="button" className="fg-icon-btn" title="Xóa" onClick={() => setSkills(deleteCustomSkill(s.id))}><Trash2 size={13} /></button>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, opacity: 0.88 }}>{s.instruction}</p>
              {s.triggers.length > 0 && <div style={{ fontSize: 11, opacity: 0.65 }}>Từ khóa: {s.triggers.join(', ')}</div>}
            </div>
          ))}
        </div>
      )}

      <div style={{ paddingTop: 8, borderTop: '1px solid var(--director-line, #334155)' }}>
        <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, opacity: 0.85 }}><ShieldCheck size={14} /> 27 Kỹ năng lõi (Chỉ đọc — bất khả xâm phạm)</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {CORE_SKILL_IDS.map((id) => (
            <span key={id} style={{ fontSize: 11, padding: '3px 8px', borderRadius: 999, border: '1px solid var(--director-line, #334155)', opacity: 0.8 }}>{id}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
