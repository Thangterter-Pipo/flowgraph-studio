/**
 * Section 15 (Levels 2 & 3): Pure Browser / RGBA Temporal Anomaly Locator.
 *
 * EPISTEMIC CONTRACT:
 * Pixel, histogram, block-MAD, and Laplacian sharpness metrics computed here
 * are strictly ANOMALY LOCATORS used to rank temporal timestamps for localized
 * Vision inspection and flag gross signal defects (hard cuts, frozen holds,
 * black frames). They are NEVER sole semantic proof of narrative or physical
 * action correctness.
 */

export const ANOMALY_LOCATOR_DISCLAIMER =
  'Pixel, histogram, and motion metrics are anomaly locators only, never sole semantic proof.' as const;

export type EpistemicLocatorTag = 'anomaly_locator_only';

export interface RgbaFrameSample {
  timestampSec: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  frameIndex?: number;
}

export type CanvasAnomalyKind =
  | 'unexpected_hard_cut'
  | 'localized_pop_in_or_teleportation'
  | 'exposure_or_color_shift'
  | 'frozen_or_static_hold'
  | 'repetition_deficit_locator'
  | 'black_frame'
  | 'morph_melt_or_blur';

export interface FrameSignalMetrics {
  frameIndex: number;
  timestampSec: number;
  width: number;
  height: number;
  meanLuma: number;
  lumaStdDev: number;
  laplacianVariance: number;
  isBlackFrame: boolean;
  isBlurOrMelt: boolean;
}

export interface IntervalAnomalyMetrics {
  intervalIndex: number;
  fromFrameIndex: number;
  toFrameIndex: number;
  fromTimestampSec: number;
  toTimestampSec: number;
  deltaSec: number;
  histogramDistance: number;
  lumaHistogramDistance: number;
  chromaHistogramDistance: number;
  blockMad: number[];
  globalMotion: number;
  maxBlockMotion: number;
  maxBlockIndex: number;
  secondBlockMotion: number;
  secondBlockIndex: number;
  medianBlockMotion: number;
  activeBlockCount: number;
  isHardCut: boolean;
  isColorOrExposureShift: boolean;
  isLocalizedSpike: boolean;
  isDisjointBlockJump: boolean;
  isFrozenInterval: boolean;
}

export interface FrozenHoldSpan {
  startTimestampSec: number;
  endTimestampSec: number;
  durationSec: number;
  frameRange: [number, number];
  intervalCount: number;
  meanMotion: number;
}

export interface MotionCyclePeak {
  peakIndex: number;
  intervalIndex: number;
  frameRange: [number, number];
  timestampSec: number;
  energy: number;
}

export interface DetectedCanvasAnomaly {
  anomalyId: string;
  kind: CanvasAnomalyKind;
  severity: 'high' | 'medium' | 'low';
  score: number;
  timestampRangeSec: [number, number];
  centerTimestampSec: number;
  frameRange: [number, number];
  summary: string;
  epistemicRole: EpistemicLocatorTag;
}

export interface CanvasAnomalyOptions {
  /** Histogram Total-Variation distance above which an unexpected internal hard cut is flagged (default 0.42). */
  hardCutThreshold?: number;
  /** Moderate histogram shift threshold for sudden exposure/color/wardrobe changes (default 0.26). */
  colorShiftThreshold?: number;
  /** Per-block MAD threshold for localized pop-in / teleportation spikes (default 0.14). */
  localizedSpikeThreshold?: number;
  /** Per-block MAD threshold counting a 4x4 cell as active (default 0.04). */
  activeBlockThreshold?: number;
  /** Global motion threshold below which an interval is treated as static/frozen (default 0.004). */
  frozenEpsilon?: number;
  /** Minimum consecutive frozen intervals required to flag a frozen hold (default 3). */
  minFrozenIntervals?: number;
  /** Minimum motion energy required to register a distinct motion-cycle peak (default max(3 * frozenEpsilon, 0.02)). */
  motionPeakMinEnergy?: number;
  /** Optional expected count of physical action repetitions (e.g. 4 knife cuts). */
  expectedRepetitions?: number;
  /** Mean luma (0..255) below which a low-variance frame is flagged as black (default 12). */
  blackLumaThreshold?: number;
  /** Relative sharpness ratio vs clip median below which severe morph melt / blur collapse is flagged (default 0.22). */
  relativeMeltRatio?: number;
  /** Optional absolute Laplacian variance floor when frame has global contrast (lumaStdDev >= 14). */
  minSharpnessThreshold?: number;
}

export interface CanvasAnomalyReport {
  epistemicRole: EpistemicLocatorTag;
  disclaimer: typeof ANOMALY_LOCATOR_DISCLAIMER;
  frameCount: number;
  durationSpanSec: number;
  frameMetrics: FrameSignalMetrics[];
  intervalMetrics: IntervalAnomalyMetrics[];
  hardCutTimestampsSec: number[];
  teleportSpikeTimestampsSec: number[];
  motionPeaks: MotionCyclePeak[];
  motionPeakCount: number;
  expectedRepetitions?: number;
  frozenHolds: FrozenHoldSpan[];
  blackFrameIndices: number[];
  blurMeltFrameIndices: number[];
  anomalies: DetectedCanvasAnomaly[];
}

