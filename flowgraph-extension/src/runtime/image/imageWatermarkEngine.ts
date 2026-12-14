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
  /** Skip the @pilio secondary fallback and run PSF subpixel detection directly. */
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

export type SparkleTemplateId = '36-v2' | '96-20260520' | '96-legacy';

export interface SparkleDetectionSummary {
  template: SparkleTemplateId;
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
  id: SparkleTemplateId;
  size: number;
  /** Normalized to [0, 1]. */
  data: Float32Array;
  /** Pre-sampled 12x12 sparse normalized values + signed Sobel (Gx, Gy) for fast coarse scoring. */
  coarseAlpha: Float32Array;
  coarseGx: Float32Array;
  coarseGy: Float32Array;
  coarseGradNorm: number;
  coarseGradNormX: number;
  coarseGradNormY: number;
}

interface CoarsePeak {
  templateId: SparkleTemplateId;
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
  /** Star-contour weighted residual gradient energy (objective minimized during fit). */
  contourEnergy: number;
  /** Directional gradient cancellation ratio: 1 - |proj_rest| / |proj_orig|. */
  dirCancelRatio: number;
  /** Plane-detrended spatial NCC inside tight star box. */
  spatialNcc: number;
  /** Signed vector gradient NCC between image gradient and template gradient. */
  vecGradNcc: number;
  /** Separate horizontal/vertical axis signed gradient correlations (resilient to strong directional stripes). */
  xVecNcc: number;
  yVecNcc: number;
  /** Cross-channel gain dispersion (small for white/achromatic sparkles). */
  achromaticError: number;
}

const COARSE_GRID = 12;
const COARSE_SIZES = [14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 56, 64, 72, 84, 96, 112, 128, 144, 160, 184] as const;
const PSF_SIGMAS = [0, 0.3, 0.5, 0.7, 1.0] as const;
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

function buildIntegralImage(src: Float32Array, width: number, height: number): Float64Array {
  const stride = width + 1;
  const sat = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const srcRow = y * width;
    const dstRow = (y + 1) * stride;
    const prevRow = y * stride;
    for (let x = 0; x < width; x++) {
      rowSum += src[srcRow + x];
      sat[dstRow + x + 1] = sat[prevRow + x + 1] + rowSum;
    }
  }
  return sat;
}

function boxMeanFromIntegral(
  sat: Float64Array,
  stride: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const sum =
    sat[y1 * stride + x1] -
    sat[y0 * stride + x1] -
    sat[y1 * stride + x0] +
    sat[y0 * stride + x0];
  return sum / (w * h);
}

function computeCentralGradients(
  src: Float32Array,
  width: number,
  height: number,
  step = 1,
): { gx: Float32Array; gy: Float32Array } {
  const gx = new Float32Array(width * height);
  const gy = new Float32Array(width * height);
  const s = Math.max(1, step);
  const inv2s = 0.5 / s;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const yPrev = Math.max(0, y - s) * width;
    const yNext = Math.min(height - 1, y + s) * width;
    for (let x = 0; x < width; x++) {
      const xPrev = Math.max(0, x - s);
      const xNext = Math.min(width - 1, x + s);
      gx[row + x] = (src[row + xNext] - src[row + xPrev]) * inv2s;
      gy[row + x] = (src[yNext + x] - src[yPrev + x]) * inv2s;
    }
  }
  return { gx, gy };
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
  id: SparkleTemplateId,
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
  const { gx: coarseGx, gy: coarseGy } = computeCentralGradients(coarseAlpha, COARSE_GRID, COARSE_GRID);
  let sumSq = 0;
  let sumSqX = 0;
  let sumSqY = 0;
  for (let i = 0; i < coarseGx.length; i++) {
    sumSqX += coarseGx[i] * coarseGx[i];
    sumSqY += coarseGy[i] * coarseGy[i];
    sumSq += coarseGx[i] * coarseGx[i] + coarseGy[i] * coarseGy[i];
  }
  return {
    id,
    size,
    data,
    coarseAlpha,
    coarseGx,
    coarseGy,
    coarseGradNorm: Math.sqrt(sumSq),
    coarseGradNormX: Math.sqrt(sumSqX),
    coarseGradNormY: Math.sqrt(sumSqY),
  };
}

