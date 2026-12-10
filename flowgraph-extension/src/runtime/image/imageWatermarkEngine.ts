import {
  createWatermarkEngine,
  removeWatermarkFromImageData,
  type WatermarkEngine,
  type WatermarkMeta,
} from '@pilio/gemini-watermark-remover/image-data';

export interface ImageDataLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface WatermarkRoiRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageWatermarkRemovalOptions {
  /** Skip the @pilio standard fast-path and run PSF subpixel detection directly. */
  skipPilioFastPath?: boolean;
  /** Optional custom search region (defaults to bottom-right corner ROI). */
  roiHint?: WatermarkRoiRect;
  /** Apply 2px harmonic edge-ring cleanup along the star contour to suppress JPEG ringing (default: true). */
  edgePolish?: boolean;
  /** Optional external denoiser hook (e.g. FDnCNN ONNX) blended strictly on the 2px contour ring. */
  edgeRefineHook?: (
    roiRgb: Float32Array,
    width: number,
    height: number,
    edgeMask: Float32Array,
  ) => Promise<Float32Array | null>;
}

export interface SparkleDetectionSummary {
  template: '36-v2' | '96-legacy';
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  marginRight: number;
  marginBottom: number;
  maxAlpha: number;
  psfSigma: number;
  spatialNcc: number;
  gradientNcc: number;
  gradReductionRatio: number;
}

export interface ImageWatermarkRemovalResult {
  imageData: ImageDataLike;
  meta: {
    applied: boolean;
    engine: 'pilio' | 'psf-subpixel-v2' | 'psf-subpixel-legacy' | 'none';
    decisionTier: string;
    skipReason?: string;
    durationMs: number;
    detection?: SparkleDetectionSummary;
    pilioMeta?: WatermarkMeta;
  };
}

interface NormalizedTemplate {
  id: '36-v2' | '96-legacy';
  size: number;
  /** Normalized to [0, 1]. */
  data: Float32Array;
  /** Pre-sampled 12x12 sparse normalized values + Sobel magnitudes for O(1) coarse scoring. */
  coarseAlpha: Float32Array;
  coarseGrad: Float32Array;
}

interface CoarsePeak {
  templateId: '36-v2' | '96-legacy';
  cx: number;
  cy: number;
  size: number;
  score: number;
}

interface RefinedFit {
  template: NormalizedTemplate;
  cx: number;
  cy: number;
  sx: number;
  sy: number;
  gain: number;
  psfSigma: number;
  gradEnergy: number;
  origGradEnergy: number;
  gradReductionRatio: number;
  spatialNcc: number;
  gradientNcc: number;
  achromaticError: number;
}

const COARSE_GRID = 12;
const COARSE_SIZES = [16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 60, 72, 84, 96] as const;
const PSF_SIGMAS = [0, 0.3, 0.5, 0.7] as const;
const EPS = 1e-8;

let cachedEnginePromise: Promise<WatermarkEngine> | null = null;
let cachedTemplatesPromise: Promise<NormalizedTemplate[]> | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function getSharedEngine(): Promise<WatermarkEngine> {
  if (!cachedEnginePromise) {
    cachedEnginePromise = createWatermarkEngine().catch((err) => {
      cachedEnginePromise = null;
      throw err;
    });
  }
  return cachedEnginePromise;
}

function sampleBilinearGrid(
  src: Float32Array,
  srcSize: number,
  dstSize: number,
): Float32Array {
  const out = new Float32Array(dstSize * dstSize);
  const scale = (srcSize - 1) / Math.max(1, dstSize - 1);
  for (let y = 0; y < dstSize; y++) {
    const sy = y * scale;
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcSize - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < dstSize; x++) {
      const sx = x * scale;
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcSize - 1, x0 + 1);
      const fx = sx - x0;
      const p00 = src[y0 * srcSize + x0];
      const p10 = src[y0 * srcSize + x1];
      const p01 = src[y1 * srcSize + x0];
      const p11 = src[y1 * srcSize + x1];
      const top = p00 + (p10 - p00) * fx;
      const bottom = p01 + (p11 - p01) * fx;
      out[y * dstSize + x] = top + (bottom - top) * fy;
    }
  }
  return out;
}

function sobelMagnitude2D(src: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const gx =
        -src[i - width - 1] - 2 * src[i - 1] - src[i + width - 1] +
        src[i - width + 1] + 2 * src[i + 1] + src[i + width + 1];
      const gy =
        -src[i - width - 1] - 2 * src[i - width] - src[i - width + 1] +
        src[i + width - 1] + 2 * src[i + width] + src[i + width + 1];
      out[i] = Math.hypot(gx, gy);
    }
  }
  return out;
}

