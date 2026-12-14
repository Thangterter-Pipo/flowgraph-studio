import {
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSampleSink,
  WEBM,
  type AudioCodec,
} from 'mediabunny';
import { removeGeminiImageWatermark } from '../image/imageWatermarkEngine';
import { inpaintMaskedRegionPatchMatch } from '../image/patchMatchInpaint';
import {
  blendFdncnnWithAlphaGuard,
  createFdncnnGpuSession,
  precomputeFdncnnBlendMask,
  type FdncnnBackendId,
  type FdncnnGpuSession,
} from './fdncnnGpuDenoiser';

export type VideoWatermarkMode = 'auto' | 'manual';
export type VideoDenoiseMode = 'fast' | 'ai-denoise';
export type VideoWatermarkKind = 'veo-text' | 'gemini-sparkle' | 'static-alpha' | 'manual-opaque' | 'none';
export type VideoRemovalBackend =
  | 'fast-bilateral'
  | FdncnnBackendId
  | 'static-image-psf'
  | 'manual-patchmatch'
  | 'none';

export interface VideoRoiRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VideoWatermarkProgress {
  stage: 'probing' | 'detecting' | 'loading-ai' | 'processing' | 'finalizing';
  /** 0..1 */
  progress: number;
  frame?: number;
  totalFrames?: number;
  message: string;
}

export interface VideoWatermarkEstimationResult {
  detected: boolean;
  reason?: string;
  watermarkKind: VideoWatermarkKind;
  /** Tight bounding box inside the analyzed ROI. */
  bbox?: VideoRoiRect;
  /** Full ROI-sized [0..0.9] per-pixel alpha map. */
  alphaRoi?: Float32Array;
  maxAlpha: number;
  achromaticError: number;
  cancelRatio: number;
  peakStaticGrad: number;
  sceneMotion: number;
  durationMs: number;
}

export interface VideoWatermarkRemovalOptions {
  mode?: VideoWatermarkMode;
  denoiseMode?: VideoDenoiseMode;
  /** Required when mode === 'manual' (pixel coordinates in video frame space). */
  manualRoi?: VideoRoiRect;
  /** Optional custom FDnCNN weights URL (for tests / custom hosts). */
  fdncnnWeightsUrl?: string;
  /** Optional pre-created GPU denoiser session (useful for unit tests / batch runs). */
  fdncnnSession?: FdncnnGpuSession | null;
  signal?: AbortSignal;
  onProgress?: (update: VideoWatermarkProgress) => void;
}

export interface VideoWatermarkRemovalResult {
  blob: Blob;
  meta: {
    applied: boolean;
    mode: VideoWatermarkMode;
    denoiseMode: VideoDenoiseMode;
    backend: VideoRemovalBackend;
    gpuPrecision?: 'f16' | 'f32';
    watermarkKind: VideoWatermarkKind;
    width: number;
    height: number;
    durationSec: number;
    frameCount: number;
    audioPassthrough: boolean;
    bbox?: VideoRoiRect;
    maxAlpha?: number;
    cancelRatio?: number;
    achromaticError?: number;
    skipReason?: string;
    durationMs: number;
  };
}

const EPS = 1e-6;
const MP4_PASSTHROUGH_AUDIO_CODECS = new Set<AudioCodec>(['aac', 'mp3', 'opus']);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Cancelled');
  }
}

function medianOf(values: Float32Array, count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return values[0];
  const slice = values.subarray(0, count);
  slice.sort();
  const mid = count >> 1;
  return (count & 1) === 1 ? slice[mid] : 0.5 * (slice[mid - 1] + slice[mid]);
}

function percentileOf(values: Float32Array, p: number): number {
  if (values.length === 0) return 0;
  const copy = new Float32Array(values);
  copy.sort();
  const idx = clamp(Math.floor(((copy.length - 1) * p) / 100), 0, copy.length - 1);
  return copy[idx];
}

export function computeDefaultVideoCornerRoi(width: number, height: number): VideoRoiRect {
  const roiW = Math.min(width, Math.max(180, Math.min(340, Math.round(width * 0.28))));
  const roiH = Math.min(height, Math.max(130, Math.min(220, Math.round(height * 0.28))));
  return {
    x: Math.max(0, width - roiW),
    y: Math.max(0, height - roiH),
    width: roiW,
    height: roiH,
  };
}

function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const r2 = radius * radius + (radius >= 2 ? 1 : 0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        const row = sy * width;
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > r2) continue;
          const sx = x + dx;
          if (sx < 0 || sx >= width) continue;
          out[row + sx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Vectorized Jacobi harmonic interpolation on one 3-channel (RGB) patch over mask pixels.
 */
function harmonicFillRgbPatch(
  srcRgb: Float32Array,
  width: number,
  height: number,
  mask: Uint8Array,
  iterations = 36,
): Float32Array {
  const out = new Float32Array(srcRgb);
  const next = new Float32Array(srcRgb);
  const dil = dilateMask(mask, width, height, 2);

  // Seed masked pixels with mean of immediate 2px exterior ring
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let cnt = 0;
  for (let i = 0; i < width * height; i++) {
    if (dil[i] && !mask[i]) {
      const p = i * 3;
      sumR += srcRgb[p];
      sumG += srcRgb[p + 1];
      sumB += srcRgb[p + 2];
      cnt++;
    }
  }
  // Seed masked pixels via distance-weighted horizontal + vertical linear interpolation
  // between the nearest unmasked boundary pixels so steep background gradients (e.g. bright
  // desk above dark floor in stitched scenes) converge accurately instead of biasing toward
  // a flat ring mean.
  const leftDist = new Int16Array(width * height);
  const leftIdx = new Int32Array(width * height);
  const rightDist = new Int16Array(width * height);
  const rightIdx = new Int32Array(width * height);
  const topDist = new Int16Array(width * height);
  const topIdx = new Int32Array(width * height);
  const botDist = new Int16Array(width * height);
  const botIdx = new Int32Array(width * height);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    let last = -1;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (!mask[i]) {
        last = i;
      } else {
        leftIdx[i] = last;
        leftDist[i] = last >= 0 ? x - (last - row) : 0;
      }
    }
    last = -1;
    for (let x = width - 1; x >= 0; x--) {
      const i = row + x;
      if (!mask[i]) {
        last = i;
      } else {
        rightIdx[i] = last;
        rightDist[i] = last >= 0 ? (last - row) - x : 0;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let last = -1;
    let lastY = -1;
    for (let y = 0; y < height; y++) {
      const i = y * width + x;
      if (!mask[i]) {
        last = i;
        lastY = y;
      } else {
        topIdx[i] = last;
        topDist[i] = last >= 0 ? y - lastY : 0;
      }
    }
    last = -1;
    lastY = -1;
    for (let y = height - 1; y >= 0; y--) {
      const i = y * width + x;
      if (!mask[i]) {
        last = i;
        lastY = y;
      } else {
        botIdx[i] = last;
        botDist[i] = last >= 0 ? lastY - y : 0;
      }
    }
  }

  for (let i = 0; i < width * height; i++) {
    if (!mask[i]) continue;
    let wSum = 0;
    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    const li = leftIdx[i];
    const ri = rightIdx[i];
    if (li >= 0 && ri >= 0) {
      const dl = leftDist[i];
      const dr = rightDist[i];
      const span = dl + dr;
      const t = dl / span;
      const wh = 1 / Math.max(1, span);
      const lp = li * 3;
      const rp = ri * 3;
      rAcc += wh * (srcRgb[lp] * (1 - t) + srcRgb[rp] * t);
      gAcc += wh * (srcRgb[lp + 1] * (1 - t) + srcRgb[rp + 1] * t);
      bAcc += wh * (srcRgb[lp + 2] * (1 - t) + srcRgb[rp + 2] * t);
      wSum += wh;
    }
    const ti = topIdx[i];
    const bi = botIdx[i];
    if (ti >= 0 && bi >= 0) {
      const dt = topDist[i];
      const db = botDist[i];
      const span = dt + db;
      const t = dt / span;
      const wv = 1 / Math.max(1, span);
      const tp = ti * 3;
      const bp = bi * 3;
      rAcc += wv * (srcRgb[tp] * (1 - t) + srcRgb[bp] * t);
      gAcc += wv * (srcRgb[tp + 1] * (1 - t) + srcRgb[bp + 1] * t);
      bAcc += wv * (srcRgb[tp + 2] * (1 - t) + srcRgb[bp + 2] * t);
      wSum += wv;
    }
    const p = i * 3;
    if (wSum > 0) {
      out[p] = rAcc / wSum;
      out[p + 1] = gAcc / wSum;
      out[p + 2] = bAcc / wSum;
    } else if (cnt > 0) {
      out[p] = sumR / cnt;
      out[p + 1] = sumG / cnt;
      out[p + 2] = sumB / cnt;
    }
  }

  for (let iter = 0; iter < iterations; iter++) {
    next.set(out);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (!mask[idx]) continue;
        const p = idx * 3;
        const pL = p - 3;
        const pR = p + 3;
        const pU = p - width * 3;
        const pD = p + width * 3;
        next[p] = 0.25 * (out[pL] + out[pR] + out[pU] + out[pD]);
        next[p + 1] = 0.25 * (out[pL + 1] + out[pR + 1] + out[pU + 1] + out[pD + 1]);
        next[p + 2] = 0.25 * (out[pL + 2] + out[pR + 2] + out[pU + 2] + out[pD + 2]);
      }
    }
    out.set(next);
  }
  return out;
}

