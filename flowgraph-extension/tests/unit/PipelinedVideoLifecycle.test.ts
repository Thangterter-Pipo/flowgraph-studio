import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8').replace(/\r\n/g, '\n');
const section = sw.slice(sw.indexOf('// A finished Extend lands on /scene/'));
const declaration = section.slice(section.indexOf('const sceneClipId ='), section.indexOf('        if (\n          sceneClipId'));
const code = ts.transpileModule(`async function probe(payload, evalOnPage) {
  const normalizedPrompt = 'unique submitted prompt';
  ${declaration}
  return sceneClipId;
}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const probe = new Function(`${code}; return probe;`)() as
  (payload: { kind: string }, evalOnPage: (expression: string) => Promise<string | null>) => Promise<string | null>;

describe('video render polling respects the yielded debugger lease', () => {
  it('does not silently reattach through a scene read before T2V reacquires its lease', async () => {
    let attached = false;
    const evaluate = vi.fn(async () => { attached = true; return null; });
    await probe({ kind: 't2v' }, evaluate);
    expect(evaluate).not.toHaveBeenCalled();
    expect(attached).toBe(false);
  });
  it('reads the scene only for an actual Extend request', async () => {
    const evaluate = vi.fn(async () => 'exact-scene-media');
    expect(await probe({ kind: 'extend' }, evaluate)).toBe('exact-scene-media');
    expect(evaluate).toHaveBeenCalledOnce();
  });
  it('does not accept a scene resource for I2V attribution', async () => {
    const evaluate = vi.fn(async () => 'unrelated-scene-resource');
    expect(await probe({ kind: 'i2v' }, evaluate)).toBeNull();
    expect(evaluate).not.toHaveBeenCalled();
  });
});
