import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, mediaValue, type RuntimeMediaRef } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { acquireImageArtifactUrl, isImageArtifact } from '../image/ImageArtifactStore';

export interface StoryboardSplitterConfig {
  gridFormat?: '3x3' | '2x2';
  cleanBorders?: boolean | string;
}

export type StoryboardImageSlicer = (
  url: string, format: '3x3' | '2x2', cleanBorders: boolean, signal?: AbortSignal,
) => Promise<string[]>;

export interface StoryboardSplitterOptions {
  adapter: Pick<GoogleFlowAdapter, 'uploadImage' | 'resolvePreviewUrl'> & Partial<Pick<GoogleFlowAdapter, 'captureImageBytes'>>;
  imageSlicer?: StoryboardImageSlicer;
}

/**
 * A crop is local pixel data, NOT Google Flow project media. Every output must
 * be uploaded and returned with the actual provider-issued mediaId. Failure to
 * crop or upload is terminal: never pass synthetic IDs to an I2V generation.
 */
export class StoryboardSplitterExecutor implements NodeExecutor {
  readonly kind = 'storyboardSplit';

  constructor(private readonly options?: StoryboardSplitterOptions) {}

  validate(context: NodeExecutionContext): ValidationResult {
    const errors: string[] = [];
    const image = asMedia(context.inputs.image);
    if (!image) errors.push('Storyboard 9-Grid Splitter requires an IMAGE input from T2I or Image Input.');
    else if (image.type !== 'IMAGE') errors.push('Storyboard 9-Grid Splitter only accepts IMAGE inputs.');
    else if (image.projectId !== context.context.activeProject.projectId) {
      errors.push('Storyboard image belongs to a different Google Flow project.');
    }
    if (!context.context.activeProject.projectId) errors.push('Storyboard requires an active project.');
    if (!this.options?.adapter) errors.push('Storyboard requires a real Google Flow upload adapter.');
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    const signal = abortSignal ?? context.context?.abortSignal;
    context.context?.throwIfAborted?.();
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Storyboard split was cancelled.', { nodeId: context.nodeId });
    const validation = this.validate(context);
    if (!validation.valid) {
      throw new RuntimeError('INVALID_INPUT', validation.errors.join(' '), { nodeId: context.nodeId });
    }
    const image = asMedia(context.inputs.image)!;
    const adapter = this.options!.adapter;
    const projectId = context.context.activeProject.projectId;
    const format = context.config.gridFormat === '2x2' ? '2x2' : '3x3';
    const clean = context.config.cleanBorders !== false && context.config.cleanBorders !== 'false';
    const count = format === '2x2' ? 4 : 9;

    let releaseArtifactUrl: (() => void) | undefined;
    try {
    let url = image.previewUrl || '';
    if (!url && isImageArtifact(image.mediaId)) {
      const lease = await acquireImageArtifactUrl(image.mediaId, projectId, 'storyboard');
      releaseArtifactUrl = lease.release;
      url = lease.url;
    } else if (!url) {
      url = (await adapter.resolvePreviewUrl(image.mediaId, projectId, 'IMAGE').catch(() => undefined)) || '';
    }
    const captureBytes = adapter.captureImageBytes;
    if ((!url || /\/asb\//i.test(url)) && captureBytes && !this.options?.imageSlicer) {
      try {
        const captured = await captureBytes.call(adapter, image.mediaId, projectId, url);
        if (captured?.dataUrl?.startsWith('data:image/')) url = captured.dataUrl;
      } catch { /* keep resolved url */ }
    }
    if (!url) {
      throw new RuntimeError('MEDIA_FAILED', 'Storyboard source has no playable image URL; reopen or resolve this image in Flow.', { nodeId: context.nodeId });
    }

    let crops: string[];
    try {
      crops = await (this.options?.imageSlicer ?? sliceStoryboardImage)(url, format, clean, signal);
    } catch (error) {
      if (captureBytes && !this.options?.imageSlicer && /^https:/i.test(url)) {
        try {
          const captured = await captureBytes.call(adapter, image.mediaId, projectId, url);
          crops = await sliceStoryboardImage(captured.dataUrl, format, clean, signal);
        } catch (retryErr) {
          throw new RuntimeError('MEDIA_FAILED', retryErr instanceof Error ? retryErr.message : 'Storyboard image cannot be cropped.', { nodeId: context.nodeId });
        }
      } else {
        if (error instanceof RuntimeError) throw error;
        throw new RuntimeError('MEDIA_FAILED', error instanceof Error ? error.message : 'Storyboard image cannot be cropped.', { nodeId: context.nodeId });
      }
    }
    if (crops.length !== count || crops.some((crop) => !/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(crop))) {
      throw new RuntimeError('MEDIA_FAILED', 'Storyboard crop was not a complete set of real JPEG images.', { nodeId: context.nodeId });
    }

    const outputs: Record<string, ReturnType<typeof mediaValue>> = {};
    const uploadedShots: Array<RuntimeMediaRef | undefined> = new Array(crops.length);
    // Flow DOM uploads serialize on service-worker `generationUiMutex`; upload
    // shots strictly sequentially so prior menu/toast transitions settle cleanly
    // and an early failure or abort never leaves trailing shots queued in Flow.
    const UPLOAD_CONCURRENCY = 1;
    for (let batchStart = 0; batchStart < crops.length; batchStart += UPLOAD_CONCURRENCY) {
      context.context.throwIfAborted();
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Storyboard upload was cancelled.', { nodeId: context.nodeId });
      const batchIndices = Array.from(
        { length: Math.min(UPLOAD_CONCURRENCY, crops.length - batchStart) },
        (_, offset) => batchStart + offset,
      );
      await Promise.all(batchIndices.map(async (i) => {
        context.context.throwIfAborted();
        if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Storyboard upload was cancelled.', { nodeId: context.nodeId });
        const fileName = 'storyboard-' + image.mediaId.slice(0, 20).replace(/[^a-z0-9_-]/gi, '') + '-shot-' + (i + 1) + '.jpg';
        let uploaded: Awaited<ReturnType<typeof adapter.uploadImage>>;
        try {
          uploaded = await adapter.uploadImage({
            projectId,
            mimeType: 'image/jpeg',
            fileName,
            imageBytesBase64: crops[i].slice('data:image/jpeg;base64,'.length),
            autoConfirmGeneratedImageRights: true,
          });
        } catch (error) {
          context.context?.throwIfAborted?.();
          if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Storyboard upload was cancelled.', { nodeId: context.nodeId });
          if (error instanceof RuntimeError) throw error;
          throw new RuntimeError('MEDIA_FAILED', 'Storyboard shot ' + (i + 1) + ' failed to upload: ' + (error instanceof Error ? error.message : String(error)), { nodeId: context.nodeId });
        }
        context.context.throwIfAborted();
        if (!uploaded?.mediaId || uploaded.projectId !== projectId || uploaded.type !== 'IMAGE') {
          throw new RuntimeError('MEDIA_FAILED', 'Storyboard shot ' + (i + 1) + ' was not verified as a Google Flow project IMAGE.', { nodeId: context.nodeId });
        }
        uploadedShots[i] = {
          provider: 'GOOGLE_FLOW',
          type: 'IMAGE',
          mediaId: uploaded.mediaId,
          projectId,
          previewUrl: uploaded.previewUrl,
          mimeType: 'image/jpeg',
          fileName,
        };
      }));
    }
    const shotPreviews: Array<{ shotIndex: number; previewUrl: string; mediaId?: string }> = [];
    let first: RuntimeMediaRef | undefined;
    for (let i = 0; i < uploadedShots.length; i += 1) {
      const shot = uploadedShots[i];
      if (!shot) continue;
      first ??= shot;
      outputs['shot' + (i + 1)] = mediaValue(shot);
      shotPreviews.push({
        shotIndex: i + 1,
        previewUrl: shot.previewUrl || crops[i],
        mediaId: shot.mediaId,
      });
    }
    if (!first) throw new RuntimeError('MEDIA_FAILED', 'Storyboard produced no uploaded images.', { nodeId: context.nodeId });
    return {
      outputs,
      result: {
        type: 'image',
        mediaId: first.mediaId,
        projectId,
        previewUrl: first.previewUrl || '',
        fileName: first.fileName,
        mimeType: 'image/jpeg',
        shotPreviews,
      },
    };
    } finally {
      releaseArtifactUrl?.();
    }
  }
}

export interface BorderTrimInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface StoryboardCellRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const ZERO_TRIM: BorderTrimInsets = { top: 0, bottom: 0, left: 0, right: 0 };
const MAX_OUTER_TRIM_RATIO = 0.1;
const MAX_CELL_GUTTER_RATIO = 0.08;
const OUTER_PROBE_MAX_SIDE = 1600;

async function sliceStoryboardImage(
  url: string, format: '3x3' | '2x2', cleanBorders: boolean, signal?: AbortSignal,
): Promise<string[]> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new RuntimeError('MEDIA_FAILED', 'Storyboard crop requires an active browser document.');
  }
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Storyboard crop was cancelled.');
  const image = new Image();
  image.crossOrigin = 'anonymous';

  return new Promise<string[]>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown, value?: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error); else resolve(value!);
    };
    const onAbort = () => finish(new RuntimeError('CANCELLED', 'Storyboard crop was cancelled.'));
    const timer = setTimeout(() => finish(new RuntimeError('TIMEOUT', 'Storyboard image load exceeded 25 seconds.')), 25_000);
    signal?.addEventListener('abort', onAbort, { once: true });
    image.onerror = () => finish(new RuntimeError('MEDIA_FAILED', 'Storyboard image cannot be decoded (or provider CORS prevents reading it).'));
    image.onload = () => {
      try {
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('Storyboard image has invalid dimensions.');
        const outerTrim = cleanBorders
          ? detectOuterStoryboardBorderTrimFromImage(image)
          : ZERO_TRIM;
        const rects = computeStoryboardCellRects(
          image.naturalWidth,
          image.naturalHeight,
          format,
          cleanBorders,
          outerTrim,
        );
        const result: string[] = [];
        for (const rect of rects) {
          const rawWidth = rect.width;
          const rawHeight = rect.height;
          if (rawWidth < 1 || rawHeight < 1) throw new Error('Storyboard panel has no pixels.');
          const canvas = document.createElement('canvas');
          canvas.width = rawWidth;
          canvas.height = rawHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Storyboard 2D canvas is unavailable.');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, rect.x, rect.y, rawWidth, rawHeight, 0, 0, rawWidth, rawHeight);

          let outCanvas = canvas;
          if (cleanBorders && rawWidth >= 48 && rawHeight >= 48) {
            const trim = detectUniformGutterTrim(ctx, rawWidth, rawHeight);
            const trimmedW = rawWidth - trim.left - trim.right;
            const trimmedH = rawHeight - trim.top - trim.bottom;
            if ((trim.top || trim.bottom || trim.left || trim.right) && trimmedW >= 32 && trimmedH >= 32) {
              const trimmedCanvas = document.createElement('canvas');
              trimmedCanvas.width = trimmedW;
              trimmedCanvas.height = trimmedH;
              const tctx = trimmedCanvas.getContext('2d');
              if (tctx) {
                tctx.imageSmoothingQuality = 'high';
                tctx.drawImage(canvas, trim.left, trim.top, trimmedW, trimmedH, 0, 0, trimmedW, trimmedH);
                outCanvas = trimmedCanvas;
              }
            }
          }
          result.push(outCanvas.toDataURL('image/jpeg', 0.92));
        }
        finish(undefined, result);
      } catch (error) {
        finish(new RuntimeError('MEDIA_FAILED', error instanceof Error ? error.message : 'Storyboard crop failed.'));
      }
    };
    image.src = url;
  });
}

