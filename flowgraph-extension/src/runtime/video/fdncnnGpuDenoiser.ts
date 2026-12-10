/**
 * Native zero-WASM GPU denoiser running the 20-layer allenk FDnCNN Color Conv3x3
 * architecture directly from compact FP16 weights (~1.28 MB) via:
 *   1) WebGPU Compute Shader (preferred, ~1-3 ms per ROI frame)
 *   2) WebGL2 RGBA32F Tiled Fragment Shader fallback (~3-6 ms per ROI frame)
 *   3) Graceful null fallback so the caller drops cleanly to pure-math Bilateral polish.
 */

export interface FdncnnLayerWeights {
  outCh: number;
  inCh: number;
  kH: number;
  kW: number;
  relu: boolean;
  weights: Float32Array;
  bias: Float32Array;
}

export type FdncnnBackendId = 'webgpu-fdncnn' | 'webgl2-fdncnn';

export interface FdncnnGpuSession {
  readonly backend: FdncnnBackendId;
  /** Precision & execution strategy active in this session (for diagnostics). */
  readonly precision?: 'f16' | 'f32';
  /** Runs 20-layer FDnCNN on an RGBA ROI patch and returns a new RGBA Uint8ClampedArray of the same size. */
  denoiseRoi(roiRgba: Uint8ClampedArray, width: number, height: number, sigma?: number): Promise<Uint8ClampedArray>;
  /**
   * Runs 20-layer FDnCNN on a batch of same-sized RGBA ROI patches in one GPU submission
   * so weights stay hot in L2/L3 cache across frames and IPC mapAsync stalls are amortized.
   */
  denoiseRoiBatch?(
    roiRgbas: ReadonlyArray<Uint8ClampedArray>,
    width: number,
    height: number,
    sigma?: number,
  ): Promise<Uint8ClampedArray[]>;
  dispose(): void;
}

const MAGIC = 0x4e574746; // 'FGWN'
const VERSION = 1;
const DEFAULT_WEIGHTS_PATH = 'watermark-engine/fdncnn-color-fp16.bin';

let cachedLayersPromise: Promise<FdncnnLayerWeights[]> | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const f32Scratch = new Float32Array(1);
const u32Scratch = new Uint32Array(f32Scratch.buffer);

/**
 * Encodes a JS number to IEEE-754 binary16 (round-to-nearest-even),
 * clamping overflows to ±65504 so GPU activations/weights never turn into ±Inf.
 */
export function float32ToFloat16(val: number): number {
  if (Number.isNaN(val)) return 0x7e00;
  f32Scratch[0] = val;
  const bits = u32Scratch[0];
  const sign = (bits >>> 16) & 0x8000;
  const exp32 = (bits >>> 23) & 0xff;
  let mant = bits & 0x007fffff;

  if (exp32 === 0xff) {
    // Clamp Inf to max finite FP16 (65504)
    return sign | 0x7bff;
  }

  const exp = exp32 - 127 + 15;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant |= 0x00800000;
    const shift = 14 - exp;
    let halfMant = mant >>> shift;
    const halfBit = 1 << (shift - 1);
    const rem = mant & ((1 << shift) - 1);
    if (rem > halfBit || (rem === halfBit && (halfMant & 1) !== 0)) {
      halfMant += 1;
    }
    return sign | halfMant;
  }

  if (exp >= 31) {
    return sign | 0x7bff;
  }

  let out = sign | (exp << 10) | (mant >>> 13);
  const rem = mant & 0x00001fff;
  if (rem > 0x00001000 || (rem === 0x00001000 && (out & 1) !== 0)) {
    out += 1;
    if ((out & 0x7c00) === 0x7c00) {
      return sign | 0x7bff;
    }
  }
  return out;
}

const U8_TO_F16_LUT = (() => {
  const lut = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = float32ToFloat16(i / 255);
  }
  return lut;
})();

let f16ToU8Lut: Uint8Array | null = null;
function getF16ToU8Lut(): Uint8Array {
  if (!f16ToU8Lut) {
    const lut = new Uint8Array(65536);
    for (let h = 0; h < 65536; h++) {
      const f = float16ToFloat32(h);
      lut[h] = Number.isFinite(f) ? Math.round(clamp(f, 0, 1) * 255) : 0;
    }
    f16ToU8Lut = lut;
  }
  return f16ToU8Lut;
}

export function float16ToFloat32(h: number): number {
  const sign = (h & 0x8000) !== 0 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const mant = h & 0x03ff;
  if (exp === 0) {
    return mant === 0 ? (sign < 0 ? -0 : 0) : sign * Math.pow(2, -14) * (mant / 1024);
  }
  if (exp === 31) {
    return mant === 0 ? sign * Infinity : NaN;
  }
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
}

export function parseFdncnnWeights(buffer: ArrayBuffer): FdncnnLayerWeights[] {
  if (buffer.byteLength < 16) {
    throw new Error('FDnCNN weights binary is truncated.');
  }
  const dv = new DataView(buffer);
  const magic = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  const layerCount = dv.getUint32(8, true);
  const flags = dv.getUint32(12, true);
  if (magic !== MAGIC || version !== VERSION || layerCount !== 20 || (flags & 1) === 0) {
    throw new Error(`Invalid FDnCNN weights header (magic=0x${magic.toString(16)}, layers=${layerCount}).`);
  }

  const layers: FdncnnLayerWeights[] = [];
  let offset = 16;
  for (let l = 0; l < layerCount; l++) {
    if (offset + 12 > buffer.byteLength) {
      throw new Error(`Unexpected EOF at FDnCNN layer ${l} header.`);
    }
    const outCh = dv.getUint16(offset, true);
    const inCh = dv.getUint16(offset + 2, true);
    const kH = dv.getUint16(offset + 4, true);
    const kW = dv.getUint16(offset + 6, true);
    const relu = dv.getUint8(offset + 8) !== 0;
    offset += 12;

    const wCount = outCh * inCh * kH * kW;
    const wBytesPadded = ((wCount * 2) + 3) & ~3;
    const bBytes = outCh * 4;
    if (offset + wBytesPadded + bBytes > buffer.byteLength) {
      throw new Error(`Unexpected EOF at FDnCNN layer ${l} payload.`);
    }

    const weights = new Float32Array(wCount);
    for (let i = 0; i < wCount; i++) {
      weights[i] = float16ToFloat32(dv.getUint16(offset + i * 2, true));
    }
    offset += wBytesPadded;

    const bias = new Float32Array(outCh);
    for (let i = 0; i < outCh; i++) {
      bias[i] = dv.getFloat32(offset + i * 4, true);
    }
    offset += bBytes;

    layers.push({ outCh, inCh, kH, kW, relu, weights, bias });
  }
  return layers;
}

