import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blendFdncnnWithAlphaGuard,
  buildFdncnnInputBatchF16,
  buildFdncnnInputBatchF32,
  buildFdncnnInputChw,
  buildTiledFdncnnWgsl,
  convertFdncnnOutputBatchF16ToRgba,
  convertFdncnnOutputBatchF32ToRgba,
  convertFdncnnOutputChwToRgba,
  float16ToFloat32,
  float32ToFloat16,
  packFdncnnLayerWeightsTiled,
  parseFdncnnWeights,
  runFdncnnCpuReference,
} from '../../src/runtime/video/fdncnnGpuDenoiser';
import {
  buildVideoWatermarkCleanCache,
  cleanVideoManualRoi,
  cleanVideoWatermarkRoi,
  computeDefaultVideoCornerRoi,
  computeSafeFdncnnBatchSize,
  estimateVideoWatermarkAlpha,
} from '../../src/runtime/video/videoWatermarkEngine';

function makeMovingSceneFrames(
  frameCount: number,
  width: number,
  height: number,
): Uint8ClampedArray[] {
  const frames: Uint8ClampedArray[] = [];
  for (let f = 0; f < frameCount; f++) {
    const data = new Uint8ClampedArray(width * height * 4);
    const shiftX = f * 7.3;
    const shiftY = f * 4.1;
    const baseShift = Math.sin(f * 0.41) * 32;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const u = x + shiftX;
        const v = y + shiftY;
        const tex =
          Math.sin(u * 0.09 + v * 0.05) * 28 +
          Math.cos(u * 0.04 - v * 0.11) * 22 +
          Math.sin((u - v) * 0.07) * 16;
        data[idx] = Math.max(10, Math.min(220, Math.round(88 + baseShift + tex)));
        data[idx + 1] = Math.max(10, Math.min(220, Math.round(92 + baseShift * 0.9 + tex * 0.85)));
        data[idx + 2] = Math.max(10, Math.min(220, Math.round(84 + baseShift * 0.8 + tex * 0.7)));
        data[idx + 3] = 255;
      }
    }
    frames.push(data);
  }
  return frames;
}

function buildVeoLikeTextAlpha(roiW: number, roiH: number, ox: number, oy: number, peakAlpha = 0.50): Float32Array {
  const alpha = new Float32Array(roiW * roiH);
  // Crisp 64x26 3-glyph block-letter silhouette mimicking "Veo" (aspect ~2.46)
  const drawRect = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const px = ox + x;
        const py = oy + y;
        if (px >= 0 && py >= 0 && px < roiW && py < roiH) {
          alpha[py * roiW + px] = peakAlpha;
        }
      }
    }
  };
  // Letter 'V' (0..18)
  for (let y = 0; y < 24; y++) {
    const lx = Math.round((y / 24) * 7);
    const rx = 17 - lx;
    drawRect(lx, y, 4, 2);
    drawRect(rx - 3, y, 4, 2);
  }
  // Letter 'e' (24..40)
  drawRect(24, 6, 16, 4);
  drawRect(24, 14, 16, 4);
  drawRect(24, 21, 16, 4);
  drawRect(24, 6, 4, 19);
  drawRect(36, 6, 4, 10);
  // Letter 'o' (45..62)
  drawRect(45, 6, 16, 4);
  drawRect(45, 21, 16, 4);
  drawRect(45, 6, 4, 19);
  drawRect(57, 6, 4, 19);
  return alpha;
}

function buildSparkleAlpha(roiW: number, roiH: number, cx: number, cy: number, radius: number, peakAlpha = 0.45): Float32Array {
  const alpha = new Float32Array(roiW * roiH);
  for (let y = 0; y < roiH; y++) {
    for (let x = 0; x < roiW; x++) {
      const dx = Math.abs((x - cx) / radius);
      const dy = Math.abs((y - cy) / radius);
      const d = Math.pow(dx, 0.55) + Math.pow(dy, 0.55);
      if (d < 1) {
        const edge = Math.min(1, (1 - d) * 6);
        alpha[y * roiW + x] = edge * peakAlpha;
      }
    }
  }
  return alpha;
}