/**
 * Compute per-cell crop rectangles inside the trimmed storyboard content box.
 * When `cleanBorders` is enabled, outer margins/film-strips are stripped first so
 * every panel aligns cleanly, and only interior panel seams receive the 1% bleed inset
 * (leaving already full-bleed outer edges untouched).
 */
export function computeStoryboardCellRects(
  naturalWidth: number,
  naturalHeight: number,
  format: '3x3' | '2x2',
  cleanBorders: boolean,
  outerTrim: BorderTrimInsets = ZERO_TRIM,
): StoryboardCellRect[] {
  const dim = format === '2x2' ? 2 : 3;
  const maxOuterX = Math.floor(naturalWidth * MAX_OUTER_TRIM_RATIO);
  const maxOuterY = Math.floor(naturalHeight * MAX_OUTER_TRIM_RATIO);
  const left = cleanBorders ? Math.max(0, Math.min(Math.floor(outerTrim.left), maxOuterX)) : 0;
  const right = cleanBorders ? Math.max(0, Math.min(Math.floor(outerTrim.right), maxOuterX)) : 0;
  const top = cleanBorders ? Math.max(0, Math.min(Math.floor(outerTrim.top), maxOuterY)) : 0;
  const bottom = cleanBorders ? Math.max(0, Math.min(Math.floor(outerTrim.bottom), maxOuterY)) : 0;

  const contentX = left;
  const contentY = top;
  const contentW = Math.max(dim, naturalWidth - left - right);
  const contentH = Math.max(dim, naturalHeight - top - bottom);

  const rects: StoryboardCellRect[] = [];
  for (let row = 0; row < dim; row += 1) {
    for (let col = 0; col < dim; col += 1) {
      const x0 = contentX + Math.floor((contentW * col) / dim);
      const x1 = contentX + Math.floor((contentW * (col + 1)) / dim);
      const y0 = contentY + Math.floor((contentH * row) / dim);
      const y1 = contentY + Math.floor((contentH * (row + 1)) / dim);
      const seamX = cleanBorders ? Math.floor((x1 - x0) * 0.01) : 0;
      const seamY = cleanBorders ? Math.floor((y1 - y0) * 0.01) : 0;
      const insetLeft = col > 0 ? seamX : 0;
      const insetRight = col < dim - 1 ? seamX : 0;
      const insetTop = row > 0 ? seamY : 0;
      const insetBottom = row < dim - 1 ? seamY : 0;
      rects.push({
        x: x0 + insetLeft,
        y: y0 + insetTop,
        width: x1 - x0 - insetLeft - insetRight,
        height: y1 - y0 - insetTop - insetBottom,
      });
    }
  }
  return rects;
}

