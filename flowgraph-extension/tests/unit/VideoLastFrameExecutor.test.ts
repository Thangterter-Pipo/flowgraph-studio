import { describe, expect, it, vi } from 'vitest';
import { VideoLastFrameExecutor } from '../../src/runtime/executors/VideoLastFrameExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { node, paletteSpecForKind } from '../../src/ui/studio/model';
import { portsForKind } from '../../src/ui/studio/ports';
import { supportedKinds } from '../../src/runtime/executors';

function context(media = { mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO' as const, previewUrl: 'https://example.com/file.mp4' }): NodeExecutionContext {
  return {
    runId: 'r1',
    nodeId: 'extract-1',
    inputs: { video: mediaValue({ provider: 'GOOGLE_FLOW', ...media }) },
    config: {},
    context: {
      aborted: false,
      activeProject: { projectId: 'p1' },
      throwIfAborted: vi.fn(),
    },
  } as unknown as NodeExecutionContext;
}

function mocks() {
  const adapter = {
    uploadImage: vi.fn(async ({ projectId }: { projectId: string; imageBytesBase64: string }) => ({
      mediaId: 'uploaded-frame-id', projectId, type: 'IMAGE' as const,
      previewUrl: 'https://example.com/uploaded.jpg',
    })),
    waitForMedia: vi.fn(async () => ({
      status: 'SUCCESSFUL' as const,
      media: {
        mediaId: 'video-abc', type: 'VIDEO' as const, projectId: 'p1',
        previewUrl: 'https://example.com/resolved-video.mp4',
      },
    })),
  };
  const decodeFrame = vi.fn(async () => ({
    mimeType: 'image/jpeg' as const,
    imageBytesBase64: 'ZmFrZS1mcmFtZQ==',
    sourceTimeSeconds: 7.999,
  }));
  return { adapter, decodeFrame };
}

describe('VideoLastFrameExecutor: real decoded terminal image media', () => {
  it.each(['/asb/opaque', '/image/opaque', '/poster.jpg', '/poster.png?x=1', '/poster.webp'])('resolves poster %s before decoding', async (path) => {
    const { adapter, decodeFrame } = mocks();
    await new VideoLastFrameExecutor({ adapter, decodeFrame }).execute(context({
      mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: `https://example.com${path}`,
    }));
    expect(adapter.waitForMedia).toHaveBeenCalledWith({ mediaId: 'video-abc', projectId: 'p1', playbackRecovery: true, mediaType: 'VIDEO' });
    expect(decodeFrame).toHaveBeenCalledWith('https://example.com/resolved-video.mp4', undefined);
  });

  it.each(['https://example.com/asb/poster', 'https://example.com/image/poster', 'https://example.com/poster.jpg'])('never decodes unresolved poster %s', async (previewUrl) => {
    const { adapter, decodeFrame } = mocks();
    adapter.waitForMedia.mockResolvedValueOnce({ status: 'SUCCESSFUL', media: { mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl } });
    await expect(new VideoLastFrameExecutor({ adapter, decodeFrame }).execute(context({
      mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl,
    }))).rejects.toThrow();
    expect(decodeFrame).not.toHaveBeenCalled();
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });

  it('is registered as an actual supported runtime node, with correct VIDEO -> IMAGE ports', () => {
    expect(supportedKinds.has('videoLastFrame')).toBe(true);
    expect(paletteSpecForKind('videoLastFrame')).toBeDefined();
    expect(portsForKind('videoLastFrame').inputs[0]).toMatchObject({ id: 'video', type: 'VIDEO', required: true });
    expect(portsForKind('videoLastFrame').outputs[0]).toMatchObject({ id: 'image', type: 'IMAGE' });
    const nodes = [
      node('v', 'videoInput', 0, 0, { config: { mediaId: 'abc', projectId: 'p1', mediaType: 'VIDEO' } }),
      node('f', 'videoLastFrame', 0, 100),
      node('p', 'prompt', 0, 200, { config: { prompt: 'Continue the same character.' } }),
      node('i', 'i2v', 0, 300),
    ];
    const graph = validateGraph(nodes.map((n) => ({
      id: n.id, kind: n.data.kind, config: n.data.config,
      inputs: portsForKind(n.data.kind).inputs, outputs: portsForKind(n.data.kind).outputs,
    })), [
      { id: 'v-f', source: 'v', sourceHandle: 'video', target: 'f', targetHandle: 'video' },
      { id: 'f-i', source: 'f', sourceHandle: 'image', target: 'i', targetHandle: 'image' },
      { id: 'p-i', source: 'p', sourceHandle: 'prompt', target: 'i', targetHandle: 'prompt' },
    ], { activeProject: { projectId: 'p1' }, supportedKinds });
    expect(graph.valid, JSON.stringify(graph.errors)).toBe(true);
  });

  it('extracts pixels and uploads a distinct provider IMAGE id in the active project', async () => {
    const { adapter, decodeFrame } = mocks();
    const run = new VideoLastFrameExecutor({ adapter, decodeFrame });
    const output = await run.execute(context());
    expect(decodeFrame).toHaveBeenCalledOnce();
    expect(decodeFrame).toHaveBeenCalledWith('https://example.com/file.mp4', undefined);
    expect(adapter.waitForMedia).not.toHaveBeenCalled();
    expect(adapter.uploadImage).toHaveBeenCalledWith(expect.objectContaining({
      projectId: 'p1', mimeType: 'image/jpeg', imageBytesBase64: 'ZmFrZS1mcmFtZQ==',
    }));
    expect(output.outputs.image.type).toBe('image');
    expect(output.outputs.image.value).toMatchObject({
      type: 'IMAGE', mediaId: 'uploaded-frame-id', projectId: 'p1',
    });
    expect(output.result?.mediaId).toBe('uploaded-frame-id');
  });

  it('requires exact media attribution when video URL must be recovered', async () => {
    const { adapter, decodeFrame } = mocks();
    const run = new VideoLastFrameExecutor({ adapter, decodeFrame });
    await run.execute(context({ mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: '' }));
    expect(adapter.waitForMedia).toHaveBeenCalledWith({
      mediaId: 'video-abc', projectId: 'p1', playbackRecovery: true, mediaType: 'VIDEO',
    });
    expect(decodeFrame).toHaveBeenCalledWith('https://example.com/resolved-video.mp4', undefined);
  });

  it('rejects a different active project before decoding or uploading', async () => {
    const { adapter, decodeFrame } = mocks();
    const run = new VideoLastFrameExecutor({ adapter, decodeFrame });
    await expect(run.execute(context({ mediaId: 'vid', projectId: 'other', type: 'VIDEO', previewUrl: 'https://example.com/v.mp4' })))
      .rejects.toThrow('current project');
    expect(decodeFrame).not.toHaveBeenCalled();
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });

  it('refuses to treat thumbnails or failed decoding as actual video frames', async () => {
    const { adapter } = mocks();
    const run = new VideoLastFrameExecutor({
      adapter,
      decodeFrame: vi.fn(async () => { throw new Error('CORS: video pixels cannot be read'); }),
    });
    await expect(run.execute(context())).rejects.toThrow('CORS');
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });

  it('refuses invalid provider-image attribution, including source VIDEO reused as image', async () => {
    const { adapter, decodeFrame } = mocks();
    adapter.uploadImage.mockResolvedValueOnce({
      mediaId: 'video-abc', projectId: 'p1', type: 'IMAGE',
      previewUrl: 'https://example.com/thumb.jpg',
    });
    const run = new VideoLastFrameExecutor({ adapter, decodeFrame });
    await expect(run.execute(context())).rejects.toThrow('verified new IMAGE ref');
  });

  it('never uploads if a recovered provider video is not the exact requested media', async () => {
    const { adapter, decodeFrame } = mocks();
    const captureStitchVideo = vi.fn();
    adapter.waitForMedia.mockResolvedValueOnce({
      status: 'SUCCESSFUL',
      media: { mediaId: 'other-video', projectId: 'p1', type: 'VIDEO', previewUrl: 'https://example.com/other.mp4' },
    });
    const run = new VideoLastFrameExecutor({ adapter: { ...adapter, captureStitchVideo }, decodeFrame });
    await expect(run.execute(context({ mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: '' })))
      .rejects.toThrow('exact source video');
    expect(captureStitchVideo).not.toHaveBeenCalled();
    expect(decodeFrame).not.toHaveBeenCalled();
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });

  it('falls back to exact captureStitchVideo when waitForMedia still returns a Flow /asb/ poster URL', async () => {
    const { adapter, decodeFrame } = mocks();
    const dataUrl = 'data:video/mp4;base64,AAAAIGZ0eXBpc29t';
    adapter.waitForMedia.mockResolvedValueOnce({
      status: 'SUCCESSFUL',
      media: { mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: 'https://flow.google.com/asb/poster-token' },
    });
    const captureStitchVideo = vi.fn()
      .mockRejectedValueOnce(new Error('Exact clip capture did not get an accessible Flow blob'))
      .mockResolvedValueOnce({
        mediaId: 'video-abc', projectId: 'p1', mimeType: 'video/mp4', dataUrl,
      });
    const output = await new VideoLastFrameExecutor({
      adapter: { ...adapter, captureStitchVideo },
      decodeFrame,
    }).execute(context({
      mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: 'https://flow.google.com/asb/poster-token',
    }));
    expect(captureStitchVideo).toHaveBeenCalledTimes(2);
    expect(captureStitchVideo).toHaveBeenCalledWith('video-abc', 'p1');
    expect(decodeFrame).toHaveBeenCalledWith(dataUrl, undefined);
    expect(output.result?.mediaId).toBe('uploaded-frame-id');
  });

  it('fails closed if captureStitchVideo returns mismatched mediaId for an unresolved poster URL', async () => {
    const { adapter, decodeFrame } = mocks();
    adapter.waitForMedia.mockResolvedValueOnce({
      status: 'SUCCESSFUL',
      media: { mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: 'https://flow.google.com/asb/poster-token' },
    });
    const captureStitchVideo = vi.fn(async () => ({
      mediaId: 'wrong-video', projectId: 'p1', mimeType: 'video/mp4', dataUrl: 'data:video/mp4;base64,AAAA',
    }));
    await expect(new VideoLastFrameExecutor({
      adapter: { ...adapter, captureStitchVideo },
      decodeFrame,
    }).execute(context({
      mediaId: 'video-abc', projectId: 'p1', type: 'VIDEO', previewUrl: 'https://flow.google.com/asb/poster-token',
    }))).rejects.toThrow('no supported playback URL');
    expect(decodeFrame).not.toHaveBeenCalled();
    expect(adapter.uploadImage).not.toHaveBeenCalled();
  });
});
