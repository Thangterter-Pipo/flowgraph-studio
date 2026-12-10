import type { ImageDataLike } from './imageWatermarkEngine';

export interface PatchMatchInpaintOptions {
  /** Patch radius (default: 3 -> 7x7 patches). */
  patchRadius?: number;
  /** Number of EM refinement iterations per pyramid level (default: 3). */
  emIterations?: number;
  /** Deterministic PRNG seed for reproducible output (default: 1337). */
  seed?: number;
}

export interface PatchMatchInpaintResult {
  imageData: ImageDataLike;
  meta: {
    applied: boolean;
    maskedPixels: number;
    roi: { x: number; y: number; width: number; height: number } | null;
    durationMs: number;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Initialize masked pixels cleanly via inward onion-peel averaging from unmasked boundary. */
function onionPeelInit(
  rgb: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
): void {
  const filled = new Uint8Array(width * height);
  let remaining = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 0) {
      filled[i] = 1;
    } else {
      remaining++;
    }
  }

  const nextRgb = new Float32Array(rgb);
  const nextFilled = new Uint8Array(filled);
  let guard = 0;
  const maxPasses = width + height;

  while (remaining > 0 && guard < maxPasses) {
    guard++;
    let progressed = 0;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (filled[idx] === 1) continue;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let wSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          const nRow = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = nRow + nx;
            if (filled[nIdx] === 0) continue;
            const w = dx === 0 || dy === 0 ? 1.0 : 0.7;
            const p = nIdx * 3;
            sumR += rgb[p] * w;
            sumG += rgb[p + 1] * w;
            sumB += rgb[p + 2] * w;
            wSum += w;
          }
        }
        if (wSum > 0) {
          const p = idx * 3;
          nextRgb[p] = sumR / wSum;
          nextRgb[p + 1] = sumG / wSum;
          nextRgb[p + 2] = sumB / wSum;
          nextFilled[idx] = 1;
          progressed++;
          remaining--;
        }
      }
    }
    rgb.set(nextRgb);
    filled.set(nextFilled);
    if (progressed === 0) break;
  }

  // Smooth the initial harmonic guess inside mask slightly before PatchMatch.
  const smooth = new Float32Array(rgb);
  for (let pass = 0; pass < 6; pass++) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (mask[idx] === 0) continue;
        const p = idx * 3;
        const pL = p - 3;
        const pR = p + 3;
        const pU = p - width * 3;
        const pD = p + width * 3;
        smooth[p] = 0.25 * (rgb[pL] + rgb[pR] + rgb[pU] + rgb[pD]);
        smooth[p + 1] = 0.25 * (rgb[pL + 1] + rgb[pR + 1] + rgb[pU + 1] + rgb[pD + 1]);
        smooth[p + 2] = 0.25 * (rgb[pL + 2] + rgb[pR + 2] + rgb[pU + 2] + rgb[pD + 2]);
      }
    }
    rgb.set(smooth);
  }
}

function downsample2x(
  rgb: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
): { rgb: Float32Array; mask: Uint8Array; width: number; height: number } {
  const dw = Math.max(16, Math.floor(width / 2));
  const dh = Math.max(16, Math.floor(height / 2));
  const outRgb = new Float32Array(dw * dh * 3);
  const outMask = new Uint8Array(dw * dh);
  const sxScale = width / dw;
  const syScale = height / dh;

  for (let y = 0; y < dh; y++) {
    const sy0 = Math.min(height - 1, Math.floor(y * syScale));
    const sy1 = Math.min(height - 1, sy0 + 1);
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.min(width - 1, Math.floor(x * sxScale));
      const sx1 = Math.min(width - 1, sx0 + 1);
      const i00 = sy0 * width + sx0;
      const i10 = sy0 * width + sx1;
      const i01 = sy1 * width + sx0;
      const i11 = sy1 * width + sx1;
      const dst = y * dw + x;
      const maskedCount = mask[i00] + mask[i10] + mask[i01] + mask[i11];
      outMask[dst] = maskedCount > 0 ? 1 : 0;

      // Prefer unmasked samples when averaging boundary downsamples
      let r = 0;
      let g = 0;
      let b = 0;
      let cnt = 0;
      const ids = [i00, i10, i01, i11];
      for (const id of ids) {
        if (maskedCount < 4 && mask[id] > 0) continue;
        r += rgb[id * 3];
        g += rgb[id * 3 + 1];
        b += rgb[id * 3 + 2];
        cnt++;
      }
      const inv = 1 / Math.max(1, cnt);
      outRgb[dst * 3] = r * inv;
      outRgb[dst * 3 + 1] = g * inv;
      outRgb[dst * 3 + 2] = b * inv;
    }
  }
  return { rgb: outRgb, mask: outMask, width: dw, height: dh };
}