export type BurstTriggerReason =
  | 'hard_cut_spike'
  | 'localized_teleport_spike'
  | 'color_exposure_shift'
  | 'sharpness_melt_or_black'
  | 'frozen_hold_boundary'
  | 'action_beat_transition';

export interface CriticalBurstWindow {
  windowId: string;
  centerTimestampSec: number;
  /** Strictly 4 ordered timestamps [t*-0.25s, t*, t*+0.25s, t*+0.50s] clamped to clip bounds (<= 4 frames per Vision batch). */
  sampleTimestampsSec: [number, number, number, number];
  priorityScore: number;
  triggerReason: BurstTriggerReason;
  relatedAnomalyKinds: CanvasAnomalyKind[];
  corroboratedByActionBeat: boolean;
  epistemicRole: EpistemicLocatorTag;
}

export interface BurstWindowSelectionOptions {
  actionBeatTimestamps?: number[];
  maxWindows?: number;
  clipDurationSec?: number;
  minWindowSeparationSec?: number;
}

export interface NormalizedHistograms16 {
  r: Float64Array;
  g: Float64Array;
  b: Float64Array;
  luma: Float64Array;
}

function assertValidRgbaFrame(frame: RgbaFrameSample, idx: number): void {
  const rawBuf: unknown = frame?.rgba;
  if (
    !frame ||
    !Number.isFinite(frame.timestampSec) ||
    !Number.isInteger(frame.width) ||
    !Number.isInteger(frame.height) ||
    frame.width < 1 ||
    frame.height < 1 ||
    !(rawBuf instanceof Uint8ClampedArray || rawBuf instanceof Uint8Array) ||
    frame.rgba.length < frame.width * frame.height * 4
  ) {
    throw new Error(`CANVAS_ANOMALY_INVALID_RGBA_AT_${idx}`);
  }
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function lumaAt(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Computes 16-bin normalized histograms for R, G, B, and BT.601 Luma. */
export function computeNormalizedHistograms16(
  frame: Pick<RgbaFrameSample, 'width' | 'height' | 'rgba'>,
): NormalizedHistograms16 {
  const rHist = new Float64Array(16);
  const gHist = new Float64Array(16);
  const bHist = new Float64Array(16);
  const yHist = new Float64Array(16);
  const pixelCount = frame.width * frame.height;
  const rgba = frame.rgba;
  for (let i = 0, end = pixelCount * 4; i < end; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const y = lumaAt(r, g, b);
    rHist[Math.min(15, r >> 4)] += 1;
    gHist[Math.min(15, g >> 4)] += 1;
    bHist[Math.min(15, b >> 4)] += 1;
    yHist[Math.min(15, Math.max(0, Math.floor(y / 16)))] += 1;
  }
  const inv = 1 / Math.max(1, pixelCount);
  for (let k = 0; k < 16; k += 1) {
    rHist[k] *= inv;
    gHist[k] *= inv;
    bHist[k] *= inv;
    yHist[k] *= inv;
  }
  return { r: rHist, g: gHist, b: bHist, luma: yHist };
}

function channelTvDistance(a: Float64Array, b: Float64Array): number {
  let sum = 0;
  for (let k = 0; k < 16; k += 1) {
    sum += Math.abs(a[k] - b[k]);
  }
  return Math.min(1, 0.5 * sum);
}

/**
 * 16-bin normalized RGB + Luma Total-Variation histogram distance in [0, 1].
 * 0 = identical distribution; 1 = completely disjoint color/luma bins (e.g. hard scene cut).
 */
export function computeHistogramDistance16(
  prev: NormalizedHistograms16,
  curr: NormalizedHistograms16,
): { combined: number; luma: number; chroma: number } {
  const dR = channelTvDistance(prev.r, curr.r);
  const dG = channelTvDistance(prev.g, curr.g);
  const dB = channelTvDistance(prev.b, curr.b);
  const dY = channelTvDistance(prev.luma, curr.luma);
  const chroma = (dR + dG + dB) / 3;
  const combined = 0.25 * (dR + dG + dB + dY);
  return { combined, luma: dY, chroma };
}

/**
 * Computes 4x4 spatial grid block Mean Absolute Difference (16 values in [0, 1]).
 */
export function computeSpatialGridBlockMad4x4(
  prev: Pick<RgbaFrameSample, 'width' | 'height' | 'rgba'>,
  curr: Pick<RgbaFrameSample, 'width' | 'height' | 'rgba'>,
): number[] {
  const blocks = new Array<number>(16).fill(0);
  const sameDims = prev.width === curr.width && prev.height === curr.height;

  if (sameDims && prev.width >= 4 && prev.height >= 4) {
    const w = prev.width;
    const h = prev.height;
    const pData = prev.rgba;
    const cData = curr.rgba;
    for (let r = 0; r < 4; r += 1) {
      const y0 = Math.floor((r * h) / 4);
      const y1 = Math.floor(((r + 1) * h) / 4);
      for (let c = 0; c < 4; c += 1) {
        const x0 = Math.floor((c * w) / 4);
        const x1 = Math.floor(((c + 1) * w) / 4);
        let diffSum = 0;
        let count = 0;
        for (let y = y0; y < y1; y += 1) {
          let offset = (y * w + x0) * 4;
          for (let x = x0; x < x1; x += 1) {
            diffSum +=
              Math.abs(cData[offset] - pData[offset]) +
              Math.abs(cData[offset + 1] - pData[offset + 1]) +
              Math.abs(cData[offset + 2] - pData[offset + 2]);
            count += 1;
            offset += 4;
          }
        }
        blocks[r * 4 + c] = count > 0 ? diffSum / (count * 3 * 255) : 0;
      }
    }
    return blocks;
  }

  // Normalized coordinate fallback for tiny or resized frames.
  const samplesPerAxis = 8;
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      let diffSum = 0;
      let count = 0;
      for (let sy = 0; sy < samplesPerAxis; sy += 1) {
        const ny = (r + (sy + 0.5) / samplesPerAxis) / 4;
        const py = Math.min(prev.height - 1, Math.floor(ny * prev.height));
        const cy = Math.min(curr.height - 1, Math.floor(ny * curr.height));
        for (let sx = 0; sx < samplesPerAxis; sx += 1) {
          const nx = (c + (sx + 0.5) / samplesPerAxis) / 4;
          const px = Math.min(prev.width - 1, Math.floor(nx * prev.width));
          const cx = Math.min(curr.width - 1, Math.floor(nx * curr.width));
          const pOff = (py * prev.width + px) * 4;
          const cOff = (cy * curr.width + cx) * 4;
          diffSum +=
            Math.abs(curr.rgba[cOff] - prev.rgba[pOff]) +
            Math.abs(curr.rgba[cOff + 1] - prev.rgba[pOff + 1]) +
            Math.abs(curr.rgba[cOff + 2] - prev.rgba[pOff + 2]);
          count += 1;
        }
      }
      blocks[r * 4 + c] = count > 0 ? diffSum / (count * 3 * 255) : 0;
    }
  }
  return blocks;
}