function detectOuterStoryboardBorderTrimFromImage(image: HTMLImageElement): BorderTrimInsets {
  const natW = image.naturalWidth;
  const natH = image.naturalHeight;
  if (natW < 48 || natH < 48) return ZERO_TRIM;
  const maxSide = Math.max(natW, natH);
  const scale = maxSide > OUTER_PROBE_MAX_SIDE ? OUTER_PROBE_MAX_SIDE / maxSide : 1;
  const probeW = Math.max(48, Math.round(natW * scale));
  const probeH = Math.max(48, Math.round(natH * scale));

  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = probeW;
  probeCanvas.height = probeH;
  const probeCtx = probeCanvas.getContext('2d');
  if (!probeCtx) return ZERO_TRIM;
  probeCtx.imageSmoothingQuality = 'high';
  probeCtx.drawImage(image, 0, 0, natW, natH, 0, 0, probeW, probeH);

  let data: Uint8ClampedArray;
  try {
    data = probeCtx.getImageData(0, 0, probeW, probeH).data;
  } catch {
    return ZERO_TRIM;
  }

  const probeTrim = detectOuterStoryboardBorderTrimFromPixels(data, probeW, probeH);
  if (scale >= 1) return probeTrim;

  const maxOuterX = Math.floor(natW * MAX_OUTER_TRIM_RATIO);
  const maxOuterY = Math.floor(natH * MAX_OUTER_TRIM_RATIO);
  return {
    top: Math.min(maxOuterY, Math.floor(probeTrim.top / scale)),
    bottom: Math.min(maxOuterY, Math.floor(probeTrim.bottom / scale)),
    left: Math.min(maxOuterX, Math.floor(probeTrim.left / scale)),
    right: Math.min(maxOuterX, Math.floor(probeTrim.right / scale)),
  };
}