export interface PackedTiledLayerWeights {
  inGroups: number;
  outGroups: number;
  outChunks: number;
  relu: boolean;
  /**
   * Column-major tiled layout: [outChunks, inGroups, 8_ogInChunk, 9_tap, 4_subIc, 4_subOc]
   * so each workgroup loads igChunk * 288 contiguous vec4 weights directly into SLM (wShared)
   * and executes pure vec4 FMA (4 parallel FMAs per op, zero horizontal dot reductions).
   */
  weightsF32?: Float32Array;
  weightsF16?: Uint16Array;
  /** Padded to outChunks * 8 vec4<f32>s so every thread's og index is always in bounds. */
  biasVec4: Float32Array;
}

/**
 * Packs Conv3x3 weights [outCh, inCh, 3, 3] into [outChunks, inGroups, 8, 9, 4, 4]
 * for the V2 double-tiled (inShared + wShared) column-major vec4 FMA WGSL kernel.
 */
export function packFdncnnLayerWeightsTiled(
  layer: FdncnnLayerWeights,
  precision: 'f16' | 'f32' | 'both' = 'both',
): PackedTiledLayerWeights {
  const inGroups = Math.ceil(layer.inCh / 4);
  const outGroups = Math.ceil(layer.outCh / 4);
  const outChunks = Math.ceil(outGroups / 8);
  const totalScalars = outChunks * inGroups * 8 * 9 * 4 * 4;
  const wantF32 = precision === 'f32' || precision === 'both';
  const wantF16 = precision === 'f16' || precision === 'both';
  const weightsF32 = wantF32 ? new Float32Array(totalScalars) : undefined;
  const weightsF16 = wantF16 ? new Uint16Array(totalScalars) : undefined;

  for (let ogChunk = 0; ogChunk < outChunks; ogChunk++) {
    for (let ig = 0; ig < inGroups; ig++) {
      const chunkIgBase = (ogChunk * inGroups + ig) * 288 * 4;
      for (let subOg = 0; subOg < 8; subOg++) {
        const og = ogChunk * 8 + subOg;
        if (og >= outGroups) continue;
        const ogBase = chunkIgBase + subOg * 36 * 4;
        for (let subOc = 0; subOc < 4; subOc++) {
          const oc = og * 4 + subOc;
          if (oc >= layer.outCh) continue;
          for (let subIc = 0; subIc < 4; subIc++) {
            const ic = ig * 4 + subIc;
            if (ic >= layer.inCh) continue;
            const srcBase = (oc * layer.inCh + ic) * 9;
            for (let tap = 0; tap < 9; tap++) {
              const v = layer.weights[srcBase + tap];
              const dst = ogBase + (tap * 4 + subIc) * 4 + subOc;
              if (weightsF32) weightsF32[dst] = v;
              if (weightsF16) weightsF16[dst] = float32ToFloat16(v);
            }
          }
        }
      }
    }
  }

  const biasVec4 = new Float32Array(outChunks * 8 * 4);
  for (let oc = 0; oc < layer.outCh; oc++) {
    biasVec4[oc] = layer.bias[oc];
  }

  return {
    inGroups,
    outGroups,
    outChunks,
    relu: layer.relu,
    weightsF32,
    weightsF16,
    biasVec4,
  };
}

const packedLayersCacheF16 = new WeakMap<ReadonlyArray<FdncnnLayerWeights>, PackedTiledLayerWeights[]>();
const packedLayersCacheF32 = new WeakMap<ReadonlyArray<FdncnnLayerWeights>, PackedTiledLayerWeights[]>();

function getOrPackTiledLayers(
  layers: ReadonlyArray<FdncnnLayerWeights>,
  useF16: boolean,
): PackedTiledLayerWeights[] {
  const cache = useF16 ? packedLayersCacheF16 : packedLayersCacheF32;
  const cached = cache.get(layers);
  if (cached) return cached;
  const packed = layers.map((l) => packFdncnnLayerWeightsTiled(l, useF16 ? 'f16' : 'f32'));
  cache.set(layers, packed);
  return packed;
}

/**
 * Packs a batch of RGBA ROI patches into contiguous NC4HW4 [B, 1, H, W, 4]
 * with channels [R/255, G/255, B/255, sigma/255] in Float32 or IEEE-754 Float16.
 */
export function buildFdncnnInputBatchF32(
  roiRgbas: ReadonlyArray<Uint8ClampedArray>,
  width: number,
  height: number,
  sigma = 24,
): Float32Array {
  const plane = width * height;
  const out = new Float32Array(roiRgbas.length * plane * 4);
  const sigmaNorm = clamp(sigma, 0, 150) / 255;
  const inv255 = 1 / 255;
  for (let b = 0; b < roiRgbas.length; b++) {
    const src = roiRgbas[b];
    const base = b * plane * 4;
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      const d = base + p;
      out[d] = src[p] * inv255;
      out[d + 1] = src[p + 1] * inv255;
      out[d + 2] = src[p + 2] * inv255;
      out[d + 3] = sigmaNorm;
    }
  }
  return out;
}

export function buildFdncnnInputBatchF16(
  roiRgbas: ReadonlyArray<Uint8ClampedArray>,
  width: number,
  height: number,
  sigma = 24,
): Uint16Array {
  const plane = width * height;
  const out = new Uint16Array(roiRgbas.length * plane * 4);
  const sigmaHalf = float32ToFloat16(clamp(sigma, 0, 150) / 255);
  for (let b = 0; b < roiRgbas.length; b++) {
    const src = roiRgbas[b];
    const base = b * plane * 4;
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      const d = base + p;
      out[d] = U8_TO_F16_LUT[src[p]];
      out[d + 1] = U8_TO_F16_LUT[src[p + 1]];
      out[d + 2] = U8_TO_F16_LUT[src[p + 2]];
      out[d + 3] = sigmaHalf;
    }
  }
  return out;
}

export function convertFdncnnOutputBatchF32ToRgba(
  outputNc4: Float32Array,
  batchSize: number,
  width: number,
  height: number,
): Uint8ClampedArray[] {
  const plane = width * height;
  const results: Uint8ClampedArray[] = new Array(batchSize);
  for (let b = 0; b < batchSize; b++) {
    const rgba = new Uint8ClampedArray(plane * 4);
    const base = b * plane * 4;
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      const s = base + p;
      rgba[p] = Math.round(clamp(outputNc4[s], 0, 1) * 255);
      rgba[p + 1] = Math.round(clamp(outputNc4[s + 1], 0, 1) * 255);
      rgba[p + 2] = Math.round(clamp(outputNc4[s + 2], 0, 1) * 255);
      rgba[p + 3] = 255;
    }
    results[b] = rgba;
  }
  return results;
}