/** Computes mean luma, luma standard deviation, and 2D Laplacian sharpness variance. */
export function computeFrameSharpnessAndLuma(
  frame: Pick<RgbaFrameSample, 'width' | 'height' | 'rgba'>,
): { meanLuma: number; lumaStdDev: number; laplacianVariance: number } {
  const w = frame.width;
  const h = frame.height;
  const n = w * h;
  const luma = new Float32Array(n);
  const rgba = frame.rgba;

  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const off = i * 4;
    const y = lumaAt(rgba[off], rgba[off + 1], rgba[off + 2]);
    luma[i] = y;
    sum += y;
  }
  const meanLuma = sum / Math.max(1, n);

  let varSum = 0;
  for (let i = 0; i < n; i += 1) {
    const d = luma[i] - meanLuma;
    varSum += d * d;
  }
  const lumaStdDev = Math.sqrt(varSum / Math.max(1, n));

  if (w < 3 || h < 3) {
    return { meanLuma, lumaStdDev, laplacianVariance: varSum / Math.max(1, n) };
  }

  const interiorCount = (w - 2) * (h - 2);
  let lapSum = 0;
  let lapSqSum = 0;
  for (let y = 1; y < h - 1; y += 1) {
    const row = y * w;
    for (let x = 1; x < w - 1; x += 1) {
      const idx = row + x;
      const lap =
        4 * luma[idx] -
        luma[idx - 1] -
        luma[idx + 1] -
        luma[idx - w] -
        luma[idx + w];
      lapSum += lap;
      lapSqSum += lap * lap;
    }
  }
  const lapMean = lapSum / interiorCount;
  const laplacianVariance = Math.max(0, lapSqSum / interiorCount - lapMean * lapMean);
  return { meanLuma, lumaStdDev, laplacianVariance };
}

function blocksAreNonAdjacent(idxA: number, idxB: number): boolean {
  if (idxA < 0 || idxB < 0) return false;
  const rA = Math.floor(idxA / 4);
  const cA = idxA % 4;
  const rB = Math.floor(idxB / 4);
  const cB = idxB % 4;
  return Math.max(Math.abs(rA - rB), Math.abs(cA - cB)) > 1;
}