function upsampleMaskedFromCoarse(
  coarseRgb: Float32Array,
  cw: number,
  ch: number,
  fineRgb: Float32Array,
  fineMask: Uint8Array,
  fw: number,
  fh: number,
): void {
  const scaleX = (cw - 1) / Math.max(1, fw - 1);
  const scaleY = (ch - 1) / Math.max(1, fh - 1);
  for (let y = 0; y < fh; y++) {
    const sy = y * scaleY;
    const y0 = Math.floor(sy);
    const y1 = Math.min(ch - 1, y0 + 1);
    const fy = sy - y0;
    const fRow = y * fw;
    for (let x = 0; x < fw; x++) {
      const idx = fRow + x;
      if (fineMask[idx] === 0) continue;
      const sx = x * scaleX;
      const x0 = Math.floor(sx);
      const x1 = Math.min(cw - 1, x0 + 1);
      const fx = sx - x0;
      const p00 = (y0 * cw + x0) * 3;
      const p10 = (y0 * cw + x1) * 3;
      const p01 = (y1 * cw + x0) * 3;
      const p11 = (y1 * cw + x1) * 3;
      const dst = idx * 3;
      for (let c = 0; c < 3; c++) {
        const top = coarseRgb[p00 + c] + (coarseRgb[p10 + c] - coarseRgb[p00 + c]) * fx;
        const bot = coarseRgb[p01 + c] + (coarseRgb[p11 + c] - coarseRgb[p01 + c]) * fx;
        fineRgb[dst + c] = top + (bot - top) * fy;
      }
    }
  }
}

