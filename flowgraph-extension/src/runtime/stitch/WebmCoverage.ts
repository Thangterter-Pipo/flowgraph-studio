import { RuntimeError } from '../RuntimeError';

type Element = { id: number; start: number; end: number; unknown: boolean };
type Track = { type: number; duration: number; count: number; last: number; end: number; alpha: boolean; maxAddition: number };
export const WEBM_COVERAGE_MAX_BYTES = 256 * 1024 * 1024;
const TOLERANCE = 0.15;
const LEVEL_ONE = [0x114d9b74, 0x1549a966, 0x1654ae6b, 0x1f43b675, 0x1c53bb6b, 0x1254c367];
function fail(reason: string): never {
  throw new RuntimeError('MEDIA_FAILED', `Stitch encoded coverage failed: ${reason} No artifact was published; retry recording with Studio visible.`);
}
export async function readWebmBytes(blob: Blob, signal?: AbortSignal): Promise<Uint8Array> {
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
  if (!blob.size || blob.size > WEBM_COVERAGE_MAX_BYTES) fail('Invalid recording size.');
  const reader = blob.stream().getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const bytes = new Uint8Array(blob.size); let offset = 0;
    while (true) {
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
      const { done, value } = await reader.read();
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
      if (done) break;
      if (!value.length || value.length > bytes.length - offset) fail('Invalid streamed recording size.');
      bytes.set(value, offset); offset += value.length;
    }
    if (offset !== bytes.length) fail('Truncated streamed recording.');
    return bytes;
  } finally {
    signal?.removeEventListener('abort', abort);
    void reader.cancel().catch(() => undefined); reader.releaseLock();
  }
}
/** Timing containment only, not decoding/QC. Absolute start/end/gap tolerance
 * 150ms (3.6 frames at 24fps). No Duration header or fps-derived tail padding. */
