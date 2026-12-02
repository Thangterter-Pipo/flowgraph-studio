import { afterEach, describe, expect, it, vi } from 'vitest';
import * as store from '../../src/runtime/stitch/StitchArtifactStore';
import { recoverExactVideo } from '../../src/ui/studio/videoPlaybackRecovery';
import { buildSavedWorkflow, restoreWorkflow } from '../../src/ui/studio/workflowPersistence';
import { DownloadExecutor } from '../../src/runtime/executors/DownloadExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';

const media = { provider: 'GOOGLE_FLOW' as const, type: 'VIDEO' as const, mediaId: 'stitch-idb:test', projectId: 'p' };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('Stitch artifact integration', () => {
  it('recovers local artifacts without a provider request', async () => {
    vi.spyOn(store, 'stitchArtifactUrl').mockResolvedValue('blob:restored');
    const request = vi.fn();
    expect(await recoverExactVideo(media.mediaId, 'p', request)).toBe('blob:restored');
    expect(request).not.toHaveBeenCalled();
  });
  it('persists only durable identity and never reconstructs a Google URL for local artifacts', () => {
    const node = { id: 'stitch', data: { kind: 'videoConcat', config: {}, status: 'success', result: { ...media, type: 'video', previewUrl: 'blob:expired' } } } as any;
    const saved = buildSavedWorkflow([node], [], 'main', 'test', { projectId: 'p', projectName: 'p' });
    expect(saved.nodes[0].data.result?.previewUrl).toBe('');
    const storage = { getItem: () => JSON.stringify(saved), setItem: vi.fn() };
    expect(restoreWorkflow('p', 'main', storage).nodes[0].data.result?.previewUrl).toBe('');
  });
  it('download sink resolves durable artifacts without unsolicited downloads', async () => {
    vi.spyOn(store, 'stitchArtifactUrl').mockResolvedValue('blob:restored');
    const adapter = { resolvePreviewUrl: vi.fn(), downloadMedia: vi.fn() } as any;
    const context = { nodeId: 'sink', runId: 'r', config: { autoDownload: 'false' }, inputs: { media: mediaValue(media) }, context: { activeProject: { projectId: 'p' }, throwIfAborted: vi.fn() } } as any;
    const download = await new DownloadExecutor({ adapter }).execute(context);
    expect(download.result?.previewUrl).toBe('blob:restored');
    expect(adapter.resolvePreviewUrl).not.toHaveBeenCalled();
    expect(adapter.downloadMedia).not.toHaveBeenCalled();
  });
  it('migrates legacy v4 workflows by removing preview nodes, transferring runtimeResults to videoLastFrame, splicing pass-through edges, and resetting skipped to idle', () => {
    const v4Payload = {
      schemaVersion: 4,
      workflowId: 'main',
      name: 'Legacy workflow',
      savedAt: '2026-11-30T00:00:00.000Z',
      nodes: [
        { id: 't2v', type: 'flowNode', position: { x: 0, y: 0 }, data: { kind: 't2v', title: 'Direct T2V', subtitle: '', tone: 'green', status: 'success', config: {}, maturity: 'RUNTIME_VERIFIED', capabilityLabel: 'VERIFIED', capabilitySummary: '' } },
        { id: 'lf', type: 'flowNode', position: { x: 200, y: 0 }, data: { kind: 'videoLastFrame', title: 'Video Last Frame', subtitle: '', tone: 'blue', status: 'success', config: {}, maturity: 'RUNTIME_VERIFIED', capabilityLabel: 'VERIFIED', capabilitySummary: '' } },
        { id: 'prev', type: 'flowNode', position: { x: 400, y: 0 }, data: { kind: 'preview', title: 'Output Preview', subtitle: '', tone: 'blue', status: 'success', config: {}, maturity: 'RUNTIME_VERIFIED', capabilityLabel: 'VERIFIED', capabilitySummary: '' } },
        { id: 'dl', type: 'flowNode', position: { x: 600, y: 0 }, data: { kind: 'download', title: 'Download', subtitle: '', tone: 'blue', status: 'idle', config: {}, maturity: 'RUNTIME_VERIFIED', capabilityLabel: 'VERIFIED', capabilitySummary: '' } },
        { id: 'up', type: 'flowNode', position: { x: 200, y: 200 }, data: { kind: 'videoUpscale', title: 'Video Upscale', subtitle: '', tone: 'orange', status: 'skipped', config: { targetResolution: '1080p' }, maturity: 'RUNTIME_VERIFIED', capabilityLabel: 'VERIFIED', capabilitySummary: '' } },
      ],
      edges: [
        { id: 'e1', source: 't2v', sourceHandle: 'video', target: 'lf', targetHandle: 'video' },
        { id: 'e2', source: 'lf', sourceHandle: 'image', target: 'prev', targetHandle: 'media' },
        { id: 'e3', source: 'prev', sourceHandle: 'media', target: 'dl', targetHandle: 'media' },
        { id: 'e4', source: 't2v', sourceHandle: 'video', target: 'up', targetHandle: 'video' },
      ],
      runtimeResults: {
        prev: { type: 'image', mediaId: 'lastframe-img-1', projectId: 'p' },
      },
    };
    const values = new Map<string, string>([
      ['flowgraph.workflow.v1.p.main', JSON.stringify(v4Payload)],
    ]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    const restored = restoreWorkflow('p', 'main', storage);
    expect(restored.nodes.map((n) => n.id)).toEqual(['t2v', 'lf', 'dl', 'up']);
    expect(restored.nodes.some((n) => n.data.kind === 'preview')).toBe(false);
    expect(restored.nodes.find((n) => n.id === 'lf')?.data.result).toMatchObject({
      type: 'image', mediaId: 'lastframe-img-1', projectId: 'p',
    });
    expect(restored.nodes.find((n) => n.id === 'up')?.data.status).toBe('idle');
    expect(restored.edges).toContainEqual({ id: 'e3', source: 'lf', sourceHandle: 'image', target: 'dl', targetHandle: 'media' });
    expect(restored.edges.some((e) => e.source === 'prev' || e.target === 'prev')).toBe(false);
    expect(JSON.parse(values.get('flowgraph.workflow.v1.p.main')!).schemaVersion).toBe(5);
  });
  it('downloads an exact local Stitch WebM only when explicitly enabled', async () => {
    vi.spyOn(store, 'stitchArtifactUrl').mockResolvedValue('blob:live-stitch-source');
    const release = vi.fn();
    vi.spyOn(store, 'acquireStitchArtifactUrl').mockResolvedValue({ url: 'blob:live-stitch-source', release });
    const download = vi.fn(async () => 42);
    const search = vi.fn(async () => [{ id: 42, state: 'complete', filename: 'C:/Downloads/film.webm' }]);
    vi.stubGlobal('chrome', { downloads: { download, search } });
    const context = { nodeId: 'output', config: { autoDownload: 'true', fileName: 'film.webm' },
      inputs: { media: mediaValue(media) },
      context: { activeProject: { projectId: 'p' }, throwIfAborted: vi.fn() } } as any;
    const result = await new DownloadExecutor({ adapter: { downloadMedia: vi.fn() } as any }).execute(context);
    expect(download).toHaveBeenCalledWith(expect.objectContaining({
      url: 'blob:live-stitch-source', filename: 'film.webm', saveAs: false,
    }));
    expect(search).toHaveBeenCalledWith({ id: 42 });
    expect(result.outputs.file.value).toBe('C:/Downloads/film.webm');
    expect(release).toHaveBeenCalledOnce();
  });

});
