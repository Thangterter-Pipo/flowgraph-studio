import React from 'react';
import { Settings2, X } from 'lucide-react';
import type { FlowNode } from './model';
import { getPresentationSpec } from './nodePresentationSpec';
import {
  modelFamilyOptions,
  durationOptions,
  videoResolutionOptions,
  aspectRatioOptions,
} from './flowModelRegistry';
import { VIDEO_UPSCALE_RESOLUTIONS } from './nodeUiContracts';
import { isImeComposing } from './canvasKeyboard';

export interface NodeInspectorProps {
  node: FlowNode;
  locked: boolean;
  onChange: (key: string, value: string, id: string) => void;
  onClose: () => void;
}

type Field = { key: string; label: string; choices?: string[]; multiline?: boolean; numeric?: boolean };
const labels: Record<string, string> = {
  model: 'Mô hình AI', duration: 'Thời lượng', resolution: 'Độ phân giải',
  aspectRatio: 'Tỷ lệ khung hình', batchCount: 'Số lượng ảnh',
  targetResolution: 'Độ phân giải mục tiêu', transition: 'Chuyển cảnh',
  transitionDuration: 'Độ dài chuyển cảnh', fps: 'Khung hình/giây',
  gridFormat: 'Bố cục lưới', cleanBorders: 'Khử viền',
  prompt: 'Nội dung Prompt', note: 'Nội dung ghi chú',
  sceneName: 'Tên phân cảnh', description: 'Mô tả phân cảnh',
  conditionExpression: 'Điều kiện', delaySeconds: 'Thời gian chờ (giây)',
  displayName: 'Tên nhân vật', fileName: 'Tên file xuất',
  style: 'Phong cách AI', index: 'Chọn ảnh trong batch',
};
const textual: Record<string, string[]> = {
  prompt: ['prompt'], note: ['note'], sceneGroup: ['sceneName', 'description'],
  condition: ['conditionExpression'], delay: ['delaySeconds'],
  download: ['fileName'],
};
const editableExtras: Record<string, string[]> = {
  storyboardSplit: ['gridFormat', 'cleanBorders'],
  videoConcat: ['transition', 'transitionDuration', 'fps'],
  imageSelect: ['index'],
};
const fixedChoices: Record<string, string[]> = {
  batchCount: ['1', '2', '3', '4'],
  gridFormat: ['3x3', '2x2'],
  cleanBorders: ['true', 'false'],
  index: ['0', '1', '2', '3'],
  transition: ['crossfade', 'crossfade_1s', 'cut'],
  targetResolution: ['1K', '2K', '4K'],
  style: ['AUTO', 'CINEMATIC', 'ANIME', 'PHOTOREALISTIC'],
};

export function inspectorFields(node: FlowNode): Field[] {
  const kind = node.data.kind;
  const config = node.data.config;
  const spec = getPresentationSpec(kind);
  const keys = new Set<string>([
    ...spec.controls.filter(key => key !== 'delay').map(key => key === 'batch' ? 'batchCount' : key),
    ...(textual[kind] || []), ...(editableExtras[kind] || []),
  ]);
  if (kind === 'delay') keys.add('delaySeconds');
  if (kind === 'videoUpscale') keys.add('targetResolution');
  return [...keys].map(key => {
    let choices = fixedChoices[key];
    if (key === 'targetResolution' && kind === 'videoUpscale') choices = [...VIDEO_UPSCALE_RESOLUTIONS];
    if (key === 'model') choices = kind === 'gemini' ? [] : modelFamilyOptions(kind, config);
    if (key === 'duration') choices = durationOptions(kind, config);
    if (key === 'resolution') choices = videoResolutionOptions(kind, config);
    if (key === 'aspectRatio') choices = aspectRatioOptions(kind, config);
    // A single current value is not a verified list of options.
    if (key === 'model' && (!choices || choices.length === 0)) {
      return { key, label: labels[key], choices: [config.model || '—'] };
    }
    const field: Field = { key, label: labels[key] ?? key, choices };
    if (['prompt', 'note', 'description', 'conditionExpression'].includes(key)) field.multiline = true;
    if (['delaySeconds', 'fps'].includes(key)) field.numeric = true; // transitionDuration stores a unit suffix such as '0.5s'.
    return field;
  });
}

