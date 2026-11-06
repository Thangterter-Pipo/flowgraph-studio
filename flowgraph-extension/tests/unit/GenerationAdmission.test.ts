import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transformSync } from 'esbuild';
import { FlowUiLease, FlowUiMutex } from '../../src/background/FlowUiLease';
import { createT2iBatchDispatch } from '../../src/background/t2iBatchDispatch';

const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const start = source.indexOf('const generationUiMutex =');
const code = transformSync(source.slice(start, source.indexOf('async function handleGenerateWithLease(', start)), { loader: 'ts', target: 'es2022' }).code;

describe('service worker generation admission across clients', () => {
  it.each([2, 3, 4, 0, -1, 1.5, Number.NaN])('blocks direct bridge T2I batch %s before tab or provider admission', async (batchCount) => {
    const findFlowTab = vi.fn(async () => null);
    const provider = vi.fn(async () => ({ mediaId: 'should-never-submit' }));
    const handle = new Function(
      'FlowUiMutex', 'FlowUiLease', 'throwIfGenerationAborted', 'findFlowTab', 'handleGenerateWithLease', 'bridgeError',
      'createT2iBatchDispatch', 'flowBatch', 'handleCancel',
      `${code}; return handleGenerate;`,
    )(
      FlowUiMutex, FlowUiLease, () => {}, findFlowTab, provider,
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
    const handle = new Function('FlowUiMutex', 'FlowUiLease', 'throwIfGenerationAborted', 'findFlowTab', 'handleGenerateWithLease', 'createT2iBatchDispatch', 'flowBatch', 'handleCancel', `${code}; return handleGenerate;`)(FlowUiMutex, FlowUiLease, () => {}, async () => undefined, work, createT2iBatchDispatch, { generateT2iBatchVariants: vi.fn() }, vi.fn()) as (p: { projectId: string }, id: string) => Promise<unknown>;
    await Promise.all([handle({ projectId: 'p' }, 'first'), handle({ projectId: 'p' }, 'second')]);
    expect(work).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
  });
});
