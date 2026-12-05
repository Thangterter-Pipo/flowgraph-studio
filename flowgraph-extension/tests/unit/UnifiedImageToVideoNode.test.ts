import { describe, expect, it, vi } from 'vitest';
import { ImageToVideoExecutor } from '../../src/runtime/executors/ImageToVideoExecutor';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { mediaValue, textValue } from '../../src/runtime/RuntimeValue';
import { supportedKinds } from '../../src/runtime/executors';
import { portsForKind } from '../../src/ui/studio/ports';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

function makeAdapter() {
  return {
    generate: vi.fn(async (payload: { projectId: string }) => ({
      mediaId: 'video-out-1',
      projectId: payload.projectId,
      type: 'VIDEO' as const,
      previewUrl: 'https://flow-content.google/video/video-out-1',
      completedViaUi: true,
    })),
    waitForMedia: vi.fn(),
    uploadImage: vi.fn(),
  } as unknown as GoogleFlowAdapter & { generate: ReturnType<typeof vi.fn> };
}

function makeContext(inputs: Record<string, unknown>, config: Record<string, unknown> = { model: 'Veo 3.1 - Lite', duration: '8 seconds' }): NodeExecutionContext {
  return {
    runId: 'run-1',
    nodeId: 'i2v-1',
    inputs,
    config,
    context: {
      aborted: false,
      activeProject: { projectId: 'proj-1' },
      qualityMode: 'MASTER',
      throwIfAborted: vi.fn(),
    },
  } as unknown as NodeExecutionContext;
}

