import { describe, expect, it } from 'vitest';
import { assertWebmCoverage } from '../../src/runtime/stitch/WebmCoverage';
// Synthetic EBML only: these bytes are timing fixtures, NOT live/decodable media.
const id = (n: number) => {
  const hex = n.toString(16).padStart(n.toString(16).length + n.toString(16).length % 2, '0');
  return Array.from(Buffer.from(hex, 'hex'));
};
const uint = (n: number): number[] => {
  const out = [n % 256];
  while ((n = Math.floor(n / 256)) > 0) out.unshift(n % 256);
  return out;
};
const el = (tag: number, data: number[], unknown = false): number[] => {
  let width = 1;
  while (data.length >= 2 ** (7 * width) - 1) width++;
  const size = Array(width).fill(0) as number[];
  let n = data.length;
  for (let i = width - 1; i >= 0; i--) { size[i] = n % 256; n = Math.floor(n / 256); }
  size[0] |= 1 << (8 - width);
  return [...id(tag), ...(unknown ? [0xff] : size), ...data];
};
const text = (s: string) => Array.from(new TextEncoder().encode(s));
const block = (track: number, ms: number, flags = 0x80, payload = [0x80, 1]) =>
  [0x80 | track, (ms >> 8) & 255, ms & 255, flags, ...payload];
const track = (number: number, type: number, codec: string, duration = 40_000_000) => el(0xae, [
  ...el(0xd7, uint(number)), ...el(0x83, uint(type)), ...el(0x86, text(codec)),
  ...(duration ? el(0x23e383, uint(duration)) : []),
]);
const header = el(0x1a45dfa3, el(0x4282, text('webm')));
const info = (scale = 1_000_000) => {
  const duration = new Uint8Array(8);
  new DataView(duration.buffer).setFloat64(0, 7564);
  return el(0x1549a966, [...el(0x2ad7b1, uint(scale)), ...el(0x4489, [...duration])]);
};
const tracks = () => el(0x1654ae6b, [...track(1, 1, 'V_VP8'), ...track(2, 2, 'A_OPUS', 0)]);
const cluster = (data: number[], unknown = false, time = 0) =>
  el(0x1f43b675, [...el(0xe7, uint(time)), ...data], unknown);
const webm = (data: number[], unknown = false) => new Uint8Array([...header, ...el(0x18538067, data, unknown)]);
const fixture = (videoEnd = 7560) => {
  const packets: number[] = [];
  for (let t = 0; t <= 7520; t += 40) {
    if (t < videoEnd) packets.push(...el(0xa3, block(1, Math.min(t, videoEnd - 40))));
    packets.push(...el(0xa3, block(2, t, 0x80, [0x10, 1]))); // Opus code 0, 40ms
  }
  return webm([...info(), ...tracks(), ...cluster(packets)]);
};


