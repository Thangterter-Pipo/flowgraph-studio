import { describe, expect, it, vi } from 'vitest';
import { VideoResolveQueue } from '../../src/background/videoResolveQueue';
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import * as engine from '../../src/runtime/stitch/BrowserStitchEngine';
import * as store from '../../src/runtime/stitch/StitchArtifactStore';

describe('VideoResolveQueue (priority preemption & zombie deadline drop)', () => {
  it('preempts queued low-priority preview refreshes with high-priority Stitch captures while staying strictly serial', async () => {
    const queue = new VideoResolveQueue();
    const order: string[] = [];
    let activeCount = 0;
    let maxConcurrent = 0;

    let releaseFirst!: () => void;
    const first = queue.enqueue(async () => {
      activeCount += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCount);
      order.push('preview-1:start');
      await new Promise<void>((resolve) => { releaseFirst = resolve; });
      order.push('preview-1:end');
      activeCount -= 1;
      return 'p1';
    }, { priority: 1 });

    const preview2 = queue.enqueue(async () => {
      activeCount += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCount);
      order.push('preview-2');
      activeCount -= 1;
      return 'p2';
    }, { priority: 1 });

    const stitch1 = queue.enqueue(async () => {
      activeCount += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCount);
      order.push('stitch-1');
      activeCount -= 1;
      return 's1';
    }, { priority: 0 });

    const stitch2 = queue.enqueue(async () => {
      activeCount += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCount);
      order.push('stitch-2');
      activeCount -= 1;
      return 's2';
    }, { priority: 0 });

    expect(queue.pendingCount()).toBe(3);
    expect(queue.pendingCount(0)).toBe(2);
    expect(queue.pendingCount(1)).toBe(1);

    await Promise.resolve();
    releaseFirst();
    const results = await Promise.all([first, preview2, stitch1, stitch2]);
    expect(results).toEqual(['p1', 'p2', 's1', 's2']);
    expect(maxConcurrent).toBe(1);
    expect(order).toEqual(['preview-1:start', 'preview-1:end', 'stitch-1', 'stitch-2', 'preview-2']);
  });

  it('drops expired queued tasks immediately without executing zombie Flow navigations', async () => {
    const queue = new VideoResolveQueue();
    let releaseBlocker!: () => void;
    const blocker = queue.enqueue(
      () => new Promise<string>((resolve) => { releaseBlocker = () => resolve('done'); }),
      { priority: 0 },
    );

    const zombieFn = vi.fn(async () => 'should-not-run');
    const zombiePromise = queue.enqueue(zombieFn, { priority: 1, deadlineMs: Date.now() - 10 });

    const freshFn = vi.fn(async () => 'fresh-ok');
    const freshPromise = queue.enqueue(freshFn, { priority: 1, deadlineMs: Date.now() + 60_000 });

    await Promise.resolve();
    releaseBlocker();
    await expect(blocker).resolves.toBe('done');
    await expect(zombiePromise).rejects.toMatchObject({ code: 'TIMEOUT' });
    await expect(freshPromise).resolves.toBe('fresh-ok');
    expect(zombieFn).not.toHaveBeenCalled();
    expect(freshFn).toHaveBeenCalledTimes(1);
  });

  it('passes keepOnEditor=true on non-final Stitch clips and returns to gallery on the final clip', async () => {
    vi.spyOn(engine, 'stitchInBrowser').mockResolvedValue({
      blob: new Blob(['ok'], { type: 'video/webm' }),
      duration: 12,
      width: 720,
      height: 1280,
    });
    vi.spyOn(store, 'saveStitchArtifact').mockResolvedValue('stitch-idb:three');
    vi.spyOn(store, 'stitchArtifactUrl').mockResolvedValue('blob:three');

    const captureStitchVideo = vi.fn(async (mediaId: string, projectId: string) => ({
      mediaId,
      projectId,
      mimeType: 'video/mp4',
      dataUrl: 'data:video/mp4;base64,' + mediaId,
    }));
    const executor = new VideoConcatExecutor({ adapter: { captureStitchVideo } as any });
    const clip = (id: string) => mediaValue({ type: 'VIDEO', provider: 'GOOGLE_FLOW', mediaId: id, projectId: 'proj-1' });

    await executor.execute({
      nodeId: 'stitch',
      runId: 'run',
      inputs: { videos: [clip('c1'), clip('c2'), clip('c3')] },
      config: { transition: 'cut' },
      context: { activeProject: { projectId: 'proj-1' } },
    } as any);

    expect(captureStitchVideo.mock.calls).toEqual([
      ['c1', 'proj-1', { keepOnEditor: true }],
      ['c2', 'proj-1', { keepOnEditor: true }],
      ['c3', 'proj-1'],
    ]);
    vi.restoreAllMocks();
  });
});