export function assertWebmCoverage(bytes: Uint8Array, expectedEndSeconds: number, fps: number): void {
  if (!bytes.length || bytes.length > WEBM_COVERAGE_MAX_BYTES) fail('Invalid recording size.');
  if (!Number.isFinite(expectedEndSeconds) || expectedEndSeconds <= 0 || ![24, 25, 30, 60].includes(fps)) fail('Invalid timeline.');
  let budget = 200_000;
  const width = (at: number, limit: number, max: number) => {
    if (at >= limit) fail('Truncated header.');
    for (let n = 1; n <= max; n++) if (bytes[at] & (1 << (8 - n))) return n;
    return fail('Invalid variable integer.');
  };
  const vint = (at: number, limit: number) => {
    const n = width(at, limit, 8);
    if (at + n > limit) fail('Truncated variable integer.');
    let value = bytes[at] & (255 >> n);
    let unknown = value === (255 >> n);
    for (let i = 1; i < n; i++) { value = value * 256 + bytes[at + i]; unknown = unknown && bytes[at + i] === 255; }
    if (!unknown && !Number.isSafeInteger(value)) fail('Unsafe integer.');
    return { n, value, unknown };
  };
  const element = (at: number, limit: number): Element => {
    if (--budget < 0) fail('Element budget exceeded.');
    const n = width(at, limit, 4);
    if (at + n > limit) fail('Truncated id.');
    let id = 0;
    for (let i = 0; i < n; i++) id = id * 256 + bytes[at + i];
    const size = vint(at + n, limit);
    const start = at + n + size.n;
    if (!size.unknown && size.value > limit - start) fail('Truncated payload.');
    if (size.unknown && id !== 0x18538067 && id !== 0x1f43b675) fail('Unsupported unknown-sized container.');
    return { id, start, end: size.unknown ? limit : start + size.value, unknown: size.unknown };
  };
  const children = (parent: Element): Element[] => {
    if (parent.unknown) fail('Unsupported unknown-sized nested container.');
    const items: Element[] = [];
    for (let at = parent.start; at < parent.end;) {
      const item = element(at, parent.end);
      if (item.unknown) fail('Unexpected unknown-sized child.');
      items.push(item); at = item.end;
    }
    return items;
  };
  const integer = (item: Element) => {
    if (item.end - item.start < 1 || item.end - item.start > 8) fail('Invalid integer width.');
    let value = 0;
    for (let i = item.start; i < item.end; i++) value = value * 256 + bytes[i];
    if (!Number.isSafeInteger(value)) fail('Unsafe integer.');
    return value;
  };
  const text = (item: Element) => {
    if (item.end - item.start > 32) fail('Unsupported identity.');
    return new TextDecoder().decode(bytes.subarray(item.start, item.end));
  };
  const one = (items: Element[], id: number, required = true) => {
    const found = items.filter(item => item.id === id);
    if (found.length > 1 || (required && found.length !== 1)) fail('Missing or ambiguous identity/timing field.');
    return found[0];
  };
  const allowed = (items: Element[], ids: number[]) => {
    if (items.some(item => !ids.includes(item.id) && item.id !== 0xec && item.id !== 0xbf)) fail('Unsupported structure.');
  };
  const schema: Record<number, number[]> = {
    [0x114d9b74]: [0x4dbb], [0x4dbb]: [0x53ab, 0x53ac],
    [0x1254c367]: [0x7373], [0x7373]: [0x63c0, 0x67c8],
    [0x63c0]: [0x68ca, 0x63ca, 0x63c5, 0x63c9, 0x63c4, 0x63c6],
    [0x67c8]: [0x45a3, 0x447a, 0x447b, 0x4484, 0x4487, 0x4485, 0x67c8],
    [0x1c53bb6b]: [0xbb], [0xbb]: [0xb3, 0xb7],
    [0xb7]: [0xf7, 0xf1, 0xf0, 0xb2, 0x5378, 0xea, 0xdb],
    [0xdb]: [0x96, 0x97, 0x535f, 0xeb],
    [0xe0]: [0x9a, 0x9d, 0x53b8, 0x53c0, 0x53b9, 0xb0, 0xba, 0x54aa, 0x54bb, 0x54cc, 0x54dd, 0x54b0, 0x54ba, 0x54b2, 0x54b3, 0x2eb524, 0x55b0],
    [0x55b0]: [0x55b1, 0x55b2, 0x55b3, 0x55b4, 0x55b5, 0x55b6, 0x55b7, 0x55b8, 0x55b9, 0x55ba, 0x55bb, 0x55bc, 0x55bd],
    [0xe1]: [0xb5, 0x78b5, 0x9f, 0x7d7b, 0x6264],
  };
  const validateMetadata = (item: Element, depth = 0): void => {
    if (depth > 16) fail('Metadata nesting exceeds validation bound.');
    const fields = children(item);
    allowed(fields, schema[item.id]);
    for (const field of fields) if (schema[field.id]) validateMetadata(field, depth + 1);
  };
  const header = element(0, bytes.length);
  if (header.id !== 0x1a45dfa3) fail('Missing EBML header.');
  const headerFields = children(header);
  allowed(headerFields, [0x4286, 0x42f7, 0x42f2, 0x42f3, 0x4282, 0x4287, 0x4285]);
  if (text(one(headerFields, 0x4282)) !== 'webm') fail('Unsupported document type.');
  const segment = element(header.end, bytes.length);
  if (segment.id !== 0x18538067 || segment.end !== bytes.length) fail('Expected one complete Segment.');
  const top: Element[] = [];
  const clusters: Element[][] = [];
  for (let at = segment.start; at < segment.end;) {
    const item = element(at, segment.end);
    if (!LEVEL_ONE.includes(item.id) && item.id !== 0xec && item.id !== 0xbf) fail('Unsupported Segment child.');
    top.push(item);
    if (item.id !== 0x1f43b675) {
      if (schema[item.id]) validateMetadata(item);
      at = item.end; continue;
    }
    const items: Element[] = [];
    let pos = item.start;
    while (pos < item.end) {
      const child = element(pos, item.end);
      if (item.unknown && LEVEL_ONE.includes(child.id)) break;
      if (child.unknown) fail('Unsupported Cluster child.');
      items.push(child); pos = child.end;
    }
    allowed(items, [0xe7, 0xa3, 0xa0, 0xa7, 0xab]);
    clusters.push(items); at = pos;
  }
  const info = children(one(top, 0x1549a966));
  allowed(info, [0x2ad7b1, 0x4489, 0x4d80, 0x5741, 0x73a4, 0x4461, 0x7ba9]);
  const scaleField = one(info, 0x2ad7b1, false);
  const scale = scaleField ? integer(scaleField) : 1_000_000;
  if (scale <= 0) fail('Invalid TimestampScale.');
  const seconds = (ticks: number) => {
    const ns = ticks * scale;
    if (!Number.isSafeInteger(ns)) fail('Unsafe timestamp arithmetic.');
    return ns / 1e9;
  };
  const entries = children(one(top, 0x1654ae6b));
  allowed(entries, [0xae]);
  const tracks = new Map<number, Track>();
  for (const entry of entries.filter(item => item.id === 0xae)) {
    const fields = children(entry);
    allowed(fields, [0xd7, 0x73c5, 0x83, 0x86, 0x23e383, 0x63a2, 0xe0, 0xe1, 0x56aa, 0x56bb, 0x9c, 0xb9, 0x88, 0x55aa, 0x22b59c, 0x536e, 0x55ee]);
    for (const field of fields) if (schema[field.id]) validateMetadata(field);
    const addition = one(fields, 0x55ee, false);
    const maxAddition = addition ? integer(addition) : 0;
    if (maxAddition > 1) fail('Unsupported block addition mapping.');
    const video = one(fields, 0xe0, false);
    const alphaField = video ? one(children(video), 0x53c0, false) : undefined;
    const alphaMode = alphaField ? integer(alphaField) : 0;
    if (alphaMode !== 0 && alphaMode !== 1) fail('Unsupported alpha mode.');
    const delay = one(fields, 0x56aa, false);
    if (delay && integer(delay) > 120_000_000) fail('Unsupported codec delay.');
    // SeekPreRoll describes decoder warm-up when seeking, not media coverage.
    // Mediabunny's Opus muxer uses 400ms; never add it to packet timestamps.
    const preroll = one(fields, 0x56bb, false);
    if (preroll && integer(preroll) > 400_000_000) fail('Unsupported seek preroll.');
    const number = integer(one(fields, 0xd7));
    const type = integer(one(fields, 0x83));
    const codec = text(one(fields, 0x86));
    if (!number || tracks.has(number) || (type !== 1 && type !== 2)
      || (type === 1 ? !['V_VP8', 'V_VP9'].includes(codec) : codec !== 'A_OPUS')) fail('Unsupported or ambiguous track.');
    const declared = one(fields, 0x23e383, false);
    const duration = declared ? integer(declared) / 1e9 : 0;
    if (declared && (duration <= 0 || duration > (type === 1 ? 0.05 : 0.12))) fail('Unsupported packet duration.');
    tracks.set(number, { type, duration, count: 0, last: 0, end: 0, alpha: alphaMode === 1, maxAddition });
  }
  if (tracks.size !== 2 || [...tracks.values()].filter(t => t.type === 1).length !== 1) fail('Exactly one video and one audio track required.');
  const packet = (item: Element, base: number, duration?: number, discard = 0, additions?: Element) => {
    const id = vint(item.start, item.end);
    const track = tracks.get(id.value);
    if (id.unknown || !track) fail('Unknown block track.');
    if (additions) {
      // Chrome canvas VP8/VP9 may carry alpha in BlockAddID 1. Validate its
      // container, but never count these untimed auxiliary bytes as packets.
      if (track.type !== 1 || !track.alpha || track.maxAddition !== 1) fail('Undeclared alpha addition.');
      const more = children(additions);
      allowed(more, [0xa6]);
      const fields = children(one(more, 0xa6));
      allowed(fields, [0xee, 0xa5]);
      const number = one(fields, 0xee, false);
      if (number && integer(number) !== 1) fail('Unsupported block addition ID.');
      const payload = one(fields, 0xa5);
      if (payload.start === payload.end) fail('Empty alpha addition.');
    }
    const start = item.start + id.n;
    if (start + 3 >= item.end) fail('Empty or truncated media packet.');
    const relative = bytes[start] * 256 + bytes[start + 1];
    if (bytes[start + 2] & 6) fail('Laced blocks unsupported.');
    const prefix = String.fromCharCode(...bytes.subarray(start + 3, Math.min(start + 11, item.end)));
    if (prefix === 'OpusHead' || prefix === 'OpusTags') fail('Metadata is not media.');
    const time = seconds(base + (relative >= 32768 ? relative - 65536 : relative));
    if (time < 0) fail('Negative raw block timestamp.');
    const span = duration ?? track.duration;
    if (span < 0 || span > (track.type === 1 ? 0.05 : 0.12)) fail('Unsupported block duration.');
    if (!track.count) { if (time > TOLERANCE) fail('Track starts too late.'); }
    else if (time <= track.last || time - track.last > TOLERANCE + 1e-9) fail('Non-increasing timestamp or excessive packet gap.');
    track.count++; track.last = time; track.end = time + span - discard;
  };
  for (const cluster of clusters) {
    const base = integer(one(cluster, 0xe7));
    for (const item of cluster) {
      if (item.id === 0xa3) packet(item, base);
      else if (item.id === 0xa0) {
        const fields = children(item);
        allowed(fields, [0xa1, 0x9b, 0xfb, 0x75a2, 0x75a1]);
        const duration = one(fields, 0x9b, false);
        const padding = one(fields, 0x75a2, false);
        let discard = 0;
        if (padding) {
          const length = padding.end - padding.start;
          if (length < 1 || length > 8) fail('Invalid discard padding width.');
          let value = bytes[padding.start] & 128 ? -1 : 0;
          for (let at = padding.start; at < padding.end; at++) value = value * 256 + bytes[at];
          if (!Number.isSafeInteger(value) || value < 0 || value > 120_000_000) fail('Unsupported discard padding.');
          discard = value / 1e9;
        }
        packet(one(fields, 0xa1), base, padding ? 0 : duration ? seconds(integer(duration)) : undefined, discard, one(fields, 0x75a1, false));
      }
    }
  }
  for (const track of tracks.values()) {
    if (!track.count || Math.abs(expectedEndSeconds - track.end) > TOLERANCE + 1e-9) fail(`${track.type === 1 ? 'Video' : 'Audio'} packets do not reach planned ending.`);
  }
}
