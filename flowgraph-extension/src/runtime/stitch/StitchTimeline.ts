import { RuntimeError } from '../RuntimeError';

export interface StitchLayer {
  index: number;
  sourceTime: number;
  opacity: number;
  gain: number;
}

export interface StitchFrame {
  index: number;
  timestamp: number;
  duration: number;
  layers: StitchLayer[];
}

export function selectStitchClipDurations(
  sourceDurations: number[],
  config: Record<string, unknown>,
): number[] {
  const raw = config.clipDurationsSeconds;
  if (raw === undefined || raw === null || raw === '') return [...sourceDurations];
  let requested: unknown;
  try {
    requested = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new RuntimeError('INVALID_INPUT', 'Stitch clipDurationsSeconds must be a JSON array of seconds.');
  }
  if (!Array.isArray(requested) || requested.length !== sourceDurations.length) {
    throw new RuntimeError('INVALID_INPUT', 'Stitch clip duration count must match the number of source clips.');
  }
  return requested.map((entry, i) => {
    const seconds = Number(entry);
    const sourceSeconds = sourceDurations[i];
    if (!Number.isFinite(seconds) || seconds < 0.5 || !Number.isFinite(sourceSeconds)
      || sourceSeconds < seconds - 0.12) {
      throw new RuntimeError('INVALID_INPUT', 'Stitch segment ' + (i + 1) + ' requests ' +
        String(entry) + ' seconds but its decoded source lasts ' + String(sourceSeconds) + '.');
    }
    return seconds;
  });
}

export function planStitchTimeline(durations: number[], config: Record<string, unknown>) {
  const transition = config.transition ?? 'cut';
  if (!['cut', 'crossfade', 'crossfade_1s'].includes(String(transition))) {
    throw new RuntimeError('INVALID_INPUT', 'Unsupported Stitch transition.');
  }
  const raw = String(config.transitionDuration ?? '0.5s');
  const overlap = transition === 'cut' ? 0 : transition === 'crossfade_1s' ? 1
    : /^(?:0\.5|1)(?:s)?$/.test(raw) ? Number(raw.replace(/s$/, '')) : NaN;
  if (!durations.length || !Number.isFinite(overlap) || durations.some((duration, index) =>
    !Number.isFinite(duration) || duration <= 0 || (durations.length > 1
      && duration <= overlap * (index > 0 && index < durations.length - 1 ? 2 : 1)))) {
    throw new RuntimeError('INVALID_INPUT', 'Stitch requires finite clip durations longer than their transition overlaps.');
  }
  const starts: number[] = [];
  let duration = 0;
  durations.forEach((length, index) => {
    starts.push(duration);
    duration += length - (index < durations.length - 1 ? overlap : 0);
  });
  return { starts, duration, overlap };
}

function invalidTimeline(message: string): never {
  throw new RuntimeError('INVALID_INPUT', message);
}

function validateTimeline(durations: number[], timeline: { starts: number[]; duration: number; overlap: number }) {
  if (!Array.isArray(durations) || !durations.length || !Array.isArray(timeline?.starts)
    || timeline.starts.length !== durations.length || !Number.isFinite(timeline.duration)
    || timeline.duration <= 0 || !Number.isFinite(timeline.overlap) || timeline.overlap < 0
    || Array.from(durations).some((duration) => !Number.isFinite(duration) || duration <= 0)
    || Array.from(timeline.starts).some((start) => !Number.isFinite(start) || start < 0)) {
    invalidTimeline('Stitch timeline must contain finite positive durations and matching starts.');
  }
  const expected = planStitchTimeline(durations, {
    transition: timeline.overlap === 0 ? 'cut' : 'crossfade',
    transitionDuration: `${timeline.overlap}s`,
  });
  if (expected.duration !== timeline.duration
    || timeline.starts.some((start, index) => start !== expected.starts[index])) {
    invalidTimeline('Stitch timeline starts and duration do not match clip durations.');
  }
}

export function stitchLayersAt(
  time: number,
  durations: number[],
  timeline: { starts: number[]; duration: number; overlap: number },
): StitchLayer[] {
  validateTimeline(durations, timeline);
  if (!Number.isFinite(time) || time < 0 || time >= timeline.duration) {
    invalidTimeline('Stitch sample time must be finite and inside the timeline.');
  }
  const layers: StitchLayer[] = [];
  for (let index = 0; index < durations.length; index += 1) {
    const local = time - timeline.starts[index];
    if (local >= 0 && local < durations[index]) {
      const fadeIn = index > 0 && timeline.overlap
        ? Math.min(1, local / timeline.overlap) : 1;
      const fadeOut = index < durations.length - 1 && timeline.overlap
        ? Math.min(1, (durations[index] - local) / timeline.overlap) : 1;
      layers.push({
        index,
        sourceTime: local,
        opacity: layers.length === 0 ? 1 : fadeIn,
        gain: Math.max(0, Math.min(fadeIn, fadeOut)),
      });
    }
  }
  if (!layers.length) invalidTimeline('Stitch sample has no active layers.');
  return layers;
}

export function* stitchFrames(
  durations: number[],
  config: Record<string, unknown>,
): Generator<StitchFrame> {
  const fps = Number(config.fps ?? 30);
  if (![24, 25, 30, 60].includes(fps)) {
    invalidTimeline('Stitch fps must be one of 24, 25, 30 or 60.');
  }
  const timeline = planStitchTimeline(durations, config);
  validateTimeline(durations, timeline);
  const rawCount = timeline.duration * fps;
  const nearest = Math.round(rawCount);
  // Never round a positive sub-frame clip down to zero frames.
  const frameCount = Math.ceil(nearest > 0 && Math.abs(rawCount - nearest) <= 1e-9 ? nearest : rawCount);
  if (!Number.isSafeInteger(frameCount) || frameCount < 1 || frameCount > 1_000_000) {
    invalidTimeline('Stitch frame count is outside the supported safe bound.');
  }
  const frameDuration = 1 / fps;
  for (let index = 0; index < frameCount; index += 1) {
    const timestamp = index / fps;
    const duration = Math.min(frameDuration, timeline.duration - timestamp);
    yield { index, timestamp, duration, layers: stitchLayersAt(timestamp, durations, timeline) };
  }
}
