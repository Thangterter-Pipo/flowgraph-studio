import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  canSubmitGenerateWithMediaBindings,
  referenceMediaExactlyBound,
  shouldFailClosedOnMediaBindFailure,
  slotSourcesContainExactMediaId,
} from '../../src/shared/generationPreflight';
import { FLOW_READ_REFERENCE_CHIP_IDS_SRC } from '../../src/background/referenceMediaIdentity';

const workerSource = () => readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');

describe('fail-closed media binding', () => {
  it('fails closed on interpolation end-image and reference-media bind failure', () => {
    expect(shouldFailClosedOnMediaBindFailure('interpolation', 'endImage')).toBe(true);
    expect(shouldFailClosedOnMediaBindFailure('interpolation', 'startImage')).toBe(true);
    expect(shouldFailClosedOnMediaBindFailure('reference', 'referenceMedia')).toBe(true);
  });

  it('keeps I2V start-image recovery as a tolerated preflight miss', () => {
    expect(shouldFailClosedOnMediaBindFailure('i2v', 'startImage')).toBe(false);
    expect(shouldFailClosedOnMediaBindFailure('i2v', 'endImage')).toBe(true);
  });

  it('rejects mismatched interpolation end-image sources that lack the requested mediaId', () => {
    const requested = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const stale = 'https://flow-content.google/image/ffffffff-0000-1111-2222-333333333333?w=512';
    expect(slotSourcesContainExactMediaId([stale, 'https://flow-content.google/image/other'], requested)).toBe(false);
    expect(slotSourcesContainExactMediaId(['', null, 'https://flow.google.com/asb/preview-x'], requested)).toBe(false);
  });

  it('accepts an exact end-image UUID in src or data-media-id', () => {
    const requested = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    expect(slotSourcesContainExactMediaId(
      [`https://flow-content.google/image/${requested}?w=512`],
      requested,
    )).toBe(true);
    expect(slotSourcesContainExactMediaId([requested], requested)).toBe(true);
  });

  it('rejects mismatched or reordered reference-media bindings', () => {
    expect(referenceMediaExactlyBound(['img-a', 'img-b'], ['img-a'])).toBe(false);
    expect(referenceMediaExactlyBound(['img-a', 'img-b'], ['img-b', 'img-a'])).toBe(false);
    expect(referenceMediaExactlyBound(['img-a'], ['img-stale'])).toBe(false);
    expect(referenceMediaExactlyBound(['img-a', 'img-b'], ['img-a', 'img-b'])).toBe(true);
  });

  it('failed/mismatched interpolation end-image and reference bindings cause 0 Generate submissions', () => {
    expect(canSubmitGenerateWithMediaBindings({
      kind: 'interpolation',
      hasStart: true,
      hasEnd: true,
      startBound: true,
      endBound: false,
    })).toBe(false);
    expect(canSubmitGenerateWithMediaBindings({
      kind: 'interpolation',
      hasStart: true,
      hasEnd: true,
      startBound: false,
      endBound: true,
    })).toBe(false);
    expect(canSubmitGenerateWithMediaBindings({
      kind: 'reference',
      hasRefs: true,
      referenceBound: false,
    })).toBe(false);
  });

  it('successful exact bindings still proceed to Generate', () => {
    expect(canSubmitGenerateWithMediaBindings({
      kind: 'interpolation',
      hasStart: true,
      hasEnd: true,
      startBound: true,
      endBound: true,
    })).toBe(true);
    expect(canSubmitGenerateWithMediaBindings({
      kind: 'reference',
      hasRefs: true,
      referenceBound: true,
    })).toBe(true);
  });

  it('I2V exact-start recovery remains valid when preflight start bind missed', () => {
    expect(shouldFailClosedOnMediaBindFailure('i2v', 'startImage')).toBe(false);
    expect(canSubmitGenerateWithMediaBindings({
      kind: 'i2v',
      hasStart: true,
      startBound: false,
    })).toBe(true);
  });

  it('service worker no longer proceeds to Generate after endImage/reference bind failure', () => {
    const source = workerSource();
    expect(source).toContain('shouldFailClosedOnMediaBindFailure');
    expect(source).not.toContain('endImage preflight warning, proceeding with generation');
    expect(source).not.toContain('referenceMedia preflight warning, proceeding with generation');
    expect(source).toContain('Upstream image ${startImageId} was not bound as the Flow video start image');
  });

  it('re-checks exact interpolation/reference bindings immediately before Generate click and Enter fallback', () => {
    const source = workerSource();
    expect(source).toContain('assertMediaReadyToSubmit');
    expect(source).toContain('canSubmitGenerateWithMediaBindings');
    expect(source).toContain('referenceMediaExactlyBound');
    expect(source).toMatch(/await assertMediaReadyToSubmit\(\);\s*throwIfGenerationAborted\(requestId\);\s*checkSubmitRefusal\(\);\s*flowGeneratePacer\.admissionCheck\(\)\(\);\s*const submitRecorded = flowGeneratePacer\.recordSubmit\(\);\s*try \{\s*await clickAtCenter\(fresh\.x, fresh\.y\);\s*\} finally \{\s*await submitRecorded;\s*\}/);
    const flat = source.replace(/\s+/g, ' ');
    const enterIdx = flat.indexOf("key: 'Enter', code: 'Enter'");
    const clickIdx = flat.indexOf('await clickAtCenter(fresh.x, fresh.y);');
    expect(clickIdx).toBeGreaterThan(-1);
    expect(enterIdx).toBeGreaterThan(clickIdx);
    const betweenClickAndEnter = flat.slice(clickIdx, enterIdx);
    expect(betweenClickAndEnter).toMatch(/await assertScalarReadyToSubmit\(\); await assertModeReadyToSubmit\(\); await assertModelReadyToSubmit\(\); await assertPromptReadyToSubmit\(\); await evalOnPage\(`\(\(\) => \{ const ed = document\.querySelector\('\[data-slate-editor="true"\]\[contenteditable="true"\]'\) \|\| document\.querySelector\('\.ProseMirror\[contenteditable="true"\]'\) \|\| document\.querySelector\('\[role="textbox"\]\[contenteditable="true"\]'\); if \(ed\) ed\.focus\(\); \}\)\(\)`\); await waitWhileNotAborted\(300, requestId\); await assertMediaReadyToSubmit\(\); throwIfGenerationAborted\(requestId\); checkSubmitRefusal\(\); flowGeneratePacer\.admissionCheck\(\)\(\); const enterRecorded = flowGeneratePacer\.recordSubmit\(\); try \{ await debuggerSendCommand\(target, 'Input\.dispatchKeyEvent', \{ type: 'rawKeyDown', $/);
  });

  it('does not treat a generic flow-content.google slot as an exact bind', () => {
    const source = workerSource();
    expect(source).not.toMatch(/source\.includes\(mediaId\) \|\| directId === mediaId \|\| \(source && source\.includes\('flow-content\.google'\)\)/);
    expect(source).not.toContain("|| [...(dialog?.querySelectorAll('img, [data-media-id]') || [])].find(el => el.getBoundingClientRect().width > 30)");
  });

  it('uses the verified live Components picker and rejects missing exact identities', () => {
    const source = workerSource();
    expect(source).toContain("button.add-menu-trigger");
    expect(source).toContain("Flow Components mode option was not visible.");
    expect(source).toContain("button.footer-left[aria-label]");
    expect(source).toContain("flow-add-menu-asset-item");
    // Exact /asb/ fingerprint and UUID predicates now run in the same
    // synchronous DOM evaluation as row.click(), not in two separate probes.
    const bind = source.slice(source.indexOf('async function bindRealtimeReferenceMedia('), source.indexOf('async function bindRealtimeMode('));
    expect(bind).toContain('FLOW_READ_REFERENCE_CHIP_IDS_SRC');
    expect(bind).toContain("uuid(u)===id||(fp&&fingerprint(u)===fp)");
    expect(bind).toContain('exact.length>1');
    expect(bind).toContain("row.click();return {state:'selected',search}");
    expect(bind).toContain("visibility!=='hidden'");
    expect(bind).toContain("'__unverified__'");
    expect(bind).not.toContain('Exact picker asset changed before selection.');
    expect(FLOW_READ_REFERENCE_CHIP_IDS_SRC).toContain("closest('flow-base-prompt-box, flow-prompt-box')");
    expect(FLOW_READ_REFERENCE_CHIP_IDS_SRC).toContain("'__unverified__'");
    expect(FLOW_READ_REFERENCE_CHIP_IDS_SRC).toContain('button.chip-container[aria-label="Thành phần"]');
    expect(FLOW_READ_REFERENCE_CHIP_IDS_SRC).toContain('rect.width > 0 && rect.height > 0');
    expect(source).not.toContain("type: 'FLOWGRAPH_INTERNAL_SET_COMPONENT_MODE'");
    expect(source).toContain('rect.width > 0 && rect.height > 0');
  });
});