async function getSparkleTemplates(): Promise<NormalizedTemplate[]> {
  if (!cachedTemplatesPromise) {
    cachedTemplatesPromise = (async () => {
      const engine = await getSharedEngine();
      // WatermarkEngine.getAlphaMap accepts string keys ('36-v2', '96-20260520') at runtime.
      const getMap = engine.getAlphaMap.bind(engine) as (key: number | string) => Promise<Float32Array>;
      const [alpha36V2, alpha2026, alpha96] = await Promise.all([
        getMap('36-v2'),
        getMap('96-20260520'),
        getMap(96),
      ]);
      return [
        buildNormalizedTemplate('36-v2', alpha36V2),
        buildNormalizedTemplate('96-20260520', alpha2026),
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

/** Solve 3x3 symmetric normal equations for linear illumination plane a*x + b*y + c on border pixels. */
function fitBackgroundPlane(
  roiRgb: Float32Array,
  roiW: number,
  bx0: number,
  by0: number,
  bw: number,
  bh: number,
  mask: Float32Array,
): Float32Array | null {
  let sXX = 0;
  let sXY = 0;
  let sX = 0;
  let sYY = 0;
  let sY = 0;
  let n = 0;
  const rX = [0, 0, 0];
  const rY = [0, 0, 0];
  const r1 = [0, 0, 0];

  for (let row = 0; row < bh; row++) {
    const ry = by0 + row;
    const mRow = row * bw;
    for (let col = 0; col < bw; col++) {
      if (mask[mRow + col] >= 0.02) continue;
      sXX += col * col;
      sXY += col * row;
      sX += col;
      sYY += row * row;
      sY += row;
      n++;
      const idx = (ry * roiW + (bx0 + col)) * 3;
      const c0 = roiRgb[idx];
      const c1 = roiRgb[idx + 1];
      const c2 = roiRgb[idx + 2];
      rX[0] += col * c0;
      rY[0] += row * c0;
      r1[0] += c0;
      rX[1] += col * c1;
      rY[1] += row * c1;
      r1[1] += c1;
      rX[2] += col * c2;
      rY[2] += row * c2;
      r1[2] += c2;
    }
  }
  if (n < 12) return null;

  // Invert 3x3 matrix M = [[sXX, sXY, sX], [sXY, sYY, sY], [sX, sY, n]]
  const m00 = sXX;
  const m01 = sXY;
  const m02 = sX;
  const m11 = sYY;
  const m12 = sY;
  const m22 = n;
  const c00 = m11 * m22 - m12 * m12;
  const c01 = m02 * m12 - m01 * m22;
  const c02 = m01 * m12 - m02 * m11;
  const c11 = m00 * m22 - m02 * m02;
  const c12 = m02 * m01 - m00 * m12;
  const c22 = m00 * m11 - m01 * m01;
  const det = m00 * c00 + m01 * c01 + m02 * c02;

  const out = new Float32Array(bw * bh * 3);
  if (Math.abs(det) < 1e-5) {
    const avg0 = r1[0] / n;
    const avg1 = r1[1] / n;
    const avg2 = r1[2] / n;
    for (let i = 0; i < bw * bh; i++) {
      out[i * 3] = avg0;
      out[i * 3 + 1] = avg1;
      out[i * 3 + 2] = avg2;
    }
    return out;
  }

  const invDet = 1 / det;
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const k = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    a[c] = (c00 * rX[c] + c01 * rY[c] + c02 * r1[c]) * invDet;
    b[c] = (c01 * rX[c] + c11 * rY[c] + c12 * r1[c]) * invDet;
    k[c] = (c02 * rX[c] + c12 * rY[c] + c22 * r1[c]) * invDet;
  }

  for (let row = 0; row < bh; row++) {
    const rOff = row * bw;
    for (let col = 0; col < bw; col++) {
      const p = (rOff + col) * 3;
      out[p] = clamp(a[0] * col + b[0] * row + k[0], 0, 248);
      out[p + 1] = clamp(a[1] * col + b[1] * row + k[1], 0, 248);
      out[p + 2] = clamp(a[2] * col + b[2] * row + k[2], 0, 248);
    }
  }
  return out;
}

interface FixedEvalBox {
  bx0: number;
  by0: number;
  bx1: number;
  by1: number;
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
  fixedBox?: FixedEvalBox,
): RefinedFit | null {
  // Use caller's fixed box during refinement/template comparison so varying (sx, sy)
  // never dilutes contourEnergy by pulling extra flat background pixels into the denominator.
  const halfW = Math.ceil(Math.max(sx, sy) * 0.60) + 2;
  const bx0 = fixedBox ? fixedBox.bx0 : Math.max(0, Math.floor(cx) - halfW);
  const by0 = fixedBox ? fixedBox.by0 : Math.max(0, Math.floor(cy) - halfW);
  const bx1 = fixedBox ? fixedBox.bx1 : Math.min(roiW, Math.ceil(cx) + halfW + 1);
  const by1 = fixedBox ? fixedBox.by1 : Math.min(roiH, Math.ceil(cy) + halfW + 1);
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  if (bw < 10 || bh < 10) return null;

  const rawMask = new Float32Array(bw * bh);
  sampleTemplateIntoBox(tmpl, cx, cy, sx, sy, bx0, by0, bw, bh, rawMask);
  const mask = psfSigma > 0.01 ? gaussianBlur2D(rawMask, bw, bh, psfSigma) : rawMask;
  // Keep 1px crisp finite-difference step for <=83px stars (1K/crops), 2px for 2K,
  // and 3px for 4K stars so real watermark edges separate cleanly from soft background gradients.
  const gStep = Math.max(1, Math.min(3, Math.round(Math.min(sx, sy) / 56)));
  const inv2Step = 0.5 / gStep;
  const { gx: tx, gy: ty } = computeCentralGradients(mask, bw, bh, gStep);

  let maxTMag = 0;
  let maxTx = 0;
  let maxTy = 0;
  if (computeFullMetrics) {
    for (let i = 0; i < tx.length; i++) {
      const ax = Math.abs(tx[i]);
      const ay = Math.abs(ty[i]);
      const mg = Math.hypot(ax, ay);
      if (mg > maxTMag) maxTMag = mg;
      if (ax > maxTx) maxTx = ax;
      if (ay > maxTy) maxTy = ay;
    }
  }
  const contourMagFloor = maxTMag * 0.12;
  const contourTxFloor = maxTx * 0.12;
  const contourTyFloor = maxTy * 0.12;

  // Fast border mean during coordinate descent; linear plane detrending on final verification.
  let bgPlane: Float32Array | null = null;
  let meanBg0 = 0;
  let meanBg1 = 0;
  let meanBg2 = 0;

  if (computeFullMetrics) {
    bgPlane = fitBackgroundPlane(roiRgb, roiW, bx0, by0, bw, bh, mask);
    if (!bgPlane) return null;
  } else {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let cnt = 0;
    for (let row = 0; row < bh; row++) {
      const ry = by0 + row;
      const mRow = row * bw;
      for (let col = 0; col < bw; col++) {
        if (mask[mRow + col] >= 0.02) continue;
        const idx = (ry * roiW + (bx0 + col)) * 3;
        sumR += roiRgb[idx];
        sumG += roiRgb[idx + 1];
        sumB += roiRgb[idx + 2];
        cnt++;
      }
    }
    if (cnt < 12) return null;
    meanBg0 = clamp(sumR / cnt, 0, 248);
    meanBg1 = clamp(sumG / cnt, 0, 248);
    meanBg2 = clamp(sumB / cnt, 0, 248);
  }

  // Exact Directional Gradient Gain Solve: nabla(I) . ((255 - bg) * nabla(T)) / |(255 - bg) * nabla(T)|^2
  // Immune to complex background textures, horizontal neon reflections, and lighting gradients!
  let numGradAll = 0;
  let denGradAll = 0;
  const numCh = [0, 0, 0];
  const denCh = [0, 0, 0];
  let vecNum = 0;
  let vecDenI = 0;
  let vecDenT = 0;
  let vecNumX = 0;
  let vecDenIX = 0;
  let vecDenTX = 0;
  let vecNumY = 0;
  let vecDenIY = 0;
  let vecDenTY = 0;

  // Keep pixel sampling stride constant across the fixed evaluation box (never tied to
  // candidate sx/sy, which would shift odd/even grid sampling across size steps!).
  const pxStep = computeFullMetrics ? 1 : Math.max(1, Math.min(2, Math.floor(Math.min(bw, bh) / 88)));

  for (let row = gStep; row < bh - gStep; row += pxStep) {
    const ry = by0 + row;
    const rOff = row * bw;
    for (let col = gStep; col < bw - gStep; col += pxStep) {
      const i = rOff + col;
      const tGx = tx[i];
      const tGy = ty[i];
      const tMag = Math.hypot(tGx, tGy);
      if (tMag < 1e-4 && mask[i] < 0.01) continue;

      const sL = (ry * roiW + (bx0 + col - gStep)) * 3;
      const sR = (ry * roiW + (bx0 + col + gStep)) * 3;
      const sU = ((ry - gStep) * roiW + (bx0 + col)) * 3;
      const sD = ((ry + gStep) * roiW + (bx0 + col)) * 3;

      for (let c = 0; c < 3; c++) {
        const bgVal = bgPlane ? bgPlane[i * 3 + c] : (c === 0 ? meanBg0 : c === 1 ? meanBg1 : meanBg2);
        const wBg = Math.max(15, 255 - bgVal);
        const iGx = (roiRgb[sR + c] - roiRgb[sL + c]) * inv2Step;
        const iGy = (roiRgb[sD + c] - roiRgb[sU + c]) * inv2Step;
        const bTx = tGx * wBg;
        const bTy = tGy * wBg;
        const dot = iGx * bTx + iGy * bTy;
        const normSq = bTx * bTx + bTy * bTy;
        numCh[c] += dot;
        denCh[c] += normSq;
        numGradAll += dot;
        denGradAll += normSq;

        if (computeFullMetrics) {
          const nIx = iGx / wBg;
          const nIy = iGy / wBg;
          // Evaluate directional gradient correlation strictly on the template contour band
          // so strong scene edges crossing the flat interior of the star (e.g. lane markings,
          // specular glare) never inflate the denominator vecDenI with zero-template pixels.
          if (tMag >= contourMagFloor) {
            vecNum += nIx * tGx + nIy * tGy;
            vecDenI += nIx * nIx + nIy * nIy;
            vecDenT += tGx * tGx + tGy * tGy;
          }
          if (Math.abs(tGx) >= contourTxFloor) {
            vecNumX += nIx * tGx;
            vecDenIX += nIx * nIx;
            vecDenTX += tGx * tGx;
          }
          if (Math.abs(tGy) >= contourTyFloor) {
            vecNumY += nIy * tGy;
            vecDenIY += nIy * nIy;
            vecDenTY += tGy * tGy;
          }
        }
      }
    }
  }

  if (denGradAll < EPS) return null;
  const gainGrad = numGradAll / denGradAll;
  if (gainGrad < 0.11 || gainGrad > 0.80) return null;

  // Cross-check achromaticity across RGB channels (white sparkle lifts R, G, B equally)
  const chGains: number[] = [];
  for (let c = 0; c < 3; c++) {
    if (denCh[c] > denGradAll * 0.06) {
      chGains.push(numCh[c] / denCh[c]);
    }
  }
  let achromaticError = 0;
  if (chGains.length >= 2) {
    const spread = Math.max(...chGains) - Math.min(...chGains);
    achromaticError = spread / Math.max(0.15, gainGrad);
    if (achromaticError > 0.42) return null;
  }

  // Blend directional gain (primary, texture-invariant) with plane gain on final verification
  let gain = gainGrad;
  let spatialNcc = 0;
  if (computeFullMetrics && bgPlane) {
    let numPlane = 0;
    let denPlane = 0;
    const delta = new Float32Array(bw * bh);
    for (let row = 0; row < bh; row++) {
      const ry = by0 + row;
      const rOff = row * bw;
      for (let col = 0; col < bw; col++) {
        const i = rOff + col;
        const m = mask[i];
        const sIdx = (ry * roiW + (bx0 + col)) * 3;
        let dAvg = 0;
        for (let c = 0; c < 3; c++) {
          const bgVal = bgPlane[i * 3 + c];
          const wBg = Math.max(15, 255 - bgVal);
          const diff = roiRgb[sIdx + c] - bgVal;
          dAvg += diff / wBg;
          if (m > 0.005) {
            const b = m * wBg;
            numPlane += diff * b;
            denPlane += b * b;
          }
        }
        delta[i] = dAvg / 3;
      }
    }
    spatialNcc = ncc(delta, mask);
    if (denPlane > EPS) {
      const gainPlane = numPlane / denPlane;
      // Blend plane gain gently only when the background genuinely fits a linear plane;
      // on nonlinear reflections (wet roads, specular glare), pure directional gain stays unbiased.
      if (spatialNcc >= 0.50 && gainPlane >= 0.10 && gainPlane <= 0.80 && Math.abs(gainPlane - gainGrad) <= 0.16) {
        gain = gainGrad * 0.7 + gainPlane * 0.3;
      }
    }
  }

  // Apply reverse alpha inside tight box (only needed during full verification for dirCancelRatio)
  const rest = computeFullMetrics ? new Float32Array(bw * bh * 3) : null;
  if (rest) {
    for (let row = 0; row < bh; row++) {
      const ry = by0 + row;
      const rOff = row * bw;
      for (let col = 0; col < bw; col++) {
        const i = rOff + col;
        const a = clamp(gain * mask[i], 0, 0.90);
        const inv = 1 / (1 - a);
        const srcIdx = (ry * roiW + (bx0 + col)) * 3;
        const dstIdx = i * 3;
        rest[dstIdx] = clamp((roiRgb[srcIdx] - a * 255) * inv, 0, 255);
        rest[dstIdx + 1] = clamp((roiRgb[srcIdx + 1] - a * 255) * inv, 0, 255);
        rest[dstIdx + 2] = clamp((roiRgb[srcIdx + 2] - a * 255) * inv, 0, 255);
      }
    }
  }

  // Objective: unweighted forward-space gradient residual ||nabla(I) - g*(255-bg)*nabla(T)||^2
  // over the full tight star box. Using a fixed support independent of |nabla(T)| prevents
  // artificial preference for over-blurred PSF sigmas or shrunk star sizes!
  let contourSum = 0;
  let contourWeight = 0;
  for (let row = gStep; row < bh - gStep; row += pxStep) {
    const ry = by0 + row;
    const rOff = row * bw;
    for (let col = gStep; col < bw - gStep; col += pxStep) {
      const i = rOff + col;
      const tGx = tx[i];
      const tGy = ty[i];
      const sL = (ry * roiW + (bx0 + col - gStep)) * 3;
      const sR = (ry * roiW + (bx0 + col + gStep)) * 3;
      const sU = ((ry - gStep) * roiW + (bx0 + col)) * 3;
      const sD = ((ry + gStep) * roiW + (bx0 + col)) * 3;
      let e = 0;
      for (let c = 0; c < 3; c++) {
        const bgVal = bgPlane ? bgPlane[i * 3 + c] : (c === 0 ? meanBg0 : c === 1 ? meanBg1 : meanBg2);
        const wBg = Math.max(15, 255 - bgVal);
        const iGx = (roiRgb[sR + c] - roiRgb[sL + c]) * inv2Step;
        const iGy = (roiRgb[sD + c] - roiRgb[sU + c]) * inv2Step;
        const resX = iGx - gain * wBg * tGx;
        const resY = iGy - gain * wBg * tGy;
        e += resX * resX + resY * resY;
      }
      contourSum += e;
      contourWeight += 3;
    }
  }
  const contourEnergy = contourSum / Math.max(EPS, contourWeight);

  let dirCancelRatio = 0;
  let vecGradNcc = 0;
  let xVecNcc = 0;
  let yVecNcc = 0;
  if (computeFullMetrics && bgPlane && rest) {
    vecGradNcc = vecNum / (Math.sqrt(vecDenI * vecDenT) + EPS);
    xVecNcc = vecNumX / (Math.sqrt(vecDenIX * vecDenTX) + EPS);
    yVecNcc = vecNumY / (Math.sqrt(vecDenIY * vecDenTY) + EPS);
    let projRest = 0;
    for (let row = gStep; row < bh - gStep; row++) {
      const rOff = row * bw;
      for (let col = gStep; col < bw - gStep; col++) {
        const i = rOff + col;
        const tGx = tx[i];
        const tGy = ty[i];
        if (Math.abs(tGx) + Math.abs(tGy) < 1e-4) continue;
        const pL = (i - gStep) * 3;
        const pR = (i + gStep) * 3;
        const pU = (i - bw * gStep) * 3;
        const pD = (i + bw * gStep) * 3;
        for (let c = 0; c < 3; c++) {
          const wBg = Math.max(15, 255 - bgPlane[i * 3 + c]);
          const rGx = (rest[pR + c] - rest[pL + c]) * inv2Step;
          const rGy = (rest[pD + c] - rest[pU + c]) * inv2Step;
          projRest += rGx * tGx * wBg + rGy * tGy * wBg;
        }
      }
    }
    dirCancelRatio = 1 - Math.abs(projRest) / (Math.abs(numGradAll) + EPS);
  }

  return {
    template: tmpl,
    cx,
    cy,
    sx,
    sy,
    gain,
    psfSigma,
    contourEnergy,
    dirCancelRatio,
    spatialNcc,
    vecGradNcc,
    xVecNcc,
    yVecNcc,
    achromaticError,
  };
}

function findCoarseSparklePeaks(
  roiGray: Float32Array,
  roiW: number,
  roiH: number,
  templates: NormalizedTemplate[],
  minAllowedSize = 14,
): CoarsePeak[] {
  const sat = buildIntegralImage(roiGray, roiW, roiH);
  const satStride = roiW + 1;
  const samplePatch = new Float32Array(COARSE_GRID * COARSE_GRID);
  const sampleGx = new Float32Array(COARSE_GRID * COARSE_GRID);
  const sampleGy = new Float32Array(COARSE_GRID * COARSE_GRID);
  const candidates: CoarsePeak[] = [];

  for (const size of COARSE_SIZES) {
    if (size < minAllowedSize || size > Math.min(roiW, roiH) - 10) continue;
    const half = size * 0.5;
    const step = Math.max(2, Math.round(size * 0.09));
    const maxMarginX = Math.min(roiW - size - 4, Math.max(260, Math.round(size * 5.0)));
    const maxMarginY = Math.min(roiH - size - 4, Math.max(260, Math.round(size * 5.0)));
    const xStart = Math.max(4, roiW - size - maxMarginX);
    const yStart = Math.max(4, roiH - size - maxMarginY);
    const xEnd = roiW - size - 4;
    const yEnd = roiH - size - 4;
    const cellSpan = size / COARSE_GRID;

    for (let y = yStart; y <= yEnd; y += step) {
      for (let x = xStart; x <= xEnd; x += step) {
        // Scale-invariant box-averaged 12x12 patch from integral image (zero aliasing at 16px..128px!)
        for (let gy = 0; gy < COARSE_GRID; gy++) {
          const sy0 = Math.floor(y + gy * cellSpan);
          const sy1 = Math.max(sy0 + 1, Math.min(roiH, Math.ceil(y + (gy + 1) * cellSpan)));
          const outOff = gy * COARSE_GRID;
          for (let gx = 0; gx < COARSE_GRID; gx++) {
            const sx0 = Math.floor(x + gx * cellSpan);
            const sx1 = Math.max(sx0 + 1, Math.min(roiW, Math.ceil(x + (gx + 1) * cellSpan)));
            samplePatch[outOff + gx] = boxMeanFromIntegral(sat, satStride, sx0, sy0, sx1, sy1);
          }
        }

        // Reflection-resilient prefilter on the averaged 12x12 patch:
        // center 2x2 mean must exceed mean of the 2 darker corners.
        const centerLum =
          0.25 * (
            samplePatch[5 * COARSE_GRID + 5] +
            samplePatch[5 * COARSE_GRID + 6] +
            samplePatch[6 * COARSE_GRID + 5] +
            samplePatch[6 * COARSE_GRID + 6]
          );
        const c0 = samplePatch[0];
        const c1 = samplePatch[COARSE_GRID - 1];
        const c2 = samplePatch[(COARSE_GRID - 1) * COARSE_GRID];
        const c3 = samplePatch[COARSE_GRID * COARSE_GRID - 1];
        let minA = c0;
        let minB = c1;
        if (minB < minA) { const tmp = minA; minA = minB; minB = tmp; }
        if (c2 < minA) { minB = minA; minA = c2; } else if (c2 < minB) { minB = c2; }
        if (c3 < minA) { minB = minA; minA = c3; } else if (c3 < minB) { minB = c3; }
        if (centerLum - 0.5 * (minA + minB) < 0.02) continue;

        // Scale-matched signed gradient directly on the 12x12 averaged patch!
        let patchGradSq = 0;
        let patchGradSqX = 0;
        let patchGradSqY = 0;
        for (let gy = 0; gy < COARSE_GRID; gy++) {
          const row = gy * COARSE_GRID;
          const yPrev = gy > 0 ? (gy - 1) * COARSE_GRID : row;
          const yNext = gy < COARSE_GRID - 1 ? (gy + 1) * COARSE_GRID : row;
          for (let gx = 0; gx < COARSE_GRID; gx++) {
            const xPrev = gx > 0 ? gx - 1 : gx;
            const xNext = gx < COARSE_GRID - 1 ? gx + 1 : gx;
            const vx = 0.5 * (samplePatch[row + xNext] - samplePatch[row + xPrev]);
            const vy = 0.5 * (samplePatch[yNext + gx] - samplePatch[yPrev + gx]);
            sampleGx[row + gx] = vx;
            sampleGy[row + gx] = vy;
            patchGradSqX += vx * vx;
            patchGradSqY += vy * vy;
            patchGradSq += vx * vx + vy * vy;
          }
        }
        const patchGradNorm = Math.sqrt(patchGradSq);
        if (patchGradNorm < EPS) continue;
        const patchGradNormX = Math.sqrt(patchGradSqX);
        const patchGradNormY = Math.sqrt(patchGradSqY);

        for (const tmpl of templates) {
          let dotX = 0;
          let dotY = 0;
          for (let k = 0; k < sampleGx.length; k++) {
            dotX += sampleGx[k] * tmpl.coarseGx[k];
            dotY += sampleGy[k] * tmpl.coarseGy[k];
          }
          const vNcc = (dotX + dotY) / (patchGradNorm * tmpl.coarseGradNorm + EPS);
          const xNcc = dotX / (patchGradNormX * tmpl.coarseGradNormX + EPS);
          const yNcc = dotY / (patchGradNormY * tmpl.coarseGradNormY + EPS);
          const axisBlend =
            xNcc > 0.12 && yNcc > 0.12
              ? Math.max(xNcc, yNcc) * 0.62 + Math.min(xNcc, yNcc) * 0.38
              : 0;
          const gradScore = Math.max(vNcc, axisBlend);
          if (gradScore < 0.28) continue;

          const sNcc = ncc(samplePatch, tmpl.coarseAlpha);
          if (sNcc < 0.04 || (gradScore < 0.48 && sNcc < 0.24)) continue;
          const combined = gradScore * 0.68 + Math.max(0, sNcc) * 0.32;
          if (combined < 0.34) continue;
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
  // Keep top distinct spatial peaks across 5 scale bands (<32, 32..44, 45..68, 69..111, >=112)
  // deduplicated across templates so smaller ripples can never crowd out 48px/96px/4K stars.
  const bandCounts = [0, 0, 0, 0, 0];
  const bandCaps = [3, 2, 2, 2, 2];
  const peaks: CoarsePeak[] = [];
  for (const cand of candidates) {
    const band = cand.size < 32 ? 0 : cand.size <= 44 ? 1 : cand.size <= 68 ? 2 : cand.size < 112 ? 3 : 4;
    if (bandCounts[band] >= bandCaps[band]) continue;
    const duplicate = peaks.some(
      (p) =>
        Math.hypot(p.cx - cand.cx, p.cy - cand.cy) < Math.max(6, cand.size * 0.28) &&
        Math.abs(p.size - cand.size) <= Math.max(5, cand.size * 0.20),
    );
    if (!duplicate) {
      peaks.push(cand);
      bandCounts[band]++;
      if (bandCounts.every((c, idx) => c >= bandCaps[idx])) break;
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
  const maxSz = Math.min(roiW, roiH) - 10;
  // Lock one fixed evaluation box around this peak so every (cx, cy, sx, sy, sigma)
  // is judged on the exact same pixel support (zero box-dilution bias).
  const fixedHalf = Math.ceil(peak.size * 0.78) + 8;
  const fixedBox: FixedEvalBox = {
    bx0: Math.max(0, Math.floor(peak.cx) - fixedHalf),
    by0: Math.max(0, Math.floor(peak.cy) - fixedHalf),
    bx1: Math.min(roiW, Math.ceil(peak.cx) + fixedHalf + 1),
    by1: Math.min(roiH, Math.ceil(peak.cy) + fixedHalf + 1),
  };

  const tryFit = (cx: number, cy: number, sx: number, sy: number) => {
    if (sx < 13 || sy < 13 || sx > maxSz || sy > maxSz) return;
    const fit = evaluateCandidateBox(roiRgb, roiW, roiH, tmpl, cx, cy, sx, sy, 0, false, fixedBox);
    if (fit && (!best || fit.contourEnergy < best.contourEnergy)) {
      best = fit;
      curCx = fit.cx;
      curCy = fit.cy;
      curSx = fit.sx;
      curSy = fit.sy;
    }
  };

  // Pass 1: coarse isotropic size first (in case coarse grid snapped 1 step off),
  // then coarse center, then re-polish isotropic size on the locked center.
  const p1Step = Math.max(1, Math.round(peak.size * 0.04));
  const szRad = p1Step * 4;
  const s0 = curSx;
  for (let dsz = -szRad; dsz <= szRad; dsz += p1Step) {
    tryFit(curCx, curCy, s0 + dsz, s0 + dsz);
  }
  const posRad = p1Step * 3;
  const c1x = curCx;
  const c1y = curCy;
  for (let dcy = -posRad; dcy <= posRad; dcy += p1Step) {
    for (let dcx = -posRad; dcx <= posRad; dcx += p1Step) {
      tryFit(c1x + dcx, c1y + dcy, curSx, curSy);
    }
  }
  const s1 = curSx;
  for (let dsz = -szRad; dsz <= szRad; dsz += p1Step) {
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

  // Pass 3: subpixel center (step 0.25), then subtle anisotropic (sx, sy) polish
  const c3x = curCx;
  const c3y = curCy;
  for (let dcy = -0.5; dcy <= 0.501; dcy += 0.25) {
    for (let dcx = -0.5; dcx <= 0.501; dcx += 0.25) {
      tryFit(c3x + dcx, c3y + dcy, curSx, curSy);
    }
  }
  const sx3 = curSx;
  const sy3 = curSy;
  for (let dsy = -1.0; dsy <= 1.001; dsy += 0.5) {
    for (let dsx = -1.0; dsx <= 1.001; dsx += 0.5) {
      tryFit(curCx, curCy, sx3 + dsx, sy3 + dsy);
    }
  }

  if (!best) return null;

  // Pass 4: JPEG PSF sigma sweep + full fail-closed directional & plane verification
  // Use tight star box for final spatialNcc & cross-template comparison (fixed to final sx, sy).
  const finalHalf = Math.ceil(Math.max(curSx, curSy) * 0.60) + 2;
  const finalBox: FixedEvalBox = {
    bx0: Math.max(0, Math.floor(curCx) - finalHalf),
    by0: Math.max(0, Math.floor(curCy) - finalHalf),
    bx1: Math.min(roiW, Math.ceil(curCx) + finalHalf + 1),
    by1: Math.min(roiH, Math.ceil(curCy) + finalHalf + 1),
  };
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
      finalBox,
    );
    if (fit && (!bestFinal || fit.contourEnergy < bestFinal.contourEnergy)) {
      bestFinal = fit;
    }
  }
  return bestFinal;
}

function isVerifiedSparkleFit(
  fit: RefinedFit | null,
  fullWidth: number,
  fullHeight: number,
  roiX: number,
  roiY: number,
  hasRoiHint: boolean,
): fit is RefinedFit {
  if (!fit) return false;
  if (fit.achromaticError > 0.32 || fit.dirCancelRatio < 0.60) {
    return false;
  }
  const combined = fit.vecGradNcc * 0.55 + fit.spatialNcc * 0.45;
  const maxAxis = Math.max(fit.xVecNcc, fit.yVecNcc);
  const minAxis = Math.min(fit.xVecNcc, fit.yVecNcc);
  const passesStandard =
    fit.vecGradNcc >= 0.62 &&
    minAxis >= 0.42 &&
    fit.spatialNcc >= 0.36 &&
    fit.dirCancelRatio >= 0.70 &&
    combined >= 0.56;
  // Resilient path when extreme horizontal/vertical scene stripes or glare (neon road, blinds, pillars)
  // partially depress one axis or raw spatialNcc while the orthogonal axis locks cleanly onto the star.
  const passesDirectionalStripe =
    fit.vecGradNcc >= 0.58 &&
    maxAxis >= 0.78 &&
    minAxis >= 0.28 &&
    fit.spatialNcc >= 0.12 &&
    fit.dirCancelRatio >= 0.78 &&
    fit.achromaticError <= 0.22;
  // Resilient path when nonlinear reflective backgrounds (wet asphalt, puddles, bokeh) or compact
  // thumbnails (512-768px) depress linear-plane spatialNcc, yet BOTH X and Y signed 4-pointed star
  // contour gradients lock simultaneously with high achromatic fidelity.
  const passesStrongContourLock =
    fit.vecGradNcc >= 0.74 &&
    minAxis >= 0.68 &&
    fit.spatialNcc >= 0.08 &&
    fit.dirCancelRatio >= 0.62 &&
    fit.achromaticError <= 0.24;
  if (!passesStandard && !passesDirectionalStripe && !passesStrongContourLock) {
    return false;
  }
  if (!hasRoiHint) {
    // Physical corner geometry invariant: real Gemini/Flow sparkles scale with image size
    // (>= 1.8% of min dimension) and stay anchored within ~4.5x logo size of bottom-right corner.
    const minSide = Math.min(fit.sx, fit.sy);
    const maxSide = Math.max(fit.sx, fit.sy);
    if (minSide < Math.max(13, Math.min(fullWidth, fullHeight) * 0.018)) {
      return false;
    }
    const marginR = fullWidth - (roiX + fit.cx + fit.sx * 0.5);
    const marginB = fullHeight - (roiY + fit.cy + fit.sy * 0.5);
    const maxAllowedMargin = Math.max(52, maxSide * 4.5);
    if (marginR < 2 || marginB < 2 || marginR > maxAllowedMargin || marginB > maxAllowedMargin) {
      return false;
    }
  }
  return true;
}

function isHighConfidenceSparkleFit(
  fit: RefinedFit | null,
  fullWidth: number,
  fullHeight: number,
  roiX: number,
  roiY: number,
  hasRoiHint: boolean,
): fit is RefinedFit {
  if (!isVerifiedSparkleFit(fit, fullWidth, fullHeight, roiX, roiY, hasRoiHint)) return false;
  const minAxis = Math.min(fit.xVecNcc, fit.yVecNcc);
  return (
    (fit.vecGradNcc >= 0.70 &&
      minAxis >= 0.50 &&
      fit.spatialNcc >= 0.44 &&
      fit.dirCancelRatio >= 0.80) ||
    (fit.vecGradNcc >= 0.78 &&
      minAxis >= 0.72 &&
      fit.spatialNcc >= 0.12 &&
      fit.dirCancelRatio >= 0.68 &&
      fit.achromaticError <= 0.22)
  );
}

function applyEdgeHarmonicClean(
  rgb: Float32Array,
  width: number,
  height: number,
  edgeMask: Float32Array,
  iterations = 6,
): void {
  const next = new Float32Array(rgb);
  for (let iter = 0; iter < iterations; iter++) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const w = edgeMask[row + x] * 0.48;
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
    scaled[i] = clamp(grad[i] * invMax * 1.9, 0, 1);
  }
  // Keep contour mask tightly locked to ~1.5px physical ringing band regardless of star scale
  // so sharp scene details (road markings, specular highlights) stay crisp after removal.
  const blurred = gaussianBlur2D(scaled, width, height, 0.55);
  for (let i = 0; i < blurred.length; i++) {
    const v = clamp(blurred[i] * 1.15, 0, 1);
    blurred[i] = v > 0.25 ? Math.pow((v - 0.25) / 0.75, 1.35) : 0;
  }
  return blurred;
}

function hasPilioConfirmedPresence(meta: WatermarkMeta | undefined): boolean {
  if (!meta?.applied) return false;
  const ext = meta as WatermarkMeta & {
    presenceConfirmed?: boolean;
    decisionPath?: { riskFlags?: string[] };
  };
  if (ext.presenceConfirmed === false) return false;
  if (ext.decisionPath?.riskFlags?.includes('unconfirmed-watermark-presence')) return false;
  const origGrad = meta.detection?.originalGradientScore ?? 0;
  const procGrad = meta.detection?.processedGradientScore ?? 1;
  if (origGrad < 0.18 || procGrad >= origGrad) return false;
  return true;
}

function isPilioResultClean(meta: WatermarkMeta): boolean {
  if (!hasPilioConfirmedPresence(meta)) return false;
  if (meta.detection?.residualVisibility?.visible) return false;
  if (meta.selectionDebug?.tooDark) return false;
  if (meta.selectionDebug?.hardReject) return false;
  if (meta.bestEffort) return false;
  if (meta.retryRecommended) return false;
  return true;
}

function computeDefaultCornerRoi(width: number, height: number): WatermarkRoiRect {
  const minDim = Math.min(width, height);
  const roiW = Math.min(width, Math.max(160, Math.min(840, Math.round(minDim * 0.36))));
  const roiH = Math.min(height, Math.max(160, Math.min(840, Math.round(minDim * 0.36))));
  return {
    x: Math.max(0, width - roiW),
    y: Math.max(0, height - roiH),
    width: roiW,
    height: roiH,
  };
}

function fitSelectionScore(fit: RefinedFit): number {
  return fit.vecGradNcc * 0.55 + fit.spatialNcc * 0.35 + clamp(fit.dirCancelRatio, 0, 1) * 0.10;
}

/**
 * Smart 100% client-side Chrome MV3 Gemini / Google Flow image watermark removal:
 * 1) Runs fast Corner-ROI Signed Vector-Gradient + Multi-Scale PSF Subpixel Reverse-Alpha
 *    (14px..112px+, covering 36-v2, 96-20260520 Banana 2, and 96-legacy shapes).
 *    Immune to busy reflective backgrounds via plane-detrended directional gradient solving.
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
  const templates = await getSparkleTemplates();
  const minCoarseSize = options.roiHint ? 14 : Math.max(14, Math.floor(Math.min(width, height) * 0.015));
  const peaks = findCoarseSparklePeaks(roiGray, rw, rh, templates, minCoarseSize);

  const hasRoiHint = Boolean(options.roiHint);
  let bestFit: RefinedFit | null = null;
  for (const peak of peaks) {
    const tmpl = templates.find((t) => t.id === peak.templateId);
    if (!tmpl) continue;
    const refined = refinePeak(roiRgb, rw, rh, tmpl, peak);
    if (!refined) continue;
    // Cross-evaluate sibling star templates at the exact refined subpixel coordinates (~2ms)
    const variants: RefinedFit[] = [refined];
    for (const altTmpl of templates) {
      if (altTmpl.id === refined.template.id) continue;
      const altFit = evaluateCandidateBox(
        roiRgb,
        rw,
        rh,
        altTmpl,
        refined.cx,
        refined.cy,
        refined.sx,
        refined.sy,
        refined.psfSigma,
        true,
      );
      if (altFit) variants.push(altFit);
    }
    let bestForPeak: RefinedFit | null = null;
    for (const candidateFit of variants) {
      if (!isVerifiedSparkleFit(candidateFit, width, height, rx, ry, hasRoiHint)) continue;
      // Within the same spatial peak, lowest forward-space contourEnergy selects the exact star shape
      // (cleanly separating 36-v2 vs 96-20260520 vs 96-legacy without 1/(1-a) bias).
      if (!bestForPeak || candidateFit.contourEnergy < bestForPeak.contourEnergy) {
        bestForPeak = candidateFit;
      }
    }
    if (bestForPeak && (!bestFit || fitSelectionScore(bestForPeak) > fitSelectionScore(bestFit))) {
      bestFit = bestForPeak;
    }
  }

  let pilioMeta: WatermarkMeta | undefined;
  let pilioImageData: ImageDataLike | undefined;

  if (
    !isHighConfidenceSparkleFit(bestFit, width, height, rx, ry, hasRoiHint) &&
    !options.skipPilioFastPath &&
    !options.roiHint
  ) {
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
      applyEdgeHarmonicClean(restoredRgb, rw, rh, edgeMask, 6);
    }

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
        engine: bestFit.template.id === '96-legacy' ? 'psf-subpixel-legacy' : 'psf-subpixel-v2',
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
          gradientNcc: Number(bestFit.vecGradNcc.toFixed(4)),
          gradReductionRatio: Number(bestFit.dirCancelRatio.toFixed(4)),
        },
        pilioMeta,
      },
    };
  }

  if (
    pilioImageData &&
    hasPilioConfirmedPresence(pilioMeta) &&
    !pilioMeta?.selectionDebug?.tooDark &&
    !pilioMeta?.selectionDebug?.hardReject
  ) {
    return {
      imageData: pilioImageData,
      meta: {
        applied: true,
        engine: 'pilio',
        decisionTier: String(pilioMeta?.decisionTier || 'pilio-fallback'),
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
