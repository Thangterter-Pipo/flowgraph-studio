import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const clickStart = sw.indexOf('await assertScalarReadyToSubmit();', sw.indexOf('if (!fresh.hitOk)'));
const clickEnd = sw.indexOf('for (let settle = 0;', clickStart);
const enterStart = sw.indexOf('await assertScalarReadyToSubmit();', sw.indexOf("if (!submitAccepted && payload.kind !== 't2v')"));
const enterEnd = sw.indexOf('for (let settle = 0;', enterStart);
function boundary(code: string, mutation: 'prompt' | 'focus' | 'wait') {
  let validFrame = true;
  const submit = vi.fn(async () => undefined);
  const mutate = async (step: string) => { if (step === mutation) validFrame = false; };
  const context = {
    assertScalarReadyToSubmit: async () => undefined,
    assertModeReadyToSubmit: async () => undefined,
    assertModelReadyToSubmit: async () => undefined,
    assertMediaReadyToSubmit: async () => { if (!validFrame) throw Error('Exact frame changed'); },
    assertPromptReadyToSubmit: () => mutate('prompt'),
    evalOnPage: () => mutate('focus'),
    waitWhileNotAborted: () => mutate('wait'),
    clickAtCenter: submit,
    debuggerSendCommand: submit,
    fresh: { x: 2, y: 3 }, target: { tabId: 1 }, requestId: 'test',
    throwIfGenerationAborted: () => undefined,
  };
  const js = ts.transpileModule(`async function run(){${code}}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const run = new Function(...Object.keys(context), `${js};return run;`)(...Object.values(context)) as () => Promise<void>;
  return { run, submit };
}

describe('final exact frame proof immediately precedes credit gesture', () => {
  it('blocks pointer submit when prompt verification changed the frame', async () => {
    const h = boundary(sw.slice(clickStart, clickEnd), 'prompt');
    await expect(h.run()).rejects.toThrow('Exact frame changed');
    expect(h.submit).not.toHaveBeenCalled();
  });
  it.each(['prompt', 'focus', 'wait'] as const)('blocks Enter when %s changed the frame', async (mutation) => {
    const h = boundary(sw.slice(enterStart, enterEnd), mutation);
    await expect(h.run()).rejects.toThrow('Exact frame changed');
    expect(h.submit).not.toHaveBeenCalled();
  });
});
