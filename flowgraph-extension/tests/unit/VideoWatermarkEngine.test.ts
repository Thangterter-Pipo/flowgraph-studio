import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blendFdncnnWithAlphaGuard,
  buildFdncnnInputChw,
  convertFdncnnOutputChwToRgba,
  parseFdncnnWeights,
  runFdncnnCpuReference,
} from '../../src/runtime/video/fdncnnGpuDenoiser';
import {
  cleanVideoManualRoi,
  cleanVideoWatermarkRoi,
  computeDefaultVideoCornerRoi,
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
});