function detectMotionCyclePeaks(
  intervals: readonly IntervalAnomalyMetrics[],
  peakFloor: number,
): MotionCyclePeak[] {
  if (intervals.length === 0) return [];
  const valleyRatio = 0.55;
  const peaks: MotionCyclePeak[] = [];

  let inPeak = false;
  let currentMax = 0;
  let currentIdx = -1;
  let lastCommittedPeakMax = 0;
  let troughMin = 0;
  let waitingForRiseAfterCommit = false;

  for (let i = 0; i < intervals.length; i += 1) {
    const iv = intervals[i];
    // Exclude hard cuts from physical action cycle counting.
    const signal = iv.isHardCut ? 0 : Math.max(iv.globalMotion, 0.4 * iv.maxBlockMotion);

    if (!inPeak) {
      if (waitingForRiseAfterCommit) {
        if (signal < troughMin) {
          troughMin = signal;
        }
        if (signal < peakFloor) {
          waitingForRiseAfterCommit = false;
          troughMin = signal;
          continue;
        }
        if (signal >= troughMin + Math.max(peakFloor, 0.15 * lastCommittedPeakMax)) {
          waitingForRiseAfterCommit = false;
          inPeak = true;
          currentMax = signal;
          currentIdx = i;
        }
      } else if (signal >= peakFloor) {
        inPeak = true;
        currentMax = signal;
        currentIdx = i;
      }
    } else if (signal > currentMax) {
      currentMax = signal;
      currentIdx = i;
    } else if (signal <= Math.max(peakFloor * 0.8, currentMax * valleyRatio)) {
      const peakIv = intervals[currentIdx];
      peaks.push({
        peakIndex: peaks.length,
        intervalIndex: currentIdx,
        frameRange: [peakIv.fromFrameIndex, peakIv.toFrameIndex],
        timestampSec: peakIv.toTimestampSec,
        energy: Number(currentMax.toFixed(5)),
      });
      lastCommittedPeakMax = currentMax;
      inPeak = false;
      currentMax = 0;
      currentIdx = -1;
      troughMin = signal;
      waitingForRiseAfterCommit = signal >= peakFloor;
    }
  }

  if (inPeak && currentIdx >= 0) {
    const peakIv = intervals[currentIdx];
    peaks.push({
      peakIndex: peaks.length,
      intervalIndex: currentIdx,
      frameRange: [peakIv.fromFrameIndex, peakIv.toFrameIndex],
      timestampSec: peakIv.toTimestampSec,
      energy: Number(currentMax.toFixed(5)),
    });
  }

  return peaks;
}

/**
 * Analyzes an ordered RGBA frame sequence to localize temporal anomalies
 * (hard cuts, localized pop-in / teleportation spikes, motion-cycle peaks,
 * frozen holds, black frames, and morph-melt blur collapses).
 */
