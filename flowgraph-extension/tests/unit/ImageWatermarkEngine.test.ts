import { describe, expect, it } from 'vitest';
import { createWatermarkEngine } from '@pilio/gemini-watermark-remover/image-data';
import { removeGeminiImageWatermark } from '../../src/runtime/image/imageWatermarkEngine';
import { inpaintMaskedRegionPatchMatch } from '../../src/runtime/image/patchMatchInpaint';

function makeTexturedBackground(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      // Smooth warm wooden/fabric grain similar to real photographic backgrounds
      const wave = Math.sin(x * 0.14 + y * 0.08) * 9 + Math.cos(x * 0.05 - y * 0.13) * 6;
      data[idx] = Math.max(0, Math.min(255, Math.round(62 + wave)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(44 + wave * 0.75)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(30 + wave * 0.55)));
      data[idx + 3] = 255;
    }
  }
  return data;
}

function compositeStarWatermark(
  base: Uint8ClampedArray,
  width: number,
  height: number,
  alphaMap: Float32Array,
  srcSize: number,
  targetSize: number,
  marginRight: number,
  marginBottom: number,
  alphaScale: number,
  color: [number, number, number] = [255, 255, 255],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(base);
  const x0 = width - marginRight - targetSize;
  const y0 = height - marginBottom - targetSize;
  let maxMap = 0;
  for (let i = 0; i < alphaMap.length; i++) {
    if (alphaMap[i] > maxMap) maxMap = alphaMap[i];
  }
  const scale = (srcSize - 1) / Math.max(1, targetSize - 1);

  for (let dy = 0; dy < targetSize; dy++) {
    const sy = dy * scale;
    const sy0 = Math.floor(sy);
    const sy1 = Math.min(srcSize - 1, sy0 + 1);
    const fy = sy - sy0;
    for (let dx = 0; dx < targetSize; dx++) {
      const sx = dx * scale;
      const sx0 = Math.floor(sx);
      const sx1 = Math.min(srcSize - 1, sx0 + 1);
      const fx = sx - sx0;
      const a00 = alphaMap[sy0 * srcSize + sx0];
      const a10 = alphaMap[sy0 * srcSize + sx1];
      const a01 = alphaMap[sy1 * srcSize + sx0];
      const a11 = alphaMap[sy1 * srcSize + sx1];
      const norm = ((a00 + (a10 - a00) * fx) * (1 - fy) + (a01 + (a11 - a01) * fx) * fy) / (maxMap || 1);
      const alpha = Math.max(0, Math.min(0.9, norm * alphaScale));
      if (alpha <= 0.001) continue;
      const px = x0 + dx;
      const py = y0 + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const idx = (py * width + px) * 4;
      out[idx] = Math.round(out[idx] * (1 - alpha) + color[0] * alpha);
      out[idx + 1] = Math.round(out[idx + 1] * (1 - alpha) + color[1] * alpha);
      out[idx + 2] = Math.round(out[idx + 2] * (1 - alpha) + color[2] * alpha);
    }
  }
  return out;
}

function regionMae(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
): number {
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const idx = (y * width + x) * 4;
      sum += Math.abs(a[idx] - b[idx]) + Math.abs(a[idx + 1] - b[idx + 1]) + Math.abs(a[idx + 2] - b[idx + 2]);
      count += 3;
    }
  }
  return sum / Math.max(1, count);
}

