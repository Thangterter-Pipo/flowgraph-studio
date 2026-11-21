import { describe, expect, it, vi, afterEach } from 'vitest';
import { ExtendVideoExecutor } from '../../src/runtime/executors/ExtendVideoExecutor';
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { mediaRefFromPayload, mediaValue, type RuntimeMediaRef } from '../../src/runtime/RuntimeValue';
import * as engine from '../../src/runtime/stitch/BrowserStitchEngine';
import * as store from '../../src/runtime/stitch/StitchArtifactStore';

// Live 2026-10-31: Flow's Extend (fZytfe) returns a NEW clip that only holds the
// continuation; the full film is source + extension. The workflow wires
// I2V -> Extend -> Stitch, so Stitch received one input and passed the 8s
// extension through (ffprobe 7.93s) instead of a ~16s film.
function ctx() {
  return new ExecutionContext({
    runId: 'r', workflowId: 'w',
    activeProject: { projectId: 'p', projectName: 'P', selectedAt: '' },
    account: { state: 'CONNECTED' as const }, flow: { state: 'READY' as const, projectId: 'p' },
  });
}

afterEach(() => vi.restoreAllMocks());

describe('Extend Forward keeps the source lineage for Stitch', () => {
  it('outputs segments [source, extension]', async () => {
    const generate = vi.fn().mockResolvedValue({ mediaId: 'ext-1', type: 'VIDEO', projectId: 'p', completedViaUi: true });
    const exec = new ExtendVideoExecutor({ adapter: { generate } as any });
    const out = await exec.execute({ runId: 'r', nodeId: 'n', context: ctx(),
      inputs: { video: mediaRefFromPayload({ mediaId: 'src-1', type: 'VIDEO', projectId: 'p' }) },
      config: { prompt: 'go on', mode: 'Extend Forward' } });
    const media = out.outputs.video.value as RuntimeMediaRef;
    expect(media.mediaId).toBe('ext-1');
    expect(media.segments?.map((s) => s.mediaId)).toEqual(['src-1', 'ext-1']);
  });

  it('chains lineage across consecutive extends', async () => {
    const generate = vi.fn().mockResolvedValue({ mediaId: 'ext-2', type: 'VIDEO', projectId: 'p', completedViaUi: true });
    const exec = new ExtendVideoExecutor({ adapter: { generate } as any });
    const upstream: RuntimeMediaRef = { provider: 'GOOGLE_FLOW', mediaId: 'ext-1', type: 'VIDEO', projectId: 'p',
      segments: [{ provider: 'GOOGLE_FLOW', mediaId: 'src-1', type: 'VIDEO', projectId: 'p' },
        { provider: 'GOOGLE_FLOW', mediaId: 'ext-1', type: 'VIDEO', projectId: 'p' }] };
    const out = await exec.execute({ runId: 'r', nodeId: 'n', context: ctx(),
      inputs: { video: mediaValue(upstream) }, config: { prompt: 'more', mode: 'Extend Forward' } });
    expect((out.outputs.video.value as RuntimeMediaRef).segments?.map((s) => s.mediaId)).toEqual(['src-1', 'ext-1', 'ext-2']);
  });

  it('Edit Video does not add lineage (it replaces the clip)', async () => {
    const generate = vi.fn().mockResolvedValue({ mediaId: 'edit-1', type: 'VIDEO', projectId: 'p', completedViaUi: true });
    const exec = new ExtendVideoExecutor({ adapter: { generate } as any });
    const out = await exec.execute({ runId: 'r', nodeId: 'n', context: ctx(),
      inputs: { video: mediaRefFromPayload({ mediaId: 'src-1', type: 'VIDEO', projectId: 'p' }) },
      config: { prompt: 'edit', mode: 'Edit Video' } });
    expect((out.outputs.video.value as RuntimeMediaRef).segments).toBeUndefined();
  });
});

describe('Stitch expands extend lineage into real clips', () => {
  it('concatenates source + extension when only the extended clip is connected', async () => {
    const waitForMedia = vi.fn(async ({ mediaId, projectId }) => ({ status: 'SUCCESSFUL', media: {
      mediaId, projectId, type: 'VIDEO', previewUrl: `https://cdn.test/${mediaId}.mp4` } }));
    const artifact = { blob: new Blob(['x'], { type: 'video/webm' }), duration: 16, width: 1280, height: 720 };
    const capturedSources: string[][] = [];
    vi.spyOn(engine, 'stitchInBrowser').mockImplementation(async (srcs) => {
      capturedSources.push([...srcs]);
      return artifact;
    });
    vi.spyOn(store, 'saveStitchArtifact').mockResolvedValue('stitch-idb:k');
    vi.spyOn(store, 'stitchArtifactUrl').mockResolvedValue('blob:k');
    const extended: RuntimeMediaRef = { provider: 'GOOGLE_FLOW', mediaId: 'ext-1', type: 'VIDEO', projectId: 'p',
      segments: [{ provider: 'GOOGLE_FLOW', mediaId: 'src-1', type: 'VIDEO', projectId: 'p' },
        { provider: 'GOOGLE_FLOW', mediaId: 'ext-1', type: 'VIDEO', projectId: 'p' }] };
    const exec = new VideoConcatExecutor({ adapter: { waitForMedia } as any });
    const out = await exec.execute({ runId: 'r', nodeId: 's', context: { activeProject: { projectId: 'p' } } as any,
      inputs: { videos: [mediaValue(extended)] }, config: {} });
    expect(capturedSources[0]).toEqual(['https://cdn.test/src-1.mp4', 'https://cdn.test/ext-1.mp4']);
    expect((out.outputs.video.value as RuntimeMediaRef).mediaId).toBe('stitch-idb:k');
  });

  it('still passes a single plain clip through unchanged', async () => {
    const exec = new VideoConcatExecutor();
    const out = await exec.execute({ runId: 'r', nodeId: 's', context: { activeProject: { projectId: 'p' } } as any,
      inputs: { videos: [mediaValue({ provider: 'GOOGLE_FLOW', mediaId: 'only', type: 'VIDEO', projectId: 'p' })] }, config: {} });
    expect((out.outputs.video.value as RuntimeMediaRef).mediaId).toBe('only');
  });
});
