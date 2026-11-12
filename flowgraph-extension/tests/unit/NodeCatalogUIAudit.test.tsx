import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NODE_PRESENTATION_SPECS } from '../../src/ui/studio/nodePresentationSpec';
import { node, paletteSpecForKind } from '../../src/ui/studio/model';
import { NodeInspector, inspectorFields } from '../../src/ui/studio/VideoNodeInspector';

const availableKinds = Object.keys(NODE_PRESENTATION_SPECS).filter(kind => paletteSpecForKind(kind));

describe('FlowGraph node catalog UI/UX contract', () => {
  it('covers every declared catalog node with a labeled zoom-independent inspector', () => {
    expect(availableKinds.length).toBeGreaterThanOrEqual(25);
    for (const kind of availableKinds) {
      const selected = node(`audit-${kind}`, kind, 0, 0);
      const html = renderToStaticMarkup(<NodeInspector node={selected} locked={false}
        onChange={() => {}} onClose={() => {}} />);
      expect(html, kind).toContain(`aria-label="Cấu hình node ${selected.data.title}"`);
      expect(html, kind).toContain('aria-label="Đóng bảng cấu hình node"');
      expect(html, kind).toContain('fg-node-inspector-fields');
      expect(html, kind).not.toContain('name="apiKey"');
      expect(html, kind).not.toContain('name="projectId"');
    }
  });

  it('shows human-readable Vietnamese runtime states instead of enum codes', () => {
    for (const [status, label] of [
      ['idle', 'Sẵn sàng'], ['queued', 'Đang chờ'], ['running', 'Đang chạy'],
      ['success', 'Hoàn thành'], ['failed', 'Thất bại'], ['skipped', 'Đã bỏ qua'],
    ] as const) {
      const source = node('status-audit', 't2v', 0, 0, { status });
      const html = renderToStaticMarkup(<NodeInspector node={source} locked={status === 'running'}
        onChange={() => {}} onClose={() => {}} />);
      expect(html).toContain(`Trạng thái: <strong>${label}</strong>`);
      expect(html).not.toContain(`Trạng thái: ${status}.`);
    }
  });

  it('does not render unlabeled editable inputs or buttons for any node kind', () => {
    for (const kind of availableKinds) {
      const html = renderToStaticMarkup(<NodeInspector node={node(kind, kind, 0, 0)} locked={false}
        onChange={() => {}} onClose={() => {}} />);
      const fields = inspectorFields(node(kind, kind, 0, 0));
      expect(new Set(fields.map(f => f.key)).size, kind).toBe(fields.length);
      expect(html.match(/<label /g)?.length ?? 0, kind).toBe(fields.length);
      expect(html.match(/<select /g)?.length ?? 0, kind).toBe(fields.filter(f => Boolean(f.choices)).length);
      expect(html.match(/<textarea /g)?.length ?? 0, kind).toBe(fields.filter(f => f.multiline).length);
    }
  });

  it('uses correct controls for different node categories', () => {
    expect(inspectorFields(node('1', 'prompt', 0, 0)).map(f => f.key)).toContain('prompt');
    expect(inspectorFields(node('2', 't2i', 0, 0)).map(f => f.key)).toEqual(['model', 'aspectRatio', 'batchCount']);
    expect(inspectorFields(node('3', 't2v', 0, 0)).map(f => f.key)).toEqual(['model', 'duration', 'resolution', 'aspectRatio']);
    expect(inspectorFields(node('4', 'storyboardSplit', 0, 0)).map(f => f.key)).toEqual(['gridFormat', 'cleanBorders']);
    expect(inspectorFields(node('5', 'sceneGroup', 0, 0)).map(f => f.key)).toEqual(['sceneName', 'description']);
    expect(inspectorFields(node('6', 'videoInput', 0, 0))).toEqual([]);
  });

  it('locks editable controls for every node type during workflow execution', () => {
    for (const kind of availableKinds) {
      const fields = inspectorFields(node(kind, kind, 0, 0));
      const html = renderToStaticMarkup(<NodeInspector node={node(kind, kind, 0, 0)} locked
        onChange={() => {}} onClose={() => {}} />);
      expect(html.match(/ disabled=""/g)?.length ?? 0, kind).toBe(fields.length);
      expect(html, kind).toContain('Cấu hình đang khóa');
    }
  });
});
