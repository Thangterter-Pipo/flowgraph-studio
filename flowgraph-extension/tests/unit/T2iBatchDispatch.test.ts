import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowUiMutex } from '../../src/background/FlowUiLease';
import { createT2iBatchDispatch } from '../../src/background/t2iBatchDispatch';
import { resetGenerationAbortState, markGenerationAborted, getGenerationFlight } from '../../src/shared/generationAbort';
import { FlowBatchRpcError } from '../../src/adapters/google-flow/batch/FlowBatchProtocol';
import { FlowBatchPageTransportError } from '../../src/background/FlowBatchPageTransport';

// modelLabel is required since collections run through the Flow UI binder (2026-11-05).
const payload = { kind: 't2i' as const, batchCount: 2, projectId: 'p', modelKey: 'NARWHAL', modelLabel: 'Nano Banana 2', prompt: 'test' };
const images = [
  { mediaId: 'first', type: 'IMAGE' as const, projectId: 'p' },
  { mediaId: 'second', type: 'IMAGE' as const, projectId: 'p' },
];

afterEach(() => resetGenerationAbortState());

describe('T2I batch dispatcher', () => {
  it('blocks a valid x2 before provider submission without provider-attested project membership', async () => {
    const submit = vi.fn(async () => images);
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), { submit, cancel: vi.fn() });
    await expect(dispatch(payload, 'unverified')).rejects.toMatchObject({ code: 'BATCH_PROVENANCE_UNVERIFIED', retryable: false });
    expect(submit).not.toHaveBeenCalled();
  });
  it('does not expose provider detail in a failed batch response', async () => {
    const secret = 'SYNTHETIC_BEARER_DO_NOT_EXPOSE_123';
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), {
      submit: async () => { throw new FlowBatchRpcError('ogiZ0b', [13, secret]); },
      cancel: vi.fn(),
      providerProjectVerified: async () => true,
    });
    const error = await dispatch(payload, 'rpc-error').catch((value: unknown) => value) as Error & { code?: string; retryable?: boolean };
    expect(error.code).toBe('PROVIDER_ERROR');
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain(secret);
    expect(getGenerationFlight('rpc-error')).toBeUndefined();
  });
  it('never marks a multi-variant transport failure retryable', async () => {
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), {
      submit: async () => { throw new FlowBatchPageTransportError('NO_AT_TOKEN', 'pre-POST sibling failure'); },
      cancel: vi.fn(),
      providerProjectVerified: async () => true,
    });
    await expect(dispatch(payload, 'transport-failure')).rejects.toMatchObject({ code: 'NO_AT_TOKEN', retryable: false });
  });
  it('rejects invalid model and count before provider discovery', async () => {
    const submit = vi.fn(async () => images);
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), { submit, cancel: vi.fn(), providerProjectVerified: async () => true });
    await expect(dispatch({ ...payload, modelLabel: undefined }, 'bad')).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false });
    await expect(dispatch({ ...payload, modelKey: 'abra_t2v_8s' }, 'bad-model')).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false });
    await expect(dispatch({ ...payload, batchCount: 1 }, 'bad-count')).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false });
    expect(submit).not.toHaveBeenCalled();
  });

  it('serializes concurrent batch requests and returns both ordered images', async () => {
    let release!: () => void;
    let active = 0;
    let peak = 0;
    const submit = vi.fn(async () => {
      active += 1; peak = Math.max(peak, active);
      await new Promise<void>((resolve) => { release = resolve; });
      active -= 1;
      return images;
    });
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), { submit, cancel: vi.fn(), providerProjectVerified: async () => true });
    const first = dispatch(payload, 'first-request');
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const second = dispatch(payload, 'second-request');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(submit).toHaveBeenCalledTimes(1);
    release();
    expect((await first).images.map((image) => image.mediaId)).toEqual(['first', 'second']);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    release();
    await second;
    expect(peak).toBe(1);
  });

  it('cancels every returned image and never resolves success after Stop', async () => {
    let release!: (value: typeof images) => void;
    const submit = vi.fn(() => new Promise<typeof images>((resolve) => { release = resolve; }));
    const cancel = vi.fn(async (_project: string, _mediaId: string) => undefined);
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), { submit, cancel, providerProjectVerified: async () => true });
    const pending = dispatch(payload, 'stop-request');
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    markGenerationAborted('stop-request');
    release(images);
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(cancel.mock.calls.map(([, id]) => id)).toEqual(['first', 'second']);
  });

  it('honors Stop while provider membership verification is pending', async () => {
    let resolveVerification!: (value: boolean) => void;
    const cancel = vi.fn(async (_project: string, _mediaId: string) => undefined);
    const providerProjectVerified = vi.fn(() => new Promise<boolean>(resolve => { resolveVerification = resolve; }));
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), {
      submit: async () => images, cancel, providerProjectVerified,
    });
    const pending = dispatch(payload, 'stop-during-verification');
    await vi.waitFor(() => expect(providerProjectVerified).toHaveBeenCalledOnce());
    markGenerationAborted('stop-during-verification');
    resolveVerification(false);
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED', retryable: false });
    expect(cancel.mock.calls.map(([, id]) => id)).toEqual(['first', 'second']);
  });

  it('sanitizes a thrown membership lookup error after submission', async () => {
    const secret = 'SYNTHETIC_SIGNED_URL_DO_NOT_EXPOSE';
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), {
      submit: async () => images,
      cancel: vi.fn(),
      providerProjectVerified: async () => { throw new Error(secret); },
    });
    const error = await dispatch(payload, 'lookup-failure').catch((value: unknown) => value) as Error & { code?: string; retryable?: boolean };
    expect(error.code).toBe('BATCH_PROVENANCE_UNVERIFIED');
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain(secret);
    expect(getGenerationFlight('lookup-failure')).toBeUndefined();
  });

  it('returns CANCELLED and cancels known images when lookup throws after Stop', async () => {
    let rejectLookup!: (reason: Error) => void;
    const cancel = vi.fn(async (_project: string, _mediaId: string) => undefined);
    const lookup = vi.fn(() => new Promise<boolean>((_resolve, reject) => { rejectLookup = reject; }));
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), {
      submit: async () => images, cancel, providerProjectVerified: lookup,
    });
    const pending = dispatch(payload, 'lookup-stop');
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce());
    markGenerationAborted('lookup-stop');
    rejectLookup(new Error('private provider detail'));
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED', retryable: false });
    expect(cancel.mock.calls.map(([, id]) => id)).toEqual(['first', 'second']);
  });

  it('does not return a success response for duplicate or cross-project batch media', async () => {
    for (const bad of [
      [images[0], images[0]],
      [images[0], { ...images[1], projectId: 'other' }],
      images.slice(0, 1),
    ]) {
      const dispatch = createT2iBatchDispatch(new FlowUiMutex(), { submit: async () => bad, cancel: vi.fn(), providerProjectVerified: async () => true });
      await expect(dispatch(payload, crypto.randomUUID())).rejects.toMatchObject({ code: 'BATCH_PROTOCOL_ERROR', retryable: false });
    }
  });

  it('rejects a partial result and cleans the terminal generation state', async () => {
    const dispatch = createT2iBatchDispatch(new FlowUiMutex(), {
      submit: async () => images.slice(0, 1), cancel: vi.fn(), providerProjectVerified: async () => true,
    });
    await expect(dispatch(payload, 'partial-request')).rejects.toMatchObject({ code: 'BATCH_PROTOCOL_ERROR' });
    expect(getGenerationFlight('partial-request')).toBeUndefined();
  });
});