export function convertFdncnnOutputBatchF16ToRgba(
  outputNc4: Uint16Array,
  batchSize: number,
  width: number,
  height: number,
): Uint8ClampedArray[] {
  const plane = width * height;
  const lut = getF16ToU8Lut();
  const results: Uint8ClampedArray[] = new Array(batchSize);
  for (let b = 0; b < batchSize; b++) {
    const rgba = new Uint8ClampedArray(plane * 4);
    const base = b * plane * 4;
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      const s = base + p;
      rgba[p] = lut[outputNc4[s]];
      rgba[p + 1] = lut[outputNc4[s + 1]];
      rgba[p + 2] = lut[outputNc4[s + 2]];
      rgba[p + 3] = 255;
    }
    results[b] = rgba;
  }
  return results;
}

export function buildFdncnnInputChw(
  roiRgba: Uint8ClampedArray,
  width: number,
  height: number,
  sigma = 24,
): Float32Array {
  const plane = width * height;
  const out = new Float32Array(plane * 4);
  const sigmaNorm = clamp(sigma, 0, 150) / 255;
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    out[i] = roiRgba[p] / 255;
    out[plane + i] = roiRgba[p + 1] / 255;
    out[plane * 2 + i] = roiRgba[p + 2] / 255;
    out[plane * 3 + i] = sigmaNorm;
  }
  return out;
}

export function convertFdncnnOutputChwToRgba(
  outputChw: Float32Array,
  width: number,
  height: number,
): Uint8ClampedArray {
  const plane = width * height;
  const rgba = new Uint8ClampedArray(plane * 4);
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    rgba[p] = Math.round(clamp(outputChw[i], 0, 1) * 255);
    rgba[p + 1] = Math.round(clamp(outputChw[plane + i], 0, 1) * 255);
    rgba[p + 2] = Math.round(clamp(outputChw[plane * 2 + i], 0, 1) * 255);
    rgba[p + 3] = 255;
  }
  return rgba;
}

/**
 * Pure-CPU reference runner for unit tests & tiny tiles (e.g. 12x12 verification).
 * Production frames always run on WebGPU or WebGL2.
 */
export function runFdncnnCpuReference(
  layers: ReadonlyArray<FdncnnLayerWeights>,
  inputChw: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const plane = width * height;
  let current = inputChw;
  for (const layer of layers) {
    const next = new Float32Array(layer.outCh * plane);
    const { outCh, inCh, relu, weights, bias } = layer;
    for (let oc = 0; oc < outCh; oc++) {
      const outBase = oc * plane;
      const bVal = bias[oc];
      const wOcBase = oc * inCh * 9;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sum = bVal;
          for (let ic = 0; ic < inCh; ic++) {
            const inBase = ic * plane;
            const wBase = wOcBase + ic * 9;
            for (let ky = -1; ky <= 1; ky++) {
              const sy = y + ky;
              if (sy < 0 || sy >= height) continue;
              const rowOff = inBase + sy * width;
              const wy = (ky + 1) * 3;
              for (let kx = -1; kx <= 1; kx++) {
                const sx = x + kx;
                if (sx < 0 || sx >= width) continue;
                sum += current[rowOff + sx] * weights[wBase + wy + (kx + 1)];
              }
            }
          }
          next[outBase + y * width + x] = relu ? (sum > 0 ? sum : 0) : sum;
        }
      }
    }
    current = next;
  }
  for (let i = 0; i < current.length; i++) {
    current[i] = clamp(current[i], 0, 1);
  }
  return current;
}

/**
 * Precomputes the static dilated + 5-tap smoothed blend mask once per video
 * so per-frame AI blending skips redundant 7x7 dilation + Gaussian passes.
 */
export function precomputeFdncnnBlendMask(
  alphaMap: Float32Array,
  width: number,
  height: number,
  strength = 0.85,
): Float32Array {
  const plane = width * height;
  const softMask = new Float32Array(plane);
  if (alphaMap.length < plane) return softMask;

  // Dilate active watermark alpha by 3px so border ringing gets cleaned too
  const dilated = new Float32Array(plane);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let maxA = 0;
      for (let dy = -3; dy <= 3; dy++) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        const row = sy * width;
        for (let dx = -3; dx <= 3; dx++) {
          if (dx * dx + dy * dy > 10) continue;
          const sx = x + dx;
          if (sx < 0 || sx >= width) continue;
          const a = alphaMap[row + sx];
          if (a > maxA) maxA = a;
        }
      }
      dilated[y * width + x] = clamp(maxA / 0.14, 0, 1);
    }
  }

  // Soft 5-tap separable smooth on blend mask (sigma ~ 1.1px)
  const tmp = new Float32Array(plane);
  const k = [0.06, 0.24, 0.4, 0.24, 0.06];
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let d = -2; d <= 2; d++) {
        acc += dilated[row + clamp(x + d, 0, width - 1)] * k[d + 2];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let d = -2; d <= 2; d++) {
        acc += tmp[clamp(y + d, 0, height - 1) * width + x] * k[d + 2];
      }
      softMask[y * width + x] = clamp(acc * strength, 0, 0.95);
    }
  }
  return softMask;
}

/**
 * Blends denoised pixels back strictly inside a softly dilated watermark mask
 * with a Sobel structure guard so crisp scene edges outside/across strokes stay sharp
 * and pixels outside the watermark footprint remain bit-for-bit untouched.
 */
