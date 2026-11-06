import { describe, expect, it, vi } from 'vitest';
import { TextToImageExecutor } from '../../src/runtime/executors/TextToImageExecutor';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

function executionContext(signal?: AbortSignal) {
  return new ExecutionContext({
    runId: 'run-1',
    workflowId: 'wf-1',
    activeProject: { projectId: 'proj-1', projectName: 'P', selectedAt: new Date().toISOString() },
    account: { state: 'CONNECTED', email: 't@example.com' },
    flow: { state: 'READY', projectId: 'proj-1' },
    abortSignal: signal,
  });
}

function createContext(
  signal?: AbortSignal,
  overrides?: Partial<NodeExecutionContext>,
): NodeExecutionContext {
  return {
    runId: 'run-1',
    nodeId: 'node-t2i',
    inputs: {
      prompt: { type: 'text', value: 'a paper boat on a lake' },
    },
    config: {
      model: 'Nano Banana 2',
      usageKey: 'NARWHAL',
      aspectRatio: '16:9 (Landscape)',
    },
    context: executionContext(signal),
    ...overrides,
  };
}

describe('TextToImageExecutor', () => {
  it('returns ordered x2 images without inventing a scalar image result', async () => {
    const generate = vi.fn();
    const generateBatch = vi.fn(async () => [
      { mediaId: 'first', type: 'IMAGE' as const, projectId: 'proj-1' },
      { mediaId: 'second', type: 'IMAGE' as const, projectId: 'proj-1' },
    ]);
    const executor = new TextToImageExecutor({ adapter: { generate, generateBatch } as unknown as GoogleFlowAdapter });
    const ctx = createContext(undefined, { config: { ...createContext().config, batchCount: '2' } });
    expect(executor.validate(ctx).valid).toBe(true);
    const output = await executor.execute(ctx);
    expect(output.outputs.image).toBeUndefined();
    expect(Array.isArray(output.outputs.images)).toBe(true);
    const images = output.outputs.images;
    if (!Array.isArray(images)) throw new Error('Expected an image collection');
    expect(images.map((item) => (item.value as { mediaId: string }).mediaId)).toEqual(['first', 'second']);
    expect(output.result).toBeUndefined();
    expect(generateBatch).toHaveBeenCalledWith(expect.objectContaining({ kind: 't2i', batchCount: 2, projectId: 'proj-1' }), expect.anything());
    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects an incomplete x2 batch without publishing a partial output', async () => {
    const generateBatch = vi.fn(async () => [{ mediaId: 'first', type: 'IMAGE' as const, projectId: 'proj-1' }]);
    const executor = new TextToImageExecutor({ adapter: { generate: vi.fn(), generateBatch } as unknown as GoogleFlowAdapter });
    await expect(executor.execute(createContext(undefined, { config: { ...createContext().config, batchCount: '2' } })))
      .rejects.toMatchObject({ retryable: false });
  });

  it('rejects a malformed batch payload with a safe non-retryable runtime error', async () => {
    const generateBatch = vi.fn(async () => ({ images: 'SYNTHETIC_SIGNED_URL_DO_NOT_EXPOSE' }));
    const executor = new TextToImageExecutor({ adapter: { generate: vi.fn(), generateBatch } as unknown as GoogleFlowAdapter });
    const error = await executor.execute(createContext(undefined, {
      config: { ...createContext().config, batchCount: '2' },
    })).catch((value: unknown) => value) as RuntimeError;
    expect(error).toBeInstanceOf(RuntimeError);
    expect(error.code).toBe('MEDIA_FAILED');
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain('SYNTHETIC_SIGNED_URL_DO_NOT_EXPOSE');
  });

  it('keeps batch provenance and cancellation fail-closed without exposing an adapter error body', async () => {
    for (const [cause, expectedCode] of [
      [Object.assign(new Error('Membership could not be verified.'), { code: 'BATCH_PROVENANCE_UNVERIFIED', retryable: false }), 'PROVIDER_ERROR'],
      [Object.assign(new Error('Generation aborted'), { code: 'CANCELLED', retryable: false }), 'CANCELLED'],
      [new Error('SYNTHETIC_SIGNED_URL_DO_NOT_EXPOSE'), 'PROVIDER_ERROR'],
    ] as const) {
      const executor = new TextToImageExecutor({ adapter: {
        generate: vi.fn(), generateBatch: vi.fn(async () => { throw cause; }),
      } as unknown as GoogleFlowAdapter });
      const error = await executor.execute(createContext(undefined, {
        config: { ...createContext().config, batchCount: '2' },
      })).catch((value: unknown) => value) as RuntimeError;
      expect(error.code).toBe(expectedCode);
      expect(error.retryable).toBe(false);
      expect(error.message).not.toContain('SYNTHETIC_SIGNED_URL_DO_NOT_EXPOSE');
      expect(error.message).not.toContain('BATCH_PROVENANCE_UNVERIFIED');
    }
  });
  it('preserves payload, model, and project isolation on generate', async () => {
    const generate = vi.fn(async () => ({
      mediaId: 'img-ok',
      type: 'IMAGE' as const,
      projectId: 'proj-1',
      previewUrl: 'https://cdn.example/img-ok',
    }));
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = new TextToImageExecutor({ adapter });
    const output = await executor.execute(createContext());

    expect(generate).toHaveBeenCalledWith(expect.objectContaining({
      kind: 't2i',
      projectId: 'proj-1',
      prompt: 'a paper boat on a lake',
      modelKey: 'NARWHAL',
      aspectRatio: '16:9 (Landscape)',
    }), expect.anything());
    expect(output.result?.mediaId).toBe('img-ok');
    const image = output.outputs.image;
    if (!image || Array.isArray(image)) throw new Error('Expected a scalar image');
    expect((image.value as { mediaId: string }).mediaId).toBe('img-ok');
  });

  it.each(['2', '3', '4', '0', '-1', '1.5', 'invalid'])('rejects unsupported batch %s when batch adapter is unavailable', async (batchCount) => {
    const generate = vi.fn();
    const executor = new TextToImageExecutor({ adapter: { generate } as unknown as GoogleFlowAdapter });
    const ctx = createContext(undefined, { config: {
      ...createContext().config,
      batchCount,
    } });
    expect(executor.validate(ctx)).toMatchObject({ valid: false });
    await expect(executor.execute(ctx)).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false, message: expect.stringContaining('BATCH_OUTPUT_NOT_SUPPORTED') });
    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects a reference from another project before generate', async () => {
    const generate = vi.fn();
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = new TextToImageExecutor({ adapter });
    const ctx = createContext(undefined, {
      inputs: {
        prompt: { type: 'text', value: 'a paper boat on a lake' },
        references: {
          type: 'image',
          value: { mediaId: 'ref-1', projectId: 'other-proj', type: 'IMAGE' },
        },
      },
    });
    await expect(executor.execute(ctx)).rejects.toBeInstanceOf(RuntimeError);
    expect(generate).not.toHaveBeenCalled();
  });

  it('aborts a pending generate without returning success and tracks only a real mediaId', async () => {
    const abort = new AbortController();
    const generate = vi.fn((_payload, options?: { onMediaId?: (id: string) => void }) => {
      options?.onMediaId?.('t2i-media-real');
      return new Promise(() => undefined);
    });
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = new TextToImageExecutor({ adapter });
    const ctx = createContext(abort.signal);
    const started = Date.now();
    const pending = executor.execute(ctx, abort.signal);
    await new Promise((resolve) => setTimeout(resolve, 20));
    abort.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(Date.now() - started).toBeLessThan(800);
    expect(ctx.context.activeMediaIds).toEqual(['t2i-media-real']);
  });

  it('does not track or fabricate a mediaId when the provider never reports one', async () => {
    const abort = new AbortController();
    const generate = vi.fn(() => new Promise(() => undefined));
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = new TextToImageExecutor({ adapter });
    const ctx = createContext(abort.signal);
    const pending = executor.execute(ctx, abort.signal);
    await new Promise((resolve) => setTimeout(resolve, 20));
    abort.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(ctx.context.activeMediaIds).toEqual([]);
  });

  it('never returns success if generate resolves after abort', async () => {
    const abort = new AbortController();
    let finish: ((value: unknown) => void) | undefined;
    const generate = vi.fn(() => new Promise((resolve) => {
      finish = resolve;
    }));
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = new TextToImageExecutor({ adapter });
    const ctx = createContext(abort.signal);
    const pending = executor.execute(ctx, abort.signal);
    await new Promise((resolve) => setTimeout(resolve, 20));
    abort.abort();
    finish?.({
      mediaId: 't2i-late-success',
      type: 'IMAGE',
      projectId: 'proj-1',
      previewUrl: 'https://cdn.example/late',
    });
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
