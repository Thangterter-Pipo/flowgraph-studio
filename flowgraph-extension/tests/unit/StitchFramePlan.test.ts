import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import {
  planStitchTimeline, selectStitchClipDurations, stitchFrames, stitchLayersAt,
} from '../../src/runtime/stitch/StitchTimeline';

function invalid(action: () => unknown) {
  expect(action).toThrow(RuntimeError);
  expect(action).toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
}

const cases = [
  { transition: 'cut', transitionDuration: '0.5s', total: 8, start: 4 },
  { transition: 'crossfade', transitionDuration: '0.5s', total: 7.5, start: 3.5 },
  { transition: 'crossfade_1s', transitionDuration: '0.5s', total: 7, start: 3 },
  { transition: 'crossfade', transitionDuration: '1s', total: 7, start: 3 },
];

describe('Pure Stitch frame plan', () => {
  it.each(cases)('plans $transition / $transitionDuration with numeric boundaries', (config) => {
    expect(planStitchTimeline([4, 4], config)).toEqual({
      starts: [0, config.start], duration: config.total, overlap: 4 - config.start,
    });
  });

  for (const fps of [24, 25, 30, 60]) {
    it.each(cases)(`enumerates $transition / $transitionDuration at ${fps} fps`, (config) => {
      const frames = [...stitchFrames([4, 4], { ...config, fps })];
      expect(frames).toHaveLength(Math.ceil(config.total * fps));
      expect(frames[0]).toMatchObject({ index: 0, timestamp: 0, duration: 1 / fps });
      expect(frames.at(-1)!.timestamp).toBe((frames.length - 1) / fps);
      expect(frames.at(-1)!.layers[0].index).toBe(1);
      expect(frames.reduce((sum, frame) => sum + frame.duration, 0)).toBeCloseTo(config.total, 10);
      frames.forEach((frame, index) => {
        expect(frame.index).toBe(index);
        expect(frame.timestamp).toBe(index / fps);
        expect(frame.timestamp).toBeLessThan(config.total);
        expect(frame.duration).toBe(Math.min(1 / fps, config.total - index / fps));
        expect(frame.duration).toBeGreaterThan(0);
      });
    });
  }

  it('keeps source times, ordered layers and distinct compositing/audio weights', () => {
    const durations = [4, 4];
    const timeline = planStitchTimeline(durations, { transition: 'crossfade' });
    expect(stitchLayersAt(3.5, durations, timeline)).toEqual([
      { index: 0, sourceTime: 3.5, opacity: 1, gain: 1 },
      { index: 1, sourceTime: 0, opacity: 0, gain: 0 },
    ]);
    expect(stitchLayersAt(3.75, durations, timeline)).toEqual([
      { index: 0, sourceTime: 3.75, opacity: 1, gain: 0.5 },
      { index: 1, sourceTime: 0.25, opacity: 0.5, gain: 0.5 },
    ]);
    expect(stitchLayersAt(4, durations, timeline)).toEqual([
      { index: 1, sourceTime: 0.5, opacity: 1, gain: 1 },
    ]);
    const oneSecond = planStitchTimeline(durations, { transition: 'crossfade_1s' });
    expect(stitchLayersAt(3.75, durations, oneSecond)).toEqual([
      { index: 0, sourceTime: 3.75, opacity: 1, gain: 0.25 },
      { index: 1, sourceTime: 0.75, opacity: 0.75, gain: 0.75 },
    ]);
    const cut = planStitchTimeline(durations, {});
    expect(stitchLayersAt(3.75, durations, cut)).toEqual([
      { index: 0, sourceTime: 3.75, opacity: 1, gain: 1 },
    ]);
    expect(stitchLayersAt(4, durations, cut)).toEqual([
      { index: 1, sourceTime: 0, opacity: 1, gain: 1 },
    ]);
  });

  it.each([0.5, 1])('conserves audio gain through every %s second overlap', (overlap) => {
    const durations = [4, 4, 4];
    const timeline = planStitchTimeline(durations, { transition: 'crossfade', transitionDuration: overlap });
    for (const index of [1, 2]) {
      for (const fraction of [0, 0.25, 0.5, 0.75, 0.999]) {
        const layers = stitchLayersAt(timeline.starts[index] + fraction * overlap, durations, timeline);
        expect(layers.map((layer) => layer.index)).toEqual([index - 1, index]);
        expect(layers[0].opacity).toBe(1);
        expect(layers[1].opacity).toBeCloseTo(fraction, 12);
        expect(layers[0].gain + layers[1].gain).toBeCloseTo(1, 12);
      }
    }
  });

  it.each([24, 25, 30, 60])('keeps a real partial tail at %s fps', (fps) => {
    const total = 1.01 + 1.02;
    const frames = [...stitchFrames([1.01, 1.02], { fps })];
    expect(frames).toHaveLength(Math.ceil(total * fps));
    expect(frames.at(-1)!.duration).toBeCloseTo(total - (frames.length - 1) / fps, 14);
    expect(frames.at(-1)!.duration).toBeLessThan(1 / fps);
    expect(frames.reduce((sum, frame) => sum + frame.duration, 0)).toBeCloseTo(total, 12);
  });

  it('suppresses only near-integer floating point tails', () => {
    for (const total of [1 - 1e-12, 1, 1 + 1e-12]) {
      const frames = [...stitchFrames([total], { fps: 30 })];
      expect(frames).toHaveLength(30);
      expect(frames.reduce((sum, frame) => sum + frame.duration, 0)).toBeCloseTo(total, 10);
    }
    expect([...stitchFrames([1 + 1e-8], { fps: 30 })]).toHaveLength(31);
  });

  it('defaults/coerces fps and keeps the generator bounded without allocating huge arrays', () => {
    expect([...stitchFrames([1e-12], {})]).toEqual([
      { index: 0, timestamp: 0, duration: 1e-12, layers: [{ index: 0, sourceTime: 0, opacity: 1, gain: 1 }] },
    ]);
    expect([...stitchFrames([1], {})]).toHaveLength(30);
    expect([...stitchFrames([1], { fps: '24' })]).toHaveLength(24);
    expect(stitchFrames([1_000_000 / 25], { fps: 25 }).next().value).toMatchObject({ index: 0 });
    for (const duration of [1_000_001 / 25, Number.MAX_VALUE, Infinity]) {
      invalid(() => stitchFrames([duration], { fps: 25 }).next());
    }
  });

  it.each([0, -1, 23, 29.97, 120, NaN, Infinity, '', 'bad'])('rejects fps %s', (fps) => {
    invalid(() => stitchFrames([4, 4], { fps }).next());
  });

  it('rejects invalid durations and transitions before yielding', () => {
    for (const durations of [[], [0], [-1], [NaN], [Infinity], [2, 0.8, 2], [2, 2, 2]]) {
      invalid(() => stitchFrames(durations, { transition: 'crossfade_1s' }).next());
    }
    invalid(() => stitchFrames([4, 4], { transition: 'wipe' }).next());
    invalid(() => stitchFrames([4, 4], { transition: 'crossfade', transitionDuration: 'garbage' }).next());
  });

  it('rejects nonfinite, negative and exact end/outside samples', () => {
    const timeline = planStitchTimeline([4, 4], { transition: 'crossfade' });
    for (const time of [-1, NaN, Infinity, 7.5, 8]) {
      invalid(() => stitchLayersAt(time, [4, 4], timeline));
    }
    expect(stitchLayersAt(7.49, [4, 4], timeline)[0].sourceTime).toBeCloseTo(3.99);
  });

  it('fails closed on inconsistent timelines, holes and impossible overlaps', () => {
    const valid = { starts: [0, 3.5], duration: 7.5, overlap: 0.5 };
    for (const timeline of [
      { ...valid, starts: [0] }, { ...valid, starts: [0, NaN] },
      { ...valid, starts: [-0.1, 3.5] }, { ...valid, starts: [3.5, 0] },
      { ...valid, starts: [0, 5] }, { ...valid, duration: NaN },
      { ...valid, duration: 0 }, { ...valid, duration: 9 },
      { ...valid, overlap: -1 }, { ...valid, overlap: Infinity },
      { ...valid, overlap: 0.75 },
    ]) invalid(() => stitchLayersAt(0, [4, 4], timeline));
    invalid(() => stitchLayersAt(0, [4, -1], valid));
    invalid(() => stitchLayersAt(0, [4, NaN], valid));
    invalid(() => stitchLayersAt(0, new Array<number>(2), valid));
    invalid(() => stitchLayersAt(0, [4, 4], { ...valid, starts: new Array<number>(2) }));
    invalid(() => stitchLayersAt(0, [], { starts: [], duration: 1, overlap: 0 }));
    invalid(() => stitchLayersAt(0, [2, 2, 2], { starts: [0, 1, 2], duration: 4, overlap: 1 }));
    invalid(() => stitchLayersAt(0, [4, 4], { ...valid, starts: [1e-10, 3.5] }));
  });

  it('preserves clip selection copy, JSON/count/source tolerance semantics', () => {
    const source = [10, 10];
    for (const raw of [undefined, null, '']) {
      const selected = selectStitchClipDurations(source, { clipDurationsSeconds: raw });
      expect(selected).toEqual(source);
      expect(selected).not.toBe(source);
    }
    expect(selectStitchClipDurations(source, { clipDurationsSeconds: '[3,9]' })).toEqual([3, 9]);
    expect(selectStitchClipDurations(source, { clipDurationsSeconds: ['3', 9] })).toEqual([3, 9]);
    expect(selectStitchClipDurations([0.5], { clipDurationsSeconds: [0.5] })).toEqual([0.5]);
    expect(selectStitchClipDurations([9.9], { clipDurationsSeconds: [10] })).toEqual([10]);
    for (const raw of ['[3]', '[3,11]', '{bad json', '[0.49,3]', '[null,3]', {}]) {
      invalid(() => selectStitchClipDurations(source, { clipDurationsSeconds: raw }));
    }
    invalid(() => selectStitchClipDurations([NaN], { clipDurationsSeconds: [1] }));
    expect(planStitchTimeline([2, 3, 4, 5], { transition: 'crossfade' })).toEqual({
      starts: [0, 1.5, 4, 7.5], duration: 12.5, overlap: 0.5,
    });
  });

  it('uses no wall clock, animation frame or media API', () => {
    const source = readFileSync('src/runtime/stitch/StitchTimeline.ts', 'utf8');
    expect(source).not.toMatch(/Date\s*\.|performance\s*\.|requestAnimationFrame|HTMLVideoElement|MediaRecorder|AudioContext|document\s*\./);
    const now = vi.spyOn(Date, 'now').mockImplementation(() => { throw new Error('wall clock forbidden'); });
    try {
      expect([...stitchFrames([1], {})]).toHaveLength(30);
    } finally {
      now.mockRestore();
    }
  });
});