export function blendFdncnnWithAlphaGuard(
  baseRgba: Uint8ClampedArray,
  denoisedRgba: Uint8ClampedArray,
  alphaMap: Float32Array,
  width: number,
  height: number,
  strength = 0.85,
  precomputedSoftMask?: Float32Array,
): Uint8ClampedArray {
  const plane = width * height;
  const out = new Uint8ClampedArray(baseRgba);
  if (
    baseRgba.length < plane * 4 ||
    denoisedRgba.length < plane * 4 ||
    alphaMap.length < plane
  ) {
    return out;
  }

  const softMask =
    precomputedSoftMask && precomputedSoftMask.length === plane
      ? precomputedSoftMask
      : precomputeFdncnnBlendMask(alphaMap, width, height, strength);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const w = softMask[idx];
      if (w <= 0.005) continue;
      // Preserve very strong scene edges (Sobel > 120) at reduced blend weight
      const lL =
        0.2126 * baseRgba[(row + clamp(x - 1, 0, width - 1)) * 4] +
        0.7152 * baseRgba[(row + clamp(x - 1, 0, width - 1)) * 4 + 1] +
        0.0722 * baseRgba[(row + clamp(x - 1, 0, width - 1)) * 4 + 2];
      const lR =
        0.2126 * baseRgba[(row + clamp(x + 1, 0, width - 1)) * 4] +
        0.7152 * baseRgba[(row + clamp(x + 1, 0, width - 1)) * 4 + 1] +
        0.0722 * baseRgba[(row + clamp(x + 1, 0, width - 1)) * 4 + 2];
      const lU =
        0.2126 * baseRgba[(clamp(y - 1, 0, height - 1) * width + x) * 4] +
        0.7152 * baseRgba[(clamp(y - 1, 0, height - 1) * width + x) * 4 + 1] +
        0.0722 * baseRgba[(clamp(y - 1, 0, height - 1) * width + x) * 4 + 2];
      const lD =
        0.2126 * baseRgba[(clamp(y + 1, 0, height - 1) * width + x) * 4] +
        0.7152 * baseRgba[(clamp(y + 1, 0, height - 1) * width + x) * 4 + 1] +
        0.0722 * baseRgba[(clamp(y + 1, 0, height - 1) * width + x) * 4 + 2];
      const edgeMag = Math.hypot(lR - lL, lD - lU);
      const structFactor = 1 - clamp((edgeMag - 42) / 110, 0, 0.72);
      const effW = w * structFactor;
      const p = idx * 4;
      out[p] = Math.round(clamp(baseRgba[p] * (1 - effW) + denoisedRgba[p] * effW, 0, 255));
      out[p + 1] = Math.round(clamp(baseRgba[p + 1] * (1 - effW) + denoisedRgba[p + 1] * effW, 0, 255));
      out[p + 2] = Math.round(clamp(baseRgba[p + 2] * (1 - effW) + denoisedRgba[p + 2] * effW, 0, 255));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Minimal runtime-safe WebGPU interfaces (avoids requiring @webgpu/types)
// ---------------------------------------------------------------------------
interface GpuBufferLike {
  mapAsync(mode: number): Promise<void>;
  getMappedRange(offset?: number, size?: number): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}
interface GpuCommandEncoderLike {
  beginComputePass(): {
    setPipeline(pipeline: unknown): void;
    setBindGroup(index: number, bindGroup: unknown): void;
    dispatchWorkgroups(x: number, y?: number, z?: number): void;
    end(): void;
  };
  copyBufferToBuffer(src: GpuBufferLike, srcOff: number, dst: GpuBufferLike, dstOff: number, size: number): void;
  finish(): unknown;
}
interface GpuDeviceLike {
  createShaderModule(desc: { code: string }): unknown;
  createComputePipeline(desc: { layout: 'auto'; compute: { module: unknown; entryPoint: string } }): {
    getBindGroupLayout(index: number): unknown;
  };
  createBuffer(desc: { size: number; usage: number }): GpuBufferLike;
  createBindGroup(desc: {
    layout: unknown;
    entries: Array<{ binding: number; resource: { buffer: GpuBufferLike } }>;
  }): unknown;
  createCommandEncoder(): GpuCommandEncoderLike;
  pushErrorScope?: (filter: 'validation' | 'out-of-memory' | 'internal') => void;
  popErrorScope?: () => Promise<unknown | null>;
  queue: {
    writeBuffer(buffer: GpuBufferLike, offset: number, data: ArrayBufferView): void;
    submit(commands: unknown[]): void;
  };
  destroy?: () => void;
}
interface GpuAdapterLike {
  features?: { has(name: string): boolean };
  requestDevice(desc?: { requiredFeatures?: string[] }): Promise<GpuDeviceLike>;
}
interface GpuNavigatorLike {
  gpu?: {
    requestAdapter(opts?: { powerPreference?: string }): Promise<GpuAdapterLike | null>;
  };
}

const GPU_USAGE_MAP_READ = 0x0001;
const GPU_USAGE_COPY_SRC = 0x0004;
const GPU_USAGE_COPY_DST = 0x0008;
const GPU_USAGE_UNIFORM = 0x0040;
const GPU_USAGE_STORAGE = 0x0080;
const GPU_MAP_MODE_READ = 0x0001;

/**
 * Generates the V2 double-tiled (inShared + wShared) column-major vec4 FMA Conv3x3 WGSL kernel:
 *  - Workgroup (4, 4, 8) = 128 threads covering a 16x8 spatial tile x 32 output channels.
 *  - Each thread computes a 4x2 pixel micro-tile (8 pixels) x 4 output channels (1 vec4),
 *    yielding 32 FMAs per SLM weight load with zero global storage reads inside the inner loop.
 *  - Cooperative coalesced SLM tiles (IG_TILE = 2, strictly <= 16 KB guaranteed WebGPU limit):
 *      - inShared: 2 * 180 = 360 vec4 (2.88 KB f16 / 5.76 KB f32)
 *      - wShared : 2 * 288 = 576 vec4 (4.61 KB f16 / 9.22 KB f32)
 *      - Total   : 7.49 KB (f16) / 14.98 KB (f32) <= 16.38 KB.
 *  - Pure vec4 FMA (4 parallel FMAs/op, zero horizontal dot() reductions). In f16 mode,
 *    accumulates each ky row (12 terms) in native 2x-rate vec4<f16> FMA before flushing
 *    once per ky to vec4<f32> (MAE ~ 0.62 gray levels vs pure FP32, zero overflow).
 *  - Supports multi-frame batching (batchSize frames per dispatch) in one ComputePass.
 */
export function buildTiledFdncnnWgsl(useF16: boolean): string {
  const scalar = useF16 ? 'f16' : 'f32';
  const accVec = useF16 ? 'vec4<f16>' : 'vec4<f32>';
  const castOut = (acc: string) => (useF16 ? `vec4<f16>(${acc})` : acc);
  const fmaBlock = (accVar: string, pxExpr: string) => `
            v = inShared[${pxExpr}];
            ${accVar} = fma(vec4<${scalar}>(v.x), w0, ${accVar});
            ${accVar} = fma(vec4<${scalar}>(v.y), w1, ${accVar});
            ${accVar} = fma(vec4<${scalar}>(v.z), w2, ${accVar});
            ${accVar} = fma(vec4<${scalar}>(v.w), w3, ${accVar});`;

  const kyInner = useF16
    ? `        for (var ky: u32 = 0u; ky < 3u; ky = ky + 1u) {
          let rowTop = sharedBase + ky * HALO_W;
          let rowBot = rowTop + HALO_W;
          let wRowBase = wOgBase + ky * 12u;
          var t00 = ${accVec}(0.0);
          var t01 = ${accVec}(0.0);
          var t02 = ${accVec}(0.0);
          var t03 = ${accVec}(0.0);
          var t10 = ${accVec}(0.0);
          var t11 = ${accVec}(0.0);
          var t12 = ${accVec}(0.0);
          var t13 = ${accVec}(0.0);
          for (var kx: u32 = 0u; kx < 3u; kx = kx + 1u) {
            let wOff = wRowBase + kx * 4u;
            let w0 = wShared[wOff + 0u];
            let w1 = wShared[wOff + 1u];
            let w2 = wShared[wOff + 2u];
            let w3 = wShared[wOff + 3u];
            var v: vec4<${scalar}>;
${fmaBlock('t00', 'rowTop + kx + 0u')}
${fmaBlock('t01', 'rowTop + kx + 1u')}
${fmaBlock('t02', 'rowTop + kx + 2u')}
${fmaBlock('t03', 'rowTop + kx + 3u')}
${fmaBlock('t10', 'rowBot + kx + 0u')}
${fmaBlock('t11', 'rowBot + kx + 1u')}
${fmaBlock('t12', 'rowBot + kx + 2u')}
${fmaBlock('t13', 'rowBot + kx + 3u')}
          }
          a00 += vec4<f32>(t00);
          a01 += vec4<f32>(t01);
          a02 += vec4<f32>(t02);
          a03 += vec4<f32>(t03);
          a10 += vec4<f32>(t10);
          a11 += vec4<f32>(t11);
          a12 += vec4<f32>(t12);
          a13 += vec4<f32>(t13);
        }`
    : `        for (var ky: u32 = 0u; ky < 3u; ky = ky + 1u) {
          let rowTop = sharedBase + ky * HALO_W;
          let rowBot = rowTop + HALO_W;
          let wRowBase = wOgBase + ky * 12u;
          for (var kx: u32 = 0u; kx < 3u; kx = kx + 1u) {
            let wOff = wRowBase + kx * 4u;
            let w0 = wShared[wOff + 0u];
            let w1 = wShared[wOff + 1u];
            let w2 = wShared[wOff + 2u];
            let w3 = wShared[wOff + 3u];
            var v: vec4<${scalar}>;
${fmaBlock('a00', 'rowTop + kx + 0u')}
${fmaBlock('a01', 'rowTop + kx + 1u')}
${fmaBlock('a02', 'rowTop + kx + 2u')}
${fmaBlock('a03', 'rowTop + kx + 3u')}
${fmaBlock('a10', 'rowBot + kx + 0u')}
${fmaBlock('a11', 'rowBot + kx + 1u')}
${fmaBlock('a12', 'rowBot + kx + 2u')}
${fmaBlock('a13', 'rowBot + kx + 3u')}
          }
        }`;

  return `${useF16 ? 'enable f16;\n' : ''}struct Params {
  width: u32,
  height: u32,
  inGroups: u32,
  outGroups: u32,
  outChunks: u32,
  batchSize: u32,
  relu: u32,
  pad0: u32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> inputBuf: array<vec4<${scalar}>>;
@group(0) @binding(2) var<storage, read> weights: array<vec4<${scalar}>>;
@group(0) @binding(3) var<storage, read> biases: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> outputBuf: array<vec4<${scalar}>>;

const HALO_W: u32 = 18u;
const HALO_PLANE: u32 = 180u;
const W_STRIDE_IG: u32 = 288u;
const IG_TILE: u32 = 2u;

var<workgroup> inShared: array<vec4<${scalar}>, 360>;
var<workgroup> wShared: array<vec4<${scalar}>, 576>;

@compute @workgroup_size(4, 4, 8)
fn main(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let tileX = wid.x * 16u;
  let tileY = wid.y * 8u;
  let b = wid.z / params.outChunks;
  let ogChunk = wid.z - b * params.outChunks;
  let og = ogChunk * 8u + lid.z;

  let lx = lid.x;
  let ly = lid.y;
  let lz = lid.z;
  let tid = lz * 16u + ly * 4u + lx;

  let iw = i32(params.width);
  let ih = i32(params.height);
  let plane = params.width * params.height;
  let bInBase = b * params.inGroups;

  let validOg = og < params.outGroups;
  let safeOg = select(0u, og, validOg);

  var a00 = biases[safeOg];
  var a01 = a00;
  var a02 = a00;
  var a03 = a00;
  var a10 = a00;
  var a11 = a00;
  var a12 = a00;
  var a13 = a00;

  let localSharedOffset = (ly * 2u) * HALO_W + (lx * 4u);
  let wChunkBase = ogChunk * params.inGroups;

  for (var igBase: u32 = 0u; igBase < params.inGroups; igBase = igBase + IG_TILE) {
    let igChunk = min(IG_TILE, params.inGroups - igBase);
    let totalInLoads = igChunk * HALO_PLANE;

    for (var loadIdx: u32 = tid; loadIdx < totalInLoads; loadIdx = loadIdx + 128u) {
      let subIg = loadIdx / HALO_PLANE;
      let pix = loadIdx - subIg * HALO_PLANE;
      let hy = pix / HALO_W;
      let hx = pix - hy * HALO_W;
      let gx = i32(tileX) + i32(hx) - 1;
      let gy = i32(tileY) + i32(hy) - 1;
      var val = vec4<${scalar}>(0.0);
      if (gx >= 0 && gx < iw && gy >= 0 && gy < ih) {
        let gIdx = ((bInBase + igBase + subIg) * params.height + u32(gy)) * params.width + u32(gx);
        val = inputBuf[gIdx];
      }
      inShared[loadIdx] = val;
    }

    let totalWLoads = igChunk * W_STRIDE_IG;
    let wGlobalBase = (wChunkBase + igBase) * W_STRIDE_IG;
    for (var wIdx: u32 = tid; wIdx < totalWLoads; wIdx = wIdx + 128u) {
      wShared[wIdx] = weights[wGlobalBase + wIdx];
    }

    workgroupBarrier();

    if (validOg) {
      for (var subIg: u32 = 0u; subIg < igChunk; subIg = subIg + 1u) {
        let sharedBase = subIg * HALO_PLANE + localSharedOffset;
        let wOgBase = subIg * W_STRIDE_IG + lz * 36u;
${kyInner}
      }
    }

    workgroupBarrier();
  }

  if (!validOg) {
    return;
  }

  if (params.relu != 0u) {
    let z = vec4<f32>(0.0);
    a00 = max(a00, z);
    a01 = max(a01, z);
    a02 = max(a02, z);
    a03 = max(a03, z);
    a10 = max(a10, z);
    a11 = max(a11, z);
    a12 = max(a12, z);
    a13 = max(a13, z);
  }

  let x0 = tileX + lx * 4u;
  let y0 = tileY + ly * 2u;
  let y1 = y0 + 1u;
  let outBase = (b * params.outGroups + og) * plane;

  if (y0 < params.height) {
    let row0 = outBase + y0 * params.width;
    if (x0 < params.width) { outputBuf[row0 + x0] = ${castOut('a00')}; }
    if (x0 + 1u < params.width) { outputBuf[row0 + x0 + 1u] = ${castOut('a01')}; }
    if (x0 + 2u < params.width) { outputBuf[row0 + x0 + 2u] = ${castOut('a02')}; }
    if (x0 + 3u < params.width) { outputBuf[row0 + x0 + 3u] = ${castOut('a03')}; }
  }
  if (y1 < params.height) {
    let row1 = outBase + y1 * params.width;
    if (x0 < params.width) { outputBuf[row1 + x0] = ${castOut('a10')}; }
    if (x0 + 1u < params.width) { outputBuf[row1 + x0 + 1u] = ${castOut('a11')}; }
    if (x0 + 2u < params.width) { outputBuf[row1 + x0 + 2u] = ${castOut('a12')}; }
    if (x0 + 3u < params.width) { outputBuf[row1 + x0 + 3u] = ${castOut('a13')}; }
  }
}
`;
}

async function createWebGpuFdncnnSession(
  layers: ReadonlyArray<FdncnnLayerWeights>,
): Promise<FdncnnGpuSession | null> {
  const gpuNav = typeof navigator !== 'undefined' ? (navigator as unknown as GpuNavigatorLike) : null;
  if (!gpuNav?.gpu) return null;
  const adapter = await gpuNav.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;

  const adapterHasF16 = Boolean(adapter.features?.has('shader-f16'));
  let useF16 = false;
  let device: GpuDeviceLike;

  if (adapterHasF16) {
    try {
      device = await adapter.requestDevice({ requiredFeatures: ['shader-f16'] });
      useF16 = true;
    } catch {
      device = await adapter.requestDevice();
      useF16 = false;
    }
  } else {
    device = await adapter.requestDevice();
  }

  const buildPipelineForPrecision = async (
    targetDevice: GpuDeviceLike,
    f16Mode: boolean,
  ): Promise<{ getBindGroupLayout(index: number): unknown } | null> => {
    targetDevice.pushErrorScope?.('validation');
    const shader = targetDevice.createShaderModule({ code: buildTiledFdncnnWgsl(f16Mode) });
    const built = targetDevice.createComputePipeline({
      layout: 'auto',
      compute: { module: shader, entryPoint: 'main' },
    });
    const validationErr = targetDevice.popErrorScope ? await targetDevice.popErrorScope() : null;
    if (validationErr) return null;
    return built;
  };

  let pipeline = await buildPipelineForPrecision(device, useF16);
  if (!pipeline && useF16) {
    // Gracefully fall back to tiled FP32 if a driver fails shader-f16 validation
    useF16 = false;
    pipeline = await buildPipelineForPrecision(device, false);
  }
  if (!pipeline) {
    device.destroy?.();
    return null;
  }

  const bindGroupLayout = pipeline.getBindGroupLayout(0);
  const elemBytes = useF16 ? 2 : 4;
  const vec4Bytes = elemBytes * 4;

  const packedLayers = getOrPackTiledLayers(layers, useF16);
  const layerGpuBuffers = packedLayers.map((packed) => {
    const wData = useF16 ? packed.weightsF16! : packed.weightsF32!;
    const wBuf = device.createBuffer({
      size: Math.max(16, wData.byteLength),
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
    });
    device.queue.writeBuffer(wBuf, 0, wData);

    const bBuf = device.createBuffer({
      size: Math.max(16, packed.biasVec4.byteLength),
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
    });
    device.queue.writeBuffer(bBuf, 0, packed.biasVec4);

    const pBuf = device.createBuffer({
      size: 32,
      usage: GPU_USAGE_UNIFORM | GPU_USAGE_COPY_DST,
    });
    return { packed, wBuf, bBuf, pBuf };
  });

  let allocatedW = 0;
  let allocatedH = 0;
  let allocatedMaxBatch = 0;
  let lastWrittenBatch = 0;
  let pingBuf: GpuBufferLike | null = null;
  let pongBuf: GpuBufferLike | null = null;
  let readbackBuf: GpuBufferLike | null = null;
  let bindGroups: unknown[] = [];

  const updateLayerParams = (width: number, height: number, batchSize: number) => {
    for (const entry of layerGpuBuffers) {
      const paramsArr = new Uint32Array([
        width,
        height,
        entry.packed.inGroups,
        entry.packed.outGroups,
        entry.packed.outChunks,
        batchSize,
        entry.packed.relu ? 1 : 0,
        0,
      ]);
      device.queue.writeBuffer(entry.pBuf, 0, paramsArr);
    }
    lastWrittenBatch = batchSize;
  };

  const ensureWorkBuffers = (width: number, height: number, batchSize: number) => {
    const needsRealloc =
      width !== allocatedW ||
      height !== allocatedH ||
      batchSize > allocatedMaxBatch ||
      !pingBuf ||
      !pongBuf ||
      !readbackBuf;

    if (needsRealloc) {
      pingBuf?.destroy();
      pongBuf?.destroy();
      readbackBuf?.destroy();

      const nextMaxBatch = Math.max(batchSize, width === allocatedW && height === allocatedH ? allocatedMaxBatch : batchSize);
      const plane = width * height;
      const maxFeatureBytes = nextMaxBatch * 16 * plane * vec4Bytes;
      const outBytes = nextMaxBatch * plane * vec4Bytes;

      pingBuf = device.createBuffer({
        size: Math.max(16, maxFeatureBytes),
        usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
      });
      pongBuf = device.createBuffer({
        size: Math.max(16, maxFeatureBytes),
        usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
      });
      readbackBuf = device.createBuffer({
        size: Math.max(16, outBytes),
        usage: GPU_USAGE_COPY_DST | GPU_USAGE_MAP_READ,
      });

      bindGroups = layerGpuBuffers.map((entry, idx) => {
        const src = idx % 2 === 0 ? pingBuf! : pongBuf!;
        const dst = idx % 2 === 0 ? pongBuf! : pingBuf!;
        return device.createBindGroup({
          layout: bindGroupLayout,
          entries: [
            { binding: 0, resource: { buffer: entry.pBuf } },
            { binding: 1, resource: { buffer: src } },
            { binding: 2, resource: { buffer: entry.wBuf } },
            { binding: 3, resource: { buffer: entry.bBuf } },
            { binding: 4, resource: { buffer: dst } },
          ],
        });
      });

      allocatedW = width;
      allocatedH = height;
      allocatedMaxBatch = nextMaxBatch;
      updateLayerParams(width, height, batchSize);
    } else if (batchSize !== lastWrittenBatch) {
      updateLayerParams(width, height, batchSize);
    }
  };

  const runBatch = async (
    roiRgbas: ReadonlyArray<Uint8ClampedArray>,
    width: number,
    height: number,
    sigma = 24,
  ): Promise<Uint8ClampedArray[]> => {
    const batchSize = roiRgbas.length;
    if (batchSize === 0) return [];
    ensureWorkBuffers(width, height, batchSize);

    const inputData = useF16
      ? buildFdncnnInputBatchF16(roiRgbas, width, height, sigma)
      : buildFdncnnInputBatchF32(roiRgbas, width, height, sigma);
    device.queue.writeBuffer(pingBuf!, 0, inputData);

    const encoder = device.createCommandEncoder();
    const wgX = Math.ceil(width / 16);
    const wgY = Math.ceil(height / 8);

    // Single compute pass for all 20 layers (WebGPU guarantees implicit UAV/storage barriers between dispatches)
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    for (let idx = 0; idx < layerGpuBuffers.length; idx++) {
      pass.setBindGroup(0, bindGroups[idx]);
      pass.dispatchWorkgroups(wgX, wgY, batchSize * layerGpuBuffers[idx].packed.outChunks);
    }
    pass.end();

    // Layer 19 (0-based, odd) writes into pingBuf!
    const finalBuf = layerGpuBuffers.length % 2 === 0 ? pingBuf! : pongBuf!;
    const outBytes = batchSize * width * height * vec4Bytes;
    encoder.copyBufferToBuffer(finalBuf, 0, readbackBuf!, 0, outBytes);
    device.queue.submit([encoder.finish()]);

    await readbackBuf!.mapAsync(GPU_MAP_MODE_READ);
    const mapped = readbackBuf!.getMappedRange(0, outBytes);
    const copied = mapped.slice(0);
    readbackBuf!.unmap();

    return useF16
      ? convertFdncnnOutputBatchF16ToRgba(new Uint16Array(copied), batchSize, width, height)
      : convertFdncnnOutputBatchF32ToRgba(new Float32Array(copied), batchSize, width, height);
  };

  return {
    backend: 'webgpu-fdncnn',
    precision: useF16 ? 'f16' : 'f32',
    async denoiseRoi(roiRgba, width, height, sigma = 24) {
      const [out] = await runBatch([roiRgba], width, height, sigma);
      return out;
    },
    denoiseRoiBatch: runBatch,
    dispose() {
      pingBuf?.destroy();
      pongBuf?.destroy();
      readbackBuf?.destroy();
      for (const entry of layerGpuBuffers) {
        entry.wBuf.destroy();
        entry.bBuf.destroy();
        entry.pBuf.destroy();
      }
      device.destroy?.();
    },
  };
}

// ---------------------------------------------------------------------------
// WebGL2 RGBA32F Tiled 4x4 (16 tiles x 4 channels = 64 channels) Fallback
// ---------------------------------------------------------------------------
const WEBGL2_VS = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const WEBGL2_FS = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_input;
uniform sampler2D u_weights;
uniform sampler2D u_bias;
uniform ivec2 u_size;
uniform int u_inGroups;
uniform int u_outGroups;
uniform int u_relu;

out vec4 o_color;

void main() {
  ivec2 fc = ivec2(gl_FragCoord.xy);
  int W = u_size.x;
  int H = u_size.y;
  int tx = fc.x / W;
  int ty = fc.y / H;
  int og = ty * 4 + tx;
  if (og >= u_outGroups) {
    o_color = vec4(0.0);
    return;
  }
  int px = fc.x - tx * W;
  int py = fc.y - ty * H;
  int oc0 = og * 4;
  vec4 acc = texelFetch(u_bias, ivec2(og, 0), 0);

  for (int ig = 0; ig < 16; ig++) {
    if (ig >= u_inGroups) break;
    int itx = ig & 3;
    int ity = ig >> 2;
    int tileOx = itx * W;
    int tileOy = ity * H;
    int wColBase = ig * 9;
    for (int ky = -1; ky <= 1; ky++) {
      int sy = py + ky;
      if (sy < 0 || sy >= H) continue;
      int wy = (ky + 1) * 3;
      for (int kx = -1; kx <= 1; kx++) {
        int sx = px + kx;
        if (sx < 0 || sx >= W) continue;
        vec4 inVal = texelFetch(u_input, ivec2(tileOx + sx, tileOy + sy), 0);
        int wCol = wColBase + wy + (kx + 1);
        acc.r += dot(inVal, texelFetch(u_weights, ivec2(wCol, oc0), 0));
        acc.g += dot(inVal, texelFetch(u_weights, ivec2(wCol, oc0 + 1), 0));
        acc.b += dot(inVal, texelFetch(u_weights, ivec2(wCol, oc0 + 2), 0));
        acc.a += dot(inVal, texelFetch(u_weights, ivec2(wCol, oc0 + 3), 0));
      }
    }
  }
  if (u_relu != 0) {
    acc = max(acc, vec4(0.0));
  }
  o_color = acc;
}
`;

function compileGlShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('WebGL2 createShader failed.');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`WebGL2 shader compile error: ${info}`);
  }
  return sh;
}

function createWebGl2FdncnnSession(
  layers: ReadonlyArray<FdncnnLayerWeights>,
): FdncnnGpuSession | null {
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') return null;
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(16, 16)
      : document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  }) as WebGL2RenderingContext | null;
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float')) return null;

  const vs = compileGlShader(gl, gl.VERTEX_SHADER, WEBGL2_VS);
  const fs = compileGlShader(gl, gl.FRAGMENT_SHADER, WEBGL2_FS);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const quadBuf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const createFloatTex = (w: number, h: number, data: Float32Array | null): WebGLTexture => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
    return tex;
  };

  // Pack each layer's weights into RGBA32F texture: width = inGroups * 9, height = outGroups * 4
  const layerTextures = layers.map((layer) => {
    const inGroups = Math.ceil(layer.inCh / 4);
    const outGroups = Math.ceil(layer.outCh / 4);
    const outPadded = outGroups * 4;
    const wCols = inGroups * 9;
    const wData = new Float32Array(wCols * outPadded * 4);
    for (let oc = 0; oc < layer.outCh; oc++) {
      for (let ic = 0; ic < layer.inCh; ic++) {
        const ig = ic >> 2;
        const icSub = ic & 3;
        const srcBase = (oc * layer.inCh + ic) * 9;
        for (let k = 0; k < 9; k++) {
          const col = ig * 9 + k;
          wData[(oc * wCols + col) * 4 + icSub] = layer.weights[srcBase + k];
        }
      }
    }
    const bData = new Float32Array(outPadded);
    bData.set(layer.bias);
    return {
      inGroups,
      outGroups,
      relu: layer.relu ? 1 : 0,
      wTex: createFloatTex(wCols, outPadded, wData),
      bTex: createFloatTex(outGroups, 1, bData),
    };
  });

  const uInput = gl.getUniformLocation(program, 'u_input');
  const uWeights = gl.getUniformLocation(program, 'u_weights');
  const uBias = gl.getUniformLocation(program, 'u_bias');
  const uSize = gl.getUniformLocation(program, 'u_size');
  const uInGroups = gl.getUniformLocation(program, 'u_inGroups');
  const uOutGroups = gl.getUniformLocation(program, 'u_outGroups');
  const uRelu = gl.getUniformLocation(program, 'u_relu');

  let allocW = 0;
  let allocH = 0;
  let pingTex: WebGLTexture | null = null;
  let pongTex: WebGLTexture | null = null;
  let pingFbo: WebGLFramebuffer | null = null;
  let pongFbo: WebGLFramebuffer | null = null;

  const ensureTargets = (width: number, height: number) => {
    if (width === allocW && height === allocH && pingTex && pongTex && pingFbo && pongFbo) return;
    if (pingTex) gl.deleteTexture(pingTex);
    if (pongTex) gl.deleteTexture(pongTex);
    if (pingFbo) gl.deleteFramebuffer(pingFbo);
    if (pongFbo) gl.deleteFramebuffer(pongFbo);
    const tw = width * 4;
    const th = height * 4;
    canvas.width = tw;
    canvas.height = th;
    pingTex = createFloatTex(tw, th, null);
    pongTex = createFloatTex(tw, th, null);
    pingFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pingFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pingTex, 0);
    pongFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pongFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pongTex, 0);
    allocW = width;
    allocH = height;
  };

  const runSingleWebGl2 = async (
    roiRgba: Uint8ClampedArray,
    width: number,
    height: number,
    sigma = 24,
  ): Promise<Uint8ClampedArray> => {
    ensureTargets(width, height);
    const sigmaNorm = clamp(sigma, 0, 150) / 255;
    // Upload input [R, G, B, sigma] into tile (0, 0) of pingTex
    const tile0 = new Float32Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const p = i * 4;
      tile0[p] = roiRgba[p] / 255;
      tile0[p + 1] = roiRgba[p + 1] / 255;
      tile0[p + 2] = roiRgba[p + 2] / 255;
      tile0[p + 3] = sigmaNorm;
    }
    gl.bindTexture(gl.TEXTURE_2D, pingTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, tile0);

    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform1i(uInput, 0);
    gl.uniform1i(uWeights, 1);
    gl.uniform1i(uBias, 2);
    gl.uniform2i(uSize, width, height);

    for (let idx = 0; idx < layerTextures.length; idx++) {
      const lt = layerTextures[idx];
      const srcTex = idx % 2 === 0 ? pingTex! : pongTex!;
      const dstFbo = idx % 2 === 0 ? pongFbo! : pingFbo!;
      const outCols = Math.min(4, lt.outGroups);
      const outRows = Math.ceil(lt.outGroups / 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
      gl.viewport(0, 0, width * outCols, height * outRows);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, lt.wTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, lt.bTex);

      gl.uniform1i(uInGroups, lt.inGroups);
      gl.uniform1i(uOutGroups, lt.outGroups);
      gl.uniform1i(uRelu, lt.relu);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    const finalFbo = layerTextures.length % 2 === 0 ? pingFbo! : pongFbo!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, finalFbo);
    const outFloat = new Float32Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, outFloat);

    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const p = i * 4;
      rgba[p] = Math.round(clamp(outFloat[p], 0, 1) * 255);
      rgba[p + 1] = Math.round(clamp(outFloat[p + 1], 0, 1) * 255);
      rgba[p + 2] = Math.round(clamp(outFloat[p + 2], 0, 1) * 255);
      rgba[p + 3] = 255;
    }
    return rgba;
  };

  return {
    backend: 'webgl2-fdncnn',
    precision: 'f32',
    denoiseRoi: runSingleWebGl2,
    async denoiseRoiBatch(roiRgbas, width, height, sigma = 24) {
      const out: Uint8ClampedArray[] = new Array(roiRgbas.length);
      for (let i = 0; i < roiRgbas.length; i++) {
        out[i] = await runSingleWebGl2(roiRgbas[i], width, height, sigma);
      }
      return out;
    },
    dispose() {
      if (pingTex) gl.deleteTexture(pingTex);
      if (pongTex) gl.deleteTexture(pongTex);
      if (pingFbo) gl.deleteFramebuffer(pingFbo);
      if (pongFbo) gl.deleteFramebuffer(pongFbo);
      for (const lt of layerTextures) {
        gl.deleteTexture(lt.wTex);
        gl.deleteTexture(lt.bTex);
      }
      gl.deleteBuffer(quadBuf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    },
  };
}

function resolveWeightsUrl(customUrl?: string): string {
  if (customUrl) return customUrl;
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(DEFAULT_WEIGHTS_PATH);
  }
  return `./${DEFAULT_WEIGHTS_PATH}`;
}

export async function loadFdncnnWeights(weightsUrl?: string): Promise<FdncnnLayerWeights[]> {
  if (!cachedLayersPromise || weightsUrl) {
    const loader = (async () => {
      const resp = await fetch(resolveWeightsUrl(weightsUrl));
      if (!resp.ok) {
        throw new Error(`Failed to load FDnCNN weights (HTTP ${resp.status}).`);
      }
      return parseFdncnnWeights(await resp.arrayBuffer());
    })();
    if (!weightsUrl) {
      cachedLayersPromise = loader.catch((err) => {
        cachedLayersPromise = null;
        throw err;
      });
      return cachedLayersPromise;
    }
    return loader;
  }
  return cachedLayersPromise;
}

/**
 * Creates a native GPU FDnCNN denoising session (WebGPU first, WebGL2 fallback).
 * Returns null gracefully if GPU acceleration or weight assets are unavailable.
 */
export async function createFdncnnGpuSession(options?: {
  weightsUrl?: string;
  preferBackend?: FdncnnBackendId;
}): Promise<FdncnnGpuSession | null> {
  try {
    const layers = await loadFdncnnWeights(options?.weightsUrl);
    if (options?.preferBackend !== 'webgl2-fdncnn') {
      try {
        const webgpu = await createWebGpuFdncnnSession(layers);
        if (webgpu) return webgpu;
      } catch {
        // Fall through to WebGL2 backend.
      }
    }
    try {
      return createWebGl2FdncnnSession(layers);
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}
