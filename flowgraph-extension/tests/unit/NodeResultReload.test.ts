import { describe, expect, it } from 'vitest';
import { node } from '../../src/ui/studio/model';
import { inferredResult } from '../../src/ui/studio/WorkflowNode';

describe('persisted media result inference', () => {
  it.each(['preview', 'download', 'mediaInput'])('preserves IMAGE identity after signed URLs are stripped for %s', (kind) => {
    const n = node('n', kind, 0, 0);
    n.data.result = { type: 'image', mediaId: 'exact-image', projectId: 'project', previewUrl: '' };
    expect(inferredResult(n.data)).toEqual(n.data.result);
  });
  it.each(['preview', 'download', 'mediaInput'])('preserves VIDEO identity after signed URLs are stripped for %s', (kind) => {
    const n = node('n', kind, 0, 0);
    n.data.result = { type: 'video', mediaId: 'exact-video', projectId: 'project', previewUrl: '' };
    expect(inferredResult(n.data)).toEqual(n.data.result);
  });
});
