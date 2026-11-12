import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

describe('local Gemini watermark post-processing CLI', () => {
  let dir: string;
  const script = resolve('scripts/watermark-postprocess.mjs');

  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'flowgraph-gwr-')); });
  afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

  function run(...args: string[]) {
    return spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      timeout: 20_000,
      cwd: process.cwd(),
    });
  }

  it('has a discoverable command-line help entry point', () => {
    const result = run('--help');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('npm run watermark:remove');
  });

  it('rejects unsupported file types instead of misreporting a cleaned result', async () => {
    const input = join(dir, 'unsupported.txt');
    await writeFile(input, 'not an image');
    const result = run('--input', input);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unsupported file extension');
  });

  it('never modifies the original file in place', async () => {
    const original = join(dir, 'original.png');
    await writeFile(original, 'original bytes for guard test');
    const result = run('--input', original, '--output', original);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Output must differ from input');
  });

  it('refuses to overwrite a previously exported result', async () => {
    const input = join(dir, 'source.webp');
    const output = join(dir, 'output.png');
    await writeFile(input, 'input bytes for guard test');
    await writeFile(output, 'previous export');
    const result = run('--input', input, '--output', output);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Output already exists');
  });
});