function harmonicFillSingleChannel(
  src: Float32Array,
  width: number,
  height: number,
  mask: Uint8Array,
  iterations = 32,
): Float32Array {
  const out = new Float32Array(src);
  const next = new Float32Array(src);
  const dil = dilateMask(mask, width, height, 2);

  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < width * height; i++) {
    if (dil[i] && !mask[i]) {
      sum += src[i];
      cnt++;
    }
  }
  if (cnt > 0) {
    const mean = sum / cnt;
    for (let i = 0; i < width * height; i++) {
      if (mask[i]) out[i] = mean;
    }
  }

  for (let iter = 0; iter < iterations; iter++) {
    next.set(out);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const i = row + x;
        if (!mask[i]) continue;
        next[i] = 0.25 * (out[i - 1] + out[i + 1] + out[i - width] + out[i + width]);
      }
    }
    out.set(next);
  }
  return out;
}

/**
 * Classifies a detected blind alpha footprint into Veo text vs Gemini sparkle vs generic static alpha.
 */
function classifyDetectedWatermark(
  alphaPatch: Float32Array,
  bw: number,
  bh: number,
): VideoWatermarkKind {
  let minX = bw;
  let maxX = 0;
  let minY = bh;
  let maxY = 0;
  let activeCount = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (alphaPatch[y * bw + x] >= 0.08) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        activeCount++;
      }
    }
  }
  if (activeCount < 10) return 'static-alpha';
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const aspect = w / Math.max(1, h);
  const fillRatio = activeCount / Math.max(1, w * h);
  if (aspect >= 1.75 && aspect <= 2.95 && fillRatio >= 0.14 && fillRatio <= 0.58) {
    return 'veo-text';
  }
  if (aspect >= 0.78 && aspect <= 1.28 && fillRatio >= 0.20 && fillRatio <= 0.55) {
    return 'gemini-sparkle';
  }
  return 'static-alpha';
}

/**
 * 100% Blind Multi-Frame Temporal Alpha Matting (Dekel et al. CVPR 2017 principle):
 * - Isolates any static semi-transparent corner watermark (Veo text, Gemini sparkle,
 *   or custom corner alpha stamp) via Temporal Median-of-Gradients + Cross-Frame
 *   Directional Persistence, completely independent of font, size, or margin.
 * - Solves exact per-pixel alpha(x,y) via 2-pass tight harmonic-anchored temporal median.
 * - Fails closed on clean videos or chromatic non-watermark overlays.
 */
