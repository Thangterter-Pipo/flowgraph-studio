import { describe, expect, it } from 'vitest';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { shouldRecoverVideoSource } from '../../src/ui/studio/videoPlaybackRecovery';
import { buildSavedWorkflow, restoreWorkflow, workflowStorageKey } from '../../src/ui/studio/workflowPersistence';

const projectId = 'provider-project';
const workflowId = 'reload-workflow';
const videoKinds = ['t2v', 'i2v', 'download', 'videoInput', 'mediaInput'];
const mediaIds = [
  'bee13e02-a7e3-429c-8e7a-f57ff045cafe',
  '5998fc8f-4cbf-49e6-a383-fd3cefce25fd',
];
const signedUrl = 'https://flow-content.google/video/c9fd176e-6c9e-4a5c-9104-5f13add791c3?sig=test';

function roundTrip(nodes: FlowNode[], edges: FlowEdge[] = []) {
  const saved = buildSavedWorkflow(nodes, edges, workflowId, 'Reload fixture', { projectId, projectName: 'Provider project' });
  const values = new Map([[workflowStorageKey(projectId, workflowId), JSON.stringify(saved)]]);
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  return { saved, restored: restoreWorkflow(projectId, workflowId, storage) };
}

function videoNode(kind: string, mediaId: string) {
  const n = node(`result-${kind}`, kind, 20, 40);
  n.data.status = 'success';
  n.data.result = { type: 'video', mediaId, projectId, previewUrl: signedUrl, mimeType: 'video/mp4', fileName: 'clip.mp4' };
  return n;
}

describe('provider video persistence reload', () => {
  it.each(videoKinds.flatMap((kind) => mediaIds.map((mediaId) => [kind, mediaId])))('leaves %s workflow media %s for exact-provider recovery', (kind, mediaId) => {
    const n = videoNode(kind, mediaId);
    const target = node('target', 'download', 200, 40);
    const edges: FlowEdge[] = [{ id: 'result-edge', source: n.id, target: target.id }];
    const config = { ...n.data.config, prompt: 'Keep this prompt', projectId };
    n.data.config = { ...config, signedPreviewUrl: signedUrl, transientUrl: signedUrl };
    const { saved, restored } = roundTrip([n, target], edges);
    expect(JSON.stringify(saved)).not.toContain(signedUrl);
    expect(saved.nodes[0].data.result?.previewUrl).toBe('');
    expect(saved.runtimeResults?.[n.id]).toMatchObject({ type: 'video', mediaId, projectId });
    const result = restored.nodes[0];
    expect(result.data.result).toEqual({ ...n.data.result, previewUrl: '' });
    expect(result.data.result?.previewUrl).not.toContain('flow-content.google');
    expect(shouldRecoverVideoSource(result.data.result?.previewUrl)).toBe(true);
    expect(result.data.status).toBe(n.data.status);
    expect(result.data.config).toEqual(config);
    expect(result.id).toBe(n.id);
    expect(result.position).toEqual(n.position);
    expect(restored.edges).toEqual(edges);
    expect(restored.name).toBe('Reload fixture');
    expect(n.data.result?.previewUrl).toBe(signedUrl);
  });

  it.each(['video', 'image'] as const)('preserves durable data: %s sources', (type) => {
    const n = videoNode('mediaInput', mediaIds[0]);
    n.data.result = { ...n.data.result!, type, previewUrl: `data:${type}/${type === 'video' ? 'mp4' : 'png'};base64,AAAA` };
    const { restored } = roundTrip([n]);
    expect(restored.nodes[0].data.result).toEqual(n.data.result);
    expect(restored.nodes[0].data.status).toBe('success');
    if (type === 'video') expect(shouldRecoverVideoSource(restored.nodes[0].data.result?.previewUrl)).toBe(false);
  });

  it.each(['local-clip', 'local-vid-clip', 'dropped-clip'])('keeps %s local and idle without provider runtime identity', (mediaId) => {
    const n = videoNode('videoInput', mediaId);
    n.data.result!.previewUrl = 'data:video/mp4;base64,AAAA';
    n.data.status = 'idle';
    const { saved, restored } = roundTrip([n]);
    expect(saved.runtimeResults).toBeUndefined();
    // IndexedDB-backed local media strips inline data URLs from localStorage to avoid 5MB quota overflow.
    expect(restored.nodes[0].data.result).toEqual({ ...n.data.result, previewUrl: '' });
    expect(restored.nodes[0].data.status).toBe('idle');
  });

  it('preserves localDataUrl image recovery as idle', () => {
    const n = node('local-image', 'mediaInput', 0, 0);
    n.data.config.localDataUrl = 'data:image/png;base64,AAAA';
    const { saved, restored } = roundTrip([n]);
    expect(saved.runtimeResults).toBeUndefined();
    expect(restored.nodes[0].data.result).toEqual({ type: 'image', mediaId: 'local-local-image', previewUrl: n.data.config.localDataUrl });
    expect(restored.nodes[0].data.status).toBe('idle');
  });

  it.each(['stitch-idb:durable-clip', 'stitched-legacy', 'concat-legacy'])('keeps %s identity without inventing a provider URL', (mediaId) => {
    const n = videoNode('download', mediaId);
    n.data.result!.previewUrl = 'blob:old-session';
    const { restored } = roundTrip([n]);
    expect(restored.nodes[0].data.result).toEqual({ ...n.data.result, previewUrl: '' });
    expect(restored.nodes[0].data.status).toBe('success');
    expect(shouldRecoverVideoSource(restored.nodes[0].data.result?.previewUrl)).toBe(true);
  });

  it.each(['download', 'mediaInput'])('preserves IMAGE identity for %s with stripped signed source', (kind) => {
    const n = videoNode(kind, mediaIds[0]);
    n.data.result = { type: 'image', mediaId: mediaIds[0], projectId, previewUrl: 'https://flow-content.google/image/provider-image?sig=test', mimeType: 'image/png' };
    const { saved, restored } = roundTrip([n]);
    expect(saved.runtimeResults?.[n.id]?.type).toBe('image');
    expect(restored.nodes[0].data.result).toEqual({ ...n.data.result, previewUrl: '' });
    expect(restored.nodes[0].data.status).toBe('success');
  });

  it('strips transient shotPreviews.previewUrl before persistence while preserving shot metadata on restore', () => {
    const n = node('sb-1', 'storyboardSplit', 10, 20);
    n.data.status = 'success';
    n.data.result = {
      type: 'image',
      mediaId: mediaIds[0],
      projectId,
      previewUrl: 'https://flow-content.google/image/grid?sig=secret',
      shotPreviews: [
        { shotIndex: 1, mediaId: 'shot-1', previewUrl: 'data:image/jpeg;base64,HUGE_SHOT_1' },
        { shotIndex: 2, mediaId: 'shot-2', previewUrl: 'https://flow-content.google/image/shot2?sig=secret' },
      ],
    };
    const { saved, restored } = roundTrip([n]);
    expect(JSON.stringify(saved)).not.toContain('HUGE_SHOT_1');
    expect(JSON.stringify(saved)).not.toContain('sig=secret');
    expect(restored.nodes[0].data.result?.shotPreviews).toEqual([
      { shotIndex: 1, mediaId: 'shot-1', previewUrl: '' },
      { shotIndex: 2, mediaId: 'shot-2', previewUrl: '' },
    ]);
  });
});
