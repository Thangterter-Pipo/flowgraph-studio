import { describe, expect, it } from 'vitest';
import { ImageCollectionSelectExecutor } from '../../src/runtime/executors/ImageCollectionSelectExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';

const project = { projectId: 'p-1', projectName: 'P', selectedAt: new Date().toISOString() };
const context = (input: unknown, index = '0') => ({
  runId: 'run', nodeId: 'select', inputs: { images: input as never }, config: { index },
  context: { activeProject: project, aborted: false, throwIfAborted() {} } as never,
});

describe('ImageCollectionSelectExecutor', () => {
  it('selects the requested ordered image and preserves provenance', async () => {
    const executor = new ImageCollectionSelectExecutor();
    const first = mediaValue({ provider: 'GOOGLE_FLOW', mediaId: 'first', type: 'IMAGE', projectId: 'p-1' });
    const second = mediaValue({ provider: 'GOOGLE_FLOW', mediaId: 'second', type: 'IMAGE', projectId: 'p-1' });
    const output = await executor.execute(context([first, second], '1'));
    expect(output.outputs.image).toMatchObject({ type: 'image', value: { mediaId: 'second', projectId: 'p-1' } });
  });

  it.each(['-1', '2', '1.5', 'not-a-number'])('rejects invalid index %s without selecting a fallback', async (index) => {
    const executor = new ImageCollectionSelectExecutor();
    const image = mediaValue({ provider: 'GOOGLE_FLOW', mediaId: 'only', type: 'IMAGE', projectId: 'p-1' });
    await expect(executor.execute(context([image], index))).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false });
  });

  it.each(['', '  ', null])('rejects missing index %s rather than selecting image zero', async (index) => {
    const executor = new ImageCollectionSelectExecutor();
    const image = mediaValue({ provider: 'GOOGLE_FLOW', mediaId: 'only', type: 'IMAGE', projectId: 'p-1' });
    const ctx = context([image], '0');
    ctx.config.index = index as string;
    await expect(executor.execute(ctx)).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false });
  });
});
