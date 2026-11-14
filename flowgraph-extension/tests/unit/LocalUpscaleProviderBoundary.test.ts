import { describe, expect, it } from 'vitest';
import { ImageToVideoExecutor } from '../../src/runtime/executors/ImageToVideoExecutor';

describe('FlowGraph local-upscale → provider boundary', () => {
  const image = { type: 'image' as const, value: {
    mediaId: 'image-idb:754a8109-c8f6-4c02-b08d-aa464015d409',
    projectId: 'project-1', type: 'IMAGE' as const,
  }};
  const ctx = {
    nodeId: 'i2v-after-upscale', runId: 'run-test',
    inputs: { image },
    config: { model: 'Omni 1.2 Flash', prompt: 'Animate this image' },
    context: { activeProject: { projectId: 'project-1' }, throwIfAborted() {} },
  } as any;
  it('accepts local image input as an I2V candidate; exact upload is deferred until execute', () => {
    const executor = new ImageToVideoExecutor({ adapter: {} as any });
    expect(executor.validate(ctx)).toMatchObject({ valid: true });
  });
  it('fails closed if the local artifact is unavailable; never submits an image-idb ID to Flow', async () => {
    let called = false;
    const executor = new ImageToVideoExecutor({ adapter: {
      generate() { called = true; throw Error('Must never call Flow with a local artifact'); },
      uploadImage() { called = true; throw Error('Must not upload without verified source bytes'); },
    } as any });
    await expect(executor.execute(ctx)).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(called).toBe(false);
  });
});
