import { describe, expect, it } from 'vitest';
import { selectUpscaleDownload, verifyUpscaleRaster } from '../../src/background/flowImageUpscaleUi';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as helpers from '../../src/background/flowImageUpscaleUi';
import { flowProjectUrlForTab } from '../../src/background/swHelpers';
const editor = 'https://flow.google.com/project/p/edit/3ee0bb7c-045e-48f9-aaf4-9257ba65098a';
const item = { id: 1, state: 'complete', filename: 'Red_ceramic_teapot_on_table_3ee0bb7c_2K.jpg', url: 'blob:https://flow.google.com/unrelated', referrer: 'https://flow.google.com/', startTime: new Date(2000).toISOString() };
describe('uncorrelated upscale downloads fail closed', () => {
  it('blocks the composed upscale before attaching or invoking a provider action', async () => {
    const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    const start = source.indexOf('async function generateImageUpscaleViaFlowUi(');
    const body = source.slice(start, source.indexOf('const generationUiMutex', start)).replace("await import('./flowImageUpscaleUi')", 'helpers');
    const run = new Function('helpers', 'flowProjectUrlForTab', `${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })};return generateImageUpscaleViaFlowUi;`)(helpers, flowProjectUrlForTab);
    await expect(run({ id: 7, url: 'https://flow.google.com/project/3ee0bb7c-045e-48f9-aaf4-9257ba65098a' }, { projectId: '3ee0bb7c-045e-48f9-aaf4-9257ba65098a', imageRefs: [{ mediaId: 'source' }], targetResolution: '2K' })).rejects.toThrow(/correlation/);
  });
  it('rejects a single origin blob even when its filename and near-identical raster match', () => {
    const source = { width: 1376, height: 768, pixels: Array(768).fill(100) };
    expect(() => verifyUpscaleRaster(source, { width: 2752, height: 1536, pixels: Array(768).fill(101) }, '2K')).not.toThrow();
    expect(() => selectUpscaleDownload([item], [], 1000, editor, '2K')).toThrow(/correlat/i);
  });
  it('rejects even an exact editor referrer without action correlation', () => {
    expect(() => selectUpscaleDownload([{ ...item, referrer: editor }], [], 1000, editor, '2K')).toThrow(/correlat/i);
  });
  it('rejects competing same-resolution and duplicate candidates', () => {
    expect(() => selectUpscaleDownload([item, { ...item, id: 2 }], [], 1000, editor, '2K')).toThrow(/correlat/i);
  });
});
