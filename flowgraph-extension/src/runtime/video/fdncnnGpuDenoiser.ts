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
  /** Runs 20-layer FDnCNN on an RGBA ROI patch and returns a new RGBA Uint8ClampedArray of the same size. */
  denoiseRoi(roiRgba: Uint8ClampedArray, width: number, height: number, sigma?: number): Promise<Uint8ClampedArray>;
  dispose(): void;
}

const MAGIC = 0x4e574746; // 'FGWN'
const VERSION = 1;
const DEFAULT_WEIGHTS_PATH = 'watermark-engine/fdncnn-color-fp16.bin';

let cachedLayersPromise: Promise<FdncnnLayerWeights[]> | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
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
  const softMask = new Float32Array(plane);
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
  queue: {
    writeBuffer(buffer: GpuBufferLike, offset: number, data: ArrayBufferView): void;
    submit(commands: unknown[]): void;
  };
  destroy?: () => void;
}
interface GpuNavigatorLike {
  gpu?: {
    requestAdapter(opts?: { powerPreference?: string }): Promise<{
      requestDevice(): Promise<GpuDeviceLike>;
    } | null>;
  };
}

const GPU_USAGE_MAP_READ = 0x0001;
const GPU_USAGE_COPY_SRC = 0x0004;
const GPU_USAGE_COPY_DST = 0x0008;
const GPU_USAGE_UNIFORM = 0x0040;
const GPU_USAGE_STORAGE = 0x0080;
const GPU_MAP_MODE_READ = 0x0001;

const FDNCNN_WGSL = `
struct Params {
  width: u32,
  height: u32,
  inCh: u32,
  outCh: u32,
  relu: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> inputBuf: array<f32>;
@group(0) @binding(2) var<storage, read> weights: array<f32>;
@group(0) @binding(3) var<storage, read> biases: array<f32>;
@group(0) @binding(4) var<storage, read_write> outputBuf: array<f32>;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let x = gid.x;
  let y = gid.y;
  let oc = gid.z;
  if (x >= params.width || y >= params.height || oc >= params.outCh) {
    return;
  }
  let plane = params.width * params.height;
  let inCh = params.inCh;
  var sum: f32 = biases[oc];
  let wOcBase = oc * inCh * 9u;
  let ix = i32(x);
  let iy = i32(y);
  let iw = i32(params.width);
  let ih = i32(params.height);
  for (var ic: u32 = 0u; ic < inCh; ic = ic + 1u) {
    let inBase = ic * plane;
    let wBase = wOcBase + ic * 9u;
    for (var ky: i32 = -1; ky <= 1; ky = ky + 1) {
      let sy = iy + ky;
      if (sy < 0 || sy >= ih) {
        continue;
      }
      let rowOff = inBase + u32(sy) * params.width;
      let wy = u32(ky + 1) * 3u;
      for (var kx: i32 = -1; kx <= 1; kx = kx + 1) {
        let sx = ix + kx;
        if (sx < 0 || sx >= iw) {
          continue;
        }
        sum = sum + inputBuf[rowOff + u32(sx)] * weights[wBase + wy + u32(kx + 1)];
      }
    }
  }
  if (params.relu != 0u) {
    sum = max(0.0, sum);
  }
  outputBuf[oc * plane + y * params.width + x] = sum;
}
`;

async function createWebGpuFdncnnSession(
  layers: ReadonlyArray<FdncnnLayerWeights>,
): Promise<FdncnnGpuSession | null> {
  const gpuNav = typeof navigator !== 'undefined' ? (navigator as unknown as GpuNavigatorLike) : null;
  if (!gpuNav?.gpu) return null;
  const adapter = await gpuNav.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;
  const device = await adapter.requestDevice();

  const shader = device.createShaderModule({ code: FDNCNN_WGSL });
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module: shader, entryPoint: 'main' },
  });
  const bindGroupLayout = pipeline.getBindGroupLayout(0);

  const layerGpuBuffers = layers.map((layer) => {
    const wBuf = device.createBuffer({
      size: Math.max(16, layer.weights.byteLength),
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
    });
    device.queue.writeBuffer(wBuf, 0, layer.weights);

    const bBuf = device.createBuffer({
      size: Math.max(16, layer.bias.byteLength),
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
    });
    device.queue.writeBuffer(bBuf, 0, layer.bias);

    const pBuf = device.createBuffer({
      size: 32,
      usage: GPU_USAGE_UNIFORM | GPU_USAGE_COPY_DST,
    });
    return { layer, wBuf, bBuf, pBuf };
  });

  let allocatedW = 0;
  let allocatedH = 0;
  let pingBuf: GpuBufferLike | null = null;
  let pongBuf: GpuBufferLike | null = null;
  let readbackBuf: GpuBufferLike | null = null;
  let bindGroups: unknown[] = [];

  const ensureWorkBuffers = (width: number, height: number) => {
    if (width === allocatedW && height === allocatedH && pingBuf && pongBuf && readbackBuf) {
      return;
    }
    pingBuf?.destroy();
    pongBuf?.destroy();
    readbackBuf?.destroy();

    const maxPlaneBytes = width * height * 64 * 4;
    const outBytes = width * height * 3 * 4;
    pingBuf = device.createBuffer({
      size: maxPlaneBytes,
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
    });
    pongBuf = device.createBuffer({
      size: maxPlaneBytes,
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
    });
    readbackBuf = device.createBuffer({
      size: outBytes,
      usage: GPU_USAGE_COPY_DST | GPU_USAGE_MAP_READ,
    });

    bindGroups = layerGpuBuffers.map((entry, idx) => {
      const paramsArr = new Uint32Array([
        width,
        height,
        entry.layer.inCh,
        entry.layer.outCh,
        entry.layer.relu ? 1 : 0,
        0,
        0,
        0,
      ]);
      device.queue.writeBuffer(entry.pBuf, 0, paramsArr);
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
  };

  return {
    backend: 'webgpu-fdncnn',
    async denoiseRoi(roiRgba, width, height, sigma = 24) {
      ensureWorkBuffers(width, height);
      const inputChw = buildFdncnnInputChw(roiRgba, width, height, sigma);
      device.queue.writeBuffer(pingBuf!, 0, inputChw);

      const encoder = device.createCommandEncoder();
      const wgX = Math.ceil(width / 8);
      const wgY = Math.ceil(height / 8);
      for (let idx = 0; idx < layerGpuBuffers.length; idx++) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroups[idx]);
        pass.dispatchWorkgroups(wgX, wgY, layerGpuBuffers[idx].layer.outCh);
        pass.end();
      }

      // Layer 19 (0-based, odd) writes into pingBuf!
      const finalBuf = layerGpuBuffers.length % 2 === 0 ? pingBuf! : pongBuf!;
      const outBytes = width * height * 3 * 4;
      encoder.copyBufferToBuffer(finalBuf, 0, readbackBuf!, 0, outBytes);
      device.queue.submit([encoder.finish()]);

      await readbackBuf!.mapAsync(GPU_MAP_MODE_READ);
      const mapped = readbackBuf!.getMappedRange(0, outBytes);
      const outputChw = new Float32Array(mapped.slice(0));
      readbackBuf!.unmap();

      return convertFdncnnOutputChwToRgba(outputChw, width, height);
    },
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

  return {
    backend: 'webgl2-fdncnn',
    async denoiseRoi(roiRgba, width, height, sigma = 24) {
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
