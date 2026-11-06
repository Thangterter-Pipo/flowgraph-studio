import { RuntimeError } from '../RuntimeError';
import { stitchYield } from './StitchAsync';

export const STITCH_SAMPLE_RATE = 48_000;
export const MAX_AUDIO_BYTES = 128 * 1024 * 1024;

export interface DecodedAudioChunk {
  timestamp: number;
  duration: number;
  buffer: AudioBuffer;
}

export function stitchGain(localTime: number, duration: number, overlap: number, hasPrevious: boolean, hasNext: boolean): number {
  const fadeIn = hasPrevious && overlap > 0 ? Math.min(1, localTime / overlap) : 1;
  const fadeOut = hasNext && overlap > 0 ? Math.min(1, (duration - localTime) / overlap) : 1;
  return Math.max(0, Math.min(fadeIn, fadeOut));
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
    const gain = stitchGain(local, clipDuration, overlap, hasPrevious, hasNext);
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