type BorderLineKind =
  | 'uniform_light'
  | 'uniform_dark'
  | 'sprocket'
  | 'neutral_seam'
  | 'dark_marked_seam'
  | 'content';

interface ScanlineClassification {
  kind: BorderLineKind;
  stdDev: number;
  isNeutral: boolean;
}

function isConfirmedBorderKind(kind: BorderLineKind): boolean {
  return kind === 'uniform_light' || kind === 'uniform_dark' || kind === 'sprocket';
}

function classifyBorderScanline(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  isRow: boolean,
  index: number,
  cornerInsetRatio: number,
  minSprocketTransitions: number,
): ScanlineClassification {
  const length = isRow ? width : height;
  const inset = cornerInsetRatio > 0 ? Math.floor(length * cornerInsetRatio) : 0;
  const start = length - 2 * inset >= 24 ? inset : 0;
  const end = length - start;
  const span = end - start;
  const step = Math.max(1, Math.floor(span / 240));

  let count = 0;
  let sumLum = 0;
  let sumLumSq = 0;
  let achromaticLight = 0;
  let achromaticDark = 0;
  let achromaticSprocket = 0;
  let lightCount = 0;
  let darkCount = 0;
  let sprocketDarkCount = 0;
  let sprocketBrightCount = 0;
  let lastPolarity: -1 | 0 | 1 = 0;
  let transitions = 0;
  const thirdDark: [number, number, number] = [0, 0, 0];
  const thirdBright: [number, number, number] = [0, 0, 0];

  for (let pos = start; pos < end; pos += step) {
    const px = isRow ? (index * width + pos) * 4 : (pos * width + index) * 4;
    const r = data[px];
    const g = data[px + 1];
    const b = data[px + 2];
    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const chroma = maxC - minC;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    sumLum += lum;
    sumLumSq += lum * lum;
    count += 1;

    if (chroma <= 26) {
      achromaticLight += 1;
      if (lum >= 210) lightCount += 1;
    }
    if (chroma <= 24) {
      achromaticDark += 1;
      if (lum <= 48) darkCount += 1;
    }
    if (chroma <= 34) {
      achromaticSprocket += 1;
      if (lum <= 68) sprocketDarkCount += 1;
      else if (lum >= 176) sprocketBrightCount += 1;

      const polarity: -1 | 0 | 1 = lum <= 72 ? -1 : lum >= 172 ? 1 : 0;
      if (polarity !== 0) {
        const third = Math.min(2, Math.floor(((pos - start) * 3) / span));
        if (polarity === -1) thirdDark[third] += 1;
        else thirdBright[third] += 1;
        if (lastPolarity !== 0 && polarity !== lastPolarity) transitions += 1;
        lastPolarity = polarity;
      }
    }
  }

  if (count === 0) return { kind: 'content', stdDev: 255, isNeutral: false };
  const mean = sumLum / count;
  const variance = Math.max(0, sumLumSq / count - mean * mean);
  const stdDev = Math.sqrt(variance);
  const lightFrac = lightCount / count;
  const darkFrac = darkCount / count;
  const achLightFrac = achromaticLight / count;
  const achDarkFrac = achromaticDark / count;
  const achSprocketFrac = achromaticSprocket / count;
  const sDarkFrac = sprocketDarkCount / count;
  const sBrightFrac = sprocketBrightCount / count;
  const isNeutral = achSprocketFrac >= 0.88;

  if (mean >= 226 && stdDev <= 16 && lightFrac >= 0.94 && achLightFrac >= 0.94) {
    return { kind: 'uniform_light', stdDev, isNeutral };
  }
  if (mean <= 30 && stdDev <= 16 && darkFrac >= 0.94 && achDarkFrac >= 0.94) {
    return { kind: 'uniform_dark', stdDev, isNeutral };
  }
  const allThirdsHaveSprockets =
    thirdDark[0] > 0 && thirdBright[0] > 0
    && thirdDark[1] > 0 && thirdBright[1] > 0
    && thirdDark[2] > 0 && thirdBright[2] > 0;
  if (
    isNeutral
    && sDarkFrac >= 0.22
    && sBrightFrac >= 0.06
    && sDarkFrac + sBrightFrac >= 0.66
    && transitions >= minSprocketTransitions
    && allThirdsHaveSprockets
  ) {
    return { kind: 'sprocket', stdDev, isNeutral };
  }
  if (darkFrac >= 0.72) {
    return { kind: 'dark_marked_seam', stdDev, isNeutral };
  }
  if (isNeutral) {
    return { kind: 'neutral_seam', stdDev, isNeutral };
  }
  return { kind: 'content', stdDev, isNeutral: false };
}