describe('Unified Image to Video node (Start frame + Reference images)', () => {
  it('exposes both Start (image) and Ref (references, multiple) input ports', () => {
    const { inputs } = portsForKind('i2v');
    expect(inputs.find((p) => p.id === 'image')).toMatchObject({ label: 'Start', type: 'IMAGE' });
    expect(inputs.find((p) => p.id === 'references')).toMatchObject({ label: 'Ref', type: 'IMAGE', multiple: true });
  });

  it('validates Start-only, 1–3 Ref-only, missing image, conflicting Start+Ref, and >3 Ref graphs', () => {
    const imgNode = (id: string) => ({ id, kind: 'imageInput', config: { mediaId: id, projectId: 'proj-1' }, ...portsForKind('imageInput') });
    const promptNode = { id: 'p', kind: 'prompt', config: { prompt: 'Hero walks forward' }, ...portsForKind('prompt') };
    const i2vNode = { id: 'v', kind: 'i2v', config: { model: 'Veo 3.1 - Lite' }, ...portsForKind('i2v') };
    const opts = { activeProject: { projectId: 'proj-1' }, supportedKinds };

    // Valid Start-only
    expect(validateGraph([imgNode('i1'), promptNode, i2vNode], [
      { id: 'e1', source: 'i1', sourceHandle: 'image', target: 'v', targetHandle: 'image' },
      { id: 'ep', source: 'p', sourceHandle: 'prompt', target: 'v', targetHandle: 'prompt' },
    ], opts).valid).toBe(true);

    // Valid Ref-only (2 refs)
    expect(validateGraph([imgNode('i1'), imgNode('i2'), promptNode, i2vNode], [
      { id: 'e1', source: 'i1', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'e2', source: 'i2', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'ep', source: 'p', sourceHandle: 'prompt', target: 'v', targetHandle: 'prompt' },
    ], opts).valid).toBe(true);

    // Missing both Start and Ref
    const missing = validateGraph([promptNode, i2vNode], [
      { id: 'ep', source: 'p', sourceHandle: 'prompt', target: 'v', targetHandle: 'prompt' },
    ], opts);
    expect(missing.valid).toBe(false);
    expect(missing.errors.some((e) => e.code === 'MISSING_REQUIRED_INPUT')).toBe(true);

    // Conflicting Start + Ref
    const conflict = validateGraph([imgNode('i1'), imgNode('i2'), promptNode, i2vNode], [
      { id: 'e1', source: 'i1', sourceHandle: 'image', target: 'v', targetHandle: 'image' },
      { id: 'e2', source: 'i2', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'ep', source: 'p', sourceHandle: 'prompt', target: 'v', targetHandle: 'prompt' },
    ], opts);
    expect(conflict.valid).toBe(false);
    expect(conflict.errors.some((e) => e.code === 'CONFLICTING_IMAGE_INPUTS')).toBe(true);

    // Over 3 Refs
    const tooMany = validateGraph([imgNode('i1'), imgNode('i2'), imgNode('i3'), imgNode('i4'), promptNode, i2vNode], [
      { id: 'e1', source: 'i1', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'e2', source: 'i2', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'e3', source: 'i3', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'e4', source: 'i4', sourceHandle: 'image', target: 'v', targetHandle: 'references' },
      { id: 'ep', source: 'p', sourceHandle: 'prompt', target: 'v', targetHandle: 'prompt' },
    ], opts);
    expect(tooMany.valid).toBe(false);
    expect(tooMany.errors.some((e) => e.code === 'REFERENCE_LIMIT_EXCEEDED')).toBe(true);
  });

  it('dispatches kind="i2v" with startImage when Start port is connected', async () => {
    const adapter = makeAdapter();
    const executor = new ImageToVideoExecutor({ adapter });
    await executor.execute(makeContext({
      image: mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'img-start', projectId: 'proj-1' }),
      prompt: textValue('Gentle camera push in'),
    }));
    expect(adapter.generate).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'i2v',
      startImage: { mediaId: 'img-start' },
    }), expect.anything());
  });

  it('dispatches kind="reference" with deduplicated imageRefs when Ref port is connected', async () => {
    const adapter = makeAdapter();
    const executor = new ImageToVideoExecutor({ adapter });
    await executor.execute(makeContext({
      references: [
        mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'char-tam', projectId: 'proj-1' }),
        mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'char-but', projectId: 'proj-1' }),
      ],
      prompt: textValue('Tam and But converse in the sunlit courtyard'),
    }));
    expect(adapter.generate).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'reference',
      imageRefs: [
        { mediaId: 'char-tam', imageUsageType: 'IMAGE_USAGE_TYPE_ASSET' },
        { mediaId: 'char-but', imageUsageType: 'IMAGE_USAGE_TYPE_ASSET' },
      ],
    }), expect.anything());
  });

  it('maps Omni abra_i2v_* usageKey to abra_r2v_* when Ref port is connected', async () => {
    const adapter = makeAdapter();
    const executor = new ImageToVideoExecutor({ adapter });
    await executor.execute(makeContext(
      {
        references: [
          mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'char-tam', projectId: 'proj-1' }),
        ],
        prompt: textValue('Tam walks across the courtyard'),
      },
      { model: 'Omni 1.2 Flash', usageKey: 'abra_i2v_8s', duration: '10 seconds' },
    ));
    expect(adapter.generate).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'reference',
      modelKey: 'abra_r2v_10s',
    }), expect.anything());
  });

  it('rejects conflicting Start + Ref or cross-project Ref before submitting to provider', async () => {
    const adapter = makeAdapter();
    const executor = new ImageToVideoExecutor({ adapter });

    await expect(executor.execute(makeContext({
      image: mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'img-start', projectId: 'proj-1' }),
      references: [mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'char-tam', projectId: 'proj-1' })],
      prompt: textValue('Invalid dual mode'),
    }))).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await expect(executor.execute(makeContext({
      references: [mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', mediaId: 'char-tam', projectId: 'other-proj' })],
      prompt: textValue('Cross-project ref'),
    }))).rejects.toMatchObject({ code: 'PROJECT_ISOLATION' });

    expect(adapter.generate).not.toHaveBeenCalled();
  });
});
