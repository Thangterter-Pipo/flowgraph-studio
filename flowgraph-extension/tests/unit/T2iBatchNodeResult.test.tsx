// @vitest-environment happy-dom
import React from 'react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
vi.mock('@xyflow/react', () => ({ Handle: () => null, Position: { Left: 'left', Right: 'right' }, useUpdateNodeInternals: () => () => {} }));
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import { node } from '../../src/ui/studio/model';
import { createRunReceipt } from '../../src/ui/studio/workflowRunMode';

afterEach(() => cleanup());

describe('T2I collection result presentation', () => {
  it('shows each saved batch image identity without pretending it is a single preview', () => {
    const n = node('batch', 't2i', 0, 0);
    n.data.status = 'success';
    n.data.config.batchCount = '2';
    n.data.result = undefined;
    n.data.runReceipt = createRunReceipt('signature', { images: [
      { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', projectId: 'p', previewUrl: 'https://signed.invalid/one' } },
      { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', projectId: 'p', previewUrl: 'https://signed.invalid/two' } },
    ] });
    render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    expect(screen.getByText(/2 ảnh/)).toBeInTheDocument();
    expect(screen.getByText(/aaaaaaaa/)).toBeInTheDocument();
    expect(screen.getByText(/bbbbbbbb/)).toBeInTheDocument();
    expect(screen.queryByText('Chưa có ảnh')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('signed.invalid');
  });

  it.each([
    { media: [{ mediaId: 'first', projectId: 'p' }] },
    { media: [{ mediaId: 'first', projectId: 'p' }, { mediaId: 'first', projectId: 'p' }] },
    { media: [{ mediaId: 'first', projectId: 'p' }, { mediaId: 'second', projectId: 'other' }] },
  ])('does not show a batch summary for incomplete or mismatched receipt $media', ({ media }) => {
    const n = node('bad-batch', 't2i', 0, 0);
    n.data.status = 'success';
    n.data.config.batchCount = '2';
    n.data.runReceipt = createRunReceipt('signature', { images: media.map((item) => ({
      type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: item.mediaId, projectId: item.projectId },
    })) });
    render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    expect(screen.queryByText(/2 ảnh/)).not.toBeInTheDocument();
  });
});
