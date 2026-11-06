import { describe, expect, it, vi } from 'vitest';
import { resolveExtendRequestModel, EXTEND_DEFAULT_USAGE_KEY, EXTEND_DEFAULT_MODEL_LABEL } from '../../src/shared/extendModelPolicy';
import { ExtendVideoExecutor } from '../../src/runtime/executors/ExtendVideoExecutor';
import { PreviewExecutor } from '../../src/runtime/executors/PreviewExecutor';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

const PROJECT = '729eaa19-1c85-4cfc-89c3-5f86de2dffc5';
const SOURCE = '1e08f4c9-6e14-4a19-894f-d6799541f859';

describe('Extend request model maps to Flow\'s Lite extension model', () => {
  it('maps a "Veo 3.1 - Fast" node (and its T2V usage key) to veo_3_1_extension_lite', () => {
    expect(resolveExtendRequestModel({ model: 'Veo 3.1 - Fast', usageKey: 'veo_3_1_t2v_fast' }, 'Extend Forward'))
      .toEqual({ modelKey: EXTEND_DEFAULT_USAGE_KEY, modelLabel: EXTEND_DEFAULT_MODEL_LABEL });
    expect(resolveExtendRequestModel({ model: 'Veo Fast' }, 'Extend Forward').modelKey).toBe('veo_3_1_extension_lite');
    expect(resolveExtendRequestModel({}, 'Extend Forward').modelKey).toBe('veo_3_1_extension_lite');
  });
  it('keeps the node model for Edit Video and non-Veo models', () => {
    expect(resolveExtendRequestModel({ model: 'Veo 3.1 - Fast' }, 'Edit Video')).toEqual({ modelKey: 'Veo 3.1 - Fast', modelLabel: 'Veo 3.1 - Fast' });
    expect(resolveExtendRequestModel({ model: 'Omni 1.1 Flash' }, 'Extend Forward').modelKey).toBe('Omni 1.1 Flash');
  });
  it('ExtendVideoExecutor submits the Lite extension key with the source clip as videoInput', async () => {
    const generate = vi.fn().mockResolvedValue({
      mediaId: 'b41fd23c-e1da-402c-81d3-ac8d5705b057', projectId: PROJECT, type: 'VIDEO', completedViaUi: true,
      previewUrl: 'https://flow-content.google/video/x',
    });
    const adapter = { generate, waitForMedia: vi.fn() } as any;
    const executor = new ExtendVideoExecutor({ adapter });
    const ctx = {
      runId: 'r', nodeId: 'ext',
      inputs: { video: { type: 'video', value: { mediaId: SOURCE, projectId: PROJECT, type: 'VIDEO' } }, prompt: { type: 'text', value: 'rise' } },
      config: { model: 'Veo 3.1 - Fast', mode: 'Extend Forward' },
      context: { activeProject: { projectId: PROJECT }, throwIfAborted: vi.fn() },
    } as unknown as NodeExecutionContext;
    await executor.execute(ctx);
    const payload = generate.mock.calls[0][0];
    expect(payload.kind).toBe('extend');
    expect(payload.modelKey).toBe('veo_3_1_extension_lite');
    expect(payload.modelLabel).toMatch(/Lite/);
    expect(payload.videoInput).toEqual({ mediaId: SOURCE });
  });
});

describe('Preview never waits or fails', () => {
  it('passes media through immediately even when preview resolution would hang', async () => {
    const adapter = { resolvePreviewUrl: vi.fn(() => new Promise(() => {})) } as any;
    const executor = new PreviewExecutor({ adapter });
    const ctx = {
      runId: 'r', nodeId: 'pv',
      inputs: { media: { type: 'video', value: { mediaId: SOURCE, projectId: PROJECT, type: 'VIDEO' } } },
      config: {},
      context: { activeProject: { projectId: PROJECT }, throwIfAborted: vi.fn() },
    } as unknown as NodeExecutionContext;
    const out = await executor.execute(ctx);
    expect(adapter.resolvePreviewUrl).not.toHaveBeenCalled();
    expect((out.outputs.media.value as any).mediaId).toBe(SOURCE);
    expect(out.result).toMatchObject({ type: 'video', mediaId: SOURCE, projectId: PROJECT });
  });
});
