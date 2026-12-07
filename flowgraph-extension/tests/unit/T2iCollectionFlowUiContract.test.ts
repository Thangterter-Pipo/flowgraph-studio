// Source contract for T2I x2–x4 through the Flow UI composer (spec 2026-11-05).
// The worker path needs a live Flow tab, so these lock the boundaries that keep
// it fail-closed: no batch RPC, no fallback, no retry, one Generate gesture.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
function slice(startMarker: string, endMarker: string): string {
  const start = sw.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  const end = sw.indexOf(endMarker, start + startMarker.length);
  expect(end).toBeGreaterThan(start);
  return sw.slice(start, end);
}

describe('T2I collection Flow UI route', () => {
  it('dispatches FLOWGRAPH_GENERATE_BATCH submissions to the Flow UI, not the batch RPC', () => {
    const dispatcher = slice('const dispatchT2iBatch = createT2iBatchDispatch(', 'async function handleGenerate(');
    expect(dispatcher).toContain('submit: (payload, requestId) => generateT2iCollectionViaFlowUi(payload, requestId)');
    expect(dispatcher).not.toContain('generateT2iBatchVariants');
    expect(dispatcher).toContain('providerProjectVerified');
  });

  it('keeps scalar FLOWGRAPH_GENERATE blocked for x2–x4', () => {
    const scalar = slice('async function handleGenerate(', 'const lease = new FlowUiLease(generationUiMutex, check);');
    expect(scalar).toContain("payload.kind === 't2i' && payload.batchCount !== undefined && payload.batchCount !== 1");
    expect(scalar).toContain('BATCH_OUTPUT_NOT_SUPPORTED');
  });

  it('never enters the T2I batch RPC branch for a collection', () => {
    const body = slice('async function handleGenerateWithLease(', '// UI-driven generation requires the actual project composer.');
    expect(body).toContain("payload.kind === 't2i' && !collection && capabilityRoute.primary === 'BATCH_RPC'");
  });

  it('forces the Flow UI transport and never retries or reports a collection as retryable', () => {
    const wrapper = slice('async function generateT2iCollectionViaFlowUi(', 'interface FlowUiCollectionRun');
    expect(wrapper).toContain("transportPreference: 'FLOW_UI'");
    expect(wrapper).toContain('{ retryable: false }');
    expect(wrapper).not.toMatch(/generateT2iBatchVariants|generateT2iViaBatch|flowBatch\./);
    expect(wrapper).toContain("transport: 'FLOW_UI'");
  });

  it('gives a collection exactly one Generate gesture: no second click and no Enter fallback', () => {
    const loop = slice('for (let attempt = 0; attempt <', 'if (!submitAccepted) {');
    const pointerSettle = loop.indexOf('if (consumed || extendRpcConfirmed) {');
    const singleGesture = loop.indexOf('if (collection) break;', pointerSettle);
    const enterFallback = loop.indexOf("if (!submitAccepted && payload.kind !== 't2v')");
    expect(pointerSettle).toBeGreaterThan(-1);
    expect(singleGesture).toBeGreaterThan(pointerSettle);
    expect(singleGesture).toBeLessThan(enterFallback);
  });

  it('never clicks Flow retry inside a collection', () => {
    const failure = slice('const handleFlowFailure = async', 'formatFlowFailureMessage(');
    expect(failure).toContain("plan.action === 'RETRY' && matchedCard.entry.rx >= 0 && !collection");
  });

  it('attributes collections with the ordered helper and never through the scalar first-match path', () => {
    const tick = slice('const collectionTick = async (timedOut: boolean)', 'while (Date.now() - startMs < maxWaitMs)');
    expect(tick).toContain('selectAttributedImageCollection(');
    expect(tick).not.toContain('selectAttributedImageMediaId');
    expect(tick).not.toContain('completeGenerate(');
    const loop = slice('while (Date.now() - startMs < maxWaitMs)', "'Timed out waiting for generated media");
    const collectionBranch = loop.indexOf('if (!wantVideo && collection) {');
    const scalarBranch = loop.indexOf('if (!wantVideo) {');
    expect(collectionBranch).toBeGreaterThan(-1);
    expect(collectionBranch).toBeLessThan(scalarBranch);
  });

  it('runs one final fail-closed collection verdict before the generic timeout', () => {
    const tail = slice("'Timed out waiting for generated media", 'Path 2 used to send');
    const before = sw.slice(sw.indexOf("'Timed out waiting for generated media") - 400, sw.indexOf("'Timed out waiting for generated media"));
    expect(before).toContain('collectionTick(true)');
    expect(tail).toBeTruthy();
  });
});