describe('Smart client-side image watermark removal engine', () => {
  it('detects and cleanly restores compact ~21px v2 Flow/Gemini sparkle watermarks', async () => {
    const W = 400;
    const H = 300;
    const clean = makeTexturedBackground(W, H);
    const engine = await createWatermarkEngine();
    const getMap = engine.getAlphaMap.bind(engine) as (k: number | string) => Promise<Float32Array>;
    const alpha36V2 = await getMap('36-v2');

    const marked = compositeStarWatermark(clean, W, H, alpha36V2, 36, 21, 42, 42, 0.33);
    const beforeMae = regionMae(marked, clean, W, W - 70, H - 70, 35, 35);
    expect(beforeMae).toBeGreaterThan(8);

    const res = await removeGeminiImageWatermark({ width: W, height: H, data: marked });
    expect(res.meta.applied).toBe(true);
    expect(res.meta.engine).toBe('psf-subpixel-v2');
    expect(res.meta.detection).toBeDefined();
    expect(res.meta.detection!.width).toBeGreaterThanOrEqual(19);
    expect(res.meta.detection!.width).toBeLessThanOrEqual(23);
    expect(res.meta.detection!.spatialNcc).toBeGreaterThan(0.85);

    const afterMae = regionMae(res.imageData.data, clean, W, W - 70, H - 70, 35, 35);
    expect(afterMae).toBeLessThan(3.0);
  });

  it('detects and restores standard 48x48 legacy Gemini watermarks', async () => {
    const W = 512;
    const H = 512;
    const clean = makeTexturedBackground(W, H);
    const engine = await createWatermarkEngine();
    const alpha96 = await engine.getAlphaMap(96);

    const marked = compositeStarWatermark(clean, W, H, alpha96, 96, 48, 32, 32, 0.50);
    const res = await removeGeminiImageWatermark({ width: W, height: H, data: marked });
    expect(res.meta.applied).toBe(true);

    const afterMae = regionMae(res.imageData.data, clean, W, W - 85, H - 85, 56, 56);
    expect(afterMae).toBeLessThan(3.5);
  });

  it('detects and restores Banana 2 16:9 (1376x768) large-margin sparkles over busy neon street reflections', async () => {
    const W = 1376;
    const H = 768;
    // High-contrast reflective neon road streaks (bright cyan/gold horizontal & diagonal glare)
    const busyRoad = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        const stripe = Math.sin(y * 0.22 + x * 0.04) * 22 + Math.cos(y * 0.11 - x * 0.02) * 14;
        const glare = y > 580 && y < 650 && x > 1220 ? 52 * Math.exp(-((y - 615) ** 2) / 180) : 0;
        busyRoad[idx] = Math.max(0, Math.min(255, Math.round(78 + stripe + glare * 0.9)));
        busyRoad[idx + 1] = Math.max(0, Math.min(255, Math.round(64 + stripe * 0.85 + glare)));
        busyRoad[idx + 2] = Math.max(0, Math.min(255, Math.round(52 + stripe * 0.7 + glare * 1.1)));
        busyRoad[idx + 3] = 255;
      }
    }

    // Negative control: busy neon road WITHOUT any sparkle must fail closed!
    const cleanRes = await removeGeminiImageWatermark({ width: W, height: H, data: busyRoad });
    expect(cleanRes.meta.applied).toBe(false);

    // Positive: 48px v2 sparkle at Banana 2 large margin (102x100, alpha=0.30) right on top of the neon glare
    const engine = await createWatermarkEngine();
    const getMap = engine.getAlphaMap.bind(engine) as (k: number | string) => Promise<Float32Array>;
    const alpha36V2 = await getMap('36-v2');
    const marked = compositeStarWatermark(busyRoad, W, H, alpha36V2, 36, 48, 102, 100, 0.30);

    const res = await removeGeminiImageWatermark({ width: W, height: H, data: marked });
    expect(res.meta.applied).toBe(true);
    expect(res.meta.engine).toBe('psf-subpixel-v2');
    const afterMae = regionMae(res.imageData.data, busyRoad, W, W - 156, H - 154, 60, 60);
    expect(afterMae).toBeLessThan(4.5);
  });

  it('detects and cleanly restores a 50px Banana 2 star intersecting a sharp diagonal white road lane marking', async () => {
    const W = 1376;
    const H = 768;
    const road = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        // Sharp diagonal painted white road lane + bright cyan wet-street specular reflection
        const laneDist = Math.abs(y - (635 + (x - 1220) * 0.24));
        const lane = laneDist < 12 ? 125 * (1 - laneDist / 14) : 0;
        const cyanSpec =
          110 * Math.exp(-(((y - 624) ** 2) / 18) - (((x - 1261) ** 2) / 260));
        const grain = Math.sin(y * 0.45 + x * 0.03) * 18;
        road[idx] = Math.max(0, Math.min(255, Math.round(48 + grain + lane + cyanSpec * 0.3)));
        road[idx + 1] = Math.max(0, Math.min(255, Math.round(52 + grain + lane + cyanSpec * 0.9)));
        road[idx + 2] = Math.max(0, Math.min(255, Math.round(58 + grain + lane + cyanSpec)));
        road[idx + 3] = 255;
      }
    }

    // Negative control: sharp lane + specular reflection without watermark must fail closed
    const cleanRes = await removeGeminiImageWatermark({ width: W, height: H, data: road });
    expect(cleanRes.meta.applied).toBe(false);

    // Positive: 50px legacy-shaped Banana 2 star at exact live margin (104x104, alpha=0.33)
    const engine = await createWatermarkEngine();
    const alpha96 = await engine.getAlphaMap(96);
    const marked = compositeStarWatermark(road, W, H, alpha96, 96, 50, 104, 104, 0.33);

    const res = await removeGeminiImageWatermark({ width: W, height: H, data: marked });
    expect(res.meta.applied).toBe(true);
    expect(res.meta.detection).toBeDefined();
    expect(res.meta.detection!.gradientNcc).toBeGreaterThan(0.70);
    const afterMae = regionMae(res.imageData.data, road, W, W - 160, H - 160, 62, 62);
    expect(afterMae).toBeLessThan(4.5);
  });

  it('detects and restores compact ~18px sparkles on 512x288 (=s512) wet-asphalt curved reflections without false positives', async () => {
    const W = 512;
    const H = 288;
    // Nonlinear bright curved wet-road puddle crossing behind the star corner (depresses linear spatialNcc)
    const wetAsphalt = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        const puddle =
          95 * Math.exp(-(((y - 238) ** 2) / 36)) * (0.45 + 0.55 * Math.sin(x * 0.045)) +
          70 * Math.exp(-(((x - 468) ** 2) / 110) - (((y - 246) ** 2) / 28));
        const ripple = Math.sin(y * 0.55 + x * 0.06) * 14 + Math.cos(y * 0.23 - x * 0.03) * 10;
        wetAsphalt[idx] = Math.max(0, Math.min(255, Math.round(42 + ripple + puddle * 0.8)));
        wetAsphalt[idx + 1] = Math.max(0, Math.min(255, Math.round(50 + ripple + puddle * 0.95)));
        wetAsphalt[idx + 2] = Math.max(0, Math.min(255, Math.round(62 + ripple + puddle)));
        wetAsphalt[idx + 3] = 255;
      }
    }

    // Negative control: curved puddle reflection without sparkle must fail closed
    const cleanRes = await removeGeminiImageWatermark({ width: W, height: H, data: wetAsphalt });
    expect(cleanRes.meta.applied).toBe(false);

    // Positive: 18px Banana 2 star at ~37x39 margin (exact =s512 Flow thumbnail geometry)
    const engine = await createWatermarkEngine();
    const getMap = engine.getAlphaMap.bind(engine) as (k: number | string) => Promise<Float32Array>;
    const alpha2026 = await getMap('96-20260520');
    const marked = compositeStarWatermark(wetAsphalt, W, H, alpha2026, 96, 18, 37, 39, 0.38);

    const res = await removeGeminiImageWatermark({ width: W, height: H, data: marked });
    expect(res.meta.applied).toBe(true);
    expect(res.meta.engine).toBe('psf-subpixel-v2');
    expect(res.meta.detection).toBeDefined();
    expect(res.meta.detection!.gradientNcc).toBeGreaterThan(0.75);

    const afterMae = regionMae(res.imageData.data, wetAsphalt, W, W - 62, H - 64, 28, 28);
    expect(afterMae).toBeLessThan(4.5);

    // Second pass on already-cleaned image must stay idempotent (fail closed)
    const secondPass = await removeGeminiImageWatermark(res.imageData);
    expect(secondPass.meta.applied).toBe(false);
  });

  it('detects and restores 4K (3840x2160) large-margin (~140px) Banana 2 sparkles', async () => {
    const W = 3840;
    const H = 2160;
    const clean = new Uint8ClampedArray(W * H * 4);
    // Fill bottom-right 850x850 corner with textured background (fast allocation for 4K unit test)
    for (let y = H - 850; y < H; y++) {
      for (let x = W - 850; x < W; x++) {
        const idx = (y * W + x) * 4;
        const wave = Math.sin(x * 0.05 + y * 0.03) * 14 + Math.cos(y * 0.09) * 10;
        clean[idx] = Math.max(0, Math.min(255, Math.round(58 + wave)));
        clean[idx + 1] = Math.max(0, Math.min(255, Math.round(52 + wave * 0.9)));
        clean[idx + 2] = Math.max(0, Math.min(255, Math.round(48 + wave * 0.8)));
        clean[idx + 3] = 255;
      }
    }

    const cleanRes = await removeGeminiImageWatermark({ width: W, height: H, data: clean });
    expect(cleanRes.meta.applied).toBe(false);

    const engine = await createWatermarkEngine();
    const getMap = engine.getAlphaMap.bind(engine) as (k: number | string) => Promise<Float32Array>;
    const alpha36V2 = await getMap('36-v2');
    const marked = compositeStarWatermark(clean, W, H, alpha36V2, 36, 140, 276, 284, 0.30);

    const res = await removeGeminiImageWatermark({ width: W, height: H, data: marked });
    expect(res.meta.applied).toBe(true);
    expect(res.meta.engine).toBe('psf-subpixel-v2');
    expect(res.meta.detection).toBeDefined();
    expect(res.meta.detection!.width).toBeGreaterThanOrEqual(132);
    expect(res.meta.detection!.width).toBeLessThanOrEqual(148);

    const afterMae = regionMae(res.imageData.data, clean, W, W - 430, H - 440, 160, 160);
    expect(afterMae).toBeLessThan(3.5);
  });

  it('fails closed and leaves clean or colored non-watermark corners completely untouched', async () => {
    const W = 320;
    const H = 240;
    const clean = makeTexturedBackground(W, H);
    const resClean = await removeGeminiImageWatermark({ width: W, height: H, data: clean });
    expect(resClean.meta.applied).toBe(false);
    expect(resClean.imageData.data).toEqual(clean);

    // Bright red star-shaped object in corner (non-white/chromatic) must NOT be removed
    const engine = await createWatermarkEngine();
    const getMap = engine.getAlphaMap.bind(engine) as (k: number | string) => Promise<Float32Array>;
    const alpha36V2 = await getMap('36-v2');
    const redStar = compositeStarWatermark(clean, W, H, alpha36V2, 36, 22, 40, 40, 0.45, [255, 25, 25]);
    const resRed = await removeGeminiImageWatermark({ width: W, height: H, data: redStar });
    expect(resRed.meta.applied).toBe(false);
    expect(resRed.imageData.data).toEqual(redStar);
  });

  it('fails closed on tiny images below minimum dimensions', async () => {
    const tiny = new Uint8ClampedArray(32 * 32 * 4);
    const res = await removeGeminiImageWatermark({ width: 32, height: 32, data: tiny });
    expect(res.meta.applied).toBe(false);
    expect(res.meta.engine).toBe('none');
  });
});

