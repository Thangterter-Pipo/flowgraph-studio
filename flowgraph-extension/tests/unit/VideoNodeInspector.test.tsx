import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VideoNodeInspector, inspectorFields } from '../../src/ui/studio/VideoNodeInspector';
import { capabilityFor } from '../../src/ui/studio/capabilities';
import { friendlyError } from '../../src/ui/studio/errorCopy';
import { node as createFlowNode, type FlowNode } from '../../src/ui/studio/model';

const node = {
  id: 'node-t2v-test',
  type: 'flowNode',
  position: { x: 0, y: 0 },
  data: {
    kind: 't2v',
    title: 'Direct T2V',
    subtitle: '',
    tone: 'green',
    status: 'idle',
    maturity: 'supported',
    capabilityLabel: '',
    capabilitySummary: '',
    config: {
      model: 'Omni 1.2 Flash',
      duration: '3 seconds',
      resolution: '720p',
      aspectRatio: '16:9',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
    },
  },
} as unknown as FlowNode;

describe('VideoNodeInspector readable zoom-independent controls', () => {
  it('exposes four labeled selects and valid current values outside React Flow', () => {
    const html = renderToStaticMarkup(<VideoNodeInspector node={node} locked={false}
      onChange={() => {}} onClose={() => {}} />);
    expect(html).toContain('class="fg-node-inspector"');
    expect(html).toContain('Cấu hình node Direct T2V');
    expect(html.match(/<select /g)).toHaveLength(4);
    for (const label of ['Mô hình AI', 'Thời lượng', 'Độ phân giải', 'Tỷ lệ khung hình']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('value="Omni 1.2 Flash"');
    expect(html).toContain('value="720p"');
    expect(html).toContain('Đóng bảng cấu hình node');
  });

  it('locks all input controls while the workflow runs', () => {
    const html = renderToStaticMarkup(<VideoNodeInspector node={node} locked
      onChange={() => {}} onClose={() => {}} />);
    expect(html.match(/<select[^>]+disabled/g)).toHaveLength(4);
    expect(html).toContain('Cấu hình đang khóa');
  });

  it('excludes rejected 270p option from videoUpscale inspector and communicates blocked T2I batch/imageUpscale honestly', () => {
    const vidUp = createFlowNode('up-v', 'videoUpscale', 0, 0);
    const vidFields = inspectorFields(vidUp);
    const resField = vidFields.find((f) => f.key === 'targetResolution');
    expect(resField?.choices).toEqual(['720p', '1080p', '4K']);

    const t2iBatch = createFlowNode('t2i-b', 't2i', 0, 0, { config: { batchCount: '2' } });
    const t2iHtml = renderToStaticMarkup(<VideoNodeInspector node={t2iBatch} locked={false} onChange={() => {}} onClose={() => {}} />);
    expect(t2iHtml).toContain('T2I hàng loạt (x2–x4) hiện tạm khóa');

    const imgUp = createFlowNode('up-i', 'imageUpscale', 0, 0);
    const imgUpHtml = renderToStaticMarkup(<VideoNodeInspector node={imgUp} locked={false} onChange={() => {}} onClose={() => {}} />);
    expect(imgUpHtml).toContain('Image Upscale hiện tạm khóa');
    expect(capabilityFor('imageUpscale').experimental).toBe(true);
    expect(capabilityFor('imageUpscale').maturity).toBe('RUNTIME_PARTIAL');

    const batchErr = friendlyError('BATCH_OUTPUT_NOT_SUPPORTED: Text-to-Image x2–x4 is blocked', 'INVALID_INPUT');
    expect(batchErr.message).toContain('x1');
    expect(batchErr.action).toBeUndefined();

    const upscaleErr = friendlyError('Image upscale is blocked: exact action/download correlation is unavailable.', 'PROVIDER_ERROR');
    expect(upscaleErr.message).toContain('Image Upscale');
    expect(upscaleErr.action).toBeUndefined();
  });
});