export function estimateVideoWatermarkAlpha(
  sampleRoisRgba: ReadonlyArray<Uint8ClampedArray>,
  roiWidth: number,
  roiHeight: number,
  options?: { minSceneMotion?: number },
): VideoWatermarkEstimationResult {
  const t0 = nowMs();
  const N = sampleRoisRgba.length;
  const plane = roiWidth * roiHeight;
  if (N < 6 || roiWidth < 24 || roiHeight < 24) {
    return {
      detected: false,
      reason: 'Không đủ khung hình mẫu để phân tích watermark video.',
      watermarkKind: 'none',
      maxAlpha: 0,
      achromaticError: 0,
      cancelRatio: 0,
      peakStaticGrad: 0,
      sceneMotion: 0,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  // Convert all N ROIs to luminance [0..255]
  const lums: Float32Array[] = new Array(N);
  for (let f = 0; f < N; f++) {
    const rgba = sampleRoisRgba[f];
    const lum = new Float32Array(plane);
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      lum[i] = 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
    }
    lums[f] = lum;
  }

  // Measure background scene motion (median per-pixel temporal std)
  const tempStds = new Float32Array(plane);
  for (let i = 0; i < plane; i++) {
    let mean = 0;
    for (let f = 0; f < N; f++) mean += lums[f][i];
    mean /= N;
    let varSum = 0;
    for (let f = 0; f < N; f++) {
      const d = lums[f][i] - mean;
      varSum += d * d;
    }
    tempStds[i] = Math.sqrt(varSum / N);
  }
  const sceneMotion = percentileOf(tempStds, 50);
  const minMotion = options?.minSceneMotion ?? 5.5;
  if (sceneMotion < minMotion) {
    return {
      detected: false,
      reason: `Cảnh video gần như đứng yên (motion=${sceneMotion.toFixed(1)}), bỏ qua phân tích đa khung hình.`,
      watermarkKind: 'none',
      maxAlpha: 0,
      achromaticError: 0,
      cancelRatio: 0,
      peakStaticGrad: 0,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  // Step 1: Temporal Median-of-Gradients + Cross-Frame Directional Persistence
  const medGx = new Float32Array(plane);
  const medGy = new Float32Array(plane);
  const medGmag = new Float32Array(plane);
  const staticScore = new Float32Array(plane);
  const scratchGx = new Float32Array(N);
  const scratchGy = new Float32Array(N);

  for (let y = 3; y < roiHeight - 3; y++) {
    const row = y * roiWidth;
    for (let x = 3; x < roiWidth - 3; x++) {
      const idx = row + x;
      for (let f = 0; f < N; f++) {
        const lum = lums[f];
        scratchGx[f] = 0.5 * (lum[idx + 1] - lum[idx - 1]);
        scratchGy[f] = 0.5 * (lum[idx + roiWidth] - lum[idx - roiWidth]);
      }
      const mgx = medianOf(scratchGx, N);
      const mgy = medianOf(scratchGy, N);
      medGx[idx] = mgx;
      medGy[idx] = mgy;
      const gmag = Math.hypot(mgx, mgy);
      medGmag[idx] = gmag;
      if (gmag > 0.25) {
        let agree = 0;
        for (let f = 0; f < N; f++) {
          const lum = lums[f];
          const gx = 0.5 * (lum[idx + 1] - lum[idx - 1]);
          const gy = 0.5 * (lum[idx + roiWidth] - lum[idx - roiWidth]);
          if (gx * mgx + gy * mgy > 0) agree++;
        }
        const agreeRatio = agree / N;
        staticScore[idx] = gmag * clamp((agreeRatio - 0.62) / 0.30, 0, 1);
      }
    }
  }

  let peakStaticGrad = 0;
  for (let i = 0; i < plane; i++) {
    if (staticScore[i] > peakStaticGrad) peakStaticGrad = staticScore[i];
  }
  const noiseFloor = percentileOf(staticScore, 90);
  if (peakStaticGrad < Math.max(4.5, noiseFloor * 6.0)) {
    return {
      detected: false,
      reason: `Không phát hiện biên watermark tĩnh (peak=${peakStaticGrad.toFixed(2)}, floor=${noiseFloor.toFixed(2)}).`,
      watermarkKind: 'none',
      maxAlpha: 0,
      achromaticError: 0,
      cancelRatio: 0,
      peakStaticGrad,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  // Step 2: Dense static edge cluster localization (removes isolated 1-2px specks)
  const edgeThresh = Math.max(3.5, peakStaticGrad * 0.22);
  const edgePts = new Uint8Array(plane);
  for (let i = 0; i < plane; i++) {
    if (staticScore[i] > edgeThresh) edgePts[i] = 1;
  }

  let minX = roiWidth;
  let maxX = 0;
  let minY = roiHeight;
  let maxY = 0;
  let clusteredCount = 0;
  for (let y = 3; y < roiHeight - 3; y++) {
    for (let x = 3; x < roiWidth - 3; x++) {
      const idx = y * roiWidth + x;
      if (!edgePts[idx]) continue;
      let neigh = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const r = (y + dy) * roiWidth;
        for (let dx = -2; dx <= 2; dx++) {
          neigh += edgePts[r + (x + dx)];
        }
      }
      if (neigh >= 3) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        clusteredCount++;
      }
    }
  }

  if (clusteredCount < 14) {
    return {
      detected: false,
      reason: `Ít điểm biên tĩnh liên thông (${clusteredCount}).`,
      watermarkKind: 'none',
      maxAlpha: 0,
      achromaticError: 0,
      cancelRatio: 0,
      peakStaticGrad,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  const pad = 6;
  const bx0 = Math.max(2, minX - pad);
  const by0 = Math.max(2, minY - pad);
  const bx1 = Math.min(roiWidth - 2, maxX + pad + 1);
  const by1 = Math.min(roiHeight - 2, maxY + pad + 1);
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  if (bw < 10 || bh < 6 || bw > Math.min(220, roiWidth - 6) || bh > Math.min(140, roiHeight - 6)) {
    return {
      detected: false,
      reason: `Vùng phát hiện bất thường (${bw}×${bh}px).`,
      watermarkKind: 'none',
      maxAlpha: 0,
      achromaticError: 0,
      cancelRatio: 0,
      peakStaticGrad,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  // Step 3: 2-Pass Blind Harmonic-Anchored Temporal Median Alpha Estimation
  const subPlane = bw * bh;
  const subFramesRgb: Float32Array[] = new Array(N);
  for (let f = 0; f < N; f++) {
    const rgba = sampleRoisRgba[f];
    const sub = new Float32Array(subPlane * 3);
    for (let y = 0; y < bh; y++) {
      const srcRow = (by0 + y) * roiWidth + bx0;
      const dstRow = y * bw;
      for (let x = 0; x < bw; x++) {
        const s = (srcRow + x) * 4;
        const d = (dstRow + x) * 3;
        sub[d] = rgba[s];
        sub[d + 1] = rgba[s + 1];
        sub[d + 2] = rgba[s + 2];
      }
    }
    subFramesRgb[f] = sub;
  }

  const solveAlphaGivenMask = (fillMask: Uint8Array, iters: number) => {
    const bgFrames = subFramesRgb.map((sub) => harmonicFillRgbPatch(sub, bw, bh, fillMask, iters));
    const alphaCh = [
      new Float32Array(subPlane),
      new Float32Array(subPlane),
      new Float32Array(subPlane),
    ];
    const ratioBuf = new Float32Array(N);
    for (let i = 0; i < subPlane; i++) {
      if (!fillMask[i]) continue;
      for (let c = 0; c < 3; c++) {
        const p = i * 3 + c;
        let vCnt = 0;
        for (let f = 0; f < N; f++) {
          const bg = bgFrames[f][p];
          const denom = 255 - bg;
          if (denom > 35) {
            ratioBuf[vCnt++] = (subFramesRgb[f][p] - bg) / denom;
          }
        }
        alphaCh[c][i] = vCnt >= Math.max(3, Math.floor(N * 0.2)) ? medianOf(ratioBuf, vCnt) : 0;
      }
    }
    const alpha = new Float32Array(subPlane);
    for (let i = 0; i < subPlane; i++) {
      const a0 = alphaCh[0][i];
      const a1 = alphaCh[1][i];
      const a2 = alphaCh[2][i];
      // Median of 3 channels
      const med = a0 > a1 ? (a1 > a2 ? a1 : a0 > a2 ? a2 : a0) : (a0 > a2 ? a0 : a1 > a2 ? a2 : a1);
      alpha[i] = clamp(med, 0, 0.90);
    }
    return { alpha, alphaCh };
  };

  // Pass 1: coarse interior box mask (3px outer border anchored to scene)
  const coarseMask = new Uint8Array(subPlane);
  for (let y = 3; y < bh - 3; y++) {
    for (let x = 3; x < bw - 3; x++) {
      coarseMask[y * bw + x] = 1;
    }
  }
  const pass1 = solveAlphaGivenMask(coarseMask, 56);

  // Pass 2: tighten mask to exact watermark strokes + soft halo dilated by 2px
  // (keeping gaps between letters V, e, o anchored to the scene!)
  const strokeSeed = new Uint8Array(subPlane);
  for (let i = 0; i < subPlane; i++) {
    if (pass1.alpha[i] > 0.035) strokeSeed[i] = 1;
  }
  const tightMask = dilateMask(strokeSeed, bw, bh, 2);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (y < 2 || y >= bh - 2 || x < 2 || x >= bw - 2) {
        tightMask[y * bw + x] = 0;
      }
    }
  }
  const pass2 = solveAlphaGivenMask(tightMask, 40);

  const alphaPatch = new Float32Array(subPlane);
  const activeAlphas: number[] = [];
  const chSum = [0, 0, 0];
  let activeCnt = 0;
  for (let i = 0; i < subPlane; i++) {
    const a = tightMask[i] && pass2.alpha[i] > 0.012 ? pass2.alpha[i] : 0;
    alphaPatch[i] = a;
    if (a > 0.12) {
      activeAlphas.push(a);
      chSum[0] += pass2.alphaCh[0][i];
      chSum[1] += pass2.alphaCh[1][i];
      chSum[2] += pass2.alphaCh[2][i];
      activeCnt++;
    }
  }

  if (activeCnt < 12) {
    return {
      detected: false,
      reason: 'Không đủ pixel alpha ổn định trên vùng nghi ngờ.',
      watermarkKind: 'none',
      maxAlpha: 0,
      achromaticError: 0,
      cancelRatio: 0,
      peakStaticGrad,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  const maxAlpha = percentileOf(Float32Array.from(activeAlphas), 95);
  const chMeans = [chSum[0] / activeCnt, chSum[1] / activeCnt, chSum[2] / activeCnt];
  const meanCh = (chMeans[0] + chMeans[1] + chMeans[2]) / 3;
  const achromaticError =
    (Math.max(chMeans[0], chMeans[1], chMeans[2]) - Math.min(chMeans[0], chMeans[1], chMeans[2])) /
    Math.max(0.15, meanCh);

  if (achromaticError > 0.30 || maxAlpha < 0.08) {
    return {
      detected: false,
      reason: `Tín hiệu không phải watermark trắng trung tính (achrom=${achromaticError.toFixed(3)}, maxA=${maxAlpha.toFixed(3)}).`,
      watermarkKind: 'none',
      maxAlpha,
      achromaticError,
      cancelRatio: 0,
      peakStaticGrad,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  // Step 4: Self-calibrating temporal-gradient gain optimization + cancellation verification.
  // Re-encoded / stitched videos can under-estimate alpha by 10-25% due to H.264 softening
  // or steep corner gradients; selecting the gain that minimizes temporal residual gradient
  // energy cancels ghosting while preserving fail-closed rejection on non-watermarks.
  let beforeEnergy = 0;
  for (let y = 1; y < bh - 1; y++) {
    const roiRow = (by0 + y) * roiWidth + bx0;
    for (let x = 1; x < bw - 1; x++) {
      const bgm = medGmag[roiRow + x];
      beforeEnergy += bgm * bgm;
    }
  }

  const restLums: Float32Array[] = Array.from({ length: N }, () => new Float32Array(subPlane));
  const evalResidualEnergy = (gain: number): number => {
    for (let f = 0; f < N; f++) {
      const sub = subFramesRgb[f];
      const rl = restLums[f];
      for (let i = 0; i < subPlane; i++) {
        const a = clamp(alphaPatch[i] * gain, 0, 0.92);
        const inv = 1 / Math.max(0.08, 1 - a);
        const p = i * 3;
        const r = clamp((sub[p] - 255 * a) * inv, 0, 255);
        const g = clamp((sub[p + 1] - 255 * a) * inv, 0, 255);
        const b = clamp((sub[p + 2] - 255 * a) * inv, 0, 255);
        rl[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
    }
    let energy = 0;
    for (let y = 1; y < bh - 1; y++) {
      const row = y * bw;
      for (let x = 1; x < bw - 1; x++) {
        const i = row + x;
        for (let f = 0; f < N; f++) {
          const rl = restLums[f];
          scratchGx[f] = 0.5 * (rl[i + 1] - rl[i - 1]);
          scratchGy[f] = 0.5 * (rl[i + bw] - rl[i - bw]);
        }
        const rgx = medianOf(scratchGx, N);
        const rgy = medianOf(scratchGy, N);
        energy += rgx * rgx + rgy * rgy;
      }
    }
    return energy;
  };

  let bestGain = 1.0;
  let afterEnergy = evalResidualEnergy(1.0);
  for (const candidate of [0.96, 1.04, 1.08, 1.12, 1.16]) {
    const e = evalResidualEnergy(candidate);
    if (e < afterEnergy) {
      afterEnergy = e;
      bestGain = candidate;
    }
  }
  let calibratedMaxAlpha = maxAlpha;
  if (bestGain !== 1.0) {
    for (let i = 0; i < subPlane; i++) {
      alphaPatch[i] = clamp(alphaPatch[i] * bestGain, 0, 0.92);
    }
    calibratedMaxAlpha = clamp(maxAlpha * bestGain, 0, 0.92);
  }

  const cancelRatio = 1 - afterEnergy / Math.max(EPS, beforeEnergy);
  if (cancelRatio < 0.70) {
    return {
      detected: false,
      reason: `Tỷ lệ triệt tiêu biên tĩnh chưa đủ cao (${(cancelRatio * 100).toFixed(1)}%).`,
      watermarkKind: 'none',
      maxAlpha: calibratedMaxAlpha,
      achromaticError,
      cancelRatio,
      peakStaticGrad,
      sceneMotion,
      durationMs: Math.round(nowMs() - t0),
    };
  }

  const alphaRoi = new Float32Array(plane);
  for (let y = 0; y < bh; y++) {
    alphaRoi.set(alphaPatch.subarray(y * bw, (y + 1) * bw), (by0 + y) * roiWidth + bx0);
  }
  const watermarkKind = classifyDetectedWatermark(alphaPatch, bw, bh);

  return {
    detected: true,
    watermarkKind,
    bbox: { x: bx0, y: by0, width: bw, height: bh },
    alphaRoi,
    maxAlpha: calibratedMaxAlpha,
    achromaticError,
    cancelRatio,
    peakStaticGrad,
    sceneMotion,
    durationMs: Math.round(nowMs() - t0),
  };
}

export interface VideoWatermarkCleanCache {
  readonly width: number;
  readonly height: number;
  readonly chromaMask: Uint8Array;
  readonly edgeW: Float32Array;
  readonly fdncnnBlendMask: Float32Array;
}

/**
 * Precomputes static per-video masks derived solely from alphaMap
 * (2px-dilated chroma mask, 1.5px contour-polish edge weights, and FDnCNN soft blend mask)
 * so per-frame ROI cleaning skips redundant mask recomputation across hundreds of frames.
 */
export function buildVideoWatermarkCleanCache(
  alphaMap: Float32Array,
  width: number,
  height: number,
  fdncnnStrength = 0.85,
): VideoWatermarkCleanCache {
  const plane = width * height;
  const baseMask = new Uint8Array(plane);
  for (let i = 0; i < plane; i++) {
    if (alphaMap[i] > 0.02) baseMask[i] = 1;
  }

  const chromaMask = dilateMask(baseMask, width, height, 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y < 2 || y >= height - 2 || x < 2 || x >= width - 2) {
        chromaMask[y * width + x] = 0;
      }
    }
  }

  const gmag = new Float32Array(plane);
  let gmax = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const gx = 0.5 * (alphaMap[i + 1] - alphaMap[i - 1]);
      const gy = 0.5 * (alphaMap[i + width] - alphaMap[i - width]);
      const m = Math.hypot(gx, gy);
      gmag[i] = m;
      if (m > gmax) gmax = m;
    }
  }
  const edgeW = new Float32Array(plane);
  const invMax = gmax > EPS ? 1 / gmax : 0;
  for (let i = 0; i < plane; i++) {
    const e = clamp(gmag[i] * invMax * 1.8, 0, 1);
    edgeW[i] = e > 0.25 ? Math.pow((e - 0.25) / 0.75, 1.35) * 0.40 : 0;
  }

  const fdncnnBlendMask = precomputeFdncnnBlendMask(alphaMap, width, height, fdncnnStrength);
  return { width, height, chromaMask, edgeW, fdncnnBlendMask };
}

function cleanVideoWatermarkRoiBase(
  roiRgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaMap: Float32Array,
  useAi: boolean,
  contourPolishIters?: number,
  cache?: VideoWatermarkCleanCache | null,
): Uint8ClampedArray {
  const plane = width * height;
  const yPlane = new Float32Array(plane);
  const cbPlane = new Float32Array(plane);
  const crPlane = new Float32Array(plane);
  const hasCache = Boolean(cache && cache.width === width && cache.height === height);
  const baseMask = hasCache ? null : new Uint8Array(plane);

  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    const r = roiRgba[p];
    const g = roiRgba[p + 1];
    const b = roiRgba[p + 2];
    const a = alphaMap[i];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const cb = -0.114572 * r - 0.385428 * g + 0.5 * b + 128;
    const cr = 0.5 * r - 0.454153 * g - 0.045847 * b + 128;
    yPlane[i] = a > 0.002 ? clamp((y - 255 * a) / Math.max(0.08, 1 - a), 0, 255) : y;
    cbPlane[i] = cb;
    crPlane[i] = cr;
    if (baseMask && a > 0.02) baseMask[i] = 1;
  }

  let chromaMask: Uint8Array;
  if (hasCache) {
    chromaMask = cache!.chromaMask;
  } else {
    // Dilate chroma mask by 2px so 2x2 H.264 chroma subsampling halo vanishes cleanly
    chromaMask = dilateMask(baseMask!, width, height, 2);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (y < 2 || y >= height - 2 || x < 2 || x >= width - 2) {
          chromaMask[y * width + x] = 0;
        }
      }
    }
  }
  const cbClean = harmonicFillSingleChannel(cbPlane, width, height, chromaMask, 32);
  const crClean = harmonicFillSingleChannel(crPlane, width, height, chromaMask, 32);

  const polishIters = contourPolishIters ?? (useAi ? 2 : 4);

  let edgeW: Float32Array;
  if (hasCache) {
    edgeW = cache!.edgeW;
  } else {
    const gmag = new Float32Array(plane);
    let gmax = 0;
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const i = row + x;
        const gx = 0.5 * (alphaMap[i + 1] - alphaMap[i - 1]);
        const gy = 0.5 * (alphaMap[i + width] - alphaMap[i - width]);
        const m = Math.hypot(gx, gy);
        gmag[i] = m;
        if (m > gmax) gmax = m;
      }
    }
    edgeW = new Float32Array(plane);
    const invMax = gmax > EPS ? 1 / gmax : 0;
    for (let i = 0; i < plane; i++) {
      const e = clamp(gmag[i] * invMax * 1.8, 0, 1);
      edgeW[i] = e > 0.25 ? Math.pow((e - 0.25) / 0.75, 1.35) * 0.40 : 0;
    }
  }

  // Fast mode: edge-preserving 3x3 Bilateral luma denoise scaled by alpha + contour ringing ring
  if (!useAi) {
    const yBilat = new Float32Array(yPlane);
    const inv2sr2 = 0.5 / (16 * 16);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        const a = alphaMap[idx];
        const ew = edgeW[idx];
        if (a <= 0.012 && !(chromaMask[idx] && ew > 0.04)) continue;
        const center = yPlane[idx];
        let num = 0;
        let den = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const rOff = (y + dy) * width;
          for (let dx = -1; dx <= 1; dx++) {
            const spW = dx === 0 && dy === 0 ? 1 : dx === 0 || dy === 0 ? 0.75 : 0.5;
            const v = yPlane[rOff + (x + dx)];
            const diff = v - center;
            const w = spW * Math.exp(-diff * diff * inv2sr2);
            num += w * v;
            den += w;
          }
        }
        const bw = clamp(Math.max(a / 0.28, ew), 0, 0.85);
        yBilat[idx] = center * (1 - bw) + (num / Math.max(EPS, den)) * bw;
      }
    }
    yPlane.set(yBilat);
  }

  // Ultra-thin 1.5px luma contour polish along sharp alpha boundary
  if (polishIters > 0) {
    const nextY = new Float32Array(yPlane);
    for (let iter = 0; iter < polishIters; iter++) {
      nextY.set(yPlane);
      for (let y = 1; y < height - 1; y++) {
        const row = y * width;
        for (let x = 1; x < width - 1; x++) {
          const i = row + x;
          const w = edgeW[i];
          if (w <= 0.01) continue;
          nextY[i] =
            yPlane[i] * (1 - w) +
            0.25 * (yPlane[i - 1] + yPlane[i + 1] + yPlane[i - width] + yPlane[i + width]) * w;
        }
      }
      yPlane.set(nextY);
    }
  }

  // Recombine BT.709 Y/CbCr -> RGBA
  const out = new Uint8ClampedArray(plane * 4);
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    const y = yPlane[i];
    const c = cbClean[i] - 128;
    const d = crClean[i] - 128;
    out[p] = Math.round(clamp(y + 1.5748 * d, 0, 255));
    out[p + 1] = Math.round(clamp(y - 0.187324 * c - 0.468124 * d, 0, 255));
    out[p + 2] = Math.round(clamp(y + 1.8556 * c, 0, 255));
    out[p + 3] = roiRgba[p + 3];
  }
  return out;
}

