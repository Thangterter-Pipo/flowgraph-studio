import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transformSync } from 'esbuild';
import { node } from '../../src/ui/studio/model';
import { isVideoPresentationNode } from '../../src/ui/studio/nodePresentationSpec';

// Execute the production inference boundary; no recreated inference logic.
const source = readFileSync(resolve(__dirname, '../../src/ui/studio/WorkflowNode.tsx'), 'utf8');
const start = source.indexOf('function inferredResult(');
const body = source.slice(start, source.indexOf('\ninterface CustomComboboxProps', start));
const code = transformSync(body, { loader: 'ts', target: 'es2022' }).code;
const infer = new Function('isVideoPresentationNode', `${code}; return inferredResult;`)(isVideoPresentationNode) as
  (data: ReturnType<typeof node>['data']) => { type: string; mediaId: string; projectId: string; previewUrl: string };

describe('persisted media result inference', () => {
  it.each(['preview', 'download', 'mediaInput'])('preserves IMAGE identity after signed URLs are stripped for %s', (kind) => {
    const n = node('n', kind, 0, 0);
    n.data.result = { type: 'image', mediaId: 'exact-image', projectId: 'project', previewUrl: '' };
    expect(infer(n.data)).toEqual(n.data.result);
  });
  it.each(['preview', 'download', 'mediaInput'])('preserves VIDEO identity after signed URLs are stripped for %s', (kind) => {
    const n = node('n', kind, 0, 0);
    n.data.result = { type: 'video', mediaId: 'exact-video', projectId: 'project', previewUrl: '' };
    expect(infer(n.data)).toEqual(n.data.result);
  });
});
