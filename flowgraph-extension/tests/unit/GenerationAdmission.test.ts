import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transformSync } from 'esbuild';
import { GenerationAdmissionGate, FlowUiLease, FlowUiMutex } from '../../src/background/FlowUiLease';
import { createT2iBatchDispatch } from '../../src/background/t2iBatchDispatch';

const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const start = source.indexOf('const generationUiMutex =');
const code = transformSync(source.slice(start, source.indexOf('async function handleGenerateWithLease(', start)), { loader: 'ts', target: 'es2022' }).code;

describe('service worker generation admission across clients', () => {
  it.each([2, 3, 4, 0, -1, 1.5, Number.NaN])('blocks direct bridge T2I batch %s before tab or provider admission', async (batchCount) => {
    const findFlowTab = vi.fn(async () => null);
    const provider = vi.fn(async () => ({ mediaId: 'should-never-submit' }));
    const handle = new Function(
      'FlowUiMutex', 'FlowUiLease', 'GenerationAdmissionGate', 'throwIfGenerationAborted', 'findFlowTab', 'handleGenerateWithLease', 'bridgeError',
      'createT2iBatchDispatch', 'flowBatch', 'handleCancel',
      `${code}; return handleGenerate;`,
    )(
      FlowUiMutex, FlowUiLease, GenerationAdmissionGate, () => {}, findFlowTab, provider,
      (errorCode: string, message: string, retryable: boolean) => Object.assign(new Error(message), { code: errorCode, retryable }),
      createT2iBatchDispatch, { generateT2iBatchVariants: vi.fn() }, vi.fn(),
    ) as (payload: { kind: string; projectId: string; batchCount: number }, id: string) => Promise<unknown>;

    await expect(handle({ kind: 't2i', projectId: 'p', batchCount }, 'run')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      retryable: false,
      message: expect.stringContaining('BATCH_OUTPUT_NOT_SUPPORTED'),
    });
    expect(findFlowTab).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  it('holds one generation until completion even while its composer lease yields', async () => {
    let active = 0; let peak = 0;
    const work = vi.fn(async (_payload: unknown, _id: unknown, lease: FlowUiLease) => {
      active++; peak = Math.max(peak, active);
      lease.yield(); // Real T2V yields during render; other clients must still wait.
      await new Promise(resolve => setTimeout(resolve, 20));
      active--;
      return { mediaId: 'test-only-result' };
    });
    const handle = new Function('FlowUiMutex', 'FlowUiLease', 'GenerationAdmissionGate', 'throwIfGenerationAborted', 'findFlowTab', 'handleGenerateWithLease', 'createT2iBatchDispatch', 'flowBatch', 'handleCancel', `${code}; return handleGenerate;`)(FlowUiMutex, FlowUiLease, GenerationAdmissionGate, () => {}, async () => undefined, work, createT2iBatchDispatch, { generateT2iBatchVariants: vi.fn() }, vi.fn()) as (p: { kind?: string; projectId: string; flowUiPipeline?: boolean }, id: string) => Promise<unknown>;
    await Promise.all([handle({ projectId: 'p' }, 'first'), handle({ projectId: 'p' }, 'second')]);
    expect(work).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
  });

  it('pipelines up to 2 reference/i2v/t2v renders when flowUiPipeline is true while serializing exclusive t2i', async () => {
    let active = 0;
    let peak = 0;
    let t2iConcurrent = 0;
    const work = vi.fn(async (payload: { kind: string }, _id: unknown, lease: FlowUiLease) => {
      active++;
      peak = Math.max(peak, active);
      if (payload.kind === 't2i') t2iConcurrent = Math.max(t2iConcurrent, active);
      lease.yield();
      await new Promise(resolve => setTimeout(resolve, 25));
      if (payload.kind === 't2i') t2iConcurrent = Math.max(t2iConcurrent, active);
      active--;
      return { mediaId: `media-${payload.kind}` };
    });
    const handle = new Function('FlowUiMutex', 'FlowUiLease', 'GenerationAdmissionGate', 'throwIfGenerationAborted', 'findFlowTab', 'handleGenerateWithLease', 'createT2iBatchDispatch', 'flowBatch', 'handleCancel', `${code}; return handleGenerate;`)(FlowUiMutex, FlowUiLease, GenerationAdmissionGate, () => {}, async () => undefined, work, createT2iBatchDispatch, { generateT2iBatchVariants: vi.fn() }, vi.fn()) as (p: { kind: string; projectId: string; flowUiPipeline?: boolean }, id: string) => Promise<unknown>;
    await Promise.all([
      handle({ kind: 'reference', projectId: 'p', flowUiPipeline: true }, 'r1'),
      handle({ kind: 'i2v', projectId: 'p', flowUiPipeline: true }, 'r2'),
      handle({ kind: 't2v', projectId: 'p', flowUiPipeline: true }, 'r3'),
      handle({ kind: 't2i', projectId: 'p', flowUiPipeline: true }, 'e1'),
    ]);
    expect(work).toHaveBeenCalledTimes(4);
    expect(peak).toBe(2);
    expect(t2iConcurrent).toBe(1);
  });

  it('preserves FIFO fairness so queued exclusive generations are not starved by later pipelined arrivals and cleans up aborted waiters', async () => {
    const gate = new GenerationAdmissionGate();
    const order: string[] = [];

    const releaseP1 = await gate.acquirePipelined(2);
    order.push('p1');

    let e1Aborted = false;
    const abortedExclusive = gate.acquireExclusive(() => {
      if (e1Aborted) throw Object.assign(new Error('aborted'), { code: 'CANCELLED' });
    }).then(() => { order.push('aborted-should-not-run'); });

    const exclusive2Promise = gate.acquireExclusive().then((release) => {
      order.push('e2');
      return release;
    });
    const pipelinedAfterExclusive = gate.acquirePipelined(2).then((release) => {
      order.push('p2');
      return release;
    });

    e1Aborted = true;
    await expect(abortedExclusive).rejects.toMatchObject({ code: 'CANCELLED' });

    // Even though maxPipelined=2 has a spare slot while p1 is active, p2 arrived
    // behind queued exclusive e2 and must not jump ahead to starve e2.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual(['p1']);

    releaseP1();
    const releaseE2 = await exclusive2Promise;
    expect(order).toEqual(['p1', 'e2']);

    releaseE2();
    const releaseP2 = await pipelinedAfterExclusive;
    expect(order).toEqual(['p1', 'e2', 'p2']);
    releaseP2();
  });
});