describe('Offline ROI PatchMatch inpainter for opaque watermarks', () => {
  it('erases an opaque watermark badge while leaving unmasked pixels bit-for-bit identical', () => {
    const W = 180;
    const H = 140;
    const clean = makeTexturedBackground(W, H);
    const marked = new Uint8ClampedArray(clean);
    const mask = new Uint8Array(W * H);

    // Stamp an opaque white rectangle [70..104] x [55..75]
    for (let y = 55; y <= 75; y++) {
      for (let x = 70; x <= 104; x++) {
        const idx = (y * W + x) * 4;
        marked[idx] = 250;
        marked[idx + 1] = 250;
        marked[idx + 2] = 250;
        mask[y * W + x] = 255;
      }
    }

    const res = inpaintMaskedRegionPatchMatch({ width: W, height: H, data: marked }, mask, { seed: 42 });
    expect(res.meta.applied).toBe(true);
    expect(res.meta.maskedPixels).toBe(35 * 21);

    const beforeMae = regionMae(marked, clean, W, 70, 55, 35, 21);
    const afterMae = regionMae(res.imageData.data, clean, W, 70, 55, 35, 21);
    expect(beforeMae).toBeGreaterThan(150);
    expect(afterMae).toBeLessThan(15);

    // Every unmasked pixel must remain bit-for-bit identical
    for (let i = 0; i < W * H; i++) {
      if (mask[i] !== 0) continue;
      const p = i * 4;
      expect(res.imageData.data[p]).toBe(marked[p]);
      expect(res.imageData.data[p + 1]).toBe(marked[p + 1]);
      expect(res.imageData.data[p + 2]).toBe(marked[p + 2]);
      expect(res.imageData.data[p + 3]).toBe(marked[p + 3]);
    }
  });

  it('returns unchanged when mask is empty and throws on mismatched mask length', () => {
    const W = 64;
    const H = 64;
    const clean = makeTexturedBackground(W, H);
    const emptyRes = inpaintMaskedRegionPatchMatch({ width: W, height: H, data: clean }, new Uint8Array(W * H));
    expect(emptyRes.meta.applied).toBe(false);
    expect(emptyRes.imageData.data).toEqual(clean);

    expect(() =>
      inpaintMaskedRegionPatchMatch({ width: W, height: H, data: clean }, new Uint8Array(10)),
    ).toThrow(/Mask dimensions/i);
  });
});