function blendFrames(
  cleanFrames: Uint8ClampedArray[],
  alpha: Float32Array,
  color: [number, number, number] = [255, 255, 255],
): Uint8ClampedArray[] {
  return cleanFrames.map((src) => {
    const out = new Uint8ClampedArray(src);
    for (let i = 0; i < alpha.length; i++) {
      const a = alpha[i];
      if (a <= 0.001) continue;
      const p = i * 4;
      out[p] = Math.round(src[p] * (1 - a) + color[0] * a);
      out[p + 1] = Math.round(src[p + 1] * (1 - a) + color[1] * a);
      out[p + 2] = Math.round(src[p + 2] * (1 - a) + color[2] * a);
    }
    return out;
  });
}

function maskedMae(a: Uint8ClampedArray, b: Uint8ClampedArray, alpha: Float32Array): number {
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] <= 0.05) continue;
    const p = i * 4;
    sum += Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]);
    cnt += 3;
  }
  return sum / Math.max(1, cnt);
}

describe('Native Multi-Frame Video Watermark Engine', () => {
  it('computes safe bottom-right corner ROIs across 720p, 1080p, and 9:16 portrait frames', () => {
    const r720 = computeDefaultVideoCornerRoi(1280, 720);
    expect(r720.x + r720.width).toBe(1280);
    expect(r720.y + r720.height).toBe(720);
    expect(r720.width).toBeGreaterThanOrEqual(240);

    const rPort = computeDefaultVideoCornerRoi(720, 1280);
    expect(rPort.x + rPort.width).toBe(720);
    expect(rPort.y + rPort.height).toBe(1280);
  });

  it('blindly detects and cleanly removes a Veo-like text watermark at an arbitrary corner margin', async () => {
    const W = 180;
    const H = 110;
    const cleanFrames = makeMovingSceneFrames(28, W, H);
    const veoAlpha = buildVeoLikeTextAlpha(W, H, 62, 46, 0.50);
    const markedFrames = blendFrames(cleanFrames, veoAlpha);

    const est = estimateVideoWatermarkAlpha(markedFrames, W, H);
    expect(est.detected).toBe(true);
    expect(est.watermarkKind).toBe('veo-text');
    expect(est.maxAlpha).toBeGreaterThan(0.42);
    expect(est.maxAlpha).toBeLessThan(0.58);
    expect(est.cancelRatio).toBeGreaterThan(0.85);
    expect(est.alphaRoi).toBeDefined();

    const beforeMae = maskedMae(markedFrames[10], cleanFrames[10], veoAlpha);
    expect(beforeMae).toBeGreaterThan(50);

    const cleaned = await cleanVideoWatermarkRoi(markedFrames[10], W, H, est.alphaRoi!, {
      denoiseMode: 'fast',
    });
    const afterMae = maskedMae(cleaned, cleanFrames[10], veoAlpha);
    expect(afterMae).toBeLessThan(6.5);
  });

  it('calibrates alpha gain and cleans soft H.264-style halo on stitched multi-shot gradient scenes', async () => {
    const W = 180;
    const H = 110;
    // Simulate 4 stitched clips (32 frames) with steep vertical dark-to-light gradient + shot cuts
    const cleanFrames: Uint8ClampedArray[] = [];
    for (let f = 0; f < 32; f++) {
      const shot = Math.floor(f / 8);
      const localF = f % 8;
      const data = new Uint8ClampedArray(W * H * 4);
      const shotTint = [0, 26, -18, 14][shot];
      for (let y = 0; y < H; y++) {
        const grad = (H - y) * 0.85; // bright desk above, dark floor below (like stitched classroom scene)
        for (let x = 0; x < W; x++) {
          const idx = (y * W + x) * 4;
          const u = x + shot * 31 + localF * 3.2;
          const v = y + shot * 19 + localF * 1.9;
          const tex = Math.sin(u * 0.08 + v * 0.06) * 20 + Math.cos(u * 0.05 - v * 0.09) * 14;
          data[idx] = Math.max(8, Math.min(220, Math.round(48 + grad + shotTint + tex)));
          data[idx + 1] = Math.max(8, Math.min(220, Math.round(44 + grad * 0.92 + shotTint * 0.8 + tex * 0.9)));
          data[idx + 2] = Math.max(8, Math.min(220, Math.round(38 + grad * 0.82 + shotTint * 0.7 + tex * 0.8)));
          data[idx + 3] = 255;
        }
      }
      cleanFrames.push(data);
    }

    // Soften Veo-like alpha with a 3x3 box pass to mimic H.264 re-encoding halo from Stitch 60 FPS
    const crisp = buildVeoLikeTextAlpha(W, H, 62, 46, 0.52);
    const softAlpha = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += crisp[(y + dy) * W + (x + dx)];
          }
        }
        softAlpha[y * W + x] = sum / 9;
      }
    }
    const markedFrames = blendFrames(cleanFrames, softAlpha);

    const est = estimateVideoWatermarkAlpha(markedFrames, W, H);
    expect(est.detected).toBe(true);
    expect(est.cancelRatio).toBeGreaterThan(0.90);
    expect(est.alphaRoi).toBeDefined();

    const cleaned = await cleanVideoWatermarkRoi(markedFrames[12], W, H, est.alphaRoi!, {
      denoiseMode: 'fast',
    });
    const afterMae = maskedMae(cleaned, cleanFrames[12], softAlpha);
    expect(afterMae).toBeLessThan(5.2);
  });

  it('blindly detects and cleanly removes a Gemini sparkle video watermark', async () => {
    const W = 160;
    const H = 120;
    const cleanFrames = makeMovingSceneFrames(28, W, H);
    const starAlpha = buildSparkleAlpha(W, H, 92, 62, 22, 0.45);
    const markedFrames = blendFrames(cleanFrames, starAlpha);

    const est = estimateVideoWatermarkAlpha(markedFrames, W, H);
    expect(est.detected).toBe(true);
    expect(est.watermarkKind).toBe('gemini-sparkle');
    expect(est.cancelRatio).toBeGreaterThan(0.85);

    const cleaned = await cleanVideoWatermarkRoi(markedFrames[12], W, H, est.alphaRoi!, {
      denoiseMode: 'fast',
    });
    const afterMae = maskedMae(cleaned, cleanFrames[12], starAlpha);
    expect(afterMae).toBeLessThan(5.0);
  });

  it('fails closed on clean moving video and chromatic non-watermark overlays', () => {
    const W = 160;
    const H = 110;
    const cleanFrames = makeMovingSceneFrames(24, W, H);
    const cleanEst = estimateVideoWatermarkAlpha(cleanFrames, W, H);
    expect(cleanEst.detected).toBe(false);

    // Vivid red logo must fail closed (not a white Veo/Gemini overlay)
    const redAlpha = buildVeoLikeTextAlpha(W, H, 54, 42, 0.55);
    const redFrames = blendFrames(cleanFrames, redAlpha, [255, 20, 20]);
    const redEst = estimateVideoWatermarkAlpha(redFrames, W, H);
    expect(redEst.detected).toBe(false);
  });

  it('erases opaque manual-ROI video watermarks while keeping exterior pixels bit-for-bit identical', () => {
    const W = 120;
    const H = 90;
    const clean = makeMovingSceneFrames(1, W, H)[0];
    const marked = new Uint8ClampedArray(clean);
    const mask = new Uint8Array(W * H);
    for (let y = 30; y < 50; y++) {
      for (let x = 40; x < 72; x++) {
        const p = (y * W + x) * 4;
        marked[p] = 250;
        marked[p + 1] = 250;
        marked[p + 2] = 250;
        mask[y * W + x] = 255;
      }
    }
    const cleaned = cleanVideoManualRoi(marked, W, H, mask, null);
    for (let i = 0; i < W * H; i++) {
      if (mask[i] !== 0) continue;
      const p = i * 4;
      expect(cleaned[p]).toBe(marked[p]);
      expect(cleaned[p + 1]).toBe(marked[p + 1]);
      expect(cleaned[p + 2]).toBe(marked[p + 2]);
    }
  });
});