function runPatchMatchLevel(
  rgb: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
  emIterations: number,
  rng: () => number,
): void {
  const total = width * height;
  // Valid source centers: entire (2r+1)x(2r+1) patch has zero masked pixels.
  const validSource = new Uint8Array(total);
  const validXs: number[] = [];
  const validYs: number[] = [];

  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      let clean = true;
      for (let dy = -radius; dy <= radius && clean; dy++) {
        const row = (y + dy) * width;
        for (let dx = -radius; dx <= radius; dx++) {
          if (mask[row + (x + dx)] !== 0) {
            clean = false;
            break;
          }
        }
      }
      if (clean) {
        validSource[y * width + x] = 1;
        validXs.push(x);
        validYs.push(y);
      }
    }
  }

  if (validXs.length === 0) {
    return;
  }

  // Active target centers: pixels whose patch overlaps at least one masked pixel.
  const activeTarget = new Uint8Array(total);
  const activeCoords: number[] = [];
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      let touchesMask = false;
      for (let dy = -radius; dy <= radius && !touchesMask; dy++) {
        const row = (y + dy) * width;
        for (let dx = -radius; dx <= radius; dx++) {
          if (mask[row + (x + dx)] !== 0) {
            touchesMask = true;
            break;
          }
        }
      }
      if (touchesMask) {
        const idx = y * width + x;
        activeTarget[idx] = 1;
        activeCoords.push(idx);
      }
    }
  }

  if (activeCoords.length === 0) return;

  const nnfX = new Int16Array(total);
  const nnfY = new Int16Array(total);
  const nnfDist = new Float32Array(total);

  // Initialize NNF for all pixels (unmasked pixels map to themselves, active targets to random valid sources)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (activeTarget[idx] === 1) {
        const pick = Math.floor(rng() * validXs.length);
        nnfX[idx] = validXs[pick];
        nnfY[idx] = validYs[pick];
      } else {
        nnfX[idx] = x;
        nnfY[idx] = y;
      }
      nnfDist[idx] = 0;
    }
  }

  const patchDistance = (tx: number, ty: number, sx: number, sy: number, bestSoFar: number): number => {
    let acc = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      const tRow = (ty + dy) * width;
      const sRow = (sy + dy) * width;
      for (let dx = -radius; dx <= radius; dx++) {
        const tIdx = tRow + (tx + dx);
        const sIdx = sRow + (sx + dx);
        // Anchor known boundary pixels slightly stronger for seamless structural continuation
        const w = mask[tIdx] === 0 ? 1.6 : 1.0;
        const tp = tIdx * 3;
        const sp = sIdx * 3;
        const dr = rgb[tp] - rgb[sp];
        const dg = rgb[tp + 1] - rgb[sp + 1];
        const db = rgb[tp + 2] - rgb[sp + 2];
        acc += (dr * dr + dg * dg + db * db) * w;
        if (acc >= bestSoFar) return acc;
      }
    }
    return acc;
  };

  // Precompute Gaussian spatial weights for patch voting
  const patchSide = radius * 2 + 1;
  const spatialWeights = new Float32Array(patchSide * patchSide);
  const inv2r2 = 0.5 / Math.max(1, radius * radius * 0.65);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      spatialWeights[(dy + radius) * patchSide + (dx + radius)] = Math.exp(-(dx * dx + dy * dy) * inv2r2);
    }
  }

  const voteR = new Float32Array(total);
  const voteG = new Float32Array(total);
  const voteB = new Float32Array(total);
  const voteW = new Float32Array(total);
  const maxSearchRadius = Math.max(width, height);

  for (let em = 0; em < emIterations; em++) {
    // Re-evaluate distances with updated RGB
    for (let i = 0; i < activeCoords.length; i++) {
      const idx = activeCoords[i];
      const tx = idx % width;
      const ty = (idx - tx) / width;
      nnfDist[idx] = patchDistance(tx, ty, nnfX[idx], nnfY[idx], 1e18);
    }

    // 4 alternating PatchMatch propagation + random search passes
    for (let pass = 0; pass < 4; pass++) {
      const reverse = pass % 2 === 1;
      const step = reverse ? -1 : 1;
      const start = reverse ? activeCoords.length - 1 : 0;
      const end = reverse ? -1 : activeCoords.length;

      for (let i = start; i !== end; i += step) {
        const idx = activeCoords[i];
        const tx = idx % width;
        const ty = (idx - tx) / width;
        let bestX = nnfX[idx];
        let bestY = nnfY[idx];
        let bestD = nnfDist[idx];

        // Horizontal neighbor propagation
        const nx = tx - step;
        if (nx >= radius && nx < width - radius) {
          const nIdx = ty * width + nx;
          const cx = nnfX[nIdx] + step;
          const cy = nnfY[nIdx];
          if (cx >= radius && cx < width - radius && cy >= radius && cy < height - radius && validSource[cy * width + cx] === 1) {
            const d = patchDistance(tx, ty, cx, cy, bestD);
            if (d < bestD) {
              bestD = d;
              bestX = cx;
              bestY = cy;
            }
          }
        }

        // Vertical neighbor propagation
        const ny = ty - step;
        if (ny >= radius && ny < height - radius) {
          const nIdx = ny * width + tx;
          const cx = nnfX[nIdx];
          const cy = nnfY[nIdx] + step;
          if (cx >= radius && cx < width - radius && cy >= radius && cy < height - radius && validSource[cy * width + cx] === 1) {
            const d = patchDistance(tx, ty, cx, cy, bestD);
            if (d < bestD) {
              bestD = d;
              bestX = cx;
              bestY = cy;
            }
          }
        }

        // Exponentially decaying random search
        for (let r = maxSearchRadius; r >= 1; r = Math.floor(r * 0.5)) {
          const rx = clamp(Math.round(bestX + (rng() * 2 - 1) * r), radius, width - radius - 1);
          const ry = clamp(Math.round(bestY + (rng() * 2 - 1) * r), radius, height - radius - 1);
          if (validSource[ry * width + rx] === 1) {
            const d = patchDistance(tx, ty, rx, ry, bestD);
            if (d < bestD) {
              bestD = d;
              bestX = rx;
              bestY = ry;
            }
          }
        }

        nnfX[idx] = bestX;
        nnfY[idx] = bestY;
        nnfDist[idx] = bestD;
      }
    }

    // Weighted patch voting into masked pixels
    voteR.fill(0);
    voteG.fill(0);
    voteB.fill(0);
    voteW.fill(0);

    // Sharp similarity temperature so coherent texture patches dominate instead of over-blurring
    let distSum = 0;
    for (let i = 0; i < activeCoords.length; i++) {
      distSum += nnfDist[activeCoords[i]];
    }
    const sigmaDist = Math.max(90, (distSum / activeCoords.length) * 0.25);

    for (let i = 0; i < activeCoords.length; i++) {
      const idx = activeCoords[i];
      const tx = idx % width;
      const ty = (idx - tx) / width;
      const sx = nnfX[idx];
      const sy = nnfY[idx];
      const simWeight = Math.exp(-nnfDist[idx] / sigmaDist);

      for (let dy = -radius; dy <= radius; dy++) {
        const py = ty + dy;
        const tRow = py * width;
        const sRow = (sy + dy) * width;
        const wRow = (dy + radius) * patchSide;
        for (let dx = -radius; dx <= radius; dx++) {
          const tIdx = tRow + (tx + dx);
          if (mask[tIdx] === 0) continue;
          const sIdx = sRow + (sx + dx);
          const w = simWeight * spatialWeights[wRow + (dx + radius)];
          const sp = sIdx * 3;
          voteR[tIdx] += rgb[sp] * w;
          voteG[tIdx] += rgb[sp + 1] * w;
          voteB[tIdx] += rgb[sp + 2] * w;
          voteW[tIdx] += w;
        }
      }
    }

    const isFinalPass = em === emIterations - 1;
    for (let i = 0; i < total; i++) {
      if (mask[i] === 0 || voteW[i] <= 1e-8) continue;
      const p = i * 3;
      const inv = 1 / voteW[i];
      const vr = voteR[i] * inv;
      const vg = voteG[i] * inv;
      const vb = voteB[i] * inv;
      if (isFinalPass && activeTarget[i] === 1) {
        // Blend sharp best-match exemplar (45%) with coherent multi-patch consensus (55%)
        const sp = (nnfY[i] * width + nnfX[i]) * 3;
        rgb[p] = vr * 0.55 + rgb[sp] * 0.45;
        rgb[p + 1] = vg * 0.55 + rgb[sp + 1] * 0.45;
        rgb[p + 2] = vb * 0.55 + rgb[sp + 2] * 0.45;
      } else {
        rgb[p] = vr;
        rgb[p + 1] = vg;
        rgb[p + 2] = vb;
      }
    }
  }
}

