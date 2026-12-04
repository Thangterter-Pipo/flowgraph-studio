import { RuntimeError } from '../RuntimeError';
import { stitchYield } from './StitchAsync';

export const STITCH_SAMPLE_RATE = 48_000;
export const MAX_AUDIO_BYTES = 128 * 1024 * 1024;
export const MAX_AUDIO_CROSSFADE_SECONDS = 0.5;

export interface DecodedAudioChunk {
  timestamp: number;
  duration: number;
  buffer: AudioBuffer;
}

/**
 * Parses opt-in cut-boundary audio fade/crossfade duration (`0` to `0.5` seconds).
 * Accepts numbers or strings such as `"0.2"`, `"0.2s"`, or `"200ms"`.
 */
export function parseAudioCrossfadeSeconds(config: Record<string, unknown>): number {
  const raw = config.audioCrossfadeSeconds;
  if (raw === undefined || raw === null || raw === '') return 0;
  let seconds: number;
  if (typeof raw === 'number') {
    seconds = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    if (/^\d+(?:\.\d+)?ms$/i.test(trimmed)) {
      seconds = Number(trimmed.slice(0, -2)) / 1000;
    } else if (/^\d+(?:\.\d+)?s?$/i.test(trimmed)) {
      seconds = Number(trimmed.replace(/s$/i, ''));
    } else {
      seconds = NaN;
    }
  } else {
    seconds = NaN;
  }
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_AUDIO_CROSSFADE_SECONDS) {
    throw new RuntimeError('INVALID_INPUT', 'Stitch audioCrossfadeSeconds must be between 0 and 0.5 seconds.');
  }
  return seconds;
}

/**
 * Computes a bounded per-clip RMS leveling gain to even out volume swings across
 * independently generated clips before final master LUFS normalization.
 * Never boosts near-silent clips (below -55 dBFS) and prevents sample clipping (> -1 dBFS).
 */
export function computeClipLevelingGain(
  channels: Float32Array[],
  targetRmsDb = -20,
  maxAdjustDb = 10,
): number {
  let sumSq = 0;
  let count = 0;
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i += 1) {
      const x = ch[i];
      if (!Number.isFinite(x)) continue;
      sumSq += x * x;
      count += 1;
      const abs = Math.abs(x);
      if (abs > peak) peak = abs;
    }
  }
  if (!count || peak <= 0) return 1;
  const rms = Math.sqrt(sumSq / count);
  if (rms <= 0) return 1;
  const rmsDb = 20 * Math.log10(rms);
  if (rmsDb < -55) return 1;
  const clampedDb = Math.max(-maxAdjustDb, Math.min(maxAdjustDb, targetRmsDb - rmsDb));
  const linear = Math.pow(10, clampedDb / 20);
  const peakCeiling = Math.pow(10, -1 / 20); // -1 dBFS pre-mix safety ceiling
  return peak * linear > peakCeiling ? peakCeiling / peak : linear;
}

export function stitchGain(
  localTime: number,
  duration: number,
  overlap: number,
  hasPrevious: boolean,
  hasNext: boolean,
  audioEdgeFade = 0,
): number {
  if (overlap > 0) {
    const fadeIn = hasPrevious ? Math.min(1, localTime / overlap) : 1;
    const fadeOut = hasNext ? Math.min(1, (duration - localTime) / overlap) : 1;
    return Math.max(0, Math.min(fadeIn, fadeOut));
  }
  if (audioEdgeFade > 0) {
    // Smooth half-cosine fade across cut boundaries (half duration on each side of the cut).
    const halfFade = Math.min(audioEdgeFade / 2, duration / 4);
    if (halfFade > 0) {
      const fadeIn = hasPrevious && localTime < halfFade
        ? 0.5 * (1 - Math.cos(Math.PI * Math.max(0, localTime) / halfFade))
        : 1;
      const remaining = duration - localTime;
      const fadeOut = hasNext && remaining < halfFade
        ? 0.5 * (1 - Math.cos(Math.PI * Math.max(0, remaining) / halfFade))
        : 1;
      return Math.max(0, Math.min(fadeIn, fadeOut));
    }
  }
  return 1;
}

export async function mixStitchPcm(
  output: Float32Array[],
  channels: Float32Array[],
  sourceRate: number,
  timelineStart: number,
  clipDuration: number,
  overlap: number,
  hasPrevious: boolean,
  hasNext: boolean,
  signal?: AbortSignal,
  audioEdgeFade = 0,
  clipGain = 1,
): Promise<void> {
  if (!Number.isFinite(sourceRate) || sourceRate <= 0 || channels.length < 1 || channels.length > 2) {
    throw new RuntimeError('MEDIA_FAILED', 'Stitch audio has an unsupported channel layout.');
  }
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
  const first = Math.ceil(timelineStart * STITCH_SAMPLE_RATE - 1e-8);
  const end = Math.min(output[0].length, output[1].length, Math.ceil((timelineStart + clipDuration) * STITCH_SAMPLE_RATE - 1e-8));
  for (let destination = first; destination < end; destination += 1) {
    if (destination > first && (destination - first) % 2048 === 0) await stitchYield(signal);
    if ((destination & 2047) === 0 && signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
    const local = Math.max(0, destination / STITCH_SAMPLE_RATE - timelineStart);
    const sourcePosition = local * sourceRate;
    const leftIndex = Math.floor(sourcePosition);
    const fraction = sourcePosition - leftIndex;
    const sample = (channel: Float32Array) => {
      const a = channel[Math.min(leftIndex, channel.length - 1)] ?? 0;
      const b = channel[Math.min(leftIndex + 1, channel.length - 1)] ?? a;
      return a + (b - a) * fraction;
    };
    const gain = stitchGain(local, clipDuration, overlap, hasPrevious, hasNext, audioEdgeFade) * clipGain;
    output[0][destination] += sample(channels[0]) * gain;
    output[1][destination] += sample(channels[1] ?? channels[0]) * gain;
  }
}

export function validateAudioCoverage(chunks: DecodedAudioChunk[], clipEnd: number, sourceRate: number): void {
  const tolerance = 2 / sourceRate;
  let expected = 0;
  for (const chunk of chunks) {
    if (!Number.isFinite(chunk.timestamp) || !Number.isFinite(chunk.duration) || chunk.duration <= 0
      || Math.abs(chunk.timestamp - expected) > tolerance) {
      throw new RuntimeError('MEDIA_FAILED', 'Stitch audio decode has a gap or overlap.');
    }
    expected = Math.max(expected, chunk.timestamp + chunk.duration);
  }
  if (expected < clipEnd - tolerance) throw new RuntimeError('MEDIA_FAILED', 'Stitch audio decode is incomplete.');
}