/**
 * Decoupled BT.709 Y/CbCr (4:2:0-aware) Reverse-Alpha + Edge Cleanup:
 * - Restores full-resolution luma Y cleanly: Y_clean = (Y - 255*a) / (1 - a).
 * - Harmonically fills 2px-dilated chroma (Cb, Cr) to eliminate H.264 4:2:0 color bleeding
 *   without blurring a single pixel of luma detail.
 * - Applies either fast edge-preserving Bilateral + 1.5px contour polish OR optional GPU FDnCNN.
 */
export async function cleanVideoWatermarkRoi(
  roiRgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaMap: Float32Array,
  options?: {
    denoiseMode?: VideoDenoiseMode;
    fdncnnSession?: FdncnnGpuSession | null;
    fdncnnSigma?: number;
    contourPolishIters?: number;
    cache?: VideoWatermarkCleanCache | null;
  },
): Promise<Uint8ClampedArray> {
  const useAi = options?.denoiseMode === 'ai-denoise' && Boolean(options.fdncnnSession);
  const out = cleanVideoWatermarkRoiBase(
    roiRgba,
    width,
    height,
    alphaMap,
    useAi,
    options?.contourPolishIters,
    options?.cache,
  );

  // Optional Pro AI Denoise pass via native GPU FDnCNN (WebGPU / WebGL2)
  if (useAi && options?.fdncnnSession) {
    try {
      const denoised = await options.fdncnnSession.denoiseRoi(
        out,
        width,
        height,
        options.fdncnnSigma ?? 24,
      );
      return blendFdncnnWithAlphaGuard(
        out,
        denoised,
        alphaMap,
        width,
        height,
        0.85,
        options.cache?.fdncnnBlendMask,
      );
    } catch {
      // Never fail frame export if GPU context drops; keep clean Decoupled Y/CbCr output.
      return out;
    }
  }

  return out;
}

