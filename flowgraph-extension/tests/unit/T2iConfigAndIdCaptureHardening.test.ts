import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { selectAttributedImageMediaId } from '../../src/background/videoTileDetection';
import { canSubmitGenerateWithMediaBindings } from '../../src/shared/generationPreflight';

const workerSource = () => readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const contentScriptSource = () => readFileSync(resolve(__dirname, '../../public/content/flow-content-script.js'), 'utf8');
const studioSource = () => readFileSync(resolve(__dirname, '../../src/ui/studio/main.tsx'), 'utf8');

describe('T2I consecutive config-switch and ID capture hardening', () => {
  it('prevents 40-char shared-prefix collisions between consecutive T2I nodes', () => {
    const sharedPrefix = 'NO TEXT IN THE IMAGE. No captions, titles, labels. Clean studio portrait of ';
    const promptNode1 = `${sharedPrefix}Elena in a blue trench coat standing in neon rain.`;
    const promptNode2 = `${sharedPrefix}Marco in a red leather jacket inside a subway station.`;

    const selected = selectAttributedImageMediaId({
      candidates: [
        { mediaId: 'img-node-1', editorPrompt: promptNode1 },
        { mediaId: 'img-node-2', editorPrompt: promptNode2 },
      ],
      expectedPrompt: promptNode2,
    });
    expect(selected).toBe('img-node-2');

    // Only Node 1's image is present: must fail closed (undefined), never claim Node 1 for Node 2.
    expect(selectAttributedImageMediaId({
      candidates: [{ mediaId: 'img-node-1', editorPrompt: promptNode1 }],
      expectedPrompt: promptNode2,
    })).toBeUndefined();

    // Explicit matchedPrompt: false must never fall back to claiming the candidate.
    expect(selectAttributedImageMediaId({
      candidates: [{ mediaId: 'img-node-2', editorPrompt: promptNode2, matchedPrompt: false }],
      expectedPrompt: promptNode2,
    })).toBeUndefined();
  });

  it('enforces fail-closed media bindings for t2i with refs and pure t2i without refs', () => {
    expect(canSubmitGenerateWithMediaBindings({
      kind: 't2i',
      hasRefs: true,
      referenceBound: false,
    })).toBe(false);
    expect(canSubmitGenerateWithMediaBindings({
      kind: 't2i',
      hasRefs: true,
      referenceBound: true,
    })).toBe(true);
    expect(canSubmitGenerateWithMediaBindings({
      kind: 't2i',
      hasRefs: false,
      hasLingeringMedia: true,
    })).toBe(false);
  });

  it('cleans lingering reference chips for pure t2i, re-verifies mode after reference binding, and checks t2i in assertMediaReadyToSubmit', () => {
    const sw = workerSource();
    const syncFn = sw.slice(
      sw.indexOf('async function syncAndVerifyBeforeGenerate('),
      sw.indexOf('async function generateImageUpscaleViaFlowUi('),
    );
    expect(syncFn).toContain("const pureT2i = payload.kind === 't2i' && !(payload.imageRefs && payload.imageRefs.length > 0);");
    expect(syncFn).toContain("if (payload.kind === 't2v' || pureT2i)");
    expect(syncFn).toMatch(/await bindRealtimeReferenceMedia\([\s\S]*?await bindRealtimeMode\(tab, modeWrite\.value\);/);

    const assertMediaFn = sw.slice(
      sw.indexOf('const assertMediaReadyToSubmit = async () => {'),
      sw.indexOf('if (!promptCommitted) {'),
    );
    expect(assertMediaFn).toContain("if (payload.kind === 't2i' && !(payload.imageRefs && payload.imageRefs.length > 0))");
    expect(assertMediaFn).toContain("ensureT2VComposerClean(tab, payload.projectId, 'verify')");
    expect(assertMediaFn).toContain("(payload.kind === 'reference' || payload.kind === 't2i') && payload.imageRefs && payload.imageRefs.length > 0");
  });

  it('serializes scalar/prompt forwardSyncWrite under generationUiMutex and blocks reverse/config writes during active runs', () => {
    const sw = workerSource();
    const forwardFn = sw.slice(
      sw.indexOf('async function forwardSyncWrite('),
      sw.indexOf('chrome.runtime.onInstalled.addListener'),
    );
    const tail = forwardFn.slice(forwardFn.indexOf('const forwarded: BridgeRequest ='));
    expect(tail).toContain('const releaseUi = await generationUiMutex.acquire();');
    expect(tail).toContain('releaseUi();');

    const studio = studioSource();
    expect(studio).toContain("if (hadPendingStudioWrites && event.field && event.field !== 'mode' && active && !runGenerationRef.current)");
    expect(studio).toContain('if (!field || !syncTarget || runGenerationRef.current) return;');
    expect(studio).toContain('if (!syncTarget || runGenerationRef.current) return;');
  });

  it('re-measures Generate button inside clickAtCenter, dismisses overlays via CDP Escape, and never double-toggles flow-info-panel', () => {
    const sw = workerSource();
    const clickHelper = sw.slice(
      sw.indexOf('const clickAtCenter ='),
      sw.indexOf('const promptConsumed ='),
    );
    expect(clickHelper).toContain('await measureGenerateButton()');
    expect(clickHelper).toContain('if (live?.disabled) return;');
    expect(clickHelper).toContain('if (live?.hitOk');

    const readPromptHelper = sw.slice(
      sw.indexOf('const readImagePromptText ='),
      sw.indexOf('const collectionMatches ='),
    );
    expect(readPromptHelper).toContain("type: 'keyDown', key: 'Escape'");
    expect(readPromptHelper).not.toMatch(/document\.dispatchEvent\(new KeyboardEvent\('keydown', \{ key: 'Escape' \}\)\);\s*footerBtn\.click\(\);/);

    const cs = contentScriptSource();
    const aspectFn = cs.slice(cs.indexOf('async function writeAspectRatio('), cs.indexOf('function selectedAspectRatioInMenu('));
    const batchFn = cs.slice(cs.indexOf('async function writeBatch('), cs.indexOf('async function writeDuration('));
    expect(aspectFn).toContain('for (let tick = 0; tick < 6; tick += 1)');
    expect(batchFn).toContain('for (let tick = 0; tick < 6; tick += 1)');
  });

  it('captures beforeRpcImageIds and runs Zzl0ze + network hint attribution even when DOM newIds is empty', () => {
    const sw = workerSource();
    expect(sw).toContain('const beforeRpcImageIds = !isVideoKind(payload.kind)');
    expect(sw).toContain('const beforeImageBaselineIds = [...new Set([...beforeIds, ...beforeRpcImageIds])];');

    const imgLoop = sw.slice(
      sw.indexOf('if (!wantVideo) {'),
      sw.indexOf('const sceneClipId = payload.kind === \'extend\''),
    );
    const rpcCallIdx = imgLoop.indexOf('const rpcIndex = shouldPollImageRpc ? await fetchProjectMediaIndex() : [];');
    const domInspectIdx = imgLoop.indexOf('const candidatesToInspect = newIds.slice(0, 6);');
    expect(imgLoop).toContain('waitTick % 4 === 0');
    expect(rpcCallIdx).toBeGreaterThan(-1);
    expect(domInspectIdx).toBeGreaterThan(rpcCallIdx);
    expect(imgLoop).toContain('for (const id of [...capturedMediaIds, ...responseHintIds]) pushRpcCandidate(id);');
    expect(imgLoop).toContain('exactEditorPromptMatches(entry.prompt, normalizedPrompt)');
    expect(imgLoop).toContain('exactEditorPromptMatches(text, normalizedPrompt)');
  });

  it('clearRealtimeFrameBindings recognizes Image mode settings-trigger-button and collapsed Video chips when no swap slots exist', () => {
    const sw = workerSource();
    const clearFn = sw.slice(
      sw.indexOf('async function clearRealtimeFrameBindings('),
      sw.indexOf('async function bindRealtimeStartImage('),
    );
    expect(clearFn).toContain("if (button.classList.contains('settings-trigger-button')) return true;");
    expect(clearFn).toContain("button.classList.contains('generate-icon-button')");
    expect(clearFn).not.toContain('const videoChip =');
  });

  it('gates T2I fast-img-rpc, DOM fallback, and collection attribution on confirmImageReady before completing', () => {
    const sw = workerSource();
    const imgLoop = sw.slice(
      sw.indexOf('if (!wantVideo) {'),
      sw.indexOf("const sceneClipId = payload.kind === 'extend'"),
    );
    expect(imgLoop).toContain('const readiness = await confirmImageReady(fastAttributedId, fastEntry);');
    expect(imgLoop).toContain('if (readiness.ready) {');
    expect(imgLoop).toContain('img-pending:');
    expect(imgLoop).toContain('const readiness = await confirmImageReady(attributedId, matchedRpcEntry);');

    const collectionFn = sw.slice(
      sw.indexOf('const collectionTick = async'),
      sw.indexOf('const pollIntervalMs ='),
    );
    expect(collectionFn).toContain('const readiness = await confirmImageReady(mediaId, rpcEntry);');
    expect(collectionFn).toContain('if (!readiness.ready && !timedOut)');
  });

  it('bindRealtimeAspectRatio scrolls nested ratio items into view, hit-tests before CDP click, polls commit, and logs stage diagnostics', () => {
    const sw = workerSource();
    const aspectFn = sw.slice(
      sw.indexOf('async function bindRealtimeAspectRatio('),
      sw.indexOf('async function bindRealtimeBatch('),
    );
    expect(aspectFn).toContain("found.scrollIntoView({ block: 'center', inline: 'center' });");
    expect(aspectFn).toContain('document.elementFromPoint(x, y)');
    expect(aspectFn).toContain('for (const p of panels.reverse())');
    expect(aspectFn).toContain("lastStage = 'nested-dom-click';");
    expect(aspectFn).toContain('const fromTrigger = await readNestedTriggerRatio();');
    expect(aspectFn).toContain('stage=${lastStage}, chip=${lastChip ?? \'none\'}, trigger=${lastTrigger ?? \'none\'}');
  });
});