export function analyzeFrameSequence(
  frames: ReadonlyArray<RgbaFrameSample>,
  options: CanvasAnomalyOptions = {},
): CanvasAnomalyReport {
  frames.forEach((f, idx) => assertValidRgbaFrame(f, idx));

  const ordered = frames
    .map((f, idx) => ({
      ...f,
      resolvedIndex: Number.isInteger(f.frameIndex) ? Number(f.frameIndex) : idx,
    }))
    .sort((a, b) => a.timestampSec - b.timestampSec || a.resolvedIndex - b.resolvedIndex);

  const hardCutThreshold = options.hardCutThreshold ?? 0.42;
  const colorShiftThreshold = options.colorShiftThreshold ?? 0.26;
  const localizedSpikeThreshold = options.localizedSpikeThreshold ?? 0.14;
  const activeBlockThreshold = options.activeBlockThreshold ?? 0.04;
  const frozenEpsilon = options.frozenEpsilon ?? 0.004;
  const minFrozenIntervals = Math.max(1, options.minFrozenIntervals ?? 3);
  const motionPeakMinEnergy = options.motionPeakMinEnergy ?? Math.max(frozenEpsilon * 3, 0.02);
  const blackLumaThreshold = options.blackLumaThreshold ?? 12;
  const relativeMeltRatio = options.relativeMeltRatio ?? 0.22;

  if (ordered.length === 0) {
    return {
      epistemicRole: 'anomaly_locator_only',
      disclaimer: ANOMALY_LOCATOR_DISCLAIMER,
      frameCount: 0,
      durationSpanSec: 0,
      frameMetrics: [],
      intervalMetrics: [],
      hardCutTimestampsSec: [],
      teleportSpikeTimestampsSec: [],
      motionPeaks: [],
      motionPeakCount: 0,
      expectedRepetitions: options.expectedRepetitions,
      frozenHolds: [],
      blackFrameIndices: [],
      blurMeltFrameIndices: [],
      anomalies: [],
    };
  }

  const rawSignals = ordered.map((f) => computeFrameSharpnessAndLuma(f));
  const histograms = ordered.map((f) => computeNormalizedHistograms16(f));
  const medianSharpness = medianOf(rawSignals.map((s) => s.laplacianVariance));

  const frameMetrics: FrameSignalMetrics[] = ordered.map((f, i) => {
    const sig = rawSignals[i];
    const isBlackFrame = sig.meanLuma < blackLumaThreshold && sig.lumaStdDev < 10;
    const relativeMelt =
      !isBlackFrame && medianSharpness > 25 && sig.laplacianVariance < relativeMeltRatio * medianSharpness;
    const absoluteMelt =
      !isBlackFrame &&
      options.minSharpnessThreshold !== undefined &&
      sig.lumaStdDev >= 14 &&
      sig.laplacianVariance < options.minSharpnessThreshold;
    return {
      frameIndex: f.resolvedIndex,
      timestampSec: f.timestampSec,
      width: f.width,
      height: f.height,
      meanLuma: Number(sig.meanLuma.toFixed(3)),
      lumaStdDev: Number(sig.lumaStdDev.toFixed(3)),
      laplacianVariance: Number(sig.laplacianVariance.toFixed(3)),
      isBlackFrame,
      isBlurOrMelt: relativeMelt || absoluteMelt,
    };
  });

  // First pass: compute raw interval metrics.
  const preliminaryIntervals: Omit<IntervalAnomalyMetrics, 'isLocalizedSpike'>[] = [];
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    const histDist = computeHistogramDistance16(histograms[i - 1], histograms[i]);
    const blockMad = computeSpatialGridBlockMad4x4(prev, curr);

    let sumMad = 0;
    let maxMad = -1;
    let maxIdx = 0;
    let secondMad = -1;
    let secondIdx = -1;
    let activeCount = 0;

    for (let b = 0; b < 16; b += 1) {
      const m = blockMad[b];
      sumMad += m;
      if (m >= activeBlockThreshold) activeCount += 1;
      if (m > maxMad) {
        secondMad = maxMad;
        secondIdx = maxIdx;
        maxMad = m;
        maxIdx = b;
      } else if (m > secondMad) {
        secondMad = m;
        secondIdx = b;
      }
    }

    const globalMotion = sumMad / 16;
    const medianBlock = medianOf(blockMad);
    const isHardCut = histDist.combined > hardCutThreshold;
    const isColorOrExposureShift = !isHardCut && histDist.combined > colorShiftThreshold;
    const isDisjointBlockJump =
      !isHardCut &&
      activeCount <= 6 &&
      maxMad >= localizedSpikeThreshold &&
      secondMad >= localizedSpikeThreshold * 0.8 &&
      blocksAreNonAdjacent(maxIdx, secondIdx) &&
      medianBlock < activeBlockThreshold;
    const isFrozenInterval = globalMotion < frozenEpsilon && maxMad < frozenEpsilon * 3;

    preliminaryIntervals.push({
      intervalIndex: i - 1,
      fromFrameIndex: prev.resolvedIndex,
      toFrameIndex: curr.resolvedIndex,
      fromTimestampSec: prev.timestampSec,
      toTimestampSec: curr.timestampSec,
      deltaSec: Math.max(0, curr.timestampSec - prev.timestampSec),
      histogramDistance: Number(histDist.combined.toFixed(5)),
      lumaHistogramDistance: Number(histDist.luma.toFixed(5)),
      chromaHistogramDistance: Number(histDist.chroma.toFixed(5)),
      blockMad: blockMad.map((v) => Number(v.toFixed(5))),
      globalMotion: Number(globalMotion.toFixed(5)),
      maxBlockMotion: Number(maxMad.toFixed(5)),
      maxBlockIndex: maxIdx,
      secondBlockMotion: Number(Math.max(0, secondMad).toFixed(5)),
      secondBlockIndex: secondIdx,
      medianBlockMotion: Number(medianBlock.toFixed(5)),
      activeBlockCount: activeCount,
      isHardCut,
      isColorOrExposureShift,
      isDisjointBlockJump,
      isFrozenInterval,
    });
  }

  // Count how many times each dominant block peaks to avoid mistaking
  // steady periodic tool oscillation (>= 3 cycles in the same block) for a one-off pop-in.
  const medianIntervalMaxBlock = medianOf(
    preliminaryIntervals.filter((iv) => !iv.isHardCut).map((iv) => iv.maxBlockMotion),
  );
  const blockSpikeCounts = new Map<number, number>();
  for (const iv of preliminaryIntervals) {
    if (!iv.isHardCut && iv.maxBlockMotion >= localizedSpikeThreshold && iv.activeBlockCount <= 6) {
      blockSpikeCounts.set(iv.maxBlockIndex, (blockSpikeCounts.get(iv.maxBlockIndex) ?? 0) + 1);
    }
  }

  const intervalMetrics: IntervalAnomalyMetrics[] = preliminaryIntervals.map((iv, idx) => {
    const prevMax = idx > 0 ? preliminaryIntervals[idx - 1].maxBlockMotion : medianIntervalMaxBlock;
    const nextMax =
      idx + 1 < preliminaryIntervals.length
        ? preliminaryIntervals[idx + 1].maxBlockMotion
        : medianIntervalMaxBlock;
    const localBaseline = Math.min(prevMax, nextMax);
    const spatiallyLocalized =
      !iv.isHardCut &&
      iv.activeBlockCount <= 6 &&
      iv.maxBlockMotion >= localizedSpikeThreshold &&
      iv.maxBlockMotion >= Math.max(iv.medianBlockMotion * 3.0, iv.globalMotion * 2.2);
    const temporalImpulse =
      iv.maxBlockMotion >= Math.max(localizedSpikeThreshold, 1.8 * localBaseline + 0.04) &&
      iv.maxBlockMotion >= 2.0 * medianIntervalMaxBlock + 0.04;
    const sameBlockOscillationCount = blockSpikeCounts.get(iv.maxBlockIndex) ?? 0;
    const isLocalizedSpike =
      iv.isDisjointBlockJump ||
      (spatiallyLocalized && temporalImpulse && sameBlockOscillationCount < 3);

    return {
      ...iv,
      isLocalizedSpike,
    };
  });

  // Detect frozen holds (runs of >= minFrozenIntervals consecutive frozen intervals).
  const frozenHolds: FrozenHoldSpan[] = [];
  let runStart = -1;
  for (let i = 0; i <= intervalMetrics.length; i += 1) {
    const frozen = i < intervalMetrics.length && intervalMetrics[i].isFrozenInterval;
    if (frozen && runStart < 0) {
      runStart = i;
    } else if (!frozen && runStart >= 0) {
      const runLen = i - runStart;
      if (runLen >= minFrozenIntervals) {
        const slice = intervalMetrics.slice(runStart, i);
        const startTs = slice[0].fromTimestampSec;
        const endTs = slice[slice.length - 1].toTimestampSec;
        const meanMotion = slice.reduce((acc, s) => acc + s.globalMotion, 0) / slice.length;
        frozenHolds.push({
          startTimestampSec: startTs,
          endTimestampSec: endTs,
          durationSec: Number(Math.max(0, endTs - startTs).toFixed(4)),
          frameRange: [slice[0].fromFrameIndex, slice[slice.length - 1].toFrameIndex],
          intervalCount: runLen,
          meanMotion: Number(meanMotion.toFixed(6)),
        });
      }
      runStart = -1;
    }
  }

  const motionPeaks = detectMotionCyclePeaks(intervalMetrics, motionPeakMinEnergy);
  const anomalies: DetectedCanvasAnomaly[] = [];
  let seq = 1;

  for (const iv of intervalMetrics) {
    if (iv.isHardCut) {
      anomalies.push({
        anomalyId: `anom-cut-${seq++}`,
        kind: 'unexpected_hard_cut',
        severity: 'high',
        score: Number(iv.histogramDistance.toFixed(4)),
        timestampRangeSec: [iv.fromTimestampSec, iv.toTimestampSec],
        centerTimestampSec: iv.toTimestampSec,
        frameRange: [iv.fromFrameIndex, iv.toFrameIndex],
        summary: `Histogram distance d_H=${iv.histogramDistance.toFixed(3)} > ${hardCutThreshold} between frames ${iv.fromFrameIndex}->${iv.toFrameIndex} (${iv.fromTimestampSec.toFixed(2)}s->${iv.toTimestampSec.toFixed(2)}s); suspected unexpected internal hard cut (locator only).`,
        epistemicRole: 'anomaly_locator_only',
      });
    } else if (iv.isLocalizedSpike) {
      anomalies.push({
        anomalyId: `anom-pop-${seq++}`,
        kind: 'localized_pop_in_or_teleportation',
        severity: 'high',
        score: Number(iv.maxBlockMotion.toFixed(4)),
        timestampRangeSec: [iv.fromTimestampSec, iv.toTimestampSec],
        centerTimestampSec: iv.toTimestampSec,
        frameRange: [iv.fromFrameIndex, iv.toFrameIndex],
        summary: iv.isDisjointBlockJump
          ? `Disjoint 4x4 grid blocks (${iv.maxBlockIndex} & ${iv.secondBlockIndex}) spiked simultaneously (maxBlockMAD=${iv.maxBlockMotion.toFixed(3)}) without global cut; suspected state teleportation (locator only).`
          : `Localized 4x4 block ${iv.maxBlockIndex} spiked (maxBlockMAD=${iv.maxBlockMotion.toFixed(3)}, globalMAD=${iv.globalMotion.toFixed(3)}); suspected sudden object pop-in or state jump (locator only).`,
        epistemicRole: 'anomaly_locator_only',
      });
    } else if (iv.isColorOrExposureShift) {
      anomalies.push({
        anomalyId: `anom-shift-${seq++}`,
        kind: 'exposure_or_color_shift',
        severity: 'medium',
        score: Number(iv.histogramDistance.toFixed(4)),
        timestampRangeSec: [iv.fromTimestampSec, iv.toTimestampSec],
        centerTimestampSec: iv.toTimestampSec,
        frameRange: [iv.fromFrameIndex, iv.toFrameIndex],
        summary: `Histogram shift d_H=${iv.histogramDistance.toFixed(3)} between ${iv.fromTimestampSec.toFixed(2)}s->${iv.toTimestampSec.toFixed(2)}s; suspected exposure, lighting, or wardrobe color drift (locator only).`,
        epistemicRole: 'anomaly_locator_only',
      });
    }
  }

  for (const hold of frozenHolds) {
    anomalies.push({
      anomalyId: `anom-freeze-${seq++}`,
      kind: 'frozen_or_static_hold',
      severity: hold.durationSec >= 1.25 ? 'high' : 'medium',
      score: Number(Math.min(1, Math.max(0.35, hold.durationSec / 2)).toFixed(4)),
      timestampRangeSec: [hold.startTimestampSec, hold.endTimestampSec],
      centerTimestampSec: Number((0.5 * (hold.startTimestampSec + hold.endTimestampSec)).toFixed(4)),
      frameRange: hold.frameRange,
      summary: `Static/frozen hold across frames ${hold.frameRange[0]}..${hold.frameRange[1]} (${hold.startTimestampSec.toFixed(2)}s..${hold.endTimestampSec.toFixed(2)}s, meanMAD=${hold.meanMotion.toFixed(5)} < ${frozenEpsilon}) (locator only).`,
      epistemicRole: 'anomaly_locator_only',
    });
  }

  if (
    typeof options.expectedRepetitions === 'number' &&
    Number.isFinite(options.expectedRepetitions) &&
    options.expectedRepetitions > 0 &&
    motionPeaks.length < options.expectedRepetitions
  ) {
    const firstTs = ordered[0].timestampSec;
    const lastTs = ordered[ordered.length - 1].timestampSec;
    const deficitRatio = 1 - motionPeaks.length / options.expectedRepetitions;
    anomalies.push({
      anomalyId: `anom-rep-${seq++}`,
      kind: 'repetition_deficit_locator',
      severity: deficitRatio >= 0.5 ? 'high' : 'medium',
      score: Number(Math.min(1, Math.max(0.4, deficitRatio)).toFixed(4)),
      timestampRangeSec: [firstTs, lastTs],
      centerTimestampSec: Number((0.5 * (firstTs + lastTs)).toFixed(4)),
      frameRange: [ordered[0].resolvedIndex, ordered[ordered.length - 1].resolvedIndex],
      summary: `Observed ${motionPeaks.length} distinct motion-cycle peak(s) vs ${options.expectedRepetitions} expected physical repetition(s) (locator only; requires Vision confirmation).`,
      epistemicRole: 'anomaly_locator_only',
    });
  }

  for (const fm of frameMetrics) {
    if (fm.isBlackFrame) {
      anomalies.push({
        anomalyId: `anom-black-${seq++}`,
        kind: 'black_frame',
        severity: 'high',
        score: Number(Math.min(1, 1 - fm.meanLuma / Math.max(1, blackLumaThreshold)).toFixed(4)),
        timestampRangeSec: [fm.timestampSec, fm.timestampSec],
        centerTimestampSec: fm.timestampSec,
        frameRange: [fm.frameIndex, fm.frameIndex],
        summary: `Near-black frame ${fm.frameIndex} @ ${fm.timestampSec.toFixed(2)}s (meanLuma=${fm.meanLuma.toFixed(1)}, std=${fm.lumaStdDev.toFixed(1)}) (locator only).`,
        epistemicRole: 'anomaly_locator_only',
      });
    } else if (fm.isBlurOrMelt) {
      anomalies.push({
        anomalyId: `anom-melt-${seq++}`,
        kind: 'morph_melt_or_blur',
        severity: 'medium',
        score: Number(
          Math.min(1, Math.max(0.3, 1 - fm.laplacianVariance / Math.max(1, medianSharpness))).toFixed(4),
        ),
        timestampRangeSec: [fm.timestampSec, fm.timestampSec],
        centerTimestampSec: fm.timestampSec,
        frameRange: [fm.frameIndex, fm.frameIndex],
        summary: `Sharpness collapse at frame ${fm.frameIndex} @ ${fm.timestampSec.toFixed(2)}s (laplacianVar=${fm.laplacianVariance.toFixed(1)} vs clip median ${medianSharpness.toFixed(1)}); suspected morph melt or motion blur (locator only).`,
        epistemicRole: 'anomaly_locator_only',
      });
    }
  }

  const durationSpanSec =
    ordered.length > 1
      ? Number(Math.max(0, ordered[ordered.length - 1].timestampSec - ordered[0].timestampSec).toFixed(4))
      : 0;

  return {
    epistemicRole: 'anomaly_locator_only',
    disclaimer: ANOMALY_LOCATOR_DISCLAIMER,
    frameCount: ordered.length,
    durationSpanSec,
    frameMetrics,
    intervalMetrics,
    hardCutTimestampsSec: intervalMetrics.filter((i) => i.isHardCut).map((i) => i.toTimestampSec),
    teleportSpikeTimestampsSec: intervalMetrics.filter((i) => i.isLocalizedSpike).map((i) => i.toTimestampSec),
    motionPeaks,
    motionPeakCount: motionPeaks.length,
    expectedRepetitions: options.expectedRepetitions,
    frozenHolds,
    blackFrameIndices: frameMetrics.filter((f) => f.isBlackFrame).map((f) => f.frameIndex),
    blurMeltFrameIndices: frameMetrics.filter((f) => f.isBlurOrMelt).map((f) => f.frameIndex),
    anomalies,
  };
}