/**
 * Manual-ROI opaque video watermark erasure using our offline PatchMatch inpainter
 * with lightweight temporal blending against the prior frame to reduce shimmer.
 */
export function cleanVideoManualRoi(
  roiRgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  prevCleanedRgba?: Uint8ClampedArray | null,
): Uint8ClampedArray {
  const res = inpaintMaskedRegionPatchMatch(
    { width, height, data: new Uint8ClampedArray(roiRgba) },
    mask,
    { seed: 1337, emIterations: 3 },
  );
  const out = res.imageData.data;
  if (prevCleanedRgba && prevCleanedRgba.length === out.length) {
    // Check average border motion outside mask; only blend temporally when local scene is calm
    let diffSum = 0;
    let borderCnt = 0;
    for (let i = 0; i < width * height; i++) {
      if (mask[i] !== 0) continue;
      const p = i * 4;
      diffSum +=
        Math.abs(roiRgba[p] - prevCleanedRgba[p]) +
        Math.abs(roiRgba[p + 1] - prevCleanedRgba[p + 1]) +
        Math.abs(roiRgba[p + 2] - prevCleanedRgba[p + 2]);
      borderCnt += 3;
    }
    const meanBorderDiff = borderCnt > 0 ? diffSum / borderCnt : 99;
    if (meanBorderDiff < 14) {
      const temporalW = clamp(0.28 * (1 - meanBorderDiff / 14), 0, 0.28);
      for (let i = 0; i < width * height; i++) {
        if (mask[i] === 0) continue;
        const p = i * 4;
        out[p] = Math.round(out[p] * (1 - temporalW) + prevCleanedRgba[p] * temporalW);
        out[p + 1] = Math.round(out[p + 1] * (1 - temporalW) + prevCleanedRgba[p + 1] * temporalW);
        out[p + 2] = Math.round(out[p + 2] * (1 - temporalW) + prevCleanedRgba[p + 2] * temporalW);
      }
    }
  }
  return out;
}

