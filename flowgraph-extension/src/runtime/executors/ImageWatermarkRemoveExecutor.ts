import { removeGeminiImageWatermark } from '../image/imageWatermarkEngine';
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia, mediaValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { isImageArtifact, loadImageArtifact, saveImageArtifact, imageArtifactUrl } from '../image/ImageArtifactStore';

type ImageAdapter = Pick<GoogleFlowAdapter, 'resolvePreviewUrl'> & Partial<Pick<GoogleFlowAdapter, 'captureImageBytes'>>;

/** Image watermark restoration runs locally; output is durable IDB media, not
 * a forged Google Flow mediaId. Explicit upload is a separate provider action. */
export class ImageWatermarkRemoveExecutor implements NodeExecutor {
  readonly kind = 'imageWatermarkRemove';
  constructor(private readonly adapter: ImageAdapter) {}

  validate(context: NodeExecutionContext): ValidationResult {
    const media = asMedia(context.inputs.image);
    const projectId = context.context.activeProject.projectId;
    const errors: string[] = [];
    if (!media || media.type !== 'IMAGE') errors.push('Xóa watermark ảnh cần nối cổng IMAGE.');
    else if (media.projectId !== projectId) errors.push('Ảnh thuộc dự án khác.');
    if (!projectId) errors.push('Chưa chọn dự án.');
    return { valid: errors.length === 0, errors };
  }

  async execute(context: NodeExecutionContext, signal?: AbortSignal): Promise<NodeExecutorOutput> {
    const effectiveSignal = signal ?? context.context?.abortSignal;
    const validation = this.validate(context);
    if (!validation.valid) throw new RuntimeError('INVALID_INPUT', validation.errors.join(' '), { nodeId: context.nodeId });
    const input = asMedia(context.inputs.image)!;
    const projectId = context.context.activeProject.projectId;
    const abort = () => {
      context.context?.throwIfAborted?.();
      if (effectiveSignal?.aborted) throw new RuntimeError('CANCELLED', 'Đã hủy xử lý watermark ảnh.', { nodeId: context.nodeId });
    };
    abort();
    let bitmap: ImageBitmap | undefined;
    try {
      let source: Blob;
      if (isImageArtifact(input.mediaId)) {
        source = await loadImageArtifact(input.mediaId, projectId);
      } else {
        const url = input.previewUrl || await this.adapter.resolvePreviewUrl(input.mediaId, projectId, 'IMAGE').catch(() => '');
        abort();
        let fetchedBlob: Blob | undefined;
        if (url && /^(https:\/\/|blob:|data:image\/)/.test(url)) {
          try {
            const response = await fetch(url, { signal: effectiveSignal });
            if (response.ok) fetchedBlob = await response.blob();
          } catch (error) {
            abort();
            void error;
            /* cross-origin /asb/ or authenticated CDN may need Flow tab capture */
          }
        }
        if (!fetchedBlob && this.adapter.captureImageBytes) {
          abort();
          const captured = await this.adapter.captureImageBytes(input.mediaId, projectId, url || undefined);
          abort();
          if (captured.dataUrl?.startsWith('data:image/')) {
            fetchedBlob = await fetch(captured.dataUrl, { signal: effectiveSignal }).then((r) => r.blob());
          }
        }
        if (!fetchedBlob) throw Error('No verified image source URL.');
        source = fetchedBlob;
      }
      if (!source.size || source.size > 45_000_000) throw Error('Image source exceeds size budget.');
      bitmap = await createImageBitmap(source);
      if (bitmap.width * bitmap.height > 36_000_000) throw Error('Image exceeds 36MP.');
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw Error('Canvas 2D unavailable.');
      ctx.drawImage(bitmap, 0, 0);
      const original = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      const cleaned = await removeGeminiImageWatermark(original);
      abort();
      if (typeof console !== 'undefined' && typeof console.info === 'function') {
        console.info('[FlowGraph][ImageWatermark]', {
          width: bitmap.width,
          height: bitmap.height,
          applied: cleaned.meta.applied,
          engine: cleaned.meta.engine,
          durationMs: cleaned.meta.durationMs,
          detection: cleaned.meta.detection ?? null,
          skipReason: cleaned.meta.skipReason ?? null,
        });
      }
      if (!cleaned.meta.applied) {
        // A valid source without a compatible Gemini overlay is not a processing
        // failure. Pass through the ORIGINAL media identity (no fake clean asset)
        // and surface an explicit unchanged status in the canvas.
        abort();
        const previewUrl = isImageArtifact(input.mediaId)
          ? await imageArtifactUrl(input.mediaId, projectId)
          : input.previewUrl || '';
        const unchanged = { ...input, previewUrl, watermarkStatus: 'unchanged' as const };
        return {
          outputs: { image: mediaValue(unchanged) },
          result: {
            type: 'image', mediaId: input.mediaId, projectId, previewUrl,
            mimeType: source.type || 'image/png',
            fileName: 'original-unchanged.' + (source.type === 'image/jpeg' ? 'jpg' : source.type === 'image/webp' ? 'webp' : 'png'),
            watermarkStatus: 'unchanged' as const,
            watermarkReason: 'Không phát hiện watermark Gemini tương thích; ảnh gốc được giữ nguyên.',
          },
        };
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(cleaned.imageData.data), bitmap.width, bitmap.height), 0, 0);
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('PNG encoding failed.')), 'image/png'));
      abort();
      const mediaId = await saveImageArtifact(projectId, png, effectiveSignal);
      const previewUrl = await imageArtifactUrl(mediaId, projectId);
      const fileName = 'watermark-clean-' + input.mediaId.slice(0, 12).replace(/[^a-z0-9_-]/gi, '') + '.png';
      const media = { provider: 'GOOGLE_FLOW' as const, type: 'IMAGE' as const,
        mediaId, projectId, previewUrl, mimeType: 'image/png', fileName, watermarkStatus: 'cleaned' as const };
      return {
        outputs: { image: mediaValue(media) },
        result: { type: 'image', mediaId, projectId, previewUrl, mimeType: 'image/png', fileName, watermarkStatus: 'cleaned' as const },
      };
    } catch (error) {
      if (error instanceof RuntimeError) throw error;
      if (effectiveSignal?.aborted || context.context?.aborted) {
        throw new RuntimeError('CANCELLED', 'Đã hủy xử lý watermark ảnh.', { nodeId: context.nodeId });
      }
      throw new RuntimeError('MEDIA_FAILED', 'Xóa watermark ảnh không hoàn tất (' +
        (error instanceof Error ? error.name : 'UnknownError') + ').', { nodeId: context.nodeId });
    } finally { bitmap?.close(); }
  }
  retryable(): boolean { return false; }
}
