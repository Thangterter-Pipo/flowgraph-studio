import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VideoNodeInspector } from '../../src/ui/studio/VideoNodeInspector';
import type { FlowNode } from '../../src/ui/studio/model';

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
});