function scanEdgeBorderDepth(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  isRow: boolean,
  fromEnd: boolean,
  maxTrim: number,
  cornerInsetRatio: number,
  minSprocketTransitions: number,
): number {
  const dim = isRow ? height : width;
  const lineAt = (offset: number): number => (fromEnd ? dim - 1 - offset : offset);
  const cache = new Map<number, ScanlineClassification>();
  const getLine = (offset: number): ScanlineClassification => {
    const cached = cache.get(offset);
    if (cached) return cached;
    const stats = classifyBorderScanline(
      data, width, height, isRow, lineAt(offset), cornerInsetRatio, minSprocketTransitions,
    );
    cache.set(offset, stats);
    return stats;
  };

  const neutralBridgeMax = Math.min(5, Math.max(2, Math.round(dim * 0.005)));
  const darkMarkedBridgeMax = Math.min(12, Math.max(4, Math.round(dim * 0.018)));

  let trimmed = 0;
  while (trimmed < maxTrim) {
    const cur = getLine(trimmed);
    if (isConfirmedBorderKind(cur.kind)) {
      trimmed += 1;
      continue;
    }

    // Tolerate a 1px resampling blur line right on the outer canvas boundary
    // only when immediately followed by at least 3 confirmed border lines.
    if (trimmed === 0 && cur.isNeutral && cur.stdDev <= 20) {
      if (
        3 < maxTrim
        && isConfirmedBorderKind(getLine(1).kind)
        && isConfirmedBorderKind(getLine(2).kind)
        && isConfirmedBorderKind(getLine(3).kind)
      ) {
        trimmed += 1;
        continue;
      }
      break;
    }

    // Bridge thin dark film-edge markings (e.g., frame codes on black film stock)
    // only when already inside a border and followed closely by a sprocket band.
    if (trimmed > 0 && cur.kind === 'dark_marked_seam') {
      let bridgedTo = -1;
      const limit = Math.min(maxTrim - 1, trimmed + darkMarkedBridgeMax);
      for (let probe = trimmed + 1; probe <= limit; probe += 1) {
        const pk = getLine(probe).kind;
        if (pk === 'sprocket') {
          if (probe + 1 < maxTrim && getLine(probe + 1).kind === 'sprocket') {
            bridgedTo = probe;
          }
          break;
        }
        if (pk !== 'dark_marked_seam' && pk !== 'neutral_seam' && pk !== 'uniform_dark') break;
      }
      if (bridgedTo > trimmed) {
        trimmed = bridgedTo;
        continue;
      }
    }

    // Bridge thin anti-aliased neutral seams between adjacent border bands
    // (e.g., white paper margin -> gray AA seam -> black film-strip sprocket band).
    if (trimmed > 0 && cur.isNeutral) {
      let bridgedTo = -1;
      const limit = Math.min(maxTrim - 1, trimmed + neutralBridgeMax);
      for (let probe = trimmed + 1; probe <= limit; probe += 1) {
        const probeLine = getLine(probe);
        if (isConfirmedBorderKind(probeLine.kind)) {
          if (probe + 1 < maxTrim && isConfirmedBorderKind(getLine(probe + 1).kind)) {
            bridgedTo = probe;
          }
          break;
        }
        if (!probeLine.isNeutral) break;
      }
      if (bridgedTo > trimmed) {
        trimmed = bridgedTo;
        continue;
      }
    }

    break;
  }

  return trimmed;
}