function buildNormalizedTemplate(
  id: '36-v2' | '96-legacy',
  raw: Float32Array,
): NormalizedTemplate {
  const size = Math.round(Math.sqrt(raw.length));
  let maxVal = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] > maxVal) maxVal = raw[i];
  }
  const invMax = maxVal > EPS ? 1 / maxVal : 1;
  const data = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    data[i] = clamp(raw[i] * invMax, 0, 1);
  }
  const coarseAlpha = sampleBilinearGrid(data, size, COARSE_GRID);
  const coarseGrad = sobelMagnitude2D(coarseAlpha, COARSE_GRID, COARSE_GRID);
  return { id, size, data, coarseAlpha, coarseGrad };
}

async function getSparkleTemplates(): Promise<NormalizedTemplate[]> {
  if (!cachedTemplatesPromise) {
    cachedTemplatesPromise = (async () => {
      const engine = await getSharedEngine();
      // WatermarkEngine.getAlphaMap accepts string keys ('36-v2') at runtime;
      // the published .d.ts only types number.
      const getMap = engine.getAlphaMap.bind(engine) as (key: number | string) => Promise<Float32Array>;
      const [alpha36V2, alpha96] = await Promise.all([
        getMap('36-v2'),
        getMap(96),
      ]);
      return [
        buildNormalizedTemplate('36-v2', alpha36V2),
        buildNormalizedTemplate('96-legacy', alpha96),
      ];
    })().catch((err) => {
      cachedTemplatesPromise = null;
      throw err;
    });
  }
  return cachedTemplatesPromise;
}

function ncc(a: Float32Array, b: Float32Array): number {
  const n = a.length;
  if (n === 0 || n !== b.length) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    varA += da * da;
    varB += db * db;
  }
  const den = Math.sqrt(varA * varB);
  return den > EPS ? num / den : 0;
}

function gaussianBlur2D(
  src: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  if (sigma <= 0.01) return new Float32Array(src);
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernelSize = radius * 2 + 1;
  const kernel = new Float32Array(kernelSize);
  let sum = 0;
  const inv2Sigma2 = 0.5 / (sigma * sigma);
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-i * i * inv2Sigma2);
    kernel[i + radius] = w;
    sum += w;
  }
  for (let i = 0; i < kernelSize; i++) kernel[i] /= sum;

  const temp = new Float32Array(width * height);
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = clamp(x + k, 0, width - 1);
        acc += src[row + xx] * kernel[k + radius];
      }
      temp[row + x] = acc;
    }
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = clamp(y + k, 0, height - 1);
        acc += temp[yy * width + x] * kernel[k + radius];
      }
      out[row + x] = acc;
    }
  }
  return out;
}

function sampleTemplateIntoBox(
  tmpl: NormalizedTemplate,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  bx0: number,
  by0: number,
  bw: number,
  bh: number,
  out: Float32Array,
): void {
  const T = tmpl.size;
  const halfT = (T - 1) * 0.5;
  const scaleX = (T - 1) / Math.max(1, sx);
  const scaleY = (T - 1) / Math.max(1, sy);
  const maxCoord = T - 1.0001;

  for (let row = 0; row < bh; row++) {
    const py = by0 + row;
    const v = (py - cy) * scaleY + halfT;
    const rowOffset = row * bw;
    if (v < 0 || v > maxCoord) {
      out.fill(0, rowOffset, rowOffset + bw);
      continue;
    }
    const v0 = Math.floor(v);
    const dv = v - v0;
    const v0Row = v0 * T;
    const v1Row = (v0 + 1) * T;
    for (let col = 0; col < bw; col++) {
      const px = bx0 + col;
      const u = (px - cx) * scaleX + halfT;
      if (u < 0 || u > maxCoord) {
        out[rowOffset + col] = 0;
        continue;
      }
      const u0 = Math.floor(u);
      const du = u - u0;
      const p00 = tmpl.data[v0Row + u0];
      const p10 = tmpl.data[v0Row + u0 + 1];
      const p01 = tmpl.data[v1Row + u0];
      const p11 = tmpl.data[v1Row + u0 + 1];
      const top = p00 + (p10 - p00) * du;
      const bottom = p01 + (p11 - p01) * du;
      out[rowOffset + col] = top + (bottom - top) * dv;
    }
  }
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 === 1 ? values[mid] : 0.5 * (values[mid - 1] + values[mid]);
}