function buildFourFrameBurstTimestamps(
  centerSec: number,
  clipDurationSec?: number,
): [number, number, number, number] {
  const offsets = [-0.25, 0, 0.25, 0.5];
  const upperBound =
    typeof clipDurationSec === 'number' && Number.isFinite(clipDurationSec) && clipDurationSec > 0
      ? Math.max(0, clipDurationSec)
      : Number.POSITIVE_INFINITY;

  // Shift window smoothly inside [0, upperBound] when clip is at least 0.75s so 4 distinct 0.25s steps remain preserved.
  let shiftedCenter = Math.max(0, centerSec);
  if (Number.isFinite(upperBound) && upperBound >= 0.75) {
    shiftedCenter = Math.min(Math.max(0.25, shiftedCenter), upperBound - 0.5);
  }

  const stamps = offsets.map((off) => {
    const raw = shiftedCenter + off;
    const clamped = Math.min(upperBound, Math.max(0, raw));
    return Number(clamped.toFixed(4));
  });
  return [stamps[0], stamps[1], stamps[2], stamps[3]];
}

function anomalyBasePriority(kind: CanvasAnomalyKind, score: number): {
  priority: number;
  reason: BurstTriggerReason;
} {
  switch (kind) {
    case 'unexpected_hard_cut':
      return { priority: 1.1 + score, reason: 'hard_cut_spike' };
    case 'localized_pop_in_or_teleportation':
      return { priority: 0.95 + score, reason: 'localized_teleport_spike' };
    case 'black_frame':
    case 'morph_melt_or_blur':
      return { priority: 0.75 + 0.5 * score, reason: 'sharpness_melt_or_black' };
    case 'exposure_or_color_shift':
      return { priority: 0.65 + 0.5 * score, reason: 'color_exposure_shift' };
    case 'frozen_or_static_hold':
    case 'repetition_deficit_locator':
      return { priority: 0.5 + 0.4 * score, reason: 'frozen_hold_boundary' };
  }
}

