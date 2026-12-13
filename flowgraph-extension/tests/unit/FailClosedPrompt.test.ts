import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  composerPromptMatchesExpected,
  expectedSubmittedPrompt,
  shouldToleratePreflightFailure,
  truncateFlowPrompt,
  FLOW_PROMPT_SAFE_LIMIT,
} from '../../src/shared/generationPreflight';

describe('fail-closed prompt commit', () => {
  it('rejects stale non-empty composer text that is not the expected prompt', () => {
    const expected = expectedSubmittedPrompt('A paper boat on a lake');
    expect(composerPromptMatchesExpected('A leftover prompt from the last run', expected)).toBe(false);
    expect(composerPromptMatchesExpected('A paper boat', expected)).toBe(false);
    expect(composerPromptMatchesExpected('', expected)).toBe(false);
  });

  it('allows submit only when live composer text equals the exact normalized prompt', () => {
    const expected = expectedSubmittedPrompt('A paper boat on a lake');
    expect(composerPromptMatchesExpected('A paper boat on a lake', expected)).toBe(true);
    expect(composerPromptMatchesExpected('  A   paper boat on a lake\n', expected)).toBe(true);
  });

  it('verifies >1150 prompts against the truncated safePrompt, not the original', () => {
    const original = `${'word '.repeat(400)}END`;
    expect(original.length).toBeGreaterThan(1150);
    const safe = truncateFlowPrompt(original);
    expect(safe.length).toBeLessThanOrEqual(FLOW_PROMPT_SAFE_LIMIT);
    expect(safe).not.toBe(original);
    const expected = expectedSubmittedPrompt(original);
    expect(composerPromptMatchesExpected(original, expected)).toBe(false);
    expect(composerPromptMatchesExpected(safe, expected)).toBe(true);
  });

  it('does not regress model fail-closed preflight', () => {
    expect(shouldToleratePreflightFailure({ field: 'model' }, { code: 'NO_UI_COUNTERPART' })).toBe(false);
  });

  it('service worker fail-closes instead of proceeding on unconfirmed prompt', () => {
    const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(source).toContain('composerPromptMatchesExpected');
    expect(source).toContain('expectedSubmittedPrompt');
    expect(source).not.toContain('Prompt strict match unconfirmed, proceeding anyway');
    expect(source).not.toMatch(/return text\.length > 0;/);
  });

  it('re-checks exact match immediately before Generate click and Enter fallback', () => {
    const source = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
    expect(source.replace(/\/\/[^\n]*/g, '')).toMatch(/await assertPromptReadyToSubmit\(\);\s*await assertMediaReadyToSubmit\(\);\s*throwIfGenerationAborted\(requestId\);\s*checkSubmitRefusal\(\);\s*flowGeneratePacer\.admissionCheck\(\)\(\);\s*const submitRecorded = flowGeneratePacer\.recordSubmit\(\);\s*try \{\s*await clickAtCenter\(fresh\.x, fresh\.y\);\s*\} finally \{\s*await submitRecorded;\s*\}/);
    const flat = source.replace(/\s+/g, ' ');
    const enterIdx = flat.indexOf("key: 'Enter', code: 'Enter'");
    const clickIdx = flat.indexOf('await clickAtCenter(fresh.x, fresh.y);');
    expect(clickIdx).toBeGreaterThan(-1);
    expect(enterIdx).toBeGreaterThan(clickIdx);
    const betweenClickAndEnter = flat.slice(clickIdx, enterIdx);
    expect(betweenClickAndEnter).toMatch(/await assertScalarReadyToSubmit\(\); await assertModeReadyToSubmit\(\); await assertModelReadyToSubmit\(\); await assertPromptReadyToSubmit\(\); await evalOnPage\(`\(\(\) => \{ const ed = document\.querySelector\('\[data-slate-editor="true"\]\[contenteditable="true"\]'\) \|\| document\.querySelector\('\.ProseMirror\[contenteditable="true"\]'\) \|\| document\.querySelector\('\[role="textbox"\]\[contenteditable="true"\]'\); if \(ed\) ed\.focus\(\); \}\)\(\)`\); await waitWhileNotAborted\(300, requestId\); await assertMediaReadyToSubmit\(\); throwIfGenerationAborted\(requestId\); checkSubmitRefusal\(\); flowGeneratePacer\.admissionCheck\(\)\(\); const enterRecorded = flowGeneratePacer\.recordSubmit\(\); try \{ await debuggerSendCommand\(target, 'Input\.dispatchKeyEvent', \{ type: 'rawKeyDown', $/);
  });
  it('canonical long prompt and clean state contract', () => {
    const source = 'Bimo Naya sambal '.repeat(300);
    expect(expectedSubmittedPrompt(source)).toBe(truncateFlowPrompt(source));
    expect(expectedSubmittedPrompt(source).length).toBeLessThanOrEqual(FLOW_PROMPT_SAFE_LIMIT);
    expect(shouldToleratePreflightFailure({field:'prompt'},{code:'UI_NOT_READY'})).toBe(false);
    const sw = readFileSync(resolve(__dirname,'../../src/background/service-worker.ts'),'utf8');
    const cs = readFileSync(resolve(__dirname,'../../public/content/flow-content-script.js'),'utf8');
    expect(sw).toContain('ensureT2VComposerClean');
    expect(sw).toContain("if (payload.kind === 't2v') await ensureT2VComposerClean(tab,payload.projectId,'verify')");
    expect(cs).toContain('t2vCleanup');
    expect(cs).toContain('t2vInspect');
  });

});