function InspectorTextField({ field, node, locked, onChange }: {
  field: Field; node: FlowNode; locked: boolean; onChange: NodeInspectorProps['onChange'];
}) {
  const value = node.data.config[field.key] || '';
  const [draft, setDraft] = React.useState(value);
  const commit = () => { if (!locked && draft !== value) onChange(field.key, draft, node.id); };
  return <label className={`fg-node-inspector-field ${field.multiline ? 'fg-node-inspector-field-wide' : ''}`}>
    <span>{field.label}</span>
    {field.multiline
      ? <textarea rows={field.key === 'prompt' ? 5 : 3} value={draft} disabled={locked}
        onChange={e => setDraft(e.target.value)} onBlur={commit} />
      : <input type={field.numeric ? 'number' : 'text'}
        min={field.numeric ? 0 : undefined} step={field.numeric ? 'any' : undefined}
        value={draft} disabled={locked} onChange={e => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (isImeComposing(e)) return; if (e.key === 'Enter') e.currentTarget.blur(); }} />}
  </label>;
}

export function NodeInspector({ node, locked, onChange, onClose }: NodeInspectorProps) {
  const fields = inspectorFields(node);
  const SpecIcon = getPresentationSpec(node.data.kind).icon;
  const statusLabels: Record<string, string> = {
    idle: 'Sẵn sàng', queued: 'Đang chờ', running: 'Đang chạy',
    success: 'Hoàn thành', failed: 'Thất bại', skipped: 'Đã bỏ qua',
  };
  const statusText = statusLabels[node.data.status] || 'Chưa xác định';
  return <section className="fg-node-inspector" aria-label={`Cấu hình node ${node.data.title}`}>
    <header className="fg-node-inspector-header">
      <span className="fg-node-inspector-heading">
        <SpecIcon size={17} aria-hidden="true" />
        <strong>{node.data.title || node.data.kind}</strong>
      </span>
      <button type="button" className="fg-node-inspector-close" onClick={onClose}
        aria-label="Đóng bảng cấu hình node" title="Đóng bảng cấu hình"><X size={17} aria-hidden="true" /></button>
    </header>
    <p className="fg-node-inspector-hint">
      <Settings2 size={12} aria-hidden="true" /> Cấu hình dễ đọc ở mọi mức zoom. Trạng thái: <strong>{statusText}</strong>.
    </p>
    <div className="fg-node-inspector-fields">
      {fields.map(field => {
        const current = node.data.config[field.key] || '';
        if (!field.choices) {
          return (
            <InspectorTextField
              key={`${node.id}:${field.key}:${current}`}
              field={field}
              node={node}
              locked={locked}
              onChange={onChange}
            />
          );
        }
        const selected = field.choices.find(v => v === current)
          ?? (field.key === 'aspectRatio'
            ? field.choices.find(v => v.match(/\d+:\d+/)?.[0] === current.match(/\d+:\d+/)?.[0])
            : undefined);
        const choices = selected || !current ? field.choices : [current, ...field.choices];
        const noVerifiedChoices = field.choices.length === 0 || (field.key === 'model' && node.data.kind === 'gemini');
        return <label key={field.key} className="fg-node-inspector-field">
          <span>{field.label}</span>
          <select aria-label={field.label} disabled={locked || noVerifiedChoices}
            value={selected ?? current}
            onChange={event => onChange(field.key, event.currentTarget.value, node.id)}>
            {choices.map(v => <option key={v} value={v}>{v.replace(/ seconds$/i, 's')}</option>)}
          </select>
        </label>;
      })}
      {fields.length === 0 && <p className="fg-node-inspector-hint fg-node-inspector-field-wide">
        Node này không có tham số chỉnh sửa an toàn trong Inspector. Hãy dùng thao tác trực tiếp trên node để chọn media, xem kết quả hoặc nối dây.
      </p>}
    </div>
    {node.data.kind === 't2i' && Number(node.data.config.batchCount ?? '1') > 1 && (
      <p className="fg-node-inspector-hint" role="status">
        Lưu ý: thực thi T2I hàng loạt (x2–x4) hiện tạm khóa ở runtime cho đến khi hợp đồng nhiều đầu ra được xác minh; hãy đặt về x1 để chạy ổn định.
      </p>
    )}
    {node.data.kind === 'imageUpscale' && (
      <p className="fg-node-inspector-hint" role="status">
        Lưu ý: Image Upscale hiện tạm khóa ở runtime cho đến khi xác minh được đối chiếu chính xác tệp tải về.
      </p>
    )}
    {locked && <p className="fg-node-inspector-hint" role="status">
      Cấu hình đang khóa khi dự án chưa sẵn sàng hoặc workflow đang chạy.
    </p>}
  </section>;
}

export const VideoNodeInspector = NodeInspector;