/**
 * 100% offline Chrome MV3 Multi-Scale ROI PatchMatch Inpainting.
 * Erases opaque watermarks, text overlays, or arbitrary brush-masked regions while keeping
 * surrounding textures sharp and leaving all unmasked pixels bit-for-bit untouched.
 *
 * @param original Full source RGBA image
 * @param mask Single-channel mask (`width * height`), non-zero bytes mark pixels to erase
 */
export function inpaintMaskedRegionPatchMatch(
  original: ImageDataLike,
  mask: Uint8Array,
  options: PatchMatchInpaintOptions = {},
): PatchMatchInpaintResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () => Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt));

  const { width, height } = original;
  if (mask.length !== width * height) {
    throw new Error('Mask dimensions must match image dimensions.');
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let maskedPixels = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] > 0) {
        maskedPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maskedPixels === 0) {
    return {
      imageData: { width, height, data: new Uint8ClampedArray(original.data) },
      meta: { applied: false, maskedPixels: 0, roi: null, durationMs: elapsed() },
    };
  }

  const maskW = maxX - minX + 1;
  const maskH = maxY - minY + 1;
  const pad = clamp(Math.round(Math.max(maskW, maskH) * 1.45), 48, 128);
  const rx0 = Math.max(0, minX - pad);
  const ry0 = Math.max(0, minY - pad);
  const rx1 = Math.min(width, maxX + 1 + pad);
  const ry1 = Math.min(height, maxY + 1 + pad);
  const rw = rx1 - rx0;
  const rh = ry1 - ry0;

  const roiRgb = new Float32Array(rw * rh * 3);
  const roiMask = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    const srcRow = (ry0 + y) * width;
    const dstRow = y * rw;
    for (let x = 0; x < rw; x++) {
      const s = srcRow + (rx0 + x);
      const d = dstRow + x;
      roiRgb[d * 3] = original.data[s * 4];
      roiRgb[d * 3 + 1] = original.data[s * 4 + 1];
      roiRgb[d * 3 + 2] = original.data[s * 4 + 2];
      roiMask[d] = mask[s] > 0 ? 1 : 0;
    }
  }

  // Build coarse-to-fine pyramid (up to 3 levels depending on hole size)
  const radius = clamp(options.patchRadius ?? 3, 2, 5);
  const emIterations = clamp(options.emIterations ?? 4, 1, 6);
  const rng = mulberry32(options.seed ?? 1337);

  const levels: Array<{ rgb: Float32Array; mask: Uint8Array; width: number; height: number }> = [
    { rgb: roiRgb, mask: roiMask, width: rw, height: rh },
  ];
  const maxLevels = Math.max(maskW, maskH) > 36 ? 3 : Math.max(maskW, maskH) > 16 ? 2 : 1;
  while (levels.length < maxLevels) {
    const prev = levels[levels.length - 1];
    if (Math.min(prev.width, prev.height) < 40) break;
    levels.push(downsample2x(prev.rgb, prev.mask, prev.width, prev.height));
  }

  // Initialize coarsest level via onion-peel harmonic fill, then refine coarse -> fine
  const coarsest = levels[levels.length - 1];
  onionPeelInit(coarsest.rgb, coarsest.mask, coarsest.width, coarsest.height);
  for (let lvl = levels.length - 1; lvl >= 0; lvl--) {
    const cur = levels[lvl];
    runPatchMatchLevel(cur.rgb, cur.mask, cur.width, cur.height, radius, emIterations, rng);
    if (lvl > 0) {
      const finer = levels[lvl - 1];
      upsampleMaskedFromCoarse(cur.rgb, cur.width, cur.height, finer.rgb, finer.mask, finer.width, finer.height);
    }
  }

  // Write reconstructed pixels strictly inside the mask; unmasked pixels stay bit-for-bit identical.
  const outData = new Uint8ClampedArray(original.data);
  for (let y = 0; y < rh; y++) {
    const dstRow = (ry0 + y) * width;
    const srcRow = y * rw;
    for (let x = 0; x < rw; x++) {
      if (roiMask[srcRow + x] === 0) continue;
      const d = (dstRow + (rx0 + x)) * 4;
      const s = (srcRow + x) * 3;
      outData[d] = Math.round(clamp(roiRgb[s], 0, 255));
      outData[d + 1] = Math.round(clamp(roiRgb[s + 1], 0, 255));
      outData[d + 2] = Math.round(clamp(roiRgb[s + 2], 0, 255));
    }
  }

  return {
    imageData: { width, height, data: outData },
    meta: {
      applied: true,
      maskedPixels,
      roi: { x: rx0, y: ry0, width: rw, height: rh },
      durationMs: elapsed(),
    },
  };
}