function evaluateCandidateBox(
  roiRgb: Float32Array,
  roiW: number,
  roiH: number,
  tmpl: NormalizedTemplate,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  psfSigma: number,
  computeFullMetrics: boolean,
): RefinedFit | null {
  const halfW = Math.ceil(Math.max(sx, sy) * 0.78) + 2;
  const bx0 = Math.max(0, Math.floor(cx) - halfW);
  const by0 = Math.max(0, Math.floor(cy) - halfW);
  const bx1 = Math.min(roiW, Math.ceil(cx) + halfW + 1);
  const by1 = Math.min(roiH, Math.ceil(cy) + halfW + 1);
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  if (bw < 10 || bh < 10) return null;

  const rawMask = new Float32Array(bw * bh);
  sampleTemplateIntoBox(tmpl, cx, cy, sx, sy, bx0, by0, bw, bh, rawMask);
  const mask = psfSigma > 0.01 ? gaussianBlur2D(rawMask, bw, bh, psfSigma) : rawMask;

  // Estimate local background from border pixels where mask < 0.02.
  // Use zero-allocation mean during fast coordinate descent; exact median on final verification.
  let bg0 = 0;
  let bg1 = 0;
  let bg2 = 0;
  if (computeFullMetrics) {
    const bgR: number[] = [];
    const bgG: number[] = [];
    const bgB: number[] = [];
    for (let row = 0; row < bh; row++) {
      const ry = by0 + row;
      for (let col = 0; col < bw; col++) {
        if (mask[row * bw + col] >= 0.02) continue;
        const idx = (ry * roiW + (bx0 + col)) * 3;
        bgR.push(roiRgb[idx]);
        bgG.push(roiRgb[idx + 1]);
        bgB.push(roiRgb[idx + 2]);
      }
    }
    if (bgR.length < 16) return null;
    bg0 = computeMedian(bgR);
    bg1 = computeMedian(bgG);
    bg2 = computeMedian(bgB);
  } else {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    for (let row = 0; row < bh; row++) {
      const ry = by0 + row;
      for (let col = 0; col < bw; col++) {
        if (mask[row * bw + col] >= 0.02) continue;
        const idx = (ry * roiW + (bx0 + col)) * 3;
        sumR += roiRgb[idx];
        sumG += roiRgb[idx + 1];
        sumB += roiRgb[idx + 2];
        count++;
      }
    }
    if (count < 16) return null;
    bg0 = sumR / count;
    bg1 = sumG / count;
    bg2 = sumB / count;
  }
  const w0 = Math.max(1, 255 - bg0);
  const w1 = Math.max(1, 255 - bg1);
  const w2 = Math.max(1, 255 - bg2);

  // Closed-form least squares alpha gain across RGB (and per-channel for achromaticity check)
  let numAll = 0;
  let denAll = 0;
  let numR = 0;
  let denR = 0;
  let numG = 0;
  let denG = 0;
  let numB = 0;
  let denB = 0;
  for (let row = 0; row < bh; row++) {
    const ry = by0 + row;
    const mRow = row * bw;
    for (let col = 0; col < bw; col++) {
      const m = mask[mRow + col];
      if (m <= 0.005) continue;
      const idx = (ry * roiW + (bx0 + col)) * 3;
      const b0 = m * w0;
      const b1 = m * w1;
      const b2 = m * w2;
      const d0 = roiRgb[idx] - bg0;
      const d1 = roiRgb[idx + 1] - bg1;
      const d2 = roiRgb[idx + 2] - bg2;
      numR += d0 * b0;
      denR += b0 * b0;
      numG += d1 * b1;
      denG += b1 * b1;
      numB += d2 * b2;
      denB += b2 * b2;
      numAll += d0 * b0 + d1 * b1 + d2 * b2;
      denAll += b0 * b0 + b1 * b1 + b2 * b2;
    }
  }
  if (denAll < EPS) return null;
  const gain = numAll / denAll;
  if (gain < 0.13 || gain > 0.78) return null;

  // White sparkle must lift R, G, B uniformly where background isn't already near-white.
  const channelGains: number[] = [];
  if (w0 > 28 && denR > EPS) channelGains.push(numR / denR);
  if (w1 > 28 && denG > EPS) channelGains.push(numG / denG);
  if (w2 > 28 && denB > EPS) channelGains.push(numB / denB);
  let achromaticError = 0;
  if (channelGains.length >= 2) {
    const minG = Math.min(...channelGains);
    const maxG = Math.max(...channelGains);
    achromaticError = (maxG - minG) / Math.max(0.15, gain);
    if (achromaticError > 0.42) return null;
  }

  // Apply reverse alpha inside box and measure restored gradient energy
  const rest = new Float32Array(bw * bh * 3);
  for (let row = 0; row < bh; row++) {
    const ry = by0 + row;
    const mRow = row * bw;
    for (let col = 0; col < bw; col++) {
      const m = mask[mRow + col];
      const a = clamp(gain * m, 0, 0.90);
      const inv = 1 / (1 - a);
      const srcIdx = (ry * roiW + (bx0 + col)) * 3;
      const dstIdx = (mRow + col) * 3;
      rest[dstIdx] = clamp((roiRgb[srcIdx] - a * 255) * inv, 0, 255);
      rest[dstIdx + 1] = clamp((roiRgb[srcIdx + 1] - a * 255) * inv, 0, 255);
      rest[dstIdx + 2] = clamp((roiRgb[srcIdx + 2] - a * 255) * inv, 0, 255);
    }
  }

  let gradRestSum = 0;
  let gradOrigSum = 0;
  let gradCount = 0;
  for (let row = 0; row < bh - 1; row++) {
    const ry = by0 + row;
    for (let col = 0; col < bw - 1; col++) {
      const i0 = (row * bw + col) * 3;
      const ix = i0 + 3;
      const iy = i0 + bw * 3;
      for (let c = 0; c < 3; c++) {
        const dxR = rest[ix + c] - rest[i0 + c];
        const dyR = rest[iy + c] - rest[i0 + c];
        gradRestSum += dxR * dxR + dyR * dyR;
      }
      if (computeFullMetrics) {
        const s0 = (ry * roiW + (bx0 + col)) * 3;
        const sxIdx = s0 + 3;
        const syIdx = s0 + roiW * 3;
        for (let c = 0; c < 3; c++) {
          const dxO = roiRgb[sxIdx + c] - roiRgb[s0 + c];
          const dyO = roiRgb[syIdx + c] - roiRgb[s0 + c];
          gradOrigSum += dxO * dxO + dyO * dyO;
        }
      }
      gradCount += 3;
    }
  }
  const gradEnergy = gradRestSum / Math.max(1, gradCount);
  const origGradEnergy = computeFullMetrics ? gradOrigSum / Math.max(1, gradCount) : gradEnergy;
  const gradReductionRatio =
    computeFullMetrics && origGradEnergy > EPS
      ? 1 - gradEnergy / origGradEnergy
      : 0;

  let spatialNcc = 0;
  let gradientNcc = 0;
  if (computeFullMetrics) {
    const patchDelta = new Float32Array(bw * bh);
    for (let row = 0; row < bh; row++) {
      const ry = by0 + row;
      for (let col = 0; col < bw; col++) {
        const idx = (ry * roiW + (bx0 + col)) * 3;
        const n0 = (roiRgb[idx] - bg0) / w0;
        const n1 = (roiRgb[idx + 1] - bg1) / w1;
        const n2 = (roiRgb[idx + 2] - bg2) / w2;
        patchDelta[row * bw + col] = (n0 + n1 + n2) / 3;
      }
    }
    spatialNcc = ncc(patchDelta, mask);
    const patchSobel = sobelMagnitude2D(patchDelta, bw, bh);
    const maskSobel = sobelMagnitude2D(mask, bw, bh);
    gradientNcc = ncc(patchSobel, maskSobel);
  }

  return {
    template: tmpl,
    cx,
    cy,
    sx,
    sy,
    gain,
    psfSigma,
    gradEnergy,
    origGradEnergy,
    gradReductionRatio,
    spatialNcc,
    gradientNcc,
    achromaticError,
  };
}

