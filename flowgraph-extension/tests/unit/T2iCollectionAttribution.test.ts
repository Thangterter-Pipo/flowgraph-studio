// Flow UI T2I x2–x4 attribution (spec 2026-11-05-t2i-multi-image-flow-ui-design.md).
// Pure helpers only: no Chrome, no provider. The worker feeds them gallery
// candidates and the prompt-carrying ogiZ0b requests it observed over CDP.
import { describe, expect, it } from 'vitest';
import {
  FlowUiCollectionNetworkTracker,
  collectionPromptUsable,
  describeFlowImageRequestShape,
  extractFlowImageResponseIds,
  selectAttributedImageCollection,
} from '../../src/background/t2iCollectionAttribution';

const A = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const B = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const C = 'cccccccc-dddd-4eee-8fff-000000000000';
const OLD = '99999999-8888-4777-8666-555555555555';
const PROJECT = '11111111-2222-3333-4444-555555555555';
const PROMPT = 'A small paper boat on a calm lake at sunrise';
const TOKEN = 'SYNTHETIC_CAPTCHA_TOKEN_DO_NOT_LEAK';
const match = (mediaId: string, matchedPrompt = true) => ({ mediaId, matchedPrompt });
const base = { count: 2, baselineIds: [OLD], claimedIds: [] as string[], timedOut: false };

function imageResponse(...ids: string[]) {
  const inner = JSON.stringify([ids.map((id) => `https://flow-content.google/image/${id}?sig=SECRET`)]);
  const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', inner]]);
  return `)]}'\n${chunk.length}\n${chunk}\n`;
}

function imagePostData(prompt: string, items = 1) {
  const context = [null, 22, null, null, null, PROJECT, null, null, null, null, [TOKEN, 1]];
  const item = [null, null, null, 42, 3, 'NARWHAL', null, context, [[[prompt]]], null, null, null, 'U1', 'U2'];
  const inner = [null, Array.from({ length: items }, () => item), 1, context, ['U3']];
  const freq = JSON.stringify([[['ogiZ0b', JSON.stringify(inner), null, 'generic']]]);
  return new URLSearchParams({ 'f.req': freq, at: 'SYNTHETIC_AT' }).toString();
}

const IMAGE_URL = 'https://flow.google.com/_/AiSandboxAngularFrontend/data/batchexecute?rpcids=ogiZ0b&source-path=%2Fproject%2Fp&rt=c';

describe('selectAttributedImageCollection', () => {
  it('completes with exactly N fresh prompt-matching IDs ordered by request send order, not gallery order', () => {
    const verdict = selectAttributedImageCollection({ ...base, candidates: [match(B), match(A)], responses: [[A], [B]] });
    expect(verdict).toEqual({ state: 'COMPLETE', mediaIds: [A, B] });
  });

  it('orders by position inside one response when the UI packs variants into a single RPC', () => {
    const verdict = selectAttributedImageCollection({ ...base, candidates: [match(A), match(B)], responses: [[B, A]] });
    expect(verdict).toEqual({ state: 'COMPLETE', mediaIds: [B, A] });
  });

  it('ignores baseline, claimed and prompt-mismatched tiles', () => {
    const verdict = selectAttributedImageCollection({
      ...base, claimedIds: [C], candidates: [match(OLD), match(C), match(A), match(B, false)], responses: [[A], [B], [C]].slice(0, 2),
    });
    expect(verdict).toEqual({ state: 'PENDING', matched: 1 });
  });

  it('stays pending while a matching tile has no read response yet, then fails ambiguous at the deadline', () => {
    const args = { ...base, candidates: [match(A), match(B)], responses: [[A], undefined] };
    expect(selectAttributedImageCollection(args)).toEqual({ state: 'PENDING', matched: 1 });
    expect(selectAttributedImageCollection({ ...args, timedOut: true }))
      .toEqual({ state: 'AMBIGUOUS', reason: 'MATCH_WITHOUT_RESPONSE', matched: 1 });
  });

  it('fails partial at the deadline when fewer than N images were verified', () => {
    expect(selectAttributedImageCollection({ ...base, candidates: [match(A)], responses: [[A], []], timedOut: true }))
      .toEqual({ state: 'PARTIAL', matched: 1 });
  });

  it('fails ambiguous on too many matching tiles, a shared ID, or extra prompt-carrying requests', () => {
    expect(selectAttributedImageCollection({ ...base, candidates: [match(A), match(B), match(C)], responses: [[A], [B]] }))
      .toMatchObject({ state: 'AMBIGUOUS', reason: 'TOO_MANY_MATCHES' });
    expect(selectAttributedImageCollection({ ...base, candidates: [match(A), match(B)], responses: [[A, B], [B]] }))
      .toMatchObject({ state: 'AMBIGUOUS', reason: 'ID_IN_MULTIPLE_RESPONSES' });
    expect(selectAttributedImageCollection({ ...base, candidates: [match(A)], responses: [[A], [], []] }))
      .toMatchObject({ state: 'AMBIGUOUS', reason: 'TOO_MANY_REQUESTS' });
  });

  it('does not complete while a POST body is still unverified, and fails ambiguous if it stays unverified', () => {
    const args = { ...base, candidates: [match(A), match(B)], responses: [[A], [B]], pendingRequests: 1 };
    expect(selectAttributedImageCollection(args)).toEqual({ state: 'PENDING', matched: 2 });
    expect(selectAttributedImageCollection({ ...args, timedOut: true }))
      .toEqual({ state: 'AMBIGUOUS', reason: 'UNVERIFIED_REQUEST', matched: 2 });
  });

  it('ignores a UUID shared by responses when it is not one of the matched tiles', () => {
    const verdict = selectAttributedImageCollection({ ...base, candidates: [match(A), match(B)], responses: [[A, OLD], [B, OLD]] });
    expect(verdict).toEqual({ state: 'COMPLETE', mediaIds: [A, B] });
  });

  it('compares IDs case-insensitively', () => {
    const verdict = selectAttributedImageCollection({ ...base, candidates: [match(A.toUpperCase()), match(B)], responses: [[A], [B]] });
    expect(verdict).toEqual({ state: 'COMPLETE', mediaIds: [A.toUpperCase(), B] });
  });
});