/**
 * Scan inward up to 10% from each edge of the full storyboard image BEFORE
 * dividing into 3x3/2x2 cells. Safely strips outer white/near-white margins,
 * black outer frames, and black-with-white-perforation film-strip sprocket bands
 * while leaving already full-bleed images untouched.
 */
export function detectOuterStoryboardBorderTrimFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): BorderTrimInsets {
  if (width < 48 || height < 48 || data.length < width * height * 4) return ZERO_TRIM;
  const maxY = Math.floor(height * MAX_OUTER_TRIM_RATIO);
  const maxX = Math.floor(width * MAX_OUTER_TRIM_RATIO);
  return {
    top: scanEdgeBorderDepth(data, width, height, true, false, maxY, MAX_OUTER_TRIM_RATIO, 6),
    bottom: scanEdgeBorderDepth(data, width, height, true, true, maxY, MAX_OUTER_TRIM_RATIO, 6),
    left: scanEdgeBorderDepth(data, width, height, false, false, maxX, MAX_OUTER_TRIM_RATIO, 6),
    right: scanEdgeBorderDepth(data, width, height, false, true, maxX, MAX_OUTER_TRIM_RATIO, 6),
  };
}

/**
 * Scan inward up to 8% from each edge of a sliced panel to remove uniform
 * dark/light AI gutter lines and internal film-strip dividers without clipping
 * real scene content.
 */
export function detectUniformGutterTrimFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): BorderTrimInsets {
  if (width < 48 || height < 48 || data.length < width * height * 4) return ZERO_TRIM;
  const maxY = Math.floor(height * MAX_CELL_GUTTER_RATIO);
  const maxX = Math.floor(width * MAX_CELL_GUTTER_RATIO);
  return {
    top: scanEdgeBorderDepth(data, width, height, true, false, maxY, MAX_CELL_GUTTER_RATIO, 4),
    bottom: scanEdgeBorderDepth(data, width, height, true, true, maxY, MAX_CELL_GUTTER_RATIO, 4),
    left: scanEdgeBorderDepth(data, width, height, false, false, maxX, MAX_CELL_GUTTER_RATIO, 4),
    right: scanEdgeBorderDepth(data, width, height, false, true, maxX, MAX_CELL_GUTTER_RATIO, 4),
  };
}

function detectUniformGutterTrim(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): BorderTrimInsets {
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch {
    return ZERO_TRIM;
  }
  return detectUniformGutterTrimFromPixels(data, width, height);
}
