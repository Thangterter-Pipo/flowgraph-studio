import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
const blobCaptureSrc = readFileSync(resolve(__dirname, '../../src/background/flowMainWorldBlobCapture.ts'), 'utf8');

describe('Pipelined CDP contention and reference modal recovery contracts', () => {
  it('closes network capture cleanly before pipelined debugger detach and uses chrome.debugger.sendCommand without auto-reattach', () => {
    const netStart = sw.indexOf('let networkCaptureOpen = true;');
    const netEnd = sw.indexOf('await debuggerSendCommand(target, \'Network.enable\'', netStart);
    expect(netStart).toBeGreaterThan(-1);
    expect(netEnd).toBeGreaterThan(netStart);
    const netBlock = sw.slice(netStart, netEnd);
    expect(netBlock).toContain('if (!networkCaptureOpen || source.tabId !== tabId) return;');
    expect(netBlock).not.toContain("debuggerSendCommand(target, 'Network.getResponseBody'");
    expect(netBlock).not.toContain("debuggerSendCommand(target, 'Network.getRequestPostData'");
    expect(netBlock).toContain("chrome.debugger.sendCommand(target, 'Network.getResponseBody'");
    expect(netBlock).toContain("chrome.debugger.sendCommand(target, 'Network.getRequestPostData'");

    const yieldStart = sw.indexOf('const pipelined = false;');
    expect(yieldStart).toBeGreaterThan(-1);
    const yieldBlock = sw.slice(yieldStart, yieldStart + 500);
    expect(yieldBlock).toContain('networkCaptureOpen = false;');
    expect(yieldBlock).toContain('chrome.debugger.onEvent.removeListener(onGenerateNetwork);');
    expect(yieldBlock).toContain('await releaseFlowDebuggerSession(target, debuggerOwned);');
  });

  it('handles already-attached debugger during pipelined re-acquire instead of spinning attach-busy-retry', () => {
    const reacquireStart = sw.indexOf('ensureFlowProjectComposerReady(currentTab, payload.projectId)');
    expect(reacquireStart).toBeGreaterThan(-1);
    const block = sw.slice(reacquireStart, reacquireStart + 700);
    expect(block).toContain('acquireFlowDebuggerSession(target)');
    expect(block).toContain('await ensureInputReachable(target);');
    expect(block).toContain("submitTrace.push('attach-busy-retry');");
    const cdpSrc = readFileSync(resolve(__dirname, '../../src/background/handlers/cdpDebugger.ts'), 'utf8');
    expect(cdpSrc).toContain('if (/already attached/i.test(message))');
    expect(cdpSrc).toContain('await chrome.debugger.detach(target).catch(() => undefined);');
  });

  it('uses scripting diagnostics instead of debugger eval when a pipelined node times out detached', () => {
    const start = sw.indexOf('const timeoutDiag =');
    expect(start).toBeGreaterThan(-1);
    const block = sw.slice(start, start + 300);
    expect(block).toContain('attached ? await composerDiag() : await composerDiagViaScripting()');
  });

  it('polls periodic Zero-Click PROJECT_MEDIA index with pre-submit baseline video IDs during pipelined waits', () => {
    expect(sw).toContain('const beforeRpcVideoIds = isVideoKind(payload.kind)');
    expect(sw).toContain('const beforeVideoBaselineIds = [...new Set([...beforeIds, ...beforeRpcVideoIds])];');
    expect(sw).toContain('const tryFastPipelinedVideoRpc = async ()');
    expect(sw).toContain('if (pipelined && waitTick % 3 === 0)');
    expect(sw).toContain('isPostSubmitClipId(entry.mediaId, beforeVideoBaselineIds)');
  });

  it('recovers from /edit/ in bindRealtimeReferenceMedia and distinguishes transient eval errors', () => {
    const fnStart = sw.indexOf('async function bindRealtimeReferenceMedia(');
    const fnEnd = sw.indexOf('async function bindRealtimeMode(', fnStart);
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const scope = sw.slice(fnStart, fnEnd);
    expect(scope).toContain('const ensureProjectGalleryRoute = async');
    expect(scope).toContain("debuggerSendCommand(target, 'Page.navigate', { url: projectUrl })");
    expect(scope).not.toMatch(/const root=await evaluate<boolean>\([^)]*\)\.catch\(\(\)=>false\)/);
  });

  it('serializes resolveVideoUrlViaDebugger and standalone reference/frame sync IPC handlers with generationUiMutex', () => {
    const resolverStart = sw.indexOf('async function resolveVideoUrlViaDebugger(');
    const resolverEnd = sw.indexOf('async function resolveVideoUrlViaDebuggerExclusive(', resolverStart);
    const resolverHead = sw.slice(resolverStart, resolverEnd);
    expect(resolverHead).toContain('const releaseUi = await generationUiMutex.acquire();');
    expect(resolverHead).toContain('releaseUi();');

    for (const msgType of [
      "request.type === 'FLOWGRAPH_SYNC_START_FRAME'",
      "request.type === 'FLOWGRAPH_SYNC_END_FRAME'",
      "request.type === 'FLOWGRAPH_SYNC_REFERENCE_MEDIA'",
    ]) {
      const idx = sw.indexOf(msgType);
      expect(idx).toBeGreaterThan(-1);
      const block = sw.slice(idx, idx + 650);
      expect(block).toContain('const releaseUi = await generationUiMutex.acquire();');
    }
  });

  it('tracks disproved mediaIds/posters and clears rpcSkippedPosterTokens once Zzl0ze surfaces a fresh video', () => {
    const start = sw.indexOf('const openedDisprovedPosterTokens = new Set<string>();');
    expect(start).toBeGreaterThan(-1);
    const loopSlice = sw.slice(start, sw.indexOf('const timeoutDiag =', start));
    expect(loopSlice).toContain('const rpcSkippedPosterTokens = new Set<string>();');
    expect(loopSlice).toContain('const disprovedMediaIds = new Set<string>();');
    expect(loopSlice).toContain('if (hasUnresolvedRpcVideo) rpcSkippedPosterTokens.clear();');
    expect(loopSlice).toContain('!openedDisprovedPosterTokens.has(tok) && !rpcSkippedPosterTokens.has(tok)');
  });

  it('short-circuits openVideoTileAndGetId when Zzl0ze confirms zero fresh unclaimed post-submit videos in both pipelined and non-pipelined paths', () => {
    const start = sw.indexOf('const inspectProjectMediaRpc = async ()');
    const openLoop = sw.indexOf('for (const index of (matched ? [] : verdict.candidates))', start);
    expect(start).toBeGreaterThan(-1);
    expect(openLoop).toBeGreaterThan(start);
    const beforeOpen = sw.slice(start, openLoop);
    expect(beforeOpen).toContain("submitTrace.push('rpc-no-new-video');");
    expect(beforeOpen).toContain("submitTrace.push('rpc-no-new-video-skip-open');");
  });

  it('records disproved mediaIds/poster tokens and post-reload gallery posters so Page.navigate re-signing cannot loop clicks', () => {
    const start = sw.indexOf('for (const index of (matched ? [] : verdict.candidates))');
    const end = sw.indexOf('const previewUrl: string | undefined =', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = sw.slice(start, end);
    expect(body).toContain('disprovedMediaIds.add(openedIdLower);');
    expect(body).toContain('if (tokens[index]) openedDisprovedPosterTokens.add(tokens[index]);');
    expect(body).toContain('if (clickedCandidateInPass) {');
    expect(body).toContain('const afterReloadTokens = (await readVideoPosterTokens()) ?? [];');
    expect(body).toContain('openedDisprovedPosterTokens.add(tok);');
  });

  it('enforces serialized pipelined=false mode and attributes videos via findFlowVideoAssetId', () => {
    const detachIdx = sw.indexOf('const pipelined = false;');
    expect(detachIdx).toBeGreaterThan(-1);

    const inspectStart = sw.indexOf('const inspectProjectMediaRpc = async ()');
    const inspectEnd = sw.indexOf('const tryFastPipelinedVideoRpc = async ()', inspectStart);
    expect(inspectStart).toBeGreaterThan(-1);
    const inspectBody = sw.slice(inspectStart, inspectEnd);
    expect(inspectBody).toContain('findFlowVideoAssetId(rawPayload, hint)');
    expect(inspectBody).toContain('hasUnresolvedRpcVideo');
    expect(inspectBody).toContain('confirmVideoReady(');
    expect(inspectBody).toContain('candidate.thumbnailUrl');
    expect(inspectBody).toContain('isVideoMediaReadyViaAs29s(');
    expect(inspectBody).toContain("matchSource: 'workflow-rpc'");
    expect(sw).toContain('FLOW_BATCH_RPC.MEDIA');
    expect(sw).toContain('readFlowMediaUrls(mediaPayload, candidateMediaId).video');
    expect(sw).toContain("submitTrace.push(rpcProbe.matchSource === 'workflow-rpc' ? 'fast-vid-workflow-rpc'");

    const openerStart = sw.indexOf('const openVideoTileAndGetId = async (');
    const openerEnd = sw.indexOf('const beforeIds = (await readMediaIds())', openerStart);
    expect(sw.slice(openerStart, openerEnd)).toContain('%/.test(tileText)');
  });

  it('attempts fail-closed gallery download/stitch capture by unique asbFingerprint before falling back to /edit/', () => {
    const fnStart = sw.indexOf('async function tryResolveVideoOnGalleryViaDebugger(');
    const fnEnd = sw.indexOf('async function resolveVideoUrlViaDebugger(', fnStart);
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const body = sw.slice(fnStart, fnEnd);
    expect(body).toContain('asbFingerprint(targetEntry?.thumbnailUrl');
    expect(body).toMatch(/if \(sameFpVideos\.length !== 1\) \{[\s\S]*?return undefined;/);
    expect(body).toContain('if (matches.length !== 1) return null;');
    expect(body).toContain("chrome.scripting.executeScript({");
    expect(body).toContain("world: 'MAIN'");
    expect(body).not.toMatch(/evalOnPage\([^)]*\\b/);
    expect(body).not.toMatch(/evalOnPage\([^)]*\/asb\//);
    expect(body).toContain('header[4] !== 0x66 || header[5] !== 0x74');
    expect(body).toContain('__fgGalleryStitchCapture');

    const exclusiveStart = sw.indexOf('async function resolveVideoUrlViaDebuggerExclusive(');
    const btnStart = sw.indexOf('const downloadBtnXY =', exclusiveStart);
    expect(sw.slice(exclusiveStart, btnStart)).toContain('tryResolveVideoOnGalleryViaDebugger(');
    expect(body).toContain("if (upscaleResolution && upscaleResolution !== '720p')");
    expect(body).toContain('if (captureForStitch || downloadToDisk || source.tabId !== tabId');

    const onMessageStart = sw.indexOf('chrome.runtime.onMessage.addListener(');
    expect(onMessageStart).toBeGreaterThan(-1);
    const onMessageBody = sw.slice(onMessageStart);
    expect(onMessageBody).toContain('isUntrustedTabSender(sender, chrome.runtime?.id)');
    expect(onMessageBody).toContain("'FORBIDDEN'");
  });

  it('suppresses Chrome file downloads during internal captureForStitch in both gallery and editor hooks', () => {
    const galleryStart = sw.indexOf('async function tryResolveVideoOnGalleryViaDebugger(');
    const galleryEnd = sw.indexOf('async function resolveVideoUrlViaDebugger(', galleryStart);
    const galleryBody = sw.slice(galleryStart, galleryEnd);

    const editorStart = sw.indexOf('async function resolveVideoUrlViaDebuggerExclusive(');
    const editorEnd = sw.indexOf('async function resolveMediaUrl(', editorStart);
    const editorBody = sw.slice(editorStart, editorEnd);

    expect(galleryBody).toContain("installStitchBlobCaptureHook(tabId, '__fgGalleryStitchCapture', 'gallery',");
    expect(galleryBody).toContain("cleanupStitchBlobCaptureHook(tabId, '__fgGalleryStitchCapture')");
    expect(editorBody).toContain("installStitchBlobCaptureHook(tabId, '__fgStitchCapture', 'editor',");
    expect(editorBody).toContain("cleanupStitchBlobCaptureHook(tabId, '__fgStitchCapture')");

    for (const [label, body] of [['gallery', galleryBody], ['editor', editorBody]] as const) {
      expect(body, label).toContain('chrome.downloads.onCreated.addListener(');
      expect(body, label).toContain('chrome.downloads.onCreated.removeListener(');
      expect(body, label).toContain('chrome.downloads.cancel(item.id)');
    }

    expect(blobCaptureSrc).toMatch(/if\s*\(this\.download\s*&&\s*this\.href\.startsWith\('blob:'\)\)\s*\{\s*captureUrl\(this\.href\);[\s\S]*?return;\s*\}/);
    expect(blobCaptureSrc).toContain("document.addEventListener('click', onAnchorClick, true)");
    expect(blobCaptureSrc).toContain("document.removeEventListener('click',");
  });
});
