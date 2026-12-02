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
    let first: RuntimeMediaRef | undefined;
    for (let i = 0; i < crops.length; i += 1) {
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
      const shot: RuntimeMediaRef = {
        provider: 'GOOGLE_FLOW',
        type: 'IMAGE',
        mediaId: uploaded.mediaId,
        projectId,
        previewUrl: uploaded.previewUrl,
        mimeType: 'image/jpeg',
        fileName,
      };
      first ??= shot;
      outputs['shot' + (i + 1)] = mediaValue(shot);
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
      },
    };
    } finally {
      releaseArtifactUrl?.();
    }
  }
}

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
        const dim = format === '2x2' ? 2 : 3;
        const result: string[] = [];
        for (let row = 0; row < dim; row += 1) {
          for (let col = 0; col < dim; col += 1) {
            const x0 = Math.floor(image.naturalWidth * col / dim);
            const x1 = Math.floor(image.naturalWidth * (col + 1) / dim);
            const y0 = Math.floor(image.naturalHeight * row / dim);
            const y1 = Math.floor(image.naturalHeight * (row + 1) / dim);
            const marginX = cleanBorders ? Math.floor((x1 - x0) * 0.02) : 0;
            const marginY = cleanBorders ? Math.floor((y1 - y0) * 0.02) : 0;
            const width = x1 - x0 - 2 * marginX;
            const height = y1 - y0 - 2 * marginY;
            if (width < 1 || height < 1) throw new Error('Storyboard panel has no pixels.');
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Storyboard 2D canvas is unavailable.');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(image, x0 + marginX, y0 + marginY, width, height, 0, 0, width, height);
            result.push(canvas.toDataURL('image/jpeg', 0.92));
          }
        }
        finish(undefined, result);
      } catch (error) {
        finish(new RuntimeError('MEDIA_FAILED', error instanceof Error ? error.message : 'Storyboard crop failed.'));
      }
    };
    image.src = url;
  });
}
