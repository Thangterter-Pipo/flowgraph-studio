// @vitest-environment happy-dom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { normalizeDirectorOutput, parseDirectorText } from '../../src/ui/studio/directorOutput';
import { DirectorChatContent } from '../../src/ui/studio/DirectorChatContent';

describe('AI Director output normalization', () => {
  it('maps the old validate_graph failure to a readable explanation', () => {
    const raw='Agent chưa xác minh đồ thị bằng validate_graph.';
    expect(normalizeDirectorOutput(raw,true)).toContain('workflow chưa được xác minh');
    expect(normalizeDirectorOutput('Lỗi: fg-invalid-input-ab123 Không có cổng phù hợp',true))
      .toBe('Không có cổng phù hợp');
  });
  it('unwraps only minimal response envelopes and retains meaningful JSON', () => {
    expect(normalizeDirectorOutput('{"answer":"Chào bạn","success":true}')).toBe('Chào bạn');
    expect(normalizeDirectorOutput('{"node":"t2i","config":{"ratio":"16:9"}}')).toContain('"node"');
  });
  it('parses paragraphs, headings, lists and fenced code without losing content', () => {
    const source='# Kết quả\n\nĐã tạo workflow.\n\n- Node ảnh\n- Node video\n\n'+String.fromCharCode(96).repeat(3)+'ts\nconst x = 1;\n'+String.fromCharCode(96).repeat(3);
    const types=parseDirectorText(source).map(b=>b.kind);
    expect(types).toEqual(['heading','paragraph','list','code']);
    const view=render(React.createElement(DirectorChatContent,{text:source}));
    expect(view.container.querySelectorAll('li')).toHaveLength(2);
    expect(view.container.querySelector('pre')?.textContent).toContain('const x = 1;');
    cleanup();
  });
  it('renders markup as text, never as active HTML', () => {
    const view=render(React.createElement(DirectorChatContent,{text:'<script>window.hacked=true</script>'}));
    expect(screen.getByText('<script>window.hacked=true</script>')).toBeTruthy();
    expect(view.container.querySelector('script')).toBeNull();
    cleanup();
  });
});