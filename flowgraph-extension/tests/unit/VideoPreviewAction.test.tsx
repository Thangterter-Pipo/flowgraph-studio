// @vitest-environment happy-dom
import React from 'react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('@xyflow/react', () => ({ Handle: () => null, Position: { Left: 'left', Right: 'right' }, useUpdateNodeInternals: () => () => {} }));
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import { node } from '../../src/ui/studio/model';
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import * as ProviderMediaCache from '../../src/runtime/assets/ProviderMediaCache';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function stubIntersectionObserver() {
  vi.stubGlobal('IntersectionObserver', class {
    private cb: IntersectionObserverCallback;
    constructor(cb: IntersectionObserverCallback) { this.cb = cb; }
    observe() { this.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver); }
    disconnect() {}
    unobserve() {}
  });
}

describe('completed video with a deferred preview', () => {
  it('offers an explicit exact-video refresh instead of saying connect a branch', async () => {
    stubIntersectionObserver();
    const wait = vi.spyOn(RealGoogleFlowAdapter.prototype, 'waitForMedia')
      .mockResolvedValueOnce({ status: 'FAILED' })
      .mockResolvedValue({ status: 'SUCCESSFUL', media: { mediaId: 'clip', projectId: 'project', type: 'VIDEO', previewUrl: 'https://flow-content.google/video/clip?test=1' } });
    const n = node('video-dl', 'download', 0, 0);
    n.data.status = 'success';
    n.data.result = { type: 'video', mediaId: 'clip', projectId: 'project', previewUrl: '' };
    render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    await waitFor(() => expect(wait).toHaveBeenCalledOnce());
    expect(screen.queryByText('Chưa có media')).not.toBeInTheDocument();
    const refresh = await screen.findByRole('button', { name: 'Xem video' });
    await waitFor(() => expect(refresh).not.toBeDisabled());
    fireEvent.click(refresh);
    await waitFor(() => expect(wait).toHaveBeenLastCalledWith({ mediaId: 'clip', projectId: 'project', playbackRecovery: true, playbackRefresh: true }));
    await waitFor(() => expect(document.querySelector('video')?.getAttribute('src')).toBe('https://flow-content.google/video/clip?test=1'));
  });

  it('logs sanitized JSON telemetry via console.info instead of triggering an extension console.warn [object Object] error', async () => {
    stubIntersectionObserver();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(RealGoogleFlowAdapter.prototype, 'waitForMedia')
      .mockResolvedValueOnce({ status: 'FAILED', errorMessage: 'Timed out checking https://signed.example.com/secret' });

    const n = node('video-warn', 'download', 0, 0);
    n.data.status = 'success';
    n.data.result = { type: 'video', mediaId: 'clip-warn', projectId: 'project', previewUrl: '' };
    render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);

    const refresh = await screen.findByRole('button', { name: 'Xem video' });
    expect(refresh).toBeInTheDocument();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    const infoCall = infoSpy.mock.calls.find(([tag]) => tag === '[FlowGraph] Video preview recovery');
    expect(infoCall).toBeDefined();
    expect(typeof infoCall?.[1]).toBe('string');
    expect(String(infoCall?.[1])).not.toContain('[object Object]');
    const parsed = JSON.parse(String(infoCall?.[1])) as Record<string, unknown>;
    expect(parsed.mediaId).toBe('clip-warn');
    expect(String(parsed.reason)).not.toContain('https://');
  });

  it('persists data:video/mp4 base64 captures directly via saveCachedProviderVideoDataUrl and binds video src', async () => {
    stubIntersectionObserver();
    const dataUri = 'data:video/mp4;base64,AAAAIGZ0eXBpc29t';
    const saveDataUrlSpy = vi.spyOn(ProviderMediaCache, 'saveCachedProviderVideoDataUrl').mockResolvedValue();
    const cacheFromUrlSpy = vi.spyOn(ProviderMediaCache, 'cacheProviderMediaFromUrl').mockImplementation(() => {});
    vi.spyOn(RealGoogleFlowAdapter.prototype, 'waitForMedia')
      .mockResolvedValueOnce({ status: 'SUCCESSFUL', media: { mediaId: 'clip-data', projectId: 'project-data', type: 'VIDEO', previewUrl: dataUri } });

    const n = node('video-data', 'download', 0, 0);
    n.data.status = 'success';
    n.data.result = { type: 'video', mediaId: 'clip-data', projectId: 'project-data', previewUrl: '' };
    render(<WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);

    await waitFor(() => expect(saveDataUrlSpy).toHaveBeenCalledWith('project-data', 'clip-data', dataUri));
    expect(cacheFromUrlSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(document.querySelector('video')?.getAttribute('src')).toBe(dataUri));
  });
});
