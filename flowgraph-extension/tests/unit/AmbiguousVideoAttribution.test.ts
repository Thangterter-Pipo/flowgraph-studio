import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const expression = sw.match(/for \(const index of \(([^\n]+)\)\) \{\s*const opened = await openVideoTileAndGetId/)?.[1];
const candidates = new Function('onEditor', 'matched', 'verdict', `return (${expression});`) as
  (editor: boolean, matched: unknown, verdict: { candidates: number[] }) => number[];

describe('ambiguous Generate response reconciles against real candidate video', () => {
  it('opens candidate gallery media when response IDs are ambiguous rather than waiting forever', () => {
    expect(expression).toBeTruthy();
    expect(candidates(false, undefined, { candidates: [0] })).toEqual([0]);
  });
  it('does not reopen a clip already attributed from an exact response', () => {
    expect(candidates(false, { mediaId: 'exact' }, { candidates: [0] })).toEqual([]);
  });
  it('still requires freshness, unclaimed ID and full prompt correspondence after opening', () => {
    const start = sw.indexOf('const opened = await openVideoTileAndGetId');
    const body = sw.slice(start, sw.indexOf('if (!matched && everyCandidateDisproved', start));
    expect(body).toContain('!isPostSubmitClipId(opened.mediaId, beforeIds)');
    expect(body).toContain('isVideoIdClaimed(payload.projectId, opened.mediaId)');
    expect(body).toContain('exactEditorPromptMatches(opened.editorPrompt, normalizedPrompt)');
  });
});
