import { describe, expect, it } from 'vitest';
import { buildRunModePlan, runNodeSignatures, createRunReceipt } from '../../src/ui/studio/workflowRunMode';
import { hydrateNodeData, paletteSpecForKind, type FlowEdge, type FlowNode, type NodeStatus } from '../../src/ui/studio/model';

const node = (id: string, kind: string, status: NodeStatus = 'success'): FlowNode => ({
  id, type: 'flowNode', position: { x: 0, y: 0 }, data: { ...hydrateNodeData(paletteSpecForKind(kind)!), kind, status, config: { prompt: 'boat' },
    result: { type: 'image', mediaId: `media-${id}`, projectId: 'p', previewUrl: '' },
  },
});
const edges = [{ id: 'e', source: 'a', sourceHandle: 'image', target: 'b', targetHandle: 'media' }];

describe('workflow run modes', () => {
  it('preserves Prompt receipts when UI-only serviceTier is added', () => {
    const n = node('scene-prompt', 'prompt');
    const original = runNodeSignatures([n], [], 'p').get(n.id)!;
    n.data.runReceipt = createRunReceipt(original, {
      prompt: { type: 'text', value: 'boat' },
    });
    n.data.config.serviceTier = 'SERVICE_TIER_INTERMEDIATE';
    expect(runNodeSignatures([n], [], 'p').get(n.id)).toBe(original);
    expect(buildRunModePlan('continue', [n], [], 'p').reuse).toEqual([n.id]);
    n.data.config.prompt = 'changed';
    expect(buildRunModePlan('continue', [n], [], 'p').run).toEqual([n.id]);
  });

  it('reuses only a complete ordered x2 T2I receipt and strips transient URLs', () => {
    const n = node('batch', 't2i');
    n.data.config.batchCount = '2';
    const signature = runNodeSignatures([n], [], 'p').get('batch')!;
    const image = (mediaId: string, projectId = 'p') => ({ type: 'image' as const,
      value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId, projectId, previewUrl: `https://signed.invalid/${mediaId}` } });
    n.data.runReceipt = createRunReceipt(signature, { images: [image('first'), image('second')] });
    expect(JSON.stringify(n.data.runReceipt)).not.toContain('signed.invalid');
    expect(buildRunModePlan('continue', [n], [], 'p').reuse).toEqual(['batch']);
    for (const images of [[image('first')], [image('first'), image('first')], [image('first'), image('second', 'other')]]) {
      n.data.runReceipt = createRunReceipt(signature, { images });
      expect(buildRunModePlan('continue', [n], [], 'p').run).toEqual(['batch']);
    }
  });

  it('reuses an exact generated video after reverse-sync changes UI-only flowMode', () => {
    const n = node('shot', 't2v');
    const clean = runNodeSignatures([n], [], 'p').get('shot')!;
    const old = JSON.parse(clean);
    old.config.flowMode = 'VIDEO';
    n.data.config.flowMode = 'VIDEO';
    n.data.runReceipt = createRunReceipt(JSON.stringify(old), {
      video: { type: 'video', value: {
        provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'provider-shot-1', projectId: 'p',
      } },
    });
    expect(runNodeSignatures([n], [], 'p').get('shot')).toBe(clean);
    expect(buildRunModePlan('continue', [n], [], 'p').reuse).toEqual(['shot']);
    n.data.config.prompt = 'new scene prompt';
    expect(buildRunModePlan('continue', [n], [], 'p').run).toEqual(['shot']);
  });

  it('does not reuse an unverified IndexedDB artifact merely from its receipt', () => {
    const n = node('a', 'videoConcat');
    n.data.runReceipt = createRunReceipt(runNodeSignatures([n], [], 'p').get('a')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'stitch-idb:missing', projectId: 'p' } },
    });
    expect(buildRunModePlan('continue', [n], [], 'p').reuse).toEqual([]);
  });
  it.each([
    ['t2i', 'image', 'VIDEO'], ['t2v', 'video', 'IMAGE'],
  ] as const)('rejects %s outer %s / inner %s mismatch', (kind, type, inner) => {
    const n = node('a', kind);
    n.data.runReceipt = createRunReceipt(runNodeSignatures([n], [], 'p').get('a')!, {
      [type]: { type, value: { provider: 'GOOGLE_FLOW', type: inner, mediaId: 'm', projectId: 'p' } },
    });
    expect(buildRunModePlan('continue', [n], [], 'p').reuse).toEqual([]);
  });
  it.each(['stitched-123', 'concat-123'])('never reuses pseudo provider artifact %s after JSON roundtrip', (mediaId) => {
    const n = node('a', 't2v');
    n.data.runReceipt = JSON.parse(JSON.stringify(createRunReceipt(runNodeSignatures([n], [], 'p').get('a')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId, projectId: 'p', uri: 'blob:gone' } },
    })));
    const plan = buildRunModePlan('continue', [n], [], 'p');
    expect(plan.reuse).toEqual([]);
    expect(plan.initialOutputs.size).toBe(0);
    expect(plan.run).toEqual(['a']);
    expect(JSON.stringify(n.data.runReceipt)).not.toContain('blob:');
  });
  it.each([undefined, null])('blocks legacy success without a receipt (%s) and all downstream without fabricating outputs', (receipt) => {
    const nodes = [node('a', 't2i'), node('b', 'download', 'idle'), node('c', 'download', 'failed')];
    nodes[0].data.runReceipt = receipt;
    const links = [...edges, { id: 'bc', source: 'b', target: 'c' }];
    const before = JSON.stringify(nodes);
    const plan = buildRunModePlan('continue', nodes, links, 'p');
    expect(plan.blocked).toEqual(['a', 'b', 'c']);
    expect(plan.run).toEqual([]);
    expect(plan.reuse).toEqual([]);
    expect(plan.initialOutputs.size).toBe(0);
    expect(plan.initialCompleted.size).toBe(0);
    expect(plan.bypassCacheNodeIds.size).toBe(0);
    expect(plan.blockReason).toMatch(/Restart.*credit/);
    expect(JSON.stringify(nodes)).toBe(before);
    const restart = buildRunModePlan('restart', nodes, links, 'p');
    expect(restart.blocked).toEqual([]);
    expect(restart.run).toEqual(['a', 'b', 'c']);
  });
  it.each(['failed', 'idle', 'queued', 'skipped'] as NodeStatus[])('reopens %s while preserving an independent success', (status) => {
    const nodes = [node('a', 't2i', status), node('b', 'download'), node('c', 't2i'), node('d', 'download')];
    const links = [...edges, { id: 'cd', source: 'c', sourceHandle: 'image', target: 'd', targetHandle: 'media' }];
    const signatures = runNodeSignatures(nodes, links, 'p');
    for (const n of nodes) n.data.runReceipt = createRunReceipt(signatures.get(n.id)!,
      n.data.kind === 't2i'
        ? { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'm', projectId: 'p' } } }
        : { file: { type: 'file', value: 'out.png' } },
    );
    const plan = buildRunModePlan('continue', nodes, links, 'p');
    expect(plan.run).toEqual(['a', 'b']);
    expect(plan.reuse).toEqual(['c', 'd']);
    expect(plan.bypassCacheNodeIds).toEqual(new Set(['a', 'b']));
  });
  it('rejects missing, local, cross-project and wrong-handle outputs', () => {
    const n = node('a', 't2i');
    const signature = runNodeSignatures([n], [], 'p').get('a')!;
    for (const outputs of [{}, { video: { type: 'video', value: {} } },
      { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'local-a', projectId: 'p' } } },
      { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'm', projectId: 'other' } } }]) {
      n.data.runReceipt = { signature, outputs };
      expect(buildRunModePlan('continue', [n], [], 'p').run).toEqual(['a']);
    }
  });
  it('persists complete receipts without transient URLs, including nested character media', () => {
    const receipt = createRunReceipt('signature', { character: { type: 'character', value: {
      name: 'A', image: { mediaId: 'm', projectId: 'p', previewUrl: 'https://signed.invalid?token=secret', uri: 'blob:transient' },
    } } });
    expect(JSON.stringify(receipt)).not.toContain('signed.invalid');
    const character = receipt.outputs.character;
    expect(Array.isArray(character)).toBe(false);
    if (Array.isArray(character)) throw new Error('Character output must be scalar');
    expect(character.value).toEqual({ name: 'A', image: { mediaId: 'm', projectId: 'p' } });
  });
  it('continue reuses completed sinks and media even with an expired URL; changes reopen downstream', () => {
    const nodes = [node('a', 't2i'), node('b', 'download')];
    const signatures = runNodeSignatures(nodes, edges, 'p');
    for (const n of nodes) n.data.runReceipt = {
      signature: signatures.get(n.id),
      outputs: n.id === 'a'
        ? { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'm', projectId: 'p' } } }
        : { file: { type: 'file', value: 'out.png' } },
    };
    expect(buildRunModePlan('continue', nodes, edges, 'p').run).toEqual([]);
    nodes[0].data.result!.previewUrl = 'https://expired.invalid';
    expect(buildRunModePlan('continue', nodes, edges, 'p').reuse).toEqual(['a', 'b']);
    nodes[0].data.config.prompt = 'changed';
    expect(buildRunModePlan('continue', nodes, edges, 'p').run).toEqual(['a', 'b']);
  });

  it('failed and pending nodes reopen downstream but preserve independent successes', () => {
    const nodes = [node('a', 't2i'), node('b', 'download')];
    const signatures = runNodeSignatures(nodes, edges, 'p');
    for (const n of nodes) n.data.runReceipt = { signature: signatures.get(n.id), outputs: {} };
    nodes[0].data.status = 'failed';
    expect(buildRunModePlan('continue', nodes, edges, 'p').run).toEqual(['a', 'b']);
    expect(buildRunModePlan('continue', nodes, edges, 'other').reuse).toEqual([]);
  });
  it('restart runs output scope without seeding generated successes or touching the graph', () => {
    const nodes = [node('a', 't2i'), node('b', 'download'), node('outside', 'note')];
    const before = JSON.stringify(nodes);
    const plan = buildRunModePlan('restart', nodes, edges, 'p');
    expect(plan.run).toEqual(['a', 'b']);
    expect(plan.initialCompleted.size).toBe(0);
    expect(plan.bypassCacheNodeIds).toEqual(new Set(['a', 'b']));
    expect(JSON.stringify(nodes)).toBe(before);
  });

  it('ignores entitlement serviceTier sync on non-paid local nodes like videoLastFrame so continue/selective repair stays safe', () => {
    const v1 = node('22', 'reference');
    const lf = node('23', 'videoLastFrame');
    lf.data.config = {};
    const v2 = node('25', 'i2v');
    const links: FlowEdge[] = [
      { id: 'e1', source: '22', sourceHandle: 'video', target: '23', targetHandle: 'video' },
      { id: 'e2', source: '23', sourceHandle: 'image', target: '25', targetHandle: 'image' },
    ];
    const sigs = runNodeSignatures([v1, lf, v2], links, 'p');
    v1.data.runReceipt = createRunReceipt(sigs.get('22')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'vid-22', projectId: 'p' } },
    });
    lf.data.runReceipt = createRunReceipt(sigs.get('23')!, {
      image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'img-23', projectId: 'p' } },
    });
    v2.data.runReceipt = createRunReceipt(sigs.get('25')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'vid-25', projectId: 'p' } },
    });

    // Simulate Studio account entitlement sync writing serviceTier onto local videoLastFrame node
    lf.data.config = { serviceTier: 'SERVICE_TIER_INTERMEDIATE' };

    const plan = buildRunModePlan('continue', [v1, lf, v2], links, 'p');
    expect(plan.run).toEqual([]);
    expect(plan.reuse).toEqual(['22', '23', '25']);
  });

  it('re-runs local imageWatermarkRemove when previous receipt was unchanged while reusing paid T2I (0 credits)', () => {
    const t2i = node('gen', 't2i');
    const wm = node('wm', 'imageWatermarkRemove');
    const dl = node('dl', 'download');
    const links: FlowEdge[] = [
      { id: 'e1', source: 'gen', sourceHandle: 'image', target: 'wm', targetHandle: 'image' },
      { id: 'e2', source: 'wm', sourceHandle: 'image', target: 'dl', targetHandle: 'media' },
    ];
    const sigs = runNodeSignatures([t2i, wm, dl], links, 'p');
    t2i.data.runReceipt = createRunReceipt(sigs.get('gen')!, {
      image: { type: 'image', value: { provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'flow-img-1', projectId: 'p' } },
    });
    wm.data.runReceipt = createRunReceipt(sigs.get('wm')!, {
      image: {
        type: 'image',
        value: {
          provider: 'GOOGLE_FLOW',
          type: 'IMAGE',
          mediaId: 'flow-img-1',
          projectId: 'p',
          watermarkStatus: 'unchanged',
        },
      },
    });
    dl.data.runReceipt = createRunReceipt(sigs.get('dl')!, {
      file: { type: 'file', value: 'original-unchanged.webp' },
    });

    const planUnchanged = buildRunModePlan('continue', [t2i, wm, dl], links, 'p');
    expect(planUnchanged.reuse).toEqual(['gen']);
    expect(planUnchanged.run).toEqual(['wm', 'dl']);

    // Once cleaned with a verified local IDB artifact, continue mode reuses all three nodes.
    wm.data.runReceipt = createRunReceipt(sigs.get('wm')!, {
      image: {
        type: 'image',
        value: {
          provider: 'GOOGLE_FLOW',
          type: 'IMAGE',
          mediaId: 'image-idb:clean-1',
          projectId: 'p',
          watermarkStatus: 'cleaned',
        },
      },
    });
    const planCleaned = buildRunModePlan('continue', [t2i, wm, dl], links, 'p', {
      verifiedLocalArtifactIds: new Set(['image-idb:clean-1']),
    });
    expect(planCleaned.reuse).toEqual(['gen', 'wm', 'dl']);
    expect(planCleaned.run).toEqual([]);
  });

  it('re-runs local videoWatermarkRemove when previous receipt was unchanged while reusing paid T2V (0 credits)', () => {
    const t2v = node('gen', 't2v');
    const wm = node('vwm', 'videoWatermarkRemove');
    const dl = node('dl', 'download');
    const links: FlowEdge[] = [
      { id: 'e1', source: 'gen', sourceHandle: 'video', target: 'vwm', targetHandle: 'video' },
      { id: 'e2', source: 'vwm', sourceHandle: 'video', target: 'dl', targetHandle: 'media' },
    ];
    const sigs = runNodeSignatures([t2v, wm, dl], links, 'p');
    t2v.data.runReceipt = createRunReceipt(sigs.get('gen')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'flow-vid-1', projectId: 'p' } },
    });
    wm.data.runReceipt = createRunReceipt(sigs.get('vwm')!, {
      video: {
        type: 'video',
        value: {
          provider: 'GOOGLE_FLOW',
          type: 'VIDEO',
          mediaId: 'flow-vid-1',
          projectId: 'p',
          watermarkStatus: 'unchanged',
        },
      },
    });
    dl.data.runReceipt = createRunReceipt(sigs.get('dl')!, {
      file: { type: 'file', value: 'original-unchanged.mp4' },
    });

    const planUnchanged = buildRunModePlan('continue', [t2v, wm, dl], links, 'p');
    expect(planUnchanged.reuse).toEqual(['gen']);
    expect(planUnchanged.run).toEqual(['vwm', 'dl']);
  });
});