/**
 * Selects up to `maxWindows` (default 2) highest-priority localized 4-frame burst windows
 * `[t* - 0.25s, t*, t* + 0.25s, t* + 0.50s]` combining CanvasAnomalyReport scores and
 * declared `actionBeatTimestamps` without flooding the Vision gateway.
 */
export function selectCriticalBurstWindows(
  report: Pick<CanvasAnomalyReport, 'anomalies' | 'durationSpanSec' | 'frameMetrics'>,
  options: BurstWindowSelectionOptions = {},
): CriticalBurstWindow[] {
  const maxWindows = Math.max(0, Math.min(2, options.maxWindows ?? 2));
  if (maxWindows === 0) return [];

  const inferredMaxTs =
    report.frameMetrics.length > 0
      ? report.frameMetrics[report.frameMetrics.length - 1].timestampSec
      : report.durationSpanSec;
  const clipDurationSec = options.clipDurationSec ?? (inferredMaxTs > 0 ? inferredMaxTs : undefined);
  const minSeparation = Math.max(0.25, options.minWindowSeparationSec ?? 0.75);
  const beatStamps = (options.actionBeatTimestamps ?? []).filter(
    (t) => typeof t === 'number' && Number.isFinite(t) && t >= 0,
  );

  interface Candidate {
    centerTimestampSec: number;
    priorityScore: number;
    triggerReason: BurstTriggerReason;
    relatedAnomalyKinds: CanvasAnomalyKind[];
    corroboratedByActionBeat: boolean;
  }

  const candidates: Candidate[] = [];

  for (const anomaly of report.anomalies) {
    const base = anomalyBasePriority(anomaly.kind, anomaly.score);
    const nearBeat = beatStamps.some((bt) => Math.abs(bt - anomaly.centerTimestampSec) <= 0.35);
    candidates.push({
      centerTimestampSec: anomaly.centerTimestampSec,
      priorityScore: Number((base.priority + (nearBeat ? 0.25 : 0)).toFixed(4)),
      triggerReason: base.reason,
      relatedAnomalyKinds: [anomaly.kind],
      corroboratedByActionBeat: nearBeat,
    });
  }

  for (const beatTs of beatStamps) {
    const alreadyCovered = candidates.some((c) => Math.abs(c.centerTimestampSec - beatTs) <= 0.25);
    if (!alreadyCovered) {
      candidates.push({
        centerTimestampSec: beatTs,
        priorityScore: 0.4,
        triggerReason: 'action_beat_transition',
        relatedAnomalyKinds: [],
        corroboratedByActionBeat: true,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore || a.centerTimestampSec - b.centerTimestampSec,
  );

  const selected: CriticalBurstWindow[] = [];
  for (const cand of candidates) {
    if (selected.length >= maxWindows) break;
    const colliding = selected.find(
      (w) => Math.abs(w.centerTimestampSec - cand.centerTimestampSec) < minSeparation,
    );
    if (colliding) {
      for (const k of cand.relatedAnomalyKinds) {
        if (!colliding.relatedAnomalyKinds.includes(k)) {
          colliding.relatedAnomalyKinds.push(k);
        }
      }
      if (cand.corroboratedByActionBeat) {
        colliding.corroboratedByActionBeat = true;
      }
      continue;
    }

    selected.push({
      windowId: `burst-${selected.length + 1}`,
      centerTimestampSec: Number(cand.centerTimestampSec.toFixed(4)),
      sampleTimestampsSec: buildFourFrameBurstTimestamps(cand.centerTimestampSec, clipDurationSec),
      priorityScore: cand.priorityScore,
      triggerReason: cand.triggerReason,
      relatedAnomalyKinds: [...cand.relatedAnomalyKinds],
      corroboratedByActionBeat: cand.corroboratedByActionBeat,
      epistemicRole: 'anomaly_locator_only',
    });
  }

  return selected;
}

/**
 * Browser / pure-JS safe helper to decode a JPEG/PNG dataUrl into an RGBA buffer
 * when running in an active browser document, returning undefined cleanly if
 * 2D canvas pixel readback is unavailable (e.g. headless DOM mocks).
 */
export async function tryDecodeDataUrlToRgba(
  dataUrl: string,
  timestampSec: number,
  frameIndex?: number,
): Promise<RgbaFrameSample | undefined> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) return undefined;
  return new Promise<RgbaFrameSample | undefined>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.max(1, Math.min(320, img.naturalWidth || img.width || 0));
        const h = Math.max(1, Math.min(320, img.naturalHeight || img.height || 0));
        if (!img.naturalWidth && !img.width) {
          resolve(undefined);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx || typeof ctx.getImageData !== 'function') {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        canvas.width = 0;
        canvas.height = 0;
        resolve({
          timestampSec,
          width: w,
          height: h,
          rgba: imageData.data,
          frameIndex,
        });
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = dataUrl;
  });
}