function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function get2dContext(
  canvas: OffscreenCanvas | HTMLCanvasElement,
): OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null;
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  return ctx;
}

function clampRect(rect: VideoRoiRect, maxW: number, maxH: number): VideoRoiRect {
  const x = clamp(Math.floor(rect.x), 0, Math.max(0, maxW - 8));
  const y = clamp(Math.floor(rect.y), 0, Math.max(0, maxH - 8));
  const width = clamp(Math.ceil(rect.width), 8, maxW - x);
  const height = clamp(Math.ceil(rect.height), 8, maxH - y);
  return { x, y, width, height };
}

export function computeSafeFdncnnBatchSize(
  roiW: number,
  roiH: number,
  frameW: number,
  frameH: number,
): number {
  const roiPixels = Math.max(1, roiW * roiH);
  // Keep each WebGPU submission under ~42k ROI pixels (~150-250ms on iGPU, safely under 2s TDR)
  let batch = clamp(Math.floor(42_000 / roiPixels), 1, 8);
  const framePixels = frameW * frameH;
  if (framePixels > 2_500_000) {
    batch = Math.min(batch, 2);
  } else if (framePixels > 1_200_000) {
    batch = Math.min(batch, 4);
  }
  return Math.max(1, batch);
}

/**
 * Full 100% client-side Chrome MV3 Native Video Watermark Removal pipeline:
 *  - Mediabunny demux + WebCodecs hardware VideoDecoder/VideoEncoder + Audio Passthrough.
 *  - Pass 1: Blind Multi-Frame Temporal Alpha Matting (or Static-Scene PSF fallback / Manual ROI).
 *  - Pass 2: ROI-only Decoupled Y/CbCr 4:2:0 Reverse-Alpha + optional GPU FDnCNN AI Denoise.
 *  - Zero hidden iframes, zero servers, zero provider credits.
 */
