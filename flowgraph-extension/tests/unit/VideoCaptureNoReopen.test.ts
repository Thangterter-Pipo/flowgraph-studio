import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Redundant-view audit 2026-10-30: after a video was attributed, the opener
// navigated back to the gallery and resolveRedirectSafe immediately navigated to
// the very same /edit/<mediaId> again for the playback URL (2 extra page loads
// per generated video). Stay on the matched editor; the resolver reuses it and
// hands the tab back to the project afterwards.
const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const opener = () => {
  const start = sw.indexOf('const openVideoTileAndGetId = async (');
  return sw.slice(start, sw.indexOf('const beforeIds = (await readMediaIds())', start));
};

describe('video result capture does not re-open the clip it already opened', () => {
  it('opener keeps the matched editor instead of bouncing to the gallery', () => {
    const body = opener();
    expect(body).toContain('keepEditorIf?: (editorPrompt: string) => boolean');
    expect(body).toMatch(/if \(!keepEditorIf\?\.\(editorPrompt\)\) \{\s*await debuggerSendCommand\(target, 'Page\.navigate', \{ url: galleryUrl \}\)/);
  });
  it('wait loop passes the prompt matcher so a match stays on its editor', () => {
    expect(sw).toMatch(/openVideoTileAndGetId\(\{ index \}, \(editorPrompt\) => exactEditorPromptMatches\(editorPrompt, normalizedPrompt\)\)/);
  });
  it('the playback resolver skips navigation when already on the clip editor', () => {
    const start = sw.indexOf('async function resolveVideoUrlViaDebugger(');
    const body = sw.slice(start, start + 6000);
    expect(body).toMatch(/if \(editUrl && !\(here \|\| ''\)\.includes\(`\/edit\/\$\{mediaId\}`\)\)/);
  });
});