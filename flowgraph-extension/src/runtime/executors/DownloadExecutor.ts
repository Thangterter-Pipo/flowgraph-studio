// DownloadExecutor (FG-0604) — downloads the upstream media artifact to the user's
// machine. Success only when the browser download completes (or at least starts
// with a provider-confirmed file). Never fakes success.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMedia } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { isStitchArtifact, stitchArtifactUrl, acquireStitchArtifactUrl } from '../stitch/StitchArtifactStore';
import { isImageArtifact, imageArtifactUrl, acquireImageArtifactUrl } from '../image/ImageArtifactStore';

export interface DownloadExecutorOptions {
  adapter: GoogleFlowAdapter;
}

export class DownloadExecutor implements NodeExecutor {
  readonly kind = 'download';
  private readonly adapter: GoogleFlowAdapter;

  constructor(options: DownloadExecutorOptions) {
    this.adapter = options.adapter;
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const media = asMedia(context.inputs.media);
    if (!media) return { valid: false, errors: ['Download requires a media input from a connected node.'] };
    return { valid: true, errors: [] };
  }

  async execute(context: NodeExecutionContext): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const media = asMedia(context.inputs.media);
    if (!media) throw new RuntimeError('INVALID_INPUT', 'Download received no media input.', { nodeId: context.nodeId });

    const activeProject = context.context.activeProject.projectId;
    if (!media.projectId || media.projectId !== activeProject) {
      throw new RuntimeError(
        'PROJECT_ISOLATION',
        `Download media belongs to project ${media.projectId ?? 'none'}, not the active project ${activeProject}.`,
        { nodeId: context.nodeId },
      );
    }

    const fileName = media.watermarkStatus === 'unchanged'
      ? 'flowgraph-original-unchanged'
      : String(context.config.fileName ?? `flowgraph-${media.mediaId.slice(0, 8)}`);
    // User preference: never download finished media unexpectedly.
    const autoDownload = context.config.autoDownload === 'true' || context.config.autoDownload === true;
    if (isImageArtifact(media.mediaId)) {
      const lease=autoDownload?await acquireImageArtifactUrl(media.mediaId,activeProject,'download'):undefined;
      try {
      const sourceMimeType = media.mimeType || 'image/png';
      const extension = sourceMimeType === 'image/jpeg' ? '.jpg' : sourceMimeType === 'image/webp' ? '.webp' : '.png';
      const filename = fileName.replace(/\.(?:png|jpe?g|webp)$/i, '') + extension;
      let savedFile = filename;
      if (autoDownload) {
        if (typeof chrome === 'undefined' || !chrome.downloads?.download) {
          throw new RuntimeError('MEDIA_FAILED', 'Chrome downloads permission is required.');
        }
        const safeName = filename.replace(/[\\/:*?"<>|]/g, '_');
        const id = await chrome.downloads.download({ url: lease!.url, filename: safeName,
          saveAs: false, conflictAction: 'uniquify' });
        if (!Number.isSafeInteger(id) || id <= 0) throw new RuntimeError('MEDIA_FAILED', 'Local image download was rejected.');
        const started = Date.now();
        for (;;) {
          context.context.throwIfAborted();
          const [item] = await chrome.downloads.search({ id });
          if (item?.state === 'complete') { savedFile = item.filename || safeName; break; }
          if (item?.state === 'interrupted') throw new RuntimeError('MEDIA_FAILED', 'Local image download failed.');
          if (Date.now() - started > 90_000) throw new RuntimeError('TIMEOUT', 'Local image download timed out.');
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
      return { outputs: { file: { type: 'file', value: savedFile } },
        result: { type: 'image', mediaId: media.mediaId, projectId: activeProject,
          previewUrl: await imageArtifactUrl(media.mediaId,activeProject), mimeType: sourceMimeType, fileName: savedFile,
          watermarkStatus: media.watermarkStatus } };
      }finally{lease?.release();}
    }
    if (isStitchArtifact(media.mediaId)) {
      const lease=autoDownload?await acquireStitchArtifactUrl(media.mediaId,activeProject,'download'):undefined;
      try {
      let savedFile = media.mediaId;
      if (autoDownload) {
        if (typeof chrome === 'undefined' || !chrome.downloads?.download) {
          throw new RuntimeError('MEDIA_FAILED', 'Native Stitch export requires the Chrome downloads permission.');
        }
        const baseName = fileName.replace(/[\\/]/g, '/').split('/').pop() || 'FlowGraph_Stitch';
        // Intentionally strips ASCII control characters (0x00–0x1F) along with
        // path/reserved chars so the download filename is filesystem-safe.
        // eslint-disable-next-line no-control-regex
        const safeName = baseName.replace(/[\\/:*?"<>|\x00-\x1F]/g, '_');
        const extension = media.mimeType === 'video/mp4' ? '.mp4' : '.webm';
        const basename = safeName.replace(/\.(?:mp4|webm)$/i, '');
        const filename = basename + extension;
        const id = await chrome.downloads.download({
          url: lease!.url, filename, saveAs: false, conflictAction: 'uniquify',
        });
        if (!Number.isSafeInteger(id) || id <= 0) {
          throw new RuntimeError('MEDIA_FAILED', 'Chrome did not accept the Stitch artifact download.');
        }
        const startedAt = Date.now();
        let completed: string | undefined;
        while (Date.now() - startedAt < 90_000) {
          context.context.throwIfAborted();
          const [item] = await chrome.downloads.search({ id });
          if (item?.state === 'interrupted') {
            throw new RuntimeError('MEDIA_FAILED', 'Stitch artifact download was interrupted.');
          }
          if (item?.state === 'complete') {
            completed = item.filename || filename;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        if (!completed) throw new RuntimeError('TIMEOUT', 'Stitch artifact browser download did not complete.');
        savedFile = completed;
      }
      return { outputs: { file: { type: 'file', value: savedFile } },
        result: { type: 'video', mediaId: media.mediaId, projectId: activeProject,
          previewUrl: await stitchArtifactUrl(media.mediaId,activeProject), mimeType: media.mimeType, fileName: autoDownload ? savedFile : undefined } };
      }finally{lease?.release();}
    }

    let savedFilename = fileName;

    if (autoDownload) {
      try {
        const result = await this.adapter.downloadMedia({
          mediaId: media.mediaId,
          projectId: media.projectId,
          fileName,
          mediaType: media.type,
          url: media.previewUrl,
        });
        if (!result.ok) {
          throw new RuntimeError('MEDIA_FAILED', result.error ?? 'Download failed.', { nodeId: context.nodeId });
        }
        if (result.filename) savedFilename = result.filename;
      } catch (err) {
        if (media.type === 'IMAGE' && this.adapter.captureImageBytes && typeof chrome !== 'undefined' && chrome.downloads?.download) {
          const captured = await this.adapter.captureImageBytes(media.mediaId, media.projectId, media.previewUrl);
          const ext = captured.mimeType === 'image/webp' ? '.webp' : captured.mimeType === 'image/png' ? '.png' : '.jpg';
          const safeName = fileName.replace(/[\\/:*?"<>|]/g, '_').replace(/\.(?:png|jpe?g|webp)$/i, '') + ext;
          const id = await chrome.downloads.download({
            url: captured.dataUrl,
            filename: safeName,
            saveAs: false,
            conflictAction: 'uniquify',
          });
          if (!Number.isSafeInteger(id) || id <= 0) throw err;
          const started = Date.now();
          let completed: string | undefined;
          while (Date.now() - started < 90_000) {
            context.context.throwIfAborted();
            const [item] = await chrome.downloads.search({ id });
            if (item?.state === 'complete') { completed = item.filename || safeName; break; }
            if (item?.state === 'interrupted') throw new RuntimeError('MEDIA_FAILED', item.error || 'Image download interrupted.', { nodeId: context.nodeId });
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          savedFilename = completed || safeName;
        } else {
          throw err;
        }
      }
    }

    return {
      outputs: {
        file: {
          type: 'file' as const,
          value: savedFilename,
        },
      },
      result: {
        type: media.type === 'VIDEO' ? 'video' : 'image',
        mediaId: media.mediaId,
        projectId: media.projectId,
        previewUrl: media.previewUrl ?? '',
        mimeType: media.mimeType ?? (media.type === 'IMAGE' ? 'image/jpeg' : 'video/mp4'),
        fileName: savedFilename,
      },
    };
  }
}
