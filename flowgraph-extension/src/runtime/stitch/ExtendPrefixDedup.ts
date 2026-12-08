// ExtendPrefixDedup.ts — Fail-closed detection of already-merged Flow Extend outputs.
//
// Google Flow's SceneBuilder Extend (`fZytfe`, e.g. `macaron_cookie_extend_4s` /
// `models/omni_1p5_pro_flow`, live 2026-12-06) returns an ALREADY-MERGED MP4
// (`12.0s` = `8.0s` source clip + `4.0s` extension), whereas earlier Flow Extend
// returned a standalone continuation tail (`~8s`).
//
// `ExtendVideoExecutor` always records `segments: [...prior, created]` so Stitch
// has both clips available. Before `TIMELINE_VALIDATION`, `OfflineStitchEngine`
// verifies each adjacent Extend-lineage pair `(parent, child)`: ONLY when the pair
// came from Extend lineage, `child` is strictly longer than `parent` (> 0.5s), has
// matching aspect ratio, AND 3 interior frames at `[15%, 50%, 85%]` of `parent`
// visually match `child` at the exact same timestamps (calibrated against live
// Flow re-encodes: MAD <= 9/255, Pearson luma corr >= 0.965, non-blank stddev >= 6),
// `parent` is proven already embedded in `child` and pruned to avoid duplicating it.
//
// Explicitly user-wired clips (non-lineage), standalone continuations, truncated
// outputs, and unprovable/blank frames are NEVER pruned.
import type { RuntimeMediaRef } from '../RuntimeValue';

export const EXTEND_LINEAGE_CONFIG_KEY = '__extendContinuationIndices';
export const EXTEND_PRUNED_INDICES_KEY = '__prunedExtendParentIndices';
export const EXTEND_DEDUP_DONE_KEY = '__onExtendDedupCompleted';

export const PREFIX_PROBE_WIDTH = 32;
export const PREFIX_PROBE_HEIGHT = 18;
const MIN_PARENT_DURATION_SECONDS = 0.5;
const MIN_EXTENSION_GROWTH_SECONDS = 0.5;
const MAX_ASPECT_DIFF = 0.02;
// Calibrated on live Flow SceneBuilder Extend MP4s (2026-12-06):
//   matched prefix frames: MAD = 1.39/255, luma corr = 0.9999, stddev = 55–57
//   1s-offset same shot:   MAD = 10.99/255, luma corr = 0.952
//   continuation tail:     MAD = 27.8–45.5/255, luma corr = 0.31–0.71
const MAX_PREFIX_MAD = 9.0;
const MIN_PREFIX_LUMA_CORR = 0.965;
const MIN_FRAME_LUMA_STDDEV = 6.0;

export interface FrameSimilarityMetrics {
  mad: number;
  corr: number;
  parentStd: number;
  childStd: number;
}

export interface TrackSummary {
  duration: number;
  width: number;
  height: number;
}

/**
 * Expand `segments` lineage from Extend Forward inputs while tracking which
 * adjacent clip boundaries `(i - 1) -> i` originated from an Extend lineage
 * (never from two separately user-wired clips).
 */
export function expandStitchLineage(inputs: ReadonlyArray<RuntimeMediaRef>): {
  videos: RuntimeMediaRef[];
  extendContinuationIndices: number[];
} {
  const expanded: Array<{ video: RuntimeMediaRef; extendsPrevious: boolean }> = [];
  for (const input of inputs) {
    if (input.segments?.length) {
      for (let idx = 0; idx < input.segments.length; idx += 1) {
        expanded.push({ video: input.segments[idx], extendsPrevious: idx > 0 });
      }
    } else {
      expanded.push({ video: input, extendsPrevious: false });
    }
  }
  const videos: RuntimeMediaRef[] = [];
  const extendContinuationIndices: number[] = [];
  for (const entry of expanded) {
    if (videos.length > 0 && videos[videos.length - 1].mediaId === entry.video.mediaId) {
      continue;
    }
    const index = videos.length;
    videos.push(entry.video);
    if (entry.extendsPrevious && index > 0) {
      extendContinuationIndices.push(index);
    }
  }
  return { videos, extendContinuationIndices };
}

export function parseExtendContinuationIndices(
  config: Record<string, unknown>,
  trackCount: number,
): number[] {
  const raw = config[EXTEND_LINEAGE_CONFIG_KEY];
  if (!Array.isArray(raw) || trackCount < 2) return [];
  const seen = new Set<number>();
  const valid: number[] = [];
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item >= trackCount) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    valid.push(item);
  }
  return valid.sort((a, b) => a - b);
}

export function canBeMergedExtendContinuation(parent: TrackSummary, child: TrackSummary): boolean {
  if (!Number.isFinite(parent.duration) || !Number.isFinite(child.duration)) return false;
  if (parent.duration < MIN_PARENT_DURATION_SECONDS) return false;
  if (child.duration <= parent.duration + MIN_EXTENSION_GROWTH_SECONDS) return false;
  if (!Number.isFinite(parent.width) || !Number.isFinite(parent.height) || parent.width <= 0 || parent.height <= 0) return false;
  if (!Number.isFinite(child.width) || !Number.isFinite(child.height) || child.width <= 0 || child.height <= 0) return false;
  return Math.abs(parent.width / parent.height - child.width / child.height) <= MAX_ASPECT_DIFF;
}

