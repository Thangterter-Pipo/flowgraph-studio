// t2iCollectionAttribution.ts — pure helpers for Text-to-Image x2–x4 through the
// Flow UI composer (spec docs/superpowers/specs/2026-11-05-t2i-multi-image-flow-ui-design.md).
//
// One Generate click makes Flow send its own image RPC(s). An image belongs to
// this run only when it is (a) a new gallery tile, (b) not claimed by another
// node, (c) carrying our prompt, and (d) present in the response of exactly one
// prompt-carrying image RPC observed for this submit. Order follows request
// send order (then position inside a response), never gallery order.
// No Chrome APIs here: the worker feeds observations in.

import { FLOW_BATCH_RPC, parseFlowBatchEnvelope } from '../adapters/google-flow/batch/FlowBatchProtocol';
import { isPromptCarryingBatchexecute } from './swGenerateResponseCapture';

export interface CollectionCandidate {
  mediaId: string;
  matchedPrompt: boolean;
}

export type CollectionAmbiguity =
  | 'TOO_MANY_REQUESTS'
  | 'TOO_MANY_MATCHES'
  | 'ID_IN_MULTIPLE_RESPONSES'
  | 'UNVERIFIED_REQUEST'
  | 'MATCH_WITHOUT_RESPONSE';

export type CollectionVerdict =
  | { state: 'COMPLETE'; mediaIds: string[] }
  | { state: 'PENDING'; matched: number }
  | { state: 'AMBIGUOUS'; reason: CollectionAmbiguity; matched: number }
  | { state: 'PARTIAL'; matched: number };

export interface CollectionAttributionInput {
  count: number;
  baselineIds: readonly string[];
  claimedIds: readonly string[];
  candidates: readonly CollectionCandidate[];
  /** One entry per prompt-carrying image RPC in send order; undefined until its body is read. */
  responses: ReadonlyArray<readonly string[] | undefined>;
  /** Image RPCs whose POST body has not been read yet (may or may not be ours). */
  pendingRequests?: number;
  /** True on the final tick: anything short of COMPLETE must fail closed. */
  timedOut: boolean;
}

const lower = (value: string) => value.toLowerCase();