export async function removeVideoWatermarkFromBlob(
  source: Blob,
  options: VideoWatermarkRemovalOptions = {},
): Promise<VideoWatermarkRemovalResult> {
  const startedAt = nowMs();
  const elapsed = () => Math.max(0, Math.round(nowMs() - startedAt));
  const mode: VideoWatermarkMode = options.mode ?? 'auto';
  const denoiseMode: VideoDenoiseMode = options.denoiseMode ?? 'fast';
  const signal = options.signal;
  const report = (update: VideoWatermarkProgress) => options.onProgress?.(update);

  checkAbort(signal);
  report({ stage: 'probing', progress: 0.02, message: 'Đang đọc thông tin video...' });

  const input = new Input({ source: new BlobSource(source), formats: [MP4, WEBM] });
  let ownedFdncnn: FdncnnGpuSession | null = null;
  let output: Output | null = null;

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error('Video không có luồng hình ảnh hợp lệ.');
    const width = videoTrack.displayWidth || videoTrack.codedWidth;
    const height = videoTrack.displayHeight || videoTrack.codedHeight;
    if (!width || !height || width > 4096 || height > 4096) {
      throw new Error(`Độ phân giải video không hỗ trợ (${width}×${height}).`);
    }
    const durationSec = Math.max(0.05, await input.computeDuration().catch(() => 0));
    const packetStats = await videoTrack.computePacketStats(120).catch(() => null);
    const estFrameCount = Math.max(
      1,
      Math.round(packetStats?.packetCount ?? durationSec * (packetStats?.averagePacketRate || 24)),
    );
    const srcBitrate = packetStats?.averageBitrate ?? Math.round(width * height * 5.5);
    const targetBitrate = clamp(Math.round(srcBitrate * 1.12), 3_500_000, 14_000_000);

    checkAbort(signal);

    // Determine working ROI & alpha/mask strategy
    let activeBox: VideoRoiRect;
    let alphaBox: Float32Array | null = null;
    let manualMask: Uint8Array | null = null;
    let watermarkKind: VideoWatermarkKind = 'none';
    let maxAlpha: number | undefined;
    let cancelRatio: number | undefined;
    let achromaticError: number | undefined;
    let staticImageFallback = false;

    if (mode === 'manual') {
      if (!options.manualRoi || options.manualRoi.width < 6 || options.manualRoi.height < 6) {
        throw new Error('Hãy khoanh vùng watermark trên khung hình trước khi xử lý thủ công.');
      }
      const userRect = clampRect(options.manualRoi, width, height);
      const pad = Math.max(18, Math.min(36, Math.round(Math.max(userRect.width, userRect.height) * 0.45)));
      activeBox = clampRect(
        {
          x: userRect.x - pad,
          y: userRect.y - pad,
          width: userRect.width + pad * 2,
          height: userRect.height + pad * 2,
        },
        width,
        height,
      );
      manualMask = new Uint8Array(activeBox.width * activeBox.height);
      const lx0 = userRect.x - activeBox.x;
      const ly0 = userRect.y - activeBox.y;
      for (let y = ly0; y < ly0 + userRect.height; y++) {
        for (let x = lx0; x < lx0 + userRect.width; x++) {
          if (y >= 0 && y < activeBox.height && x >= 0 && x < activeBox.width) {
            manualMask[y * activeBox.width + x] = 255;
          }
        }
      }
      watermarkKind = 'manual-opaque';
    } else {
      // Pass 1: Sample up to 52 evenly spaced timestamps to estimate static corner watermark
      report({ stage: 'detecting', progress: 0.08, message: 'Đang lấy mẫu đa khung hình để phát hiện watermark...' });
      const cornerRoi = computeDefaultVideoCornerRoi(width, height);
      const sampleCount = Math.min(52, Math.max(12, Math.round(durationSec * 4)));
      const timestamps: number[] = [];
      const tStart = durationSec * 0.04;
      const tEnd = Math.max(tStart, durationSec * 0.96);
      for (let i = 0; i < sampleCount; i++) {
        const frac = sampleCount > 1 ? i / (sampleCount - 1) : 0.5;
        timestamps.push(tStart + (tEnd - tStart) * frac);
      }

      const probeCanvas = makeCanvas(cornerRoi.width, cornerRoi.height);
      const probeCtx = get2dContext(probeCanvas);
      const sampleRois: Uint8ClampedArray[] = [];
      const sink = new VideoSampleSink(videoTrack);
      for await (const sample of sink.samplesAtTimestamps(timestamps)) {
        checkAbort(signal);
        if (!sample) continue;
        try {
          probeCtx.drawImage(
            sample.toCanvasImageSource(),
            cornerRoi.x,
            cornerRoi.y,
            cornerRoi.width,
            cornerRoi.height,
            0,
            0,
            cornerRoi.width,
            cornerRoi.height,
          );
          const img = probeCtx.getImageData(0, 0, cornerRoi.width, cornerRoi.height);
          sampleRois.push(new Uint8ClampedArray(img.data));
        } finally {
          sample.close();
        }
      }

      const est = estimateVideoWatermarkAlpha(sampleRois, cornerRoi.width, cornerRoi.height);
      if (est.detected && est.bbox && est.alphaRoi) {
        watermarkKind = est.watermarkKind;
        maxAlpha = Number(est.maxAlpha.toFixed(4));
        cancelRatio = Number(est.cancelRatio.toFixed(4));
        achromaticError = Number(est.achromaticError.toFixed(4));

        // Crop a tight padded box around the detected watermark so per-frame processing touches ~1% of pixels
        const pad = 12;
        const bx0 = Math.max(0, est.bbox.x - pad);
        const by0 = Math.max(0, est.bbox.y - pad);
        const bx1 = Math.min(cornerRoi.width, est.bbox.x + est.bbox.width + pad);
        const by1 = Math.min(cornerRoi.height, est.bbox.y + est.bbox.height + pad);
        const bw = bx1 - bx0;
        const bh = by1 - by0;
        activeBox = { x: cornerRoi.x + bx0, y: cornerRoi.y + by0, width: bw, height: bh };
        alphaBox = new Float32Array(bw * bh);
        for (let y = 0; y < bh; y++) {
          alphaBox.set(
            est.alphaRoi.subarray((by0 + y) * cornerRoi.width + bx0, (by0 + y) * cornerRoi.width + bx1),
            y * bw,
          );
        }
      } else {
        // Fallback for static/tripod scenes: test middle sample frame with our image sparkle PSF detector
        const midSample = sampleRois[Math.floor(sampleRois.length / 2)];
        if (midSample) {
          const imgCheck = await removeGeminiImageWatermark(
            { width: cornerRoi.width, height: cornerRoi.height, data: midSample },
            { skipPilioFastPath: true, roiHint: { x: 0, y: 0, width: cornerRoi.width, height: cornerRoi.height } },
          );
          if (imgCheck.meta.applied && imgCheck.meta.detection) {
            staticImageFallback = true;
            activeBox = cornerRoi;
            watermarkKind = 'gemini-sparkle';
            maxAlpha = imgCheck.meta.detection.maxAlpha;
            cancelRatio = imgCheck.meta.detection.gradReductionRatio;
          }
        }
        if (!staticImageFallback) {
          return {
            blob: source,
            meta: {
              applied: false,
              mode,
              denoiseMode,
              backend: 'none',
              watermarkKind: 'none',
              width,
              height,
              durationSec,
              frameCount: estFrameCount,
              audioPassthrough: true,
              skipReason: est.reason || 'Không phát hiện watermark Veo/Gemini trong video.',
              durationMs: elapsed(),
            },
          };
        }
        activeBox = cornerRoi;
      }
    }

    // Load optional GPU FDnCNN session only when ai-denoise is requested and we have an alpha map
    let activeFdncnn: FdncnnGpuSession | null = options.fdncnnSession ?? null;
    if (mode === 'auto' && denoiseMode === 'ai-denoise' && alphaBox && !activeFdncnn) {
      report({ stage: 'loading-ai', progress: 0.16, message: 'Đang nạp mô hình FDnCNN GPU (1.28 MB)...' });
      ownedFdncnn = await createFdncnnGpuSession({ weightsUrl: options.fdncnnWeightsUrl });
      activeFdncnn = ownedFdncnn;
    }

    const resolvedBackend: VideoRemovalBackend =
      mode === 'manual'
        ? 'manual-patchmatch'
        : staticImageFallback
          ? 'static-image-psf'
          : activeFdncnn
            ? activeFdncnn.backend
            : 'fast-bilateral';

    checkAbort(signal);

    // Pass 2: Full-frame WebCodecs decode -> ROI clean -> WebCodecs encode + Audio passthrough
    report({ stage: 'processing', progress: 0.20, frame: 0, totalFrames: estFrameCount, message: 'Đang xử lý từng khung hình...' });

    const frameCanvas = makeCanvas(width, height);
    const frameCtx = get2dContext(frameCanvas);
    const target = new BufferTarget();
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });

    const videoSource = new CanvasSource(frameCanvas, {
      codec: 'avc',
      quality: new Quality({ bitrate: targetBitrate }),
      alpha: 'discard',
      hardwareAcceleration: 'no-preference',
    });
    output.addVideoTrack(videoSource);

    // Configure audio track (prefer zero-loss packet passthrough)
    const audioTrack = await input.getPrimaryAudioTrack().catch(() => null);
    let audioPassthrough = false;
    let passthroughAudioSource: EncodedAudioPacketSource | null = null;
    let reencodeAudioSource: AudioBufferSource | null = null;

    if (audioTrack) {
      const codec = audioTrack.codec;
      if (codec && MP4_PASSTHROUGH_AUDIO_CODECS.has(codec)) {
        passthroughAudioSource = new EncodedAudioPacketSource(codec);
        output.addAudioTrack(passthroughAudioSource);
        audioPassthrough = true;
      } else {
        reencodeAudioSource = new AudioBufferSource({
          codec: 'aac',
          quality: new Quality({ bitrate: 192_000 }),
        });
        output.addAudioTrack(reencodeAudioSource);
      }
    }

    await output.start();

    // Pipe audio track first (fast packet copy; never blocks video frames)
    if (audioTrack && passthroughAudioSource) {
      const decoderConfig = await audioTrack.getDecoderConfig().catch(() => null);
      const audioSink = new EncodedPacketSink(audioTrack);
      let firstPacket = true;
      for await (const packet of audioSink.packets()) {
        checkAbort(signal);
        if (firstPacket && decoderConfig) {
          await passthroughAudioSource.add(packet, { decoderConfig });
          firstPacket = false;
        } else {
          await passthroughAudioSource.add(packet);
          firstPacket = false;
        }
      }
      passthroughAudioSource.close();
    } else if (audioTrack && reencodeAudioSource) {
      const audioBufSink = new AudioBufferSink(audioTrack);
      for await (const item of audioBufSink.buffers()) {
        checkAbort(signal);
        await reencodeAudioSource.add(item.buffer);
      }
      reencodeAudioSource.close();
    }

    // Process video frames (99% of frame stays on GPU; only activeBox is edited).
    // Precompute static alpha-derived masks once for the entire clip.
    const cleanCache = alphaBox
      ? buildVideoWatermarkCleanCache(alphaBox, activeBox.width, activeBox.height)
      : null;
    const roiImageData = frameCtx.createImageData(activeBox.width, activeBox.height);

    const useBatchedAi =
      mode === 'auto' &&
      denoiseMode === 'ai-denoise' &&
      !staticImageFallback &&
      Boolean(alphaBox) &&
      Boolean(activeFdncnn?.denoiseRoiBatch);

    const videoSink = new VideoSampleSink(videoTrack);
    let processedFrames = 0;
    let prevManualCleaned: Uint8ClampedArray | null = null;

    if (useBatchedAi && alphaBox && activeFdncnn?.denoiseRoiBatch) {
      const gpuBatchSize = computeSafeFdncnnBatchSize(
        activeBox.width,
        activeBox.height,
        width,
        height,
      );

      interface PendingBatchFrame {
        slot: number;
        baseRoi: Uint8ClampedArray;
        timestamp: number;
        duration: number;
      }

      // Double-buffered banks so CPU decode+YCbCr and encode overlap with WebGPU execution
      const banks = [0, 1].map(() => {
        const canvases: Array<OffscreenCanvas | HTMLCanvasElement> = [];
        const ctxs: Array<OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D> = [];
        for (let i = 0; i < gpuBatchSize; i++) {
          const c = makeCanvas(width, height);
          canvases.push(c);
          ctxs.push(get2dContext(c));
        }
        return { canvases, ctxs, frames: [] as PendingBatchFrame[] };
      });

      interface InFlightGpuBatch {
        bankIdx: number;
        promise: Promise<Uint8ClampedArray[] | null>;
      }
      let inFlight: InFlightGpuBatch | null = null;
      let fillBankIdx = 0;

      const launchGpuForBank = (bankIdx: number): InFlightGpuBatch => {
        const rois = banks[bankIdx].frames.map((item) => item.baseRoi);
        const promise = activeFdncnn.denoiseRoiBatch!(
          rois,
          activeBox.width,
          activeBox.height,
          24,
        ).catch(() => null);
        return { bankIdx, promise };
      };

      const finishInFlightAndEncode = async (
        completed: InFlightGpuBatch,
        nextBankToLaunch: number | null,
      ) => {
        const denoisedBatch = await completed.promise;
        // Start next GPU batch immediately before CPU blends/blits/encodes the finished batch
        if (nextBankToLaunch !== null && banks[nextBankToLaunch].frames.length > 0) {
          inFlight = launchGpuForBank(nextBankToLaunch);
        } else {
          inFlight = null;
        }
        checkAbort(signal);

        const bank = banks[completed.bankIdx];
        for (let i = 0; i < bank.frames.length; i++) {
          const item = bank.frames[i];
          const finalRoi = denoisedBatch
            ? blendFdncnnWithAlphaGuard(
                item.baseRoi,
                denoisedBatch[i],
                alphaBox,
                activeBox.width,
                activeBox.height,
                0.85,
                cleanCache?.fdncnnBlendMask,
              )
            : item.baseRoi;
          roiImageData.data.set(finalRoi);
          bank.ctxs[item.slot].putImageData(roiImageData, activeBox.x, activeBox.y);
          frameCtx.drawImage(bank.canvases[item.slot], 0, 0);
          await videoSource.add(item.timestamp, item.duration);
          processedFrames++;
        }
        bank.frames.length = 0;

        const frac = clamp(processedFrames / Math.max(processedFrames, estFrameCount), 0, 0.99);
        report({
          stage: 'processing',
          progress: 0.20 + frac * 0.72,
          frame: processedFrames,
          totalFrames: Math.max(processedFrames, estFrameCount),
          message: `Đang xử lý AI GPU khung hình ${processedFrames}/${Math.max(processedFrames, estFrameCount)}...`,
        });
      };

      try {
        for await (const sample of videoSink.samples()) {
          checkAbort(signal);
          const bank = banks[fillBankIdx];
          const slot = bank.frames.length;
          try {
            sample.draw(bank.ctxs[slot], 0, 0, width, height);
            const roiImg = bank.ctxs[slot].getImageData(
              activeBox.x,
              activeBox.y,
              activeBox.width,
              activeBox.height,
            );
            const baseRoi = cleanVideoWatermarkRoiBase(
              roiImg.data,
              activeBox.width,
              activeBox.height,
              alphaBox,
              true,
              undefined,
              cleanCache,
            );
            bank.frames.push({
              slot,
              baseRoi,
              timestamp: sample.timestamp,
              duration: Math.max(1 / 120, sample.duration || 1 / 24),
            });
          } finally {
            // Release hardware VideoDecoder buffer immediately before queueing GPU batch
            sample.close();
          }

          if (bank.frames.length >= gpuBatchSize) {
            if (!inFlight) {
              inFlight = launchGpuForBank(fillBankIdx);
              fillBankIdx = 1 - fillBankIdx;
            } else {
              const readyBank = fillBankIdx;
              await finishInFlightAndEncode(inFlight, readyBank);
              fillBankIdx = 1 - readyBank;
            }
          }
        }

        // Drain any remaining in-flight GPU batch and partial tail frames in exact frame order
        const tailBank = fillBankIdx;
        const hasTail = banks[tailBank].frames.length > 0;
        if (inFlight) {
          await finishInFlightAndEncode(inFlight, hasTail ? tailBank : null);
        } else if (hasTail) {
          inFlight = launchGpuForBank(tailBank);
        }
        if (inFlight) {
          await finishInFlightAndEncode(inFlight, null);
        }
      } finally {
        if (inFlight) {
          void inFlight.promise.catch(() => null);
        }
      }
    } else {
      for await (const sample of videoSink.samples()) {
        checkAbort(signal);
        try {
          sample.draw(frameCtx, 0, 0, width, height);
          const roiImg = frameCtx.getImageData(
            activeBox.x,
            activeBox.y,
            activeBox.width,
            activeBox.height,
          );
          let cleanedData: Uint8ClampedArray;
          if (mode === 'manual' && manualMask) {
            cleanedData = cleanVideoManualRoi(
              roiImg.data,
              activeBox.width,
              activeBox.height,
              manualMask,
              prevManualCleaned,
            );
            prevManualCleaned = cleanedData;
          } else if (staticImageFallback) {
            const singleRes = await removeGeminiImageWatermark(
              { width: activeBox.width, height: activeBox.height, data: roiImg.data },
              { skipPilioFastPath: true, roiHint: { x: 0, y: 0, width: activeBox.width, height: activeBox.height } },
            );
            cleanedData = singleRes.imageData.data;
          } else if (alphaBox) {
            cleanedData = await cleanVideoWatermarkRoi(
              roiImg.data,
              activeBox.width,
              activeBox.height,
              alphaBox,
              {
                denoiseMode,
                fdncnnSession: activeFdncnn,
                cache: cleanCache,
              },
            );
          } else {
            cleanedData = roiImg.data;
          }
          roiImageData.data.set(cleanedData);
          frameCtx.putImageData(roiImageData, activeBox.x, activeBox.y);
          await videoSource.add(sample.timestamp, Math.max(1 / 120, sample.duration || 1 / 24));
          processedFrames++;
          if (processedFrames === 1 || processedFrames % 6 === 0) {
            const frac = clamp(processedFrames / Math.max(processedFrames, estFrameCount), 0, 0.99);
            report({
              stage: 'processing',
              progress: 0.20 + frac * 0.72,
              frame: processedFrames,
              totalFrames: Math.max(processedFrames, estFrameCount),
              message: `Đang xử lý khung hình ${processedFrames}/${Math.max(processedFrames, estFrameCount)}...`,
            });
          }
        } finally {
          sample.close();
        }
      }
    }

    videoSource.close();
    report({ stage: 'finalizing', progress: 0.95, frame: processedFrames, totalFrames: processedFrames, message: 'Đang đóng gói MP4 hoàn chỉnh...' });
    await output.finalize();

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength < 64) {
      throw new Error('Không thể đóng gói tệp MP4 sau khi xử lý.');
    }
    const cleanBlob = new Blob([buffer], { type: 'video/mp4' });

    return {
      blob: cleanBlob,
      meta: {
        applied: true,
        mode,
        denoiseMode,
        backend: resolvedBackend,
        gpuPrecision: activeFdncnn?.precision,
        watermarkKind,
        width,
        height,
        durationSec,
        frameCount: processedFrames,
        audioPassthrough: audioTrack ? audioPassthrough : true,
        bbox: activeBox,
        maxAlpha,
        cancelRatio,
        achromaticError,
        durationMs: elapsed(),
      },
    };
  } finally {
    ownedFdncnn?.dispose();
    try {
      input.dispose?.();
    } catch {
      // Ignore cleanup errors.
    }
  }
}