export function sampleTimestampsForPrefixCheck(parentDuration: number): number[] {
  if (!Number.isFinite(parentDuration) || parentDuration < MIN_PARENT_DURATION_SECONDS) return [];
  const minT = Math.min(0.05, parentDuration * 0.1);
  const maxT = Math.max(minT, parentDuration - Math.min(0.05, parentDuration * 0.1));
  const clamp = (t: number) => Math.max(minT, Math.min(maxT, t));
  return [clamp(parentDuration * 0.15), clamp(parentDuration * 0.5), clamp(parentDuration * 0.85)];
}

export function compareSampleFrames(
  parentRgba: Uint8ClampedArray,
  childRgba: Uint8ClampedArray,
): FrameSimilarityMetrics {
  const pixels = Math.floor(Math.min(parentRgba.length, childRgba.length) / 4);
  if (pixels <= 0 || parentRgba.length !== childRgba.length) {
    return { mad: 255, corr: 0, parentStd: 0, childStd: 0 };
  }
  let absSum = 0;
  let meanA = 0;
  let meanB = 0;
  const lumaA = new Float64Array(pixels);
  const lumaB = new Float64Array(pixels);
  for (let p = 0; p < pixels; p += 1) {
    const o = p * 4;
    const rA = parentRgba[o];
    const gA = parentRgba[o + 1];
    const bA = parentRgba[o + 2];
    const rB = childRgba[o];
    const gB = childRgba[o + 1];
    const bB = childRgba[o + 2];
    absSum += Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);
    const yA = 0.299 * rA + 0.587 * gA + 0.114 * bA;
    const yB = 0.299 * rB + 0.587 * gB + 0.114 * bB;
    lumaA[p] = yA;
    lumaB[p] = yB;
    meanA += yA;
    meanB += yB;
  }
  meanA /= pixels;
  meanB /= pixels;
  let varA = 0;
  let varB = 0;
  let cov = 0;
  for (let p = 0; p < pixels; p += 1) {
    const dA = lumaA[p] - meanA;
    const dB = lumaB[p] - meanB;
    varA += dA * dA;
    varB += dB * dB;
    cov += dA * dB;
  }
  const parentStd = Math.sqrt(varA / pixels);
  const childStd = Math.sqrt(varB / pixels);
  const corr = varA > 0 && varB > 0 ? cov / Math.sqrt(varA * varB) : 0;
  return {
    mad: absSum / (pixels * 3),
    corr,
    parentStd,
    childStd,
  };
}

export function isPrefixMatch(samples: ReadonlyArray<FrameSimilarityMetrics>): boolean {
  if (samples.length < 3) return false;
  let nonBlankCount = 0;
  for (const s of samples) {
    if (!Number.isFinite(s.mad) || !Number.isFinite(s.corr)) return false;
    if (s.mad > MAX_PREFIX_MAD || s.corr < MIN_PREFIX_LUMA_CORR) return false;
    if (s.parentStd >= MIN_FRAME_LUMA_STDDEV && s.childStd >= MIN_FRAME_LUMA_STDDEV) {
      nonBlankCount += 1;
    }
  }
  return nonBlankCount >= 2;
}

/**
 * Inspect each Extend-lineage pair `(i - 1, i)` and return the set of parent
 * indices proven to be already embedded as the `[0 .. parent.duration]` prefix
 * of their child track. Fail-closed: any ambiguity, decode gap, or non-match
 * preserves the parent track.
 */
export async function detectMergedExtendParentIndices<T extends TrackSummary>(
  tracks: ReadonlyArray<T>,
  continuationIndices: ReadonlyArray<number>,
  sampleTrackFrames: (trackIndex: number, timestamps: number[]) => Promise<Array<Uint8ClampedArray | null>>,
): Promise<Set<number>> {
  const pruned = new Set<number>();
  for (const childIdx of continuationIndices) {
    const parentIdx = childIdx - 1;
    if (parentIdx < 0 || childIdx >= tracks.length) continue;
    const parent = tracks[parentIdx];
    const child = tracks[childIdx];
    if (!canBeMergedExtendContinuation(parent, child)) continue;
    const timestamps = sampleTimestampsForPrefixCheck(parent.duration);
    if (timestamps.length < 3) continue;
    // Sample sequentially so a shared scratch probe canvas is never interleaved.
    const parentFrames = await sampleTrackFrames(parentIdx, timestamps);
    if (parentFrames.length !== timestamps.length || parentFrames.some((f) => !f)) continue;
    const childFrames = await sampleTrackFrames(childIdx, timestamps);
    if (childFrames.length !== timestamps.length || childFrames.some((f) => !f)) continue;
    const metrics: FrameSimilarityMetrics[] = [];
    let complete = true;
    for (let k = 0; k < timestamps.length; k += 1) {
      const pf = parentFrames[k];
      const cf = childFrames[k];
      if (!pf || !cf) {
        complete = false;
        break;
      }
      metrics.push(compareSampleFrames(pf, cf));
    }
    if (complete && isPrefixMatch(metrics)) {
      pruned.add(parentIdx);
    }
  }
  return pruned;
}