describe('Compact FP16 FDnCNN GPU Denoiser Weights & Guard', () => {
  it('parses the bundled 1.28 MB FP16 20-layer FDnCNN weights and produces valid normalized output', async () => {
    const binPath = resolve('public/watermark-engine/fdncnn-color-fp16.bin');
    const raw = await readFile(binPath);
    expect(raw.byteLength).toBeGreaterThan(1_300_000);
    expect(raw.byteLength).toBeLessThan(1_450_000);

    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const layers = parseFdncnnWeights(ab);
    expect(layers).toHaveLength(20);
    expect(layers[0]).toMatchObject({ outCh: 64, inCh: 4, kH: 3, kW: 3, relu: true });
    expect(layers[10]).toMatchObject({ outCh: 64, inCh: 64, kH: 3, kW: 3, relu: true });
    expect(layers[19]).toMatchObject({ outCh: 3, inCh: 64, kH: 3, kW: 3, relu: false });

    // Run CPU reference on a tiny 6x6 patch to prove weight decoding & conv topology end-to-end
    const patch = new Uint8ClampedArray(6 * 6 * 4);
    for (let i = 0; i < 36; i++) {
      patch[i * 4] = 110;
      patch[i * 4 + 1] = 120;
      patch[i * 4 + 2] = 130;
      patch[i * 4 + 3] = 255;
    }
    const chw = buildFdncnnInputChw(patch, 6, 6, 20);
    const outChw = runFdncnnCpuReference(layers, chw, 6, 6);
    const outRgba = convertFdncnnOutputChwToRgba(outChw, 6, 6);
    expect(outRgba.length).toBe(6 * 6 * 4);
    // Constant mid-gray input should stay close to mid-gray after denoising (not NaN / blown out)
    const centerIdx = (3 * 6 + 3) * 4;
    expect(Math.abs(outRgba[centerIdx] - 110)).toBeLessThan(20);
    expect(Math.abs(outRgba[centerIdx + 1] - 120)).toBeLessThan(20);
    expect(Math.abs(outRgba[centerIdx + 2] - 130)).toBeLessThan(20);
  });

  it('keeps pixels outside the dilated alpha footprint bit-for-bit untouched during AI blend', () => {
    const W = 24;
    const H = 24;
    const base = new Uint8ClampedArray(W * H * 4).fill(90);
    const denoised = new Uint8ClampedArray(W * H * 4).fill(180);
    const alpha = new Float32Array(W * H);
    alpha[12 * W + 12] = 0.5;
    const blended = blendFdncnnWithAlphaGuard(base, denoised, alpha, W, H, 0.85);
    // Corner pixel far from center (12, 12) must remain untouched
    expect(blended[0]).toBe(90);
    expect(blended[1]).toBe(90);
    expect(blended[2]).toBe(90);
    // Center pixel must incorporate denoised value
    expect(blended[(12 * W + 12) * 4]).toBeGreaterThan(120);
  });

  it('encodes/decodes IEEE-754 FP16 accurately and clamps overflows without Inf/NaN', () => {
    const samples = [0, -0, 0.5, -0.5, 1, -1, 2.239, 12.75, 0.0001220703125, -0.03125];
    for (const v of samples) {
      const roundTrip = float16ToFloat32(float32ToFloat16(v));
      expect(Math.abs(roundTrip - v)).toBeLessThanOrEqual(Math.max(1e-4, Math.abs(v) * 1e-3));
    }
    expect(float16ToFloat32(float32ToFloat16(1e9))).toBe(65504);
    expect(float16ToFloat32(float32ToFloat16(-Infinity))).toBe(-65504);
    expect(Number.isNaN(float16ToFloat32(float32ToFloat16(NaN)))).toBe(true);
  });

  it('packs weights and batch tensors so the tiled NC4HW4 shader math matches CPU reference bit-accurately', async () => {
    const binPath = resolve('public/watermark-engine/fdncnn-color-fp16.bin');
    const raw = await readFile(binPath);
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const layers = parseFdncnnWeights(ab);

    const W = 5;
    const H = 5;
    const plane = W * H;
    const makePatch = (seed: number) => {
      const p = new Uint8ClampedArray(plane * 4);
      for (let i = 0; i < plane; i++) {
        p[i * 4] = (i * 37 + seed) % 255;
        p[i * 4 + 1] = (i * 53 + seed * 3) % 255;
        p[i * 4 + 2] = (i * 19 + seed * 7) % 255;
        p[i * 4 + 3] = 255;
      }
      return p;
    };
    const batch = [makePatch(11), makePatch(97)];
    const ref0 = convertFdncnnOutputChwToRgba(
      runFdncnnCpuReference(layers, buildFdncnnInputChw(batch[0], W, H, 24), W, H),
      W,
      H,
    );
    const ref1 = convertFdncnnOutputChwToRgba(
      runFdncnnCpuReference(layers, buildFdncnnInputChw(batch[1], W, H, 24), W, H),
      W,
      H,
    );

    // Simulate exact V2 double-tiled column-major NC4HW4 [outChunks, inGroups, 8, 9, 4, 4] kernel
    const packedLayers = layers.map((l) => packFdncnnLayerWeightsTiled(l, 'both'));
    const runTiledSim = (useF16: boolean): Uint8ClampedArray[] => {
      let cur = useF16
        ? Float32Array.from(buildFdncnnInputBatchF16(batch, W, H, 24), float16ToFloat32)
        : buildFdncnnInputBatchF32(batch, W, H, 24);

      for (const pl of packedLayers) {
        const wSrc = useF16
          ? Float32Array.from(pl.weightsF16!, float16ToFloat32)
          : pl.weightsF32!;
        const nxt = new Float32Array(batch.length * pl.outGroups * plane * 4);
        for (let b = 0; b < batch.length; b++) {
          for (let ogChunk = 0; ogChunk < pl.outChunks; ogChunk++) {
            for (let lz = 0; lz < 8; lz++) {
              const og = ogChunk * 8 + lz;
              if (og >= pl.outGroups) continue;
              for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                  const acc = new Float32Array(4);
                  for (let c = 0; c < 4; c++) acc[c] = pl.biasVec4[og * 4 + c];
                  for (let ig = 0; ig < pl.inGroups; ig++) {
                    const wOgBase = ((ogChunk * pl.inGroups + ig) * 288 + lz * 36) * 4;
                    for (let ky = 0; ky < 3; ky++) {
                      const gy = y + ky - 1;
                      if (gy < 0 || gy >= H) continue;
                      const kyAcc = new Float32Array(4);
                      for (let kx = 0; kx < 3; kx++) {
                        const gx = x + kx - 1;
                        if (gx < 0 || gx >= W) continue;
                        const inIdx = (((b * pl.inGroups + ig) * H + gy) * W + gx) * 4;
                        const wOff = wOgBase + ((ky * 3 + kx) * 4) * 4;
                        for (let s = 0; s < 4; s++) {
                          const vComp = cur[inIdx + s];
                          for (let c = 0; c < 4; c++) {
                            const prod = vComp * wSrc[wOff + s * 4 + c];
                            if (useF16) {
                              kyAcc[c] = float16ToFloat32(
                                float32ToFloat16(kyAcc[c] + float16ToFloat32(float32ToFloat16(prod))),
                              );
                            } else {
                              acc[c] += prod;
                            }
                          }
                        }
                      }
                      if (useF16) {
                        for (let c = 0; c < 4; c++) acc[c] += kyAcc[c];
                      }
                    }
                  }
                  const outIdx = (((b * pl.outGroups + og) * H + y) * W + x) * 4;
                  for (let c = 0; c < 4; c++) {
                    const v = pl.relu ? Math.max(0, acc[c]) : acc[c];
                    nxt[outIdx + c] = useF16 ? float16ToFloat32(float32ToFloat16(v)) : v;
                  }
                }
              }
            }
          }
        }
        cur = nxt;
      }

      if (useF16) {
        const asU16 = Uint16Array.from(cur, float32ToFloat16);
        return convertFdncnnOutputBatchF16ToRgba(asU16, batch.length, W, H);
      }
      return convertFdncnnOutputBatchF32ToRgba(cur, batch.length, W, H);
    };

    const outF32 = runTiledSim(false);
    const outF16 = runTiledSim(true);

    const maxDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let m = 0;
      for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
      return m;
    };
    expect(maxDiff(outF32[0], ref0)).toBe(0);
    expect(maxDiff(outF32[1], ref1)).toBe(0);
    expect(maxDiff(outF16[0], ref0)).toBeLessThanOrEqual(2);
    expect(maxDiff(outF16[1], ref1)).toBeLessThanOrEqual(2);

    // Check V2 double-tiled WGSL shader variants emit valid SLM declarations and pure vec4 FMA
    const wgslF16 = buildTiledFdncnnWgsl(true);
    const wgslF32 = buildTiledFdncnnWgsl(false);
    expect(wgslF16).toContain('enable f16;');
    expect(wgslF16).toContain('var<workgroup> inShared: array<vec4<f16>, 360>;');
    expect(wgslF16).toContain('var<workgroup> wShared: array<vec4<f16>, 576>;');
    expect(wgslF16).toContain('@workgroup_size(4, 4, 8)');
    expect(wgslF16).toContain('fma(vec4<f16>');
    expect(wgslF16).toContain('workgroupBarrier();');
    expect(wgslF32).not.toContain('enable f16;');
    expect(wgslF32).toContain('var<workgroup> inShared: array<vec4<f32>, 360>;');
    expect(wgslF32).toContain('var<workgroup> wShared: array<vec4<f32>, 576>;');
    expect(wgslF32).toContain('fma(vec4<f32>');
  });

  it('produces bit-identical results with static alpha mask cache and computes TDR-safe GPU batch sizes', async () => {
    const W = 120;
    const H = 80;
    const frame = makeMovingSceneFrames(1, W, H)[0];
    const alpha = buildVeoLikeTextAlpha(W, H, 28, 24, 0.48);
    const marked = blendFrames([frame], alpha)[0];

    const uncached = await cleanVideoWatermarkRoi(marked, W, H, alpha, { denoiseMode: 'fast' });
    const cache = buildVideoWatermarkCleanCache(alpha, W, H);
    const cached = await cleanVideoWatermarkRoi(marked, W, H, alpha, { denoiseMode: 'fast', cache });
    expect(cached).toEqual(uncached);

    // 720p Veo tight ROI (~92x54) -> batch 8; 1080p -> capped <= 4; 4K -> capped <= 2
    expect(computeSafeFdncnnBatchSize(92, 54, 1280, 720)).toBe(8);
    expect(computeSafeFdncnnBatchSize(120, 70, 1920, 1080)).toBeLessThanOrEqual(4);
    expect(computeSafeFdncnnBatchSize(200, 120, 3840, 2160)).toBeLessThanOrEqual(2);
    expect(computeSafeFdncnnBatchSize(400, 300, 3840, 2160)).toBe(1);
  });
});
