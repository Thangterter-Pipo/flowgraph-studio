// @vitest-environment happy-dom
import React from 'react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
vi.mock('@xyflow/react', () => ({ Handle: () => null, Position: { Left: 'left', Right: 'right' }, useUpdateNodeInternals: () => () => {} }));
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import { node } from '../../src/ui/studio/model';

afterEach(() => cleanup());

describe('image collection selector UI', () => {
  it('exposes zero-based index as a user-selectable image number', () => {
    const n = node('pick-image', 'imageSelect', 0, 0);
    const updates: Array<{ nodeId: string; key: string; value: string }> = [];
    const listener = (event: Event) => updates.push((event as CustomEvent).detail);
    window.addEventListener('flowgraph:update-config', listener);
    try {
      render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
      fireEvent.click(screen.getByRole('combobox', { name: /thứ tự ảnh|image index/i }));
      fireEvent.click(screen.getByRole('option', { name: /ảnh 2|image 2/i }));
      expect(updates).toContainEqual({ nodeId: n.id, key: 'index', value: '1' });
    } finally {
      window.removeEventListener('flowgraph:update-config', listener);
    }
  });
});