function findCoarseSparklePeaks(
  roiGray: Float32Array,
  roiGrad: Float32Array,
  roiW: number,
  roiH: number,
  templates: NormalizedTemplate[],
): CoarsePeak[] {
  const samplePatch = new Float32Array(COARSE_GRID * COARSE_GRID);
  const sampleGrad = new Float32Array(COARSE_GRID * COARSE_GRID);
  const candidates: CoarsePeak[] = [];

  for (const size of COARSE_SIZES) {
    if (size > Math.min(roiW, roiH) - 12) continue;
    const half = size * 0.5;
    const step = Math.max(2, Math.round(size * 0.14));
    const maxMarginX = Math.min(roiW - size - 4, Math.max(140, Math.round(size * 4.5)));
    const maxMarginY = Math.min(roiH - size - 4, Math.max(140, Math.round(size * 4.5)));
    const xStart = Math.max(4, roiW - size - maxMarginX);
    const yStart = Math.max(4, roiH - size - maxMarginY);
    const xEnd = roiW - size - 4;
    const yEnd = roiH - size - 4;

    const invGrid = (size - 1) / (COARSE_GRID - 1);

    for (let y = yStart; y <= yEnd; y += step) {
      for (let x = xStart; x <= xEnd; x += step) {
        // Quick center-vs-corner luminance prefilter: sparkle center must be brighter than its 4 corners.
        const cxI = Math.round(x + half);
        const cyI = Math.round(y + half);
        const centerLum = roiGray[cyI * roiW + cxI];
        const cornerLum =
          0.25 * (
            roiGray[y * roiW + x] +
            roiGray[y * roiW + (x + size - 1)] +
            roiGray[(y + size - 1) * roiW + x] +
            roiGray[(y + size - 1) * roiW + (x + size - 1)]
          );
        if (centerLum - cornerLum < 0.04) continue;

        for (let gy = 0; gy < COARSE_GRID; gy++) {
          const sy = Math.round(y + gy * invGrid);
          const rowOff = sy * roiW;
          const outOff = gy * COARSE_GRID;
          for (let gx = 0; gx < COARSE_GRID; gx++) {
            const sx = Math.round(x + gx * invGrid);
            samplePatch[outOff + gx] = roiGray[rowOff + sx];
            sampleGrad[outOff + gx] = roiGrad[rowOff + sx];
          }
        }

        for (const tmpl of templates) {
          const sNcc = ncc(samplePatch, tmpl.coarseAlpha);
          if (sNcc < 0.34) continue;
          const gNcc = ncc(sampleGrad, tmpl.coarseGrad);
          const combined = sNcc * 0.62 + Math.max(0, gNcc) * 0.38;
          if (combined < 0.38) continue;
          candidates.push({
            templateId: tmpl.id,
            cx: x + half,
            cy: y + half,
            size,
            score: combined,
          });
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const peaks: CoarsePeak[] = [];
  for (const cand of candidates) {
    const duplicate = peaks.some(
      (p) =>
        p.templateId === cand.templateId &&
        Math.hypot(p.cx - cand.cx, p.cy - cand.cy) < Math.max(6, cand.size * 0.35) &&
        Math.abs(p.size - cand.size) <= Math.max(4, cand.size * 0.25),
    );
    if (!duplicate) {
      peaks.push(cand);
      if (peaks.length >= 3) break;
    }
  }
  return peaks;
}

function refinePeak(
  roiRgb: Float32Array,
  roiW: number,
  roiH: number,
  tmpl: NormalizedTemplate,
  peak: CoarsePeak,
): RefinedFit | null {
  let curCx = peak.cx;
  let curCy = peak.cy;
  let curSx = peak.size;
  let curSy = peak.size;
  let best: RefinedFit | null = null;
  const maxSz = Math.min(roiW, roiH) - 12;

  const tryFit = (cx: number, cy: number, sx: number, sy: number) => {
    if (sx < 13 || sy < 13 || sx > maxSz || sy > maxSz) return;
    const fit = evaluateCandidateBox(roiRgb, roiW, roiH, tmpl, cx, cy, sx, sy, 0, false);
    if (fit && (!best || fit.gradEnergy < best.gradEnergy)) {
      best = fit;
      curCx = fit.cx;
      curCy = fit.cy;
      curSx = fit.sx;
      curSy = fit.sy;
    }
  };

  // Decoupled coordinate descent: ~140 fast zero-blur evaluations (vs ~900 full-grid)
  // Pass 1: coarse center (step 1.0), then isotropic size (step 1.0)
  const c1x = curCx;
  const c1y = curCy;
  for (let dcy = -3; dcy <= 3; dcy += 1) {
    for (let dcx = -3; dcx <= 3; dcx += 1) {
      tryFit(c1x + dcx, c1y + dcy, curSx, curSy);
    }
  }
  const s1 = curSx;
  for (let dsz = -4; dsz <= 4; dsz += 1) {
    tryFit(curCx, curCy, s1 + dsz, s1 + dsz);
  }

  // Pass 2: half-pixel center (step 0.5), then half-pixel isotropic size
  const c2x = curCx;
  const c2y = curCy;
  for (let dcy = -1; dcy <= 1.001; dcy += 0.5) {
    for (let dcx = -1; dcx <= 1.001; dcx += 0.5) {
      tryFit(c2x + dcx, c2y + dcy, curSx, curSy);
    }
  }
  const s2 = curSx;
  for (let dsz = -1.5; dsz <= 1.501; dsz += 0.5) {
    tryFit(curCx, curCy, s2 + dsz, s2 + dsz);
  }

  // Pass 3: subpixel center (step 0.2), then anisotropic (sx, sy) polish (step 0.3)
  const c3x = curCx;
  const c3y = curCy;
  for (let dcy = -0.4; dcy <= 0.401; dcy += 0.2) {
    for (let dcx = -0.4; dcx <= 0.401; dcx += 0.2) {
      tryFit(c3x + dcx, c3y + dcy, curSx, curSy);
    }
  }
  const sx3 = curSx;
  const sy3 = curSy;
  for (let dsy = -0.6; dsy <= 0.601; dsy += 0.3) {
    for (let dsx = -0.6; dsx <= 0.601; dsx += 0.3) {
      tryFit(curCx, curCy, sx3 + dsx, sy3 + dsy);
    }
  }

  if (!best) return null;

  // Stage 4: JPEG PSF sigma sweep + full fail-closed verification metrics
  let bestFinal: RefinedFit | null = null;
  for (const sigma of PSF_SIGMAS) {
    const fit = evaluateCandidateBox(
      roiRgb,
      roiW,
      roiH,
      tmpl,
      curCx,
      curCy,
      curSx,
      curSy,
      sigma,
      true,
    );
    if (fit && (!bestFinal || fit.gradEnergy < bestFinal.gradEnergy)) {
      bestFinal = fit;
    }
  }
  return bestFinal;
}

function isHighConfidenceSparkleFit(fit: RefinedFit | null): fit is RefinedFit {
  if (!isVerifiedSparkleFit(fit)) return false;
  return (
    fit.spatialNcc >= 0.74 &&
    fit.gradientNcc >= 0.58 &&
    fit.gradReductionRatio >= 0.42
  );
}

function isVerifiedSparkleFit(fit: RefinedFit | null): fit is RefinedFit {
  if (!fit) return false;
  const combinedNcc = fit.spatialNcc * 0.58 + Math.max(0, fit.gradientNcc) * 0.42;
  return (
    fit.spatialNcc >= 0.56 &&
    fit.gradientNcc >= 0.36 &&
    combinedNcc >= 0.54 &&
    fit.gradReductionRatio >= 0.28 &&
    fit.achromaticError <= 0.36
  );
}

function applyEdgeHarmonicClean(
  rgb: Float32Array,
  width: number,
  height: number,
  edgeMask: Float32Array,
  iterations = 14,
): void {
  const next = new Float32Array(rgb);
  for (let iter = 0; iter < iterations; iter++) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const w = edgeMask[row + x] * 0.65;
        if (w <= 0.01) continue;
        const invW = 1 - w;
        const i = (row + x) * 3;
        const iL = i - 3;
        const iR = i + 3;
        const iU = i - width * 3;
        const iD = i + width * 3;
        next[i] = rgb[i] * invW + 0.25 * (rgb[iL] + rgb[iR] + rgb[iU] + rgb[iD]) * w;
        next[i + 1] = rgb[i + 1] * invW + 0.25 * (rgb[iL + 1] + rgb[iR + 1] + rgb[iU + 1] + rgb[iD + 1]) * w;
        next[i + 2] = rgb[i + 2] * invW + 0.25 * (rgb[iL + 2] + rgb[iR + 2] + rgb[iU + 2] + rgb[iD + 2]) * w;
      }
    }
    rgb.set(next);
  }
}

function buildContourEdgeMask(
  rawTemplate: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const grad = sobelMagnitude2D(rawTemplate, width, height);
  let maxGrad = 0;
  for (let i = 0; i < grad.length; i++) {
    if (grad[i] > maxGrad) maxGrad = grad[i];
  }
  const scaled = new Float32Array(grad.length);
  const invMax = maxGrad > EPS ? 1 / maxGrad : 0;
  for (let i = 0; i < grad.length; i++) {
    scaled[i] = clamp(grad[i] * invMax * 2.2, 0, 1);
  }
  const blurred = gaussianBlur2D(scaled, width, height, 0.7);
  for (let i = 0; i < blurred.length; i++) {
    blurred[i] = clamp(blurred[i] * 1.35, 0, 1);
  }
  return blurred;
}

function isPilioResultClean(meta: WatermarkMeta): boolean {
  if (!meta.applied) return false;
  if (meta.detection?.residualVisibility?.visible) return false;
  if (meta.selectionDebug?.tooDark) return false;
  if (meta.selectionDebug?.hardReject) return false;
  if (meta.bestEffort) return false;
  if (meta.retryRecommended) return false;
  return true;
}

function computeDefaultCornerRoi(width: number, height: number): WatermarkRoiRect {
  const minDim = Math.min(width, height);
  const roiW = Math.min(width, Math.max(160, Math.min(340, Math.round(minDim * 0.30))));
  const roiH = Math.min(height, Math.max(160, Math.min(340, Math.round(minDim * 0.30))));
  return {
    x: Math.max(0, width - roiW),
    y: Math.max(0, height - roiH),
    width: roiW,
    height: roiH,
  };
}

/**
 * Smart 100% client-side Chrome MV3 Gemini / Google Flow image watermark removal:
 * 1) Runs fast Corner-ROI Multi-Scale PSF Subpixel Reverse-Alpha (14px..96px+, both
 *    36-v2 & 96-legacy shapes) + 2px contour edge-ring cleanup (~150-200ms).
 *    Returns immediately on high-confidence verified sparkles.
 * 2) Falls back to @pilio catalog/multi-pass detector for rare outline/catalog variants.
 * 3) Fails closed when no verified sparkle is present so clean images remain untouched.
 */
export async function removeGeminiImageWatermark(
  original: ImageDataLike,
  options: ImageWatermarkRemovalOptions = {},
): Promise<ImageWatermarkRemovalResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () => Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt));

  const { width, height } = original;
  if (width < 48 || height < 48 || original.data.length < width * height * 4) {
    return {
      imageData: { width, height, data: new Uint8ClampedArray(original.data) },
      meta: {
        applied: false,
        engine: 'none',
        decisionTier: 'skipped',
        skipReason: 'Ảnh quá nhỏ để chứa watermark hợp lệ.',
        durationMs: elapsed(),
      },
    };
  }

  // Extract corner ROI (or user-hinted ROI) from the UNTOUCHED original image.
  const rawRoi = options.roiHint ?? computeDefaultCornerRoi(width, height);
  const rx = clamp(Math.floor(rawRoi.x), 0, Math.max(0, width - 32));
  const ry = clamp(Math.floor(rawRoi.y), 0, Math.max(0, height - 32));
  const rw = clamp(Math.floor(rawRoi.width), 32, width - rx);
  const rh = clamp(Math.floor(rawRoi.height), 32, height - ry);

  const roiRgb = new Float32Array(rw * rh * 3);
  const roiGray = new Float32Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    const srcRow = (ry + y) * width;
    const dstRow = y * rw;
    for (let x = 0; x < rw; x++) {
      const s = (srcRow + (rx + x)) * 4;
      const r = original.data[s];
      const g = original.data[s + 1];
      const b = original.data[s + 2];
      const d = (dstRow + x) * 3;
      roiRgb[d] = r;
      roiRgb[d + 1] = g;
      roiRgb[d + 2] = b;
      roiGray[dstRow + x] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    }
  }
  const roiGrad = sobelMagnitude2D(roiGray, rw, rh);

  const templates = await getSparkleTemplates();
  const peaks = findCoarseSparklePeaks(roiGray, roiGrad, rw, rh, templates);

  let bestFit: RefinedFit | null = null;
  for (const peak of peaks) {
    const tmpl = templates.find((t) => t.id === peak.templateId);
    if (!tmpl) continue;
    const refined = refinePeak(roiRgb, rw, rh, tmpl, peak);
    if (!isVerifiedSparkleFit(refined)) continue;
    if (!bestFit || refined.gradEnergy < bestFit.gradEnergy) {
      bestFit = refined;
    }
  }

  let pilioMeta: WatermarkMeta | undefined;
  let pilioImageData: ImageDataLike | undefined;

  if (!isHighConfidenceSparkleFit(bestFit) && !options.skipPilioFastPath && !options.roiHint) {
    try {
      const pilioInput: ImageDataLike = {
        width,
        height,
        data: new Uint8ClampedArray(original.data),
      };
      const pilioRes = await removeWatermarkFromImageData(pilioInput, { adaptiveMode: 'auto' });
      pilioMeta = pilioRes.meta;
      pilioImageData = pilioRes.imageData;
      if (isPilioResultClean(pilioRes.meta)) {
        return {
          imageData: pilioRes.imageData,
          meta: {
            applied: true,
            engine: 'pilio',
            decisionTier: String(pilioRes.meta.decisionTier || 'pilio-validated'),
            durationMs: elapsed(),
            pilioMeta,
          },
        };
      }
    } catch {
      // Continue to verified PSF candidate or fail closed below.
    }
  }

  if (bestFit) {
    const rawMask = new Float32Array(rw * rh);
    sampleTemplateIntoBox(bestFit.template, bestFit.cx, bestFit.cy, bestFit.sx, bestFit.sy, 0, 0, rw, rh, rawMask);
    const psfMask =
      bestFit.psfSigma > 0.01 ? gaussianBlur2D(rawMask, rw, rh, bestFit.psfSigma) : rawMask;

    // Reverse alpha across the full ROI (zero-change outside template support)
    const restoredRgb = new Float32Array(roiRgb);
    for (let i = 0; i < rw * rh; i++) {
      const m = psfMask[i];
      if (m <= 0.002) continue;
      const a = clamp(bestFit.gain * m, 0, 0.90);
      const inv = 1 / (1 - a);
      const p = i * 3;
      restoredRgb[p] = clamp((roiRgb[p] - a * 255) * inv, 0, 255);
      restoredRgb[p + 1] = clamp((roiRgb[p + 1] - a * 255) * inv, 0, 255);
      restoredRgb[p + 2] = clamp((roiRgb[p + 2] - a * 255) * inv, 0, 255);
    }

    const edgeMask = buildContourEdgeMask(rawMask, rw, rh);
    let usedExternalRefine = false;
    if (options.edgeRefineHook) {
      try {
        const refined = await options.edgeRefineHook(restoredRgb, rw, rh, edgeMask);
        if (refined && refined.length === restoredRgb.length) {
          for (let i = 0; i < rw * rh; i++) {
            const w = clamp(edgeMask[i] * 0.92, 0, 0.92);
            if (w <= 0.01) continue;
            const p = i * 3;
            restoredRgb[p] = restoredRgb[p] * (1 - w) + refined[p] * w;
            restoredRgb[p + 1] = restoredRgb[p + 1] * (1 - w) + refined[p + 1] * w;
            restoredRgb[p + 2] = restoredRgb[p + 2] * (1 - w) + refined[p + 2] * w;
          }
          usedExternalRefine = true;
        }
      } catch {
        // Fallback to pure JS harmonic edge cleanup below.
      }
    }

    if (!usedExternalRefine && options.edgePolish !== false) {
      applyEdgeHarmonicClean(restoredRgb, rw, rh, edgeMask, 14);
    }

    // Write only the cleaned ROI pixels back into a fresh copy of the full image.
    const outData = new Uint8ClampedArray(original.data);
    for (let y = 0; y < rh; y++) {
      const dstRow = (ry + y) * width;
      const srcRow = y * rw;
      for (let x = 0; x < rw; x++) {
        const d = (dstRow + (rx + x)) * 4;
        const s = (srcRow + x) * 3;
        outData[d] = Math.round(clamp(restoredRgb[s], 0, 255));
        outData[d + 1] = Math.round(clamp(restoredRgb[s + 1], 0, 255));
        outData[d + 2] = Math.round(clamp(restoredRgb[s + 2], 0, 255));
      }
    }

    const fullCenterX = rx + bestFit.cx;
    const fullCenterY = ry + bestFit.cy;
    const marginRight = Math.max(0, Math.round(width - (fullCenterX + bestFit.sx * 0.5)));
    const marginBottom = Math.max(0, Math.round(height - (fullCenterY + bestFit.sy * 0.5)));

    return {
      imageData: { width, height, data: outData },
      meta: {
        applied: true,
        engine: bestFit.template.id === '36-v2' ? 'psf-subpixel-v2' : 'psf-subpixel-legacy',
        decisionTier: usedExternalRefine ? 'psf-subpixel-onnx-edge' : 'psf-subpixel-harmonic',
        durationMs: elapsed(),
        detection: {
          template: bestFit.template.id,
          centerX: Number(fullCenterX.toFixed(2)),
          centerY: Number(fullCenterY.toFixed(2)),
          width: Number(bestFit.sx.toFixed(2)),
          height: Number(bestFit.sy.toFixed(2)),
          marginRight,
          marginBottom,
          maxAlpha: Number(bestFit.gain.toFixed(4)),
          psfSigma: bestFit.psfSigma,
          spatialNcc: Number(bestFit.spatialNcc.toFixed(4)),
          gradientNcc: Number(bestFit.gradientNcc.toFixed(4)),
          gradReductionRatio: Number(bestFit.gradReductionRatio.toFixed(4)),
        },
        pilioMeta,
      },
    };
  }

  // Fail-closed: if @pilio applied without severe dark/hard-reject artifacts, accept it;
  // otherwise keep original untouched rather than introducing visible damage.
  if (
    pilioImageData &&
    pilioMeta?.applied &&
    !pilioMeta.selectionDebug?.tooDark &&
    !pilioMeta.selectionDebug?.hardReject
  ) {
    return {
      imageData: pilioImageData,
      meta: {
        applied: true,
        engine: 'pilio',
        decisionTier: String(pilioMeta.decisionTier || 'pilio-fallback'),
        durationMs: elapsed(),
        pilioMeta,
      },
    };
  }

  return {
    imageData: { width, height, data: new Uint8ClampedArray(original.data) },
    meta: {
      applied: false,
      engine: 'none',
      decisionTier: 'unchanged',
      skipReason: pilioMeta?.skipReason || 'Không phát hiện watermark Gemini/Flow tương thích.',
      durationMs: elapsed(),
      pilioMeta,
    },
  };
}
