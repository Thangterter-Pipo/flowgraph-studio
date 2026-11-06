import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMediaList, mediaValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { stitchInBrowser, stitchWait } from '../stitch/BrowserStitchEngine';
import { isStitchArtifact, saveStitchArtifact, stitchArtifactUrl } from '../stitch/StitchArtifactStore';

export class VideoConcatExecutor implements NodeExecutor {
  readonly kind = 'videoConcat';
  constructor(private readonly options: { adapter?: GoogleFlowAdapter } = {}) {}

  private inputs(context: NodeExecutionContext) {
    const values = [context.inputs.videos, context.inputs.video].flatMap((value) => value === undefined ? [] : Array.isArray(value) ? value : [value]);
    const videos = asMediaList(values);
    if (!videos.length || videos.length !== values.length || videos.some((video) => video.type !== 'VIDEO' || !video.mediaId)) {
      throw new RuntimeError('INVALID_INPUT', 'Stitch / Timeline requires at least 1 video input; every connected input must be a video.');
    }
    const expectedRaw = context.config.expectedClipCount;
    if (expectedRaw !== undefined) {
      const expected = Number(expectedRaw);
      if (!Number.isInteger(expected) || expected < 1 || videos.length !== expected) {
        throw new RuntimeError('INVALID_INPUT', 'Stitch planned ' + String(expectedRaw) + ' clips but received ' + videos.length + '; refusing an incomplete film.');
      }
    }
    return videos;
  }
  validate(context: NodeExecutionContext): ValidationResult {
    try { this.inputs(context); return { valid: true, errors: [] }; }
    catch (error) { return { valid: false, errors: [error instanceof Error ? error.message : 'Invalid Stitch inputs.'] }; }
  }
  async execute(context: NodeExecutionContext, signal?: AbortSignal): Promise<NodeExecutorOutput> {
    if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.', { nodeId: context.nodeId });
    // Extend continuations carry their lineage (source, extension, ...): expand
    // it so the film contains every clip, dropping consecutive duplicates.
    const videos = this.inputs(context)
      .flatMap((video) => video.segments?.length ? video.segments : [video])
      .filter((video, index, all) => index === 0 || all[index - 1].mediaId !== video.mediaId);
    const projectId = context.context.activeProject?.projectId ?? videos[0].projectId;
    if (!projectId || videos.some((video) => video.projectId !== projectId)) {
      throw new RuntimeError('PROJECT_ISOLATION', 'All Stitch inputs must belong to the active project.');
    }
    // Single input is an unchanged upstream reference, not a rendered artifact.
    if (videos.length === 1) return { outputs: { video: mediaValue(videos[0]) } };
    try {
      const sources: string[] = [];
      for (const video of videos) {
        if (isStitchArtifact(video.mediaId)) {
          sources.push(await stitchWait(stitchArtifactUrl(video.mediaId, projectId), signal));
          continue;
        }
        // Provider video refs can carry a poster/image URL while the exact
        // video is still being hydrated. Never send /asb/ or JPEG to the Stitch
        // video decoder merely because the URL is HTTPS.
        const candidate = typeof video.previewUrl === 'string' ? video.previewUrl : '';
        const isPoster = /\/asb\/|\/image\/|\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(candidate);
        if (candidate.startsWith('https://') && !isPoster) {
          sources.push(candidate);
          continue;
        }
        if (!this.options.adapter) throw new RuntimeError('MEDIA_FAILED', 'Stitch requires the exact provider source resolver.');
        // Generation may finish with a verified video mediaId but no signed
        // preview URL. Passive probe first, then resolve this exact media via
        // Flow's own download action (never regenerate the scene).
        const response = await stitchWait(
          this.options.adapter.waitForMedia({ mediaId: video.mediaId, projectId, playbackRecovery: true, mediaType: 'VIDEO' }), signal,
        );
        const media = response.media;
        let sourceUrl = response.status === 'SUCCESSFUL'
          && media?.mediaId === video.mediaId && media.projectId === projectId && media.type === 'VIDEO'
          ? media.previewUrl : undefined;
        if (!sourceUrl) {
          if (!this.options.adapter.captureStitchVideo) {
            throw new RuntimeError('MEDIA_FAILED', 'Stitch adapter cannot capture the exact provider VIDEO source.');
          }
          // Flow serves original MP4 as a page-owned blob: URL which is revoked
          // as soon as its editor is closed. Capture the bytes inside that exact
          // editor session and send a self-contained data:video/mp4 URI to this
          // browser compositor. No new generation is submitted.
          const captured = await stitchWait(
            this.options.adapter.captureStitchVideo(video.mediaId, projectId),
            signal, 330_000,
          );
          if (captured.mediaId === video.mediaId && captured.projectId === projectId
            && captured.mimeType === 'video/mp4'
            && captured.dataUrl.startsWith('data:video/mp4;base64,')) {
            sourceUrl = captured.dataUrl;
          }
        }
        if (!sourceUrl || !(/^(?:https:\/\/|data:video\/mp4;base64,)/i.test(sourceUrl))) {
          throw new RuntimeError('MEDIA_FAILED', 'Cannot resolve exact VIDEO for Stitch. The clip may exist in Flow but its playable source is not accessible; no regeneration attempted.');
        }
        sources.push(sourceUrl);
      }
      const artifact = await stitchInBrowser(sources, context.config, signal);
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.', { nodeId: context.nodeId });
      const mediaId = await saveStitchArtifact(projectId, artifact, signal);
      const previewUrl = await stitchWait(stitchArtifactUrl(mediaId, projectId), signal);
      const media = { provider: 'GOOGLE_FLOW' as const, type: 'VIDEO' as const, mediaId, projectId,
        previewUrl, mimeType: artifact.blob.type, fileName: `stitch-${mediaId.slice(11)}.webm` };
      return { outputs: { video: mediaValue(media) }, result: { ...media, type: 'video' } };
    } catch (error) {
      if (error instanceof RuntimeError) throw error;
      // Preserve only the exception class; raw provider error strings may
      // contain signed media URLs and must never leak into workflow logs.
      const failureClass = error instanceof Error ? error.name : 'UnknownError';
      throw new RuntimeError('MEDIA_FAILED', 'Stitch failed (' + failureClass + '); no completed output was published.', { nodeId: context.nodeId });
    }
  }
}