export function selectAttributedImageCollection(input: CollectionAttributionInput): CollectionVerdict {
  const baseline = new Set(input.baselineIds.map(lower));
  const claimed = new Set(input.claimedIds.map(lower));
  const seen = new Set<string>();
  const matched: CollectionCandidate[] = [];
  for (const candidate of input.candidates) {
    const id = candidate.mediaId ? lower(candidate.mediaId) : '';
    if (!id || seen.has(id) || baseline.has(id) || claimed.has(id) || !candidate.matchedPrompt) continue;
    seen.add(id);
    matched.push(candidate);
  }

  if (input.responses.length > input.count) {
    return { state: 'AMBIGUOUS', reason: 'TOO_MANY_REQUESTS', matched: matched.length };
  }
  if (matched.length > input.count) {
    return { state: 'AMBIGUOUS', reason: 'TOO_MANY_MATCHES', matched: matched.length };
  }

  const located: Array<{ candidate: CollectionCandidate; request: number; position: number }> = [];
  let withoutResponse = 0;
  for (const candidate of matched) {
    const id = lower(candidate.mediaId);
    const hits: Array<{ request: number; position: number }> = [];
    input.responses.forEach((ids, request) => {
      const position = ids ? ids.findIndex((value) => lower(value) === id) : -1;
      if (position >= 0) hits.push({ request, position });
    });
    if (hits.length > 1) {
      return { state: 'AMBIGUOUS', reason: 'ID_IN_MULTIPLE_RESPONSES', matched: matched.length };
    }
    if (hits.length === 1) located.push({ candidate, ...hits[0] });
    else withoutResponse += 1;
  }

  const verified = located.length;
  const pending = input.pendingRequests ?? 0;
  if (verified === input.count && withoutResponse === 0 && pending === 0) {
    located.sort((a, b) => a.request - b.request || a.position - b.position);
    return { state: 'COMPLETE', mediaIds: located.map((entry) => entry.candidate.mediaId) };
  }
  if (!input.timedOut) return { state: 'PENDING', matched: verified };
  if (pending > 0) return { state: 'AMBIGUOUS', reason: 'UNVERIFIED_REQUEST', matched: verified };
  if (withoutResponse > 0) return { state: 'AMBIGUOUS', reason: 'MATCH_WITHOUT_RESPONSE', matched: verified };
  return { state: 'PARTIAL', matched: verified };
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// Slashes may arrive JSON-escaped (\/) one or more times inside batchexecute chunks.
const IMAGE_URL_ID_RE = new RegExp(`flow-content\\.google(?:\\\\*/)+image(?:\\\\*/)+(${UUID})`, 'gi');
const BARE_UUID_RE = new RegExp(UUID, 'gi');

/** Image media IDs in a Flow image RPC response, in order, lower-cased, minus inputs. */
export function extractFlowImageResponseIds(body: string, exclude: readonly string[]): string[] {
  const skip = new Set(exclude.map(lower));
  const collect = (re: RegExp, group: number) => {
    const found: string[] = [];
    for (const match of String(body ?? '').matchAll(re)) {
      const id = lower(match[group]);
      if (!skip.has(id) && !found.includes(id)) found.push(id);
    }
    return found;
  };
  const fromUrls = collect(IMAGE_URL_ID_RE, 1);
  return fromUrls.length ? fromUrls : collect(BARE_UUID_RE, 0);
}

export interface FlowImageRequestItemShape {
  slotTypes: string[];
  aspect: number | null;
  model: string | null;
  surface: number | null;
  hasReferences: boolean;
  captchaSlotTypes: string[];
}

export interface FlowImageRequestShape {
  itemCount: number;
  innerSlotTypes: string[];
  items: FlowImageRequestItemShape[];
}

const MODEL_ID_RE = /^[A-Z][A-Z0-9_]{1,95}$/;
const typeOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const intOrNull = (value: unknown) => (Number.isInteger(value) ? value as number : null);

/**
 * Value-free description of the image RPC body the Flow UI itself sent: slot
 * types, aspect/surface integers and the model wire ID only. Never the prompt,
 * reCAPTCHA token, project or client UUIDs. Used to compare against our own
 * batch builder when the direct route returns [5].
 */
export function describeFlowImageRequestShape(postData: string): FlowImageRequestShape | null {
  try {
    const freq = new URLSearchParams(postData).get('f.req');
    if (!freq) return null;
    const rpc = (JSON.parse(freq) as unknown[][][])?.[0]?.[0];
    if (!Array.isArray(rpc) || rpc[0] !== FLOW_BATCH_RPC.GENERATE_IMAGE || typeof rpc[1] !== 'string') return null;
    const inner = JSON.parse(rpc[1]) as unknown;
    if (!Array.isArray(inner)) return null;
    const rawItems = Array.isArray(inner[1]) ? inner[1] : [];
    const items = rawItems.slice(0, 8).map((raw): FlowImageRequestItemShape => {
      const item = Array.isArray(raw) ? raw : [];
      const context = Array.isArray(item[7]) ? item[7] : [];
      const model = typeof item[5] === 'string' && MODEL_ID_RE.test(item[5]) ? item[5] : null;
      return {
        slotTypes: item.slice(0, 20).map(typeOf),
        aspect: intOrNull(item[4]),
        model,
        surface: intOrNull(context[1]),
        hasReferences: Array.isArray(item[2]) && item[2].length > 0,
        captchaSlotTypes: Array.isArray(context[10]) ? context[10].slice(0, 4).map(typeOf) : [],
      };
    });
    return { itemCount: rawItems.length, innerSlotTypes: inner.slice(0, 12).map(typeOf), items };
  } catch {
    return null;
  }
}

/** Enough prompt text to recognize the image RPC on the wire (mirrors isPromptCarryingBatchexecute). */
export function collectionPromptUsable(prompt: string): boolean {
  return prompt.replace(/\s+/g, ' ').trim().slice(0, 48).length >= 8;
}

type TrackedRequest = {
  requestId: string;
  ours: boolean;
  ids?: string[];
  rpcErrorCode?: number | null;
  shape?: FlowImageRequestShape | null;
};

export interface CollectionNetworkSnapshot {
  rpcCount: number;
  unverified: number;
  responses: Array<string[] | undefined>;
  /** Leading integer of an image RPC error envelope per failed request (e.g. 5), never its message. */
  rpcErrorCodes: number[];
  requestShapes: FlowImageRequestShape[];
}

function isImageBatchPost(url: string, method: string | undefined): boolean {
  if ((method ?? '').toUpperCase() !== 'POST' || !/\/batchexecute\b/.test(url)) return false;
  try {
    return (new URL(url, 'https://flow.google.com').searchParams.get('rpcids') ?? '')
      .split(',').includes(FLOW_BATCH_RPC.GENERATE_IMAGE);
  } catch {
    return false;
  }
}

function primaryRpcErrorCode(body: string): number | null | undefined {
  const envelope = parseFlowBatchEnvelope(body).find((entry) => entry.rpcId === FLOW_BATCH_RPC.GENERATE_IMAGE);
  if (!envelope || envelope.error === undefined) return undefined;
  const detail = envelope.error;
  if (Number.isInteger(detail)) return detail as number;
  return Array.isArray(detail) && Number.isInteger(detail[0]) ? detail[0] as number : null;
}

/** Observes CDP Network events for one Flow UI submit and keeps only our image RPCs. */
export class FlowUiCollectionNetworkTracker {
  private readonly requests: TrackedRequest[] = [];

  constructor(private readonly prompt: string, private readonly exclude: readonly string[]) {}

  onRequestWillBeSent(requestId: string, url: string, method: string | undefined, postData: string | undefined): 'TRACKED' | 'NEEDS_POST_DATA' | 'IGNORED' {
    if (!requestId || !isImageBatchPost(url, method) || this.find(requestId)) return 'IGNORED';
    if (!postData) {
      this.requests.push({ requestId, ours: false });
      return 'NEEDS_POST_DATA';
    }
    if (!isPromptCarryingBatchexecute(url, method, postData, this.prompt)) return 'IGNORED';
    this.requests.push({ requestId, ours: true, shape: describeFlowImageRequestShape(postData) });
    return 'TRACKED';
  }

  /** Resolve a request whose body was not inlined; a non-matching or empty body is dropped. */
  onPostData(requestId: string, postData: string | undefined): void {
    const entry = this.find(requestId);
    if (!entry || entry.ours) return;
    if (postData && isPromptCarryingBatchexecute('/batchexecute', 'POST', postData, this.prompt)) {
      entry.ours = true;
      entry.shape = describeFlowImageRequestShape(postData);
    } else {
      this.requests.splice(this.requests.indexOf(entry), 1);
    }
  }

  onResponseBody(requestId: string, body: string): void {
    const entry = this.find(requestId);
    if (!entry || entry.ids) return;
    entry.rpcErrorCode = primaryRpcErrorCode(body);
    entry.ids = entry.rpcErrorCode === undefined ? extractFlowImageResponseIds(body, this.exclude) : [];
  }

  isTracked(requestId: string): boolean {
    return Boolean(this.find(requestId));
  }

  snapshot(): CollectionNetworkSnapshot {
    const ours = this.requests.filter((entry) => entry.ours);
    return {
      rpcCount: ours.length,
      unverified: this.requests.length - ours.length,
      responses: ours.map((entry) => (entry.ids ? [...entry.ids] : undefined)),
      rpcErrorCodes: ours.filter((entry) => entry.rpcErrorCode !== undefined).map((entry) => entry.rpcErrorCode ?? -1),
      requestShapes: ours.map((entry) => entry.shape).filter((shape): shape is FlowImageRequestShape => Boolean(shape)),
    };
  }

  private find(requestId: string): TrackedRequest | undefined {
    return this.requests.find((entry) => entry.requestId === requestId);
  }
}
