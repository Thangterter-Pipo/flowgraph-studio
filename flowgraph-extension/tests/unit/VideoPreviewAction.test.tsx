// @vitest-environment happy-dom
import React from 'react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('@xyflow/react', () => ({ Handle: () => null, Position: { Left: 'left', Right: 'right' }, useUpdateNodeInternals: () => () => {} }));
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import { node } from '../../src/ui/studio/model';
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('completed video with a deferred preview', () => {
  it('offers an explicit exact-video refresh instead of saying connect a branch', async () => {
    vi.stubGlobal('IntersectionObserver', class {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) { this.cb = cb; }
      observe() { this.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver); }
      disconnect() {}
      unobserve() {}
    });
    const wait = vi.spyOn(RealGoogleFlowAdapter.prototype, 'waitForMedia')
      .mockResolvedValueOnce({ status: 'FAILED' })
      .mockResolvedValue({ status: 'SUCCESSFUL', media: { mediaId: 'clip', projectId: 'project', type: 'VIDEO', previewUrl: 'https://flow-content.google/video/clip?test=1' } });
    const n = node('video-preview', 'preview', 0, 0);
    n.data.status = 'success';
    n.data.result = { type: 'video', mediaId: 'clip', projectId: 'project', previewUrl: '' };
    render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    await waitFor(() => expect(wait).toHaveBeenCalledOnce());
    expect(screen.queryByText('Nối một nhánh để chạy')).not.toBeInTheDocument();
    const refresh = await screen.findByRole('button', { name: 'Xem video' });
    await waitFor(() => expect(refresh).not.toBeDisabled());
    fireEvent.click(refresh);
    await waitFor(() => expect(wait).toHaveBeenLastCalledWith({ mediaId: 'clip', projectId: 'project', playbackRecovery: true, playbackRefresh: true }));
    await waitFor(() => expect(document.querySelector('video')?.getAttribute('src')).toBe('https://flow-content.google/video/clip?test=1'));
  });
});