describe('extractFlowImageResponseIds', () => {
  it('reads image IDs from flow-content image URLs in order, excluding inputs', () => {
    expect(extractFlowImageResponseIds(imageResponse(B, A), [PROJECT])).toEqual([B, A]);
  });
  it('accepts escaped slashes and falls back to bare UUIDs when no image URL is present', () => {
    expect(extractFlowImageResponseIds(`"https:\\/\\/flow-content.google\\/image\\/${A}"`, [])).toEqual([A]);
    expect(extractFlowImageResponseIds(`[["${PROJECT}","${C}"]]`, [PROJECT])).toEqual([C]);
  });
});

describe('describeFlowImageRequestShape', () => {
  it('describes slot types, model, aspect and surface without prompt, token or IDs', () => {
    const shape = describeFlowImageRequestShape(imagePostData(PROMPT, 2));
    expect(shape).toMatchObject({ itemCount: 2, innerSlotTypes: ['null', 'array', 'number', 'array', 'array'] });
    expect(shape?.items[0]).toMatchObject({ aspect: 3, model: 'NARWHAL', surface: 22, hasReferences: false, captchaSlotTypes: ['string', 'number'] });
    const serialized = JSON.stringify(shape);
    for (const secret of [PROMPT, TOKEN, PROJECT, 'SYNTHETIC_AT', 'U1']) expect(serialized).not.toContain(secret);
  });
  it('returns null for non-image or malformed bodies', () => {
    expect(describeFlowImageRequestShape('not a form')).toBeNull();
    expect(describeFlowImageRequestShape(new URLSearchParams({ 'f.req': '[[["YhhmEf","[]",null,"generic"]]]' }).toString())).toBeNull();
  });
});

describe('FlowUiCollectionNetworkTracker', () => {
  it('tracks only prompt-carrying ogiZ0b POSTs in send order and reads their response IDs', () => {
    const tracker = new FlowUiCollectionNetworkTracker(PROMPT, [PROJECT]);
    expect(tracker.onRequestWillBeSent('r1', IMAGE_URL, 'POST', imagePostData(PROMPT))).toBe('TRACKED');
    expect(tracker.onRequestWillBeSent('r2', IMAGE_URL, 'POST', undefined)).toBe('NEEDS_POST_DATA');
    expect(tracker.onRequestWillBeSent('poll', IMAGE_URL.replace('ogiZ0b', 'Zzl0ze'), 'POST', 'x')).toBe('IGNORED');
    expect(tracker.onRequestWillBeSent('other', IMAGE_URL, 'POST', imagePostData('Someone else made this image'))).toBe('IGNORED');
    expect(tracker.snapshot()).toMatchObject({ rpcCount: 1, unverified: 1, responses: [undefined] });
    tracker.onPostData('r2', imagePostData(PROMPT));
    tracker.onResponseBody('r2', imageResponse(B));
    tracker.onResponseBody('r1', imageResponse(A));
    tracker.onResponseBody('other', imageResponse(C));
    const snapshot = tracker.snapshot();
    expect(snapshot).toMatchObject({ rpcCount: 2, unverified: 0, responses: [[A], [B]] });
    expect(snapshot.requestShapes).toHaveLength(2);
    expect(tracker.isTracked('poll')).toBe(false);
  });
  it('records an image RPC error envelope code without treating its UUIDs as results', () => {
    const tracker = new FlowUiCollectionNetworkTracker(PROMPT, []);
    tracker.onRequestWillBeSent('r1', IMAGE_URL, 'POST', imagePostData(PROMPT));
    const chunk = JSON.stringify([['wrb.fr', 'ogiZ0b', null, null, null, [5, A]]]);
    tracker.onResponseBody('r1', `)]}'\n${chunk.length}\n${chunk}\n`);
    expect(tracker.snapshot()).toMatchObject({ rpcCount: 1, responses: [[]], rpcErrorCodes: [5] });
  });
  it('treats an unreadable POST body as not ours', () => {
    const tracker = new FlowUiCollectionNetworkTracker(PROMPT, []);
    tracker.onRequestWillBeSent('r1', IMAGE_URL, 'POST', undefined);
    tracker.onPostData('r1', '');
    expect(tracker.snapshot()).toMatchObject({ rpcCount: 0, unverified: 0, responses: [] });
  });
});

describe('collectionPromptUsable', () => {
  it('requires enough prompt text to identify the request on the wire', () => {
    expect(collectionPromptUsable('  short ')).toBe(false);
    expect(collectionPromptUsable(PROMPT)).toBe(true);
  });
});
