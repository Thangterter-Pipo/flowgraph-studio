import { describe, expect, it, vi } from 'vitest';
import { ImageUpscaleExecutor } from '../../src/runtime/executors/ImageUpscaleExecutor';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';

const source = { mediaId: 'image-source-1', projectId: 'project-1', type: 'IMAGE' as const, previewUrl: 'https://example.com/source.jpg' };
const context = (targetResolution: string): NodeExecutionContext => ({
  runId: 'test-run',
  nodeId: 'upscale-node',
  inputs: { image: { type: 'image', value: source } },
  config: { targetResolution },
  context: { activeProject: { projectId: 'project-1' }, throwIfAborted: vi.fn() } as any,
});

describe('Flow image 1K original output', () => {
  it('preserves the source media instead of submitting an upscale request', async () => {
    const adapter = { generate: vi.fn() } as unknown as GoogleFlowAdapter;
    const executor = new ImageUpscaleExecutor({ adapter });
    const c = context('1K');
    expect(executor.validate(c).valid).toBe(true);
    const output = await executor.execute(c);
    expect(output.outputs.image.type).toBe('image');
    expect((output.outputs.image.value as any).mediaId).toBe(source.mediaId);
    expect(output.result?.mediaId).toBe(source.mediaId);
    expect(adapter.generate).not.toHaveBeenCalled();
  });
  it.each(['1K', '2K', '4K'])('accepts image resolution %s', (resolution) => {
    const adapter = { generate: vi.fn() } as unknown as GoogleFlowAdapter;
    const executor = new ImageUpscaleExecutor({ adapter });
    expect(executor.validate(context(resolution)).valid).toBe(true);
  });
});
