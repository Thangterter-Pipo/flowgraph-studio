import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Live FlowGraph reference picker and media preview regression', () => {
  const worker = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
  const scope = worker.slice(worker.indexOf('async function bindRealtimeReferenceMedia('), worker.indexOf('async function bindRealtimeMode('));
  it('locates the current English Search assets input inside the exact asset picker', () => {
    expect(scope).toContain('flow-add-menu-popover-content input[aria-label="Search assets"]');
    expect(scope).toContain('button.chip-container[aria-label="Ingredient"]');
    expect(scope).toContain('flow-add-menu-popover-content input[placeholder="Search assets"]');
    expect(scope).toContain('flow-add-menu-popover-content input[placeholder="Tìm kiếm thành phần"]');
    expect(scope.match(/flow-add-menu-popover-content input\[aria-label="Search assets"\]/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it.each(['TextToVideoExecutor', 'ImageToVideoExecutor', 'InterpolationExecutor', 'ReferenceVideoExecutor', 'ExtendVideoExecutor'])(
    '%s includes the active project identity in generated video node result',
    (name) => {
      const src = readFileSync(resolve(__dirname, '../../src/runtime/executors/'+name+'.ts'), 'utf8');
      expect(src).toMatch(/mediaId: ref\.mediaId,\s*projectId,\s*previewUrl:/);
    }
  );
});