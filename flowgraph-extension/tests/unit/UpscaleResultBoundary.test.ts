import { describe, expect, it, vi } from 'vitest';
import { ImageUpscaleExecutor } from '../../src/runtime/executors/ImageUpscaleExecutor';
import { VideoUpscaleExecutor } from '../../src/runtime/executors/VideoUpscaleExecutor';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';
import { PollManager } from '../../src/runtime/PollManager';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import { generateCancellable } from '../../src/runtime/executors/generateCancellable';

// Deliberately malformed adapter replies, not live-provider acceptance fixtures.
const makeContext = (type: 'IMAGE' | 'VIDEO'): NodeExecutionContext => ({
  nodeId: 'upscale', runId: 'test-run',
  config: { targetResolution: type === 'IMAGE' ? '2K' : '1080p' },
  inputs: {
    [type === 'IMAGE' ? 'image' : 'video']: {
      type: type === 'IMAGE' ? 'image' : 'video',
      value: { provider: 'GOOGLE_FLOW', mediaId: 'source', projectId: 'test-project', type },
    },
  },
  context: new ExecutionContext({
    runId: 'test-run', workflowId: 'test-workflow',
    activeProject: { projectId: 'test-project', projectName: 'Test', selectedAt: '2026-01-01' },
    account: { state: 'CONNECTED' }, flow: { state: 'READY', projectId: 'test-project' },
  }),
});

// Local synthetic lifecycle checks only; no live-provider acceptance claim.
describe('R25b synthetic Image lifecycle', () => {
  it.each(['success', 'error'] as const)('releases callback ID after %s', async outcome => {
    const ctx = makeContext('IMAGE');
    const mediaId = `tracked-image-${outcome}`;
    const adapter = { generate: vi.fn().mockImplementation(async (_payload, options) => {
      options.onMediaId(mediaId);
      expect(ctx.context.activeMediaIds).toEqual([mediaId]);
      if (outcome === 'error') throw new RuntimeError('MEDIA_FAILED', 'Synthetic rejection');
      return { mediaId, projectId: 'test-project', type: 'IMAGE' };
    }) } as unknown as GoogleFlowAdapter;
    const pending = new ImageUpscaleExecutor({ adapter }).execute(ctx);
    if (outcome === 'error') await expect(pending).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    else await expect(pending).resolves.toHaveProperty('outputs.image');
    expect(ctx.context.activeMediaIds).toEqual([]);
  });
});

describe('R25b synthetic request ownership', () => {
  for (const type of ['IMAGE', 'VIDEO'] as const) {
    const reply = { mediaId: 'tracked-video-fastpath', projectId: 'test-project', type, completedViaUi: true };
    const executorFor = (generate: ReturnType<typeof vi.fn>) => {
      const adapter = { generate } as unknown as GoogleFlowAdapter;
      return type === 'IMAGE' ? new ImageUpscaleExecutor({ adapter }) : new VideoUpscaleExecutor({ adapter });
    };
    it.each(['ui', 'preview', 'reject', 'invalid'])(`${type} releases fastpath/error callback %s`, async mode => {
      const ctx = makeContext(type);
      const generate = vi.fn().mockImplementation(async (_payload, options) => {
        options.onMediaId(reply.mediaId);
        if (mode === 'reject') throw new RuntimeError('MEDIA_FAILED', 'Synthetic failure');
        return { ...reply, completedViaUi: mode === 'ui', previewUrl: mode === 'preview' ? 'https://example.test/synthetic' : undefined,
          projectId: mode === 'invalid' ? 'foreign' : reply.projectId };
      });
      const pending = executorFor(generate).execute(ctx);
      if (mode === 'reject' || mode === 'invalid') await expect(pending).rejects.toBeInstanceOf(RuntimeError);
      else await pending;
      expect(ctx.context.activeMediaIds).toEqual([]);
    });
    it(`${type} preserves preexisting and concurrent unrelated IDs with duplicate callbacks`, async () => {
      const ctx = makeContext(type);
      ctx.context.trackMediaJob('preexisting');
      let finish!: () => void;
      const generate = vi.fn().mockImplementation(async (_payload, options) => {
        options.onMediaId('owned-one');
        options.onMediaId('owned-one');
        options.onMediaId('owned-two');
        await new Promise<void>(resolve => { finish = resolve; });
        return reply;
      });
      const pending = executorFor(generate).execute(ctx);
      ctx.context.trackMediaJob('concurrent-unrelated');
      expect(ctx.context.activeMediaIds).toEqual(['preexisting', 'owned-one', 'owned-two', 'concurrent-unrelated']);
      finish();
      await pending;
      expect(ctx.context.activeMediaIds).toEqual(['preexisting', 'concurrent-unrelated']);
      ctx.context.completeMediaJob('preexisting');
      ctx.context.completeMediaJob('concurrent-unrelated');
    });
    it(`${type} never owns a preexisting same ID, even after its owner releases it`, async () => {
      const ctx = makeContext(type);
      ctx.context.trackMediaJob(reply.mediaId);
      let report!: (id: string) => void;
      const generate = vi.fn().mockImplementation(async (_payload, options) => {
        report = options.onMediaId;
        report(reply.mediaId);
        return reply;
      });
      await executorFor(generate).execute(ctx);
      expect(ctx.context.activeMediaIds).toEqual([reply.mediaId]);
      ctx.context.completeMediaJob(reply.mediaId);
      report(reply.mediaId);
      expect(ctx.context.activeMediaIds).toEqual([]);
    });
    it.each(['success', 'reject'] as const)(`${type} cancellation ignores late callback and %s`, async late => {
      const ctx = makeContext(type);
      const abort = new AbortController();
      let report!: (id: string) => void;
      let resolve!: (value: unknown) => void;
      let reject!: (error: unknown) => void;
      const generate = vi.fn().mockImplementation((_payload, options) => {
        report = options.onMediaId;
        report('pending-real-media');
        return new Promise((yes, no) => { resolve = yes; reject = no; });
      });
      const pending = executorFor(generate).execute(ctx, abort.signal);
      const cancelled = expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
      expect(ctx.context.activeMediaIds).toEqual(['pending-real-media']);
      abort.abort();
      await cancelled;
      expect(ctx.context.activeMediaIds).toEqual([]);
      report('late-real-media');
      if (late === 'success') resolve(reply);
      else reject(new Error('Synthetic late rejection'));
      await new Promise(done => setTimeout(done, 0));
      expect(ctx.context.activeMediaIds).toEqual([]);
    });
  }
  it('VIDEO no-callback polling retains validated ID until terminal settlement', async () => {
    const ctx = makeContext('VIDEO');
    const media = { mediaId: 'poll-real-id', projectId: 'test-project', type: 'VIDEO' };
    let finish!: (value: unknown) => void;
    const waitForMedia = vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const adapter = { generate: vi.fn().mockResolvedValue(media), waitForMedia } as unknown as GoogleFlowAdapter;
    const pending = new VideoUpscaleExecutor({ adapter }).execute(ctx);
    await vi.waitFor(() => expect(waitForMedia).toHaveBeenCalledOnce());
    expect(ctx.context.activeMediaIds).toEqual(['poll-real-id']);
    expect(waitForMedia).toHaveBeenCalledWith({ projectId: 'test-project', mediaId: 'poll-real-id', mediaType: 'VIDEO' });
    finish({ status: 'SUCCESSFUL', media });
    await pending;
    expect(ctx.context.activeMediaIds).toEqual([]);
  });
  it.each([false, true])('generateCancellable without optional tracker retains default behavior, adapter callback=%s', async callback => {
    const ctx = makeContext('IMAGE').context;
    const media = { mediaId: 'default-id', projectId: 'test-project', type: 'IMAGE' };
    const adapter = { generate: vi.fn().mockImplementation(async (_payload, options) => {
      if (callback) options.onMediaId(media.mediaId);
      return media;
    }) } as unknown as GoogleFlowAdapter;
    await expect(generateCancellable(adapter, { kind: 'imageUpscale', projectId: 'test-project', modelKey: 'GEM_PIX_2_UPSAMPLE_2K' }, ctx)).resolves.toEqual(media);
    expect(ctx.activeMediaIds).toEqual(callback ? ['default-id'] : []);
    ctx.completeMediaJob('default-id');
  });
});

describe('Upscale reply admission', () => {
  for (const type of ['IMAGE', 'VIDEO'] as const) {
    const reply = { mediaId: 'output', projectId: 'test-project', type, previewUrl: 'https://example.test/output' };
    const executorFor = (generate: ReturnType<typeof vi.fn>) => {
      const adapter = { generate } as unknown as GoogleFlowAdapter;
      return type === 'IMAGE' ? new ImageUpscaleExecutor({ adapter }) : new VideoUpscaleExecutor({ adapter });
    };
    it.each(['resolution', 'empty', 'multiple', 'missing', 'inner-type', 'inner-project', 'bad-id'])(`${type} preflights %s`, async defect => {
      const ctx = makeContext(type);
      const port = type === 'IMAGE' ? 'image' : 'video';
      const input = ctx.inputs[port];
      if (defect === 'resolution') ctx.config.targetResolution = '8K';
      if (defect === 'empty') ctx.inputs[port] = [];
      if (defect === 'multiple') ctx.inputs[port] = [input, input].flat();
      if (defect === 'missing') ctx.inputs = {};
      if (defect.startsWith('inner-') || defect === 'bad-id') {
        ctx.inputs[port] = { type: port, value: {
          mediaId: defect === 'bad-id' ? 12 : 'source',
          projectId: defect === 'inner-project' ? 'foreign' : 'test-project',
          type: defect === 'inner-type' ? 'INVALID' : type,
        } };
      }
      const generate = vi.fn().mockResolvedValue(reply);
      const executor = executorFor(generate);
      expect(executor.validate(ctx).valid).toBe(false);
      await expect(executor.execute(ctx)).rejects.toBeInstanceOf(RuntimeError);
      expect(generate).not.toHaveBeenCalled();
    });
    it.each(type === 'IMAGE'
      ? [undefined, '2K', '4K', 'UPSAMPLE_IMAGE_RESOLUTION_2K', 'UPSAMPLE_IMAGE_RESOLUTION_4K']
      : [undefined, '1080p', '4K', 'UPSAMPLE1080', 'UPSAMPLE4K'])(`${type} retains singleton and resolution mapping %s`, async targetResolution => {
      const ctx = makeContext(type);
      const port = type === 'IMAGE' ? 'image' : 'video';
      ctx.inputs[port] = [ctx.inputs[port]].flat();
      ctx.config = { targetResolution };
      const generate = vi.fn().mockResolvedValue(reply);
      await executorFor(generate).execute(ctx);
      const is4k = targetResolution?.endsWith('4K');
      expect(generate.mock.calls[0][0]).toMatchObject(type === 'IMAGE' ? {
        targetResolution: is4k ? 'UPSAMPLE_IMAGE_RESOLUTION_4K' : 'UPSAMPLE_IMAGE_RESOLUTION_2K',
        modelKey: is4k ? 'GEM_PIX_2_UPSAMPLE_4K' : 'GEM_PIX_2_UPSAMPLE_2K',
      } : {
        targetResolution: is4k ? '4K' : '1080p',
        modelKey: is4k ? 'veo_3_1_upsampler_4k' : 'veo_3_1_upsampler_1080p',
      });
    });
    it(`${type} checks preaborted supplied signal independently`, async () => {
      const abort = new AbortController();
      abort.abort();
      const generate = vi.fn().mockResolvedValue(reply);
      await expect(executorFor(generate).execute(makeContext(type), abort.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
      expect(generate).not.toHaveBeenCalled();
    });
    it(`${type} rechecks supplied signal after adapter settlement`, async () => {
      const abort = new AbortController();
      const generate = vi.fn().mockImplementation(() => {
        queueMicrotask(() => queueMicrotask(() => abort.abort()));
        return Promise.resolve(reply);
      });
      await expect(executorFor(generate).execute(makeContext(type), abort.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    });
    it.each(['AUTH_EXPIRED', 'CAPTCHA_REQUIRED', 'CANCELLED', 'TIMEOUT'] as const)(`${type} preserves structured %s`, async code => {
      const executor = executorFor(vi.fn().mockRejectedValue({ code, message: 'Synthetic failure', retryable: false }));
      await expect(executor.execute(makeContext(type))).rejects.toMatchObject({ code, retryable: false });
      expect(executor.retryable(new RuntimeError(code, 'Synthetic failure', { retryable: false }))).toBe(false);
    });
    it(`${type} never retries paid timeout but retains auth/captcha policy`, async () => {
      const executor = executorFor(vi.fn().mockRejectedValue(new RuntimeError('TIMEOUT', 'Synthetic timeout')));
      await expect(executor.execute(makeContext(type))).rejects.toMatchObject({ code: 'TIMEOUT', retryable: false });
      expect(executor.retryable(new RuntimeError('TIMEOUT', 'Synthetic timeout'))).toBe(false);
      expect(executor.retryable(new RuntimeError('AUTH_EXPIRED', 'Synthetic auth'))).toBe(true);
      expect(executor.retryable(new RuntimeError('CAPTCHA_REQUIRED', 'Synthetic captcha'))).toBe(true);
    });
    it.each([
      undefined, null, {}, { ...reply, projectId: undefined }, { ...reply, projectId: '  ' },
      { ...reply, mediaId: 12 }, { ...reply, mediaId: '  ' },
      { ...reply, mimeType: type === 'IMAGE' ? 'video/mp4' : 'image/png' },
      { ...reply, mimeType: '' }, { ...reply, mimeType: 12 },
    ])(`${type} rejects malformed synthetic reply %#`, async malformed => {
      await expect(executorFor(vi.fn().mockResolvedValue(malformed)).execute(makeContext(type)))
        .rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    });
    it.each([undefined, type === 'IMAGE' ? 'image/png' : 'video/webm'])(`${type} preserves optional metadata %s`, async mimeType => {
      const media = { ...reply, mediaId: ' output ', mimeType, fileName: 'synthetic-output' };
      const output = await executorFor(vi.fn().mockResolvedValue(media)).execute(makeContext(type));
      expect(Object.values(output.outputs)[0].value).toMatchObject(media);
      expect(output.result).toMatchObject({ mediaId: media.mediaId, projectId: media.projectId, mimeType, fileName: media.fileName });
    });
  }
  it.each([
    undefined, { mediaId: 'other', type: 'VIDEO', projectId: 'test-project' },
    { mediaId: 'output', type: 'IMAGE', projectId: 'test-project' },
    { mediaId: 'output', type: 'VIDEO' },
    { mediaId: 'output', type: 'VIDEO', projectId: 'test-project', mimeType: 'image/png' },
  ])('rejects malformed synthetic terminal media %#', async media => {
    const adapter = {
      generate: vi.fn().mockResolvedValue({ mediaId: 'output', type: 'VIDEO', projectId: 'test-project' }),
      waitForMedia: vi.fn().mockResolvedValue({ status: 'SUCCESSFUL', media }),
    } as unknown as GoogleFlowAdapter;
    await expect(new VideoUpscaleExecutor({ adapter }).execute(makeContext('VIDEO')))
      .rejects.toMatchObject({ code: 'MEDIA_FAILED' });
  });
  it.each(['success', 'reject'] as const)('cancels unresolved poll and observes late %s', async late => {
    let resolve!: (value: unknown) => void;
    let reject!: (reason: unknown) => void;
    const waitForMedia = vi.fn().mockImplementation(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
    const adapter = {
      generate: vi.fn().mockResolvedValue({ mediaId: 'output', type: 'VIDEO', projectId: 'test-project' }), waitForMedia,
    } as unknown as GoogleFlowAdapter;
    const abort = new AbortController();
    const ctx = makeContext('VIDEO');
    const pending = new VideoUpscaleExecutor({ adapter }).execute(ctx, abort.signal);
    const rejected = expect(pending).rejects.toMatchObject({ code: 'CANCELLED', retryable: false });
    await vi.waitFor(() => expect(waitForMedia).toHaveBeenCalledOnce());
    abort.abort();
    await rejected;
    expect(ctx.context.activeMediaIds).toEqual([]);
    if (late === 'success') resolve({ status: 'SUCCESSFUL', media: { mediaId: 'output', type: 'VIDEO', projectId: 'test-project' } });
    else reject({ code: 'AUTH_EXPIRED', message: 'Synthetic late failure', retryable: false });
    await new Promise(done => setTimeout(done, 0));
  }, 1000);
  it.each(['FAILED', 'CANCELED', 'UNKNOWN', 'ACTIVE'] as const)('never publishes non-success poll %s', async status => {
    const adapter = { generate: vi.fn().mockResolvedValue({ mediaId: 'output', type: 'VIDEO', projectId: 'test-project' }) } as unknown as GoogleFlowAdapter;
    const poller = new PollManager();
    vi.spyOn(poller, 'untilTerminal').mockResolvedValue({ status, data: { mediaId: 'output', type: 'VIDEO', projectId: 'test-project' } });
    await expect(new VideoUpscaleExecutor({ adapter, poller }).execute(makeContext('VIDEO'))).rejects.toMatchObject({
      code: status === 'CANCELED' ? 'CANCELLED' : status === 'UNKNOWN' ? 'TIMEOUT' : 'MEDIA_FAILED', retryable: false,
    });
  });
  it('preserves structured poll rejection', async () => {
    const adapter = {
      generate: vi.fn().mockResolvedValue({ mediaId: 'output', type: 'VIDEO', projectId: 'test-project' }),
      waitForMedia: vi.fn().mockRejectedValue({ code: 'AUTH_EXPIRED', message: 'Synthetic failure', retryable: false }),
    } as unknown as GoogleFlowAdapter;
    await expect(new VideoUpscaleExecutor({ adapter }).execute(makeContext('VIDEO'))).rejects.toBeInstanceOf(RuntimeError);
  });
  it('keeps usageKey and metadata-only UI completion without polling', async () => {
    const ctx = makeContext('VIDEO');
    ctx.config = { resolution: '4K', usageKey: 'synthetic-usage-key' };
    const generate = vi.fn().mockResolvedValue({ mediaId: 'source', type: 'VIDEO', projectId: 'test-project', completedViaUi: true });
    const waitForMedia = vi.fn();
    const adapter = { generate, waitForMedia } as unknown as GoogleFlowAdapter;
    const output = await new VideoUpscaleExecutor({ adapter }).execute(ctx);
    expect(generate.mock.calls[0][0]).toMatchObject({ modelKey: 'synthetic-usage-key', targetResolution: '4K' });
    expect(output.result).toMatchObject({ mediaId: 'source', previewUrl: '', mimeType: undefined });
    expect(waitForMedia).not.toHaveBeenCalled();
  });
  it('rejects foreign terminal project', async () => {
    const adapter = {
      generate: vi.fn().mockResolvedValue({ mediaId: 'output', type: 'VIDEO', projectId: 'test-project' }),
      waitForMedia: vi.fn().mockResolvedValue({ status: 'SUCCESSFUL', media: { mediaId: 'output', type: 'VIDEO', projectId: 'foreign' } }),
    } as unknown as GoogleFlowAdapter;
    await expect(new VideoUpscaleExecutor({ adapter }).execute(makeContext('VIDEO')))
      .rejects.toMatchObject({ code: 'PROJECT_ISOLATION' });
  });
  it('preserves final metadata and permits exact source identity without a preview', async () => {
    const media = { mediaId: 'source', type: 'VIDEO', projectId: 'test-project', mimeType: 'video/webm', fileName: 'synthetic.webm' };
    const adapter = {
      generate: vi.fn().mockResolvedValue({ ...media, mimeType: undefined, fileName: undefined }),
      waitForMedia: vi.fn().mockResolvedValue({ status: 'SUCCESSFUL', media }),
    } as unknown as GoogleFlowAdapter;
    const output = await new VideoUpscaleExecutor({ adapter }).execute(makeContext('VIDEO'));
    expect(output.outputs.video.value).toMatchObject(media);
    expect(output.result).toMatchObject({ ...media, type: 'video', previewUrl: '' });
  });
  it.each(['IMAGE', 'VIDEO'] as const)('does not coerce wrong media type into %s success', async type => {
    const generate = vi.fn().mockResolvedValue({
      mediaId: 'output', projectId: 'test-project',
      type: type === 'IMAGE' ? 'VIDEO' : 'IMAGE', previewUrl: 'https://example.test/output',
    });
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = type === 'IMAGE' ? new ImageUpscaleExecutor({ adapter }) : new VideoUpscaleExecutor({ adapter });
    await expect(executor.execute(makeContext(type))).rejects.toMatchObject({ code: 'MEDIA_FAILED' });
    expect(generate).toHaveBeenCalledOnce();
  });
  it.each(['IMAGE', 'VIDEO'] as const)('rejects a foreign-project %s reply at the producing node', async type => {
    const generate = vi.fn().mockResolvedValue({
      mediaId: 'output', projectId: 'other-project', type, previewUrl: 'https://example.test/output',
    });
    const adapter = { generate } as unknown as GoogleFlowAdapter;
    const executor = type === 'IMAGE' ? new ImageUpscaleExecutor({ adapter }) : new VideoUpscaleExecutor({ adapter });
    await expect(executor.execute(makeContext(type))).rejects.toMatchObject({ code: 'PROJECT_ISOLATION' });
  });
});
