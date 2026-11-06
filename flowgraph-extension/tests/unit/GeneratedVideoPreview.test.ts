import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const start = sw.indexOf('const previewUrl: string | undefined =', sw.indexOf('if (!matched)'));
const fragment = sw.slice(start, sw.indexOf('submitTrace.push(', start));
const code = ts.transpileModule(`async function read(evalOnPage){const payload={projectId:'project'};const matched={mediaId:'clip'};${fragment}return previewUrl;}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const read = new Function(`${code};return read;`)() as (evaluate: (expression: string) => Promise<string | undefined>) => Promise<string | undefined>;
describe('generated video preserves an already hydrated exact source', () => {
  it('reads without download/navigation/wait instead of dropping available video', async () => {
    const evaluate = vi.fn(async (_expression: string) => 'https://flow-content.google/video/exact?test=1');
    expect(await read(evaluate)).toBe('https://flow-content.google/video/exact?test=1');
    expect(evaluate).toHaveBeenCalledOnce();
    expect(evaluate.mock.calls[0]?.[0]).toContain('location.pathname');
    expect(fragment).not.toMatch(/Page.navigate|resolveVideoUrlViaDebugger|setTimeout/);
  });
  it('still completes without a source when no exact video has hydrated', async () => {
    expect(await read(async () => undefined)).toBeUndefined();
  });
});