const check = (bytes: Uint8Array) => assertWebmCoverage(bytes, 7.564, 24);
describe('WebM synthetic timing fixtures (not media decoding)', () => {
  it('accepts complete packets independent of Duration header', () => expect(() => check(fixture())).not.toThrow());
  it('rejects missing video ending', () => expect(() => check(fixture(5562))).toThrow(/Video/));
  it.each([0, 1, 10, 100])('rejects truncated bytes %s', n => expect(() => check(fixture().slice(0, n))).toThrow());
  it('rejects one byte truncated', () => expect(() => check(fixture().slice(0, -1))).toThrow());
  it('rejects missing tracks', () => expect(() => check(webm(info()))).toThrow());
  it('rejects duplicate Info', () => expect(() => check(webm([...info(), ...info(), ...tracks()]))).toThrow());
  it('rejects duplicate Tracks', () => expect(() => check(webm([...info(), ...tracks(), ...tracks()]))).toThrow());
  it('rejects duplicate track numbers', () => expect(() => check(webm([...info(), ...el(0x1654ae6b, [...track(1, 1, 'V_VP8'), ...track(1, 2, 'A_OPUS')])]))).toThrow());
  it('rejects unsupported codec', () => expect(() => check(webm([...info(), ...el(0x1654ae6b, [...track(1, 1, 'V_AV1'), ...track(2, 2, 'A_OPUS')])]))).toThrow());
  it('rejects giant declared duration', () => expect(() => check(webm([...info(), ...el(0x1654ae6b, [...track(1, 1, 'V_VP8', 2_000_000_000), ...track(2, 2, 'A_OPUS')])]))).toThrow());
  it('rejects unknown-sized Info', () => expect(() => check(webm(el(0x1549a966, [], true)))).toThrow());
  it('rejects unsupported container', () => expect(() => check(webm(el(0x1043a770, [])))).toThrow());
  const packets = (filter: (track: number, t: number) => boolean, group = false) => {
    const out: number[] = [];
    for (let t = 0; t <= 7520; t += 40) for (const tr of [1, 2]) if (filter(tr, t)) {
      out.push(...(group ? el(0xa0, [...el(0xa1, block(tr, t)), ...el(0x9b, uint(40))]) : el(0xa3, block(tr, t))));
    }
    return out;
  };
  const wrapped = (p: number[]) => webm([...info(), ...tracks(), ...cluster(p)]);
  it('accepts Chrome MaxBlockAdditionID', () => {
    const video = el(0xae, [...el(0xd7, [1]), ...el(0x83, [1]), ...el(0x86, text('V_VP9')), ...el(0x55ee, [0])]);
    expect(() => check(webm([...info(), ...el(0x1654ae6b, [...video, ...track(2, 2, 'A_OPUS')]), ...cluster(packets(() => true))]))).not.toThrow();
  });
  it.each([0x114d9b74, 0x1254c367, 0x1c53bb6b])('rejects malformed nested metadata %s', tag => {
    expect(() => check(webm([...info(), ...tracks(), ...el(tag, [0]), ...cluster(packets(() => true))]))).toThrow();
  });
  it('rejects excessive signed DiscardPadding', () => {
    const data = [...packets((tr, t) => tr !== 2 || t < 7520), ...el(0xa0, [...el(0xa1, block(2, 7520)), ...el(0x75a2, uint(1_000_000_000))])];
    expect(() => check(wrapped(data))).toThrow(/padding/i);
  });
  it('accepts finite nested SeekHead Tags and Cues', () => {
    const metadata = [...el(0x114d9b74, el(0x4dbb, el(0x53ac, [0]))),
      ...el(0x1254c367, el(0x7373, el(0x67c8, el(0x4487, text('test'))))),
      ...el(0x1c53bb6b, el(0xbb, [...el(0xb3, [0]), ...el(0xb7, el(0xf7, [1]))]))];
    expect(() => check(webm([...info(), ...tracks(), ...metadata, ...cluster(packets(() => true))]))).not.toThrow();
  });
  it.each([[], Array(9).fill(0), [255]])('rejects invalid signed padding %#', (...padding) => {
    const group = el(0xa0, [...el(0xa1, block(2, 7520)), ...el(0x75a2, padding)]);
    expect(() => check(wrapped([...packets((tr, t) => tr !== 2 || t < 7520), ...group]))).toThrow(/padding/i);
  });
  it('accepts small tail padding without duration credit', () => {
    const group = el(0xa0, [...el(0xa1, block(2, 7520)), ...el(0x75a2, uint(6_500_000))]);
    expect(() => check(wrapped([...packets((tr, t) => tr !== 2 || t < 7520), ...group]))).not.toThrow();
  });
  const alphaFixture = (extra: number[], videoEnd = 7520, alpha = 1, maxAddition = 1) => {
    const video = el(0xae, [...el(0xd7, [1]), ...el(0x83, [1]), ...el(0x86, text('V_VP9')),
      ...el(0x55ee, [maxAddition]), ...el(0xe0, el(0x53c0, [alpha]))]);
    const data: number[] = [];
    for (let t = 0; t <= 7520; t += 40) {
      if (t <= videoEnd) data.push(...el(0xa0, [...el(0xa1, block(1, t)), ...extra]));
      data.push(...el(0xa3, block(2, t)));
    }
    return webm([...info(), ...el(0x1654ae6b, [...video, ...track(2, 2, 'A_OPUS')]), ...cluster(data)]);
  };
  const alphaAddition = (number = 1, payload = [0x80, 1]) =>
    el(0x75a1, el(0xa6, [...el(0xee, [number]), ...el(0xa5, payload)]));
  it('accepts Chrome VP9 alpha BlockAdditions without counting extra packets', () => {
    expect(() => check(alphaFixture(alphaAddition()))).not.toThrow();
    expect(() => check(alphaFixture(alphaAddition(), 5520))).toThrow(/Video/);
  });
  it.each([
    ['unknown addition ID', alphaAddition(2)],
    ['empty alpha payload', alphaAddition(1, [])],
    ['malformed additions', el(0x75a1, [0])],
    ['duplicate alpha payload', el(0x75a1, el(0xa6, [...el(0xa5, [1]), ...el(0xa5, [1])]))],
  ])('rejects %s', (_, extra) => expect(() => check(alphaFixture(extra as number[]))).toThrow());
  it('rejects undeclared alpha additions', () => {
    expect(() => check(alphaFixture(alphaAddition(), 7520, 0))).toThrow();
    expect(() => check(alphaFixture(alphaAddition(), 7520, 1, 0))).toThrow();
  });
  const prerollFixture = (preroll: number, delay = 6_500_000, complete = true) => {
    const audio = el(0xae, [...el(0xd7, [2]), ...el(0x83, [2]), ...el(0x86, text('A_OPUS')),
      ...el(0x56aa, uint(delay)), ...el(0x56bb, uint(preroll))]);
    return webm([...info(), ...el(0x1654ae6b, [...track(1, 1, 'V_VP9'), ...audio]),
      ...cluster(packets((tr, t) => complete || tr === 2 || t < 5560))]);
  };
  it('accepts Mediabunny Opus seek preroll independently of codec delay', () => {
    expect(() => check(prerollFixture(400_000_000))).not.toThrow();
  });
  it('does not let seek preroll grant missing media coverage', () => {
    expect(() => check(prerollFixture(400_000_000, 6_500_000, false))).toThrow(/Video/);
  });
  it('keeps codec delay and seek preroll independently bounded', () => {
    expect(() => check(prerollFixture(400_000_001))).toThrow(/preroll/i);
    expect(() => check(prerollFixture(400_000_000, 120_000_001))).toThrow(/delay/i);
  });
  it('supports BlockGroup with small BlockDuration', () => expect(() => check(wrapped(packets(() => true, true)))).not.toThrow());
  it('rejects missing audio ending', () => expect(() => check(wrapped(packets((tr, t) => tr === 1 || t < 5560)))).toThrow(/Audio/));
  it.each([1, 2])('rejects interior gaps on track %s', tr => expect(() => check(wrapped(packets((track, t) => track !== tr || t < 2000 || t > 2400)))).toThrow(/gap/));
  it.each([1, 2])('rejects late starts on track %s', tr => expect(() => check(wrapped(packets((track, t) => track !== tr || t > 200)))).toThrow(/late/));
  it('supports unknown Segment and sibling unknown Clusters', () => {
    const a = cluster(packets((_, t) => t < 4000), true);
    const b = cluster(packets((_, t) => t >= 4000), true);
    expect(() => check(webm([...info(), ...tracks(), ...a, ...b], true))).not.toThrow();
  });
  it.each([
    block(3, 0), block(1, 0, 0x82), block(1, 0, 0x80, []),
    block(2, 0, 0x80, text('OpusHead')), block(2, 0, 0x80, text('OpusTags')),
  ].map(bad => [bad]))('rejects invalid block payload %#', bad => expect(() => check(wrapped(el(0xa3, bad)))).toThrow());
  it('rejects duplicate timestamps', () => expect(() => check(wrapped([...el(0xa3, block(1, 0)), ...el(0xa3, block(1, 0))]))).toThrow(/Non-increasing/));
  it('rejects nonfinite expectation', () => expect(() => assertWebmCoverage(fixture(), NaN, 24)).toThrow());
});
