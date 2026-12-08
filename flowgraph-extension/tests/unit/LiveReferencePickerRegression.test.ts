import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FLOW_READ_REFERENCE_CHIP_IDS_SRC } from '../../src/background/referenceMediaIdentity';

describe('Live FlowGraph reference picker and media preview regression', () => {
  const worker = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
  const scope = worker.slice(worker.indexOf('async function bindRealtimeReferenceMedia('), worker.indexOf('async function bindRealtimeMode('));
  it('locates the current English Search assets input inside the exact asset picker', () => {
    expect(scope).toContain('.cdk-overlay-pane flow-add-menu-popover-content');
    expect(scope).toContain('input[aria-label*="Search" i]');
    expect(scope).toContain('input[placeholder*="Search" i]');
    expect(scope).toContain('input[placeholder*="Tìm kiếm" i]');
    expect(scope).toContain('FLOW_READ_REFERENCE_CHIP_IDS_SRC');
    expect(FLOW_READ_REFERENCE_CHIP_IDS_SRC).toContain('button.chip-container[aria-label="Ingredient"]');
    expect(scope).toContain('root.querySelectorAll');
    expect(scope).toContain("selection.state==='selected'");
    expect(scope).toContain("!searched&&attempt>=3&&picker?.search");
    expect(scope.indexOf("selection.state==='selected'")).toBeLessThan(scope.indexOf("!searched&&attempt>=3&&picker?.search"));
  });

  it.each(['TextToVideoExecutor', 'ImageToVideoExecutor', 'InterpolationExecutor', 'ReferenceVideoExecutor', 'ExtendVideoExecutor'])(
    '%s includes the active project identity in generated video node result',
    (name) => {
      const src = readFileSync(resolve(__dirname, '../../src/runtime/executors/'+name+'.ts'), 'utf8');
      if (src.includes('completeVideoGeneration(')) {
        const helper = readFileSync(resolve(__dirname, '../../src/runtime/executors/videoGenerationHelpers.ts'), 'utf8');
        expect(src).toMatch(/completeVideoGeneration\(\{[\s\S]*?\bprojectId\b/);
        expect(helper).toMatch(/mediaId: ref\.mediaId,\s*projectId,\s*previewUrl:/);
      } else {
        expect(src).toMatch(/mediaId: ref\.mediaId,\s*projectId,\s*previewUrl:/);
      }
    }
  );
});