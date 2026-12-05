import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMediaList, mediaValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { stitchInBrowser, stitchWait } from '../stitch/BrowserStitchEngine';
import { NativeStitchBridge, nativeCompatible } from '../stitch/NativeStitchBridge';
import type { StitchArtifact } from '../stitch/StitchArtifactStore';
import { isStitchArtifact, saveStitchArtifact, stitchArtifactUrl, acquireStitchArtifactUrl } from '../stitch/StitchArtifactStore';

export class VideoConcatExecutor implements NodeExecutor {
  readonly kind = 'videoConcat';
  constructor(private readonly options: { adapter?: GoogleFlowAdapter; nativeBridge?: Pick<NativeStitchBridge, 'executeConcat'>; browserStitch?: typeof stitchInBrowser } = {}) {}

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
  async execute(context: NodeExecutionContext, abortSignal?: AbortSignal): Promise<NodeExecutorOutput> {
    const signal = abortSignal ?? context.context?.abortSignal;
    context.context?.throwIfAborted?.();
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
    const releases: (()=>void)[]=[];
    let phase = 'prepare';
    try {
      const sources: string[] = [];
      const sourceOwners = new Map<string, string>();
      const sourceIds: string[] = [];
      const addSource = (mediaId: string, url: string): void => {
        // Two distinct provider media IDs must not silently share one CDN object.
        // Live 2026-11-12: as29s returned the same /video/<cdn-id> URL for
        // two separately generated clips with different original Flow downloads.
        const key = url.startsWith('data:')
          ? url
          : (() => { const parsed = new URL(url); return parsed.origin + parsed.pathname; })();
        const owner = sourceOwners.get(key);
        if (owner && owner !== mediaId) {
          throw new RuntimeError('MEDIA_FAILED', 'Different video media IDs resolved to identical source bytes or CDN object. Stitch stopped to prevent repeated or wrong footage.', { nodeId: context.nodeId });
        }
        sourceOwners.set(key, mediaId);
        sources.push(url);
        sourceIds.push(mediaId);
      };
      const captureExactWithRetry = async (mediaId: string, keepOnEditor = false) => {
        if (!this.options.adapter?.captureStitchVideo) {
          throw new RuntimeError('MEDIA_FAILED', 'Stitch adapter cannot capture the exact provider clip.', { nodeId: context.nodeId });
        }
        for (let attempt = 0; attempt < 2; attempt++) {
          if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.', { nodeId: context.nodeId });
          try {
            const captureCall = keepOnEditor
              ? this.options.adapter.captureStitchVideo(mediaId, projectId, { keepOnEditor: true })
              : this.options.adapter.captureStitchVideo(mediaId, projectId);
            return await stitchWait(captureCall, signal, 330_000);
          } catch (error) {
            if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.', { nodeId: context.nodeId });
            const text = error instanceof Error ? error.message : '';
            // The Flow editor sometimes revokes a just-downloaded Blob before
            // its CDP receipt can be consumed. Retry only this read operation,
            // never the upstream Generate or a node with unknown submission.
            if (attempt !== 0 || !/Exact clip capture did not get an accessible Flow blob|Provider blob capture: Failed to fetch/i.test(text)) throw error;
            await new Promise<void>((resolve) => setTimeout(resolve, 800));
          }
        }
        throw new RuntimeError('MEDIA_FAILED', 'Exact-video capture retries exhausted.', { nodeId: context.nodeId });
      };
      for (const [index, video] of videos.entries()) {
        phase = 'exact-source-' + (index + 1);
        if (isStitchArtifact(video.mediaId)) {
          const lease=await stitchWait(acquireStitchArtifactUrl(video.mediaId,projectId,'stitch-source'),signal,15000,l=>l.release());
          releases.push(lease.release);
          addSource(video.mediaId,lease.url);
          continue;
        }
        if (this.options.adapter?.captureStitchVideo) {
          // Provider preview/status can alias another completed clip. Capture
          // original MP4 bytes from this exact /edit/<mediaId> Flow UI, without
          // requesting a new generation or trusting the shared CDN URL.
          // Stay on the editor between consecutive clips (index < length - 1) so
          // multi-clip Stitch avoids redundant full-page gallery reloads.
          const captured = await captureExactWithRetry(video.mediaId, index < videos.length - 1);
          if (captured.mediaId !== video.mediaId || captured.projectId !== projectId
            || captured.mimeType !== 'video/mp4'
            || !captured.dataUrl.startsWith('data:video/mp4;base64,')) {
            throw new RuntimeError('MEDIA_FAILED', 'Exact Stitch capture did not match the requested provider clip.', { nodeId: context.nodeId });
          }
          addSource(video.mediaId, captured.dataUrl);
          continue;
        }
        // Legacy adapters without exact capture are allowed only when every
        // resolved CDN object stays unique across distinct media IDs.
        // Provider video refs can carry a poster/image URL while the exact
        // video is still being hydrated. Never send /asb/ or JPEG to the Stitch
        // video decoder merely because the URL is HTTPS.
        const candidate = typeof video.previewUrl === 'string' ? video.previewUrl : '';
        const isPoster = /\/asb\/|\/image\/|\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(candidate);
        if (candidate.startsWith('https://') && !isPoster) {
          addSource(video.mediaId, candidate);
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
          const captured = await captureExactWithRetry(video.mediaId);
          if (captured.mediaId === video.mediaId && captured.projectId === projectId
            && captured.mimeType === 'video/mp4'
            && captured.dataUrl.startsWith('data:video/mp4;base64,')) {
            sourceUrl = captured.dataUrl;
          }
        }
        if (!sourceUrl || !(/^(?:https:\/\/|data:video\/mp4;base64,)/i.test(sourceUrl))) {
          throw new RuntimeError('MEDIA_FAILED', 'Cannot resolve exact VIDEO for Stitch. The clip may exist in Flow but its playable source is not accessible; no regeneration attempted.');
        }
        addSource(video.mediaId, sourceUrl);
      }
      phase = 'offline-render';
      let artifact: StitchArtifact;
      const browserAbort = new AbortController();
      const cancelBrowser = () => browserAbort.abort();
      signal?.addEventListener('abort', cancelBrowser, {once:true});
      if(signal?.aborted) cancelBrowser();
      const requestedTimeout = Number(context.config.browserStitchTimeoutMs ?? 180000);
      const timeout = Number.isFinite(requestedTimeout) ? Math.max(1000,Math.min(600000,requestedTimeout)) : 180000;
      let deadlineReached = false;
      const timer = setTimeout(()=>{deadlineReached=true;browserAbort.abort();},timeout);
      try {
        // Await compositor cleanup before starting a different render engine.
        artifact = await (this.options.browserStitch ?? stitchInBrowser)(sources,context.config,browserAbort.signal);
        if(deadlineReached) throw new RuntimeError('TIMEOUT','Browser Stitch exceeded its deadline.');
      } catch(error) {
        if(signal?.aborted) throw new RuntimeError('CANCELLED','Stitch was cancelled.');
        const recoverable = error instanceof RuntimeError && (
          error.code==='TIMEOUT'||error.code==='MEDIA_FAILED'||(deadlineReached&&error.code==='CANCELLED'));
        if(!recoverable || (error instanceof RuntimeError&&error.reason==='RENDER_CLEANUP_UNCONFIRMED')
          || !nativeCompatible(context.config) || sources.some(s=>!s.startsWith('data:video/mp4;base64,'))) throw error;
        phase='native-fallback';
        console.warn('[FlowGraph] FALLBACK_TRIGGERED', {nodeId:context.nodeId,reason:deadlineReached?'TIMEOUT':error instanceof RuntimeError?error.reason??error.code:'UNKNOWN'});
        artifact = await (this.options.nativeBridge ?? new NativeStitchBridge()).executeConcat(
          sources.map((source,index)=>({source,mediaId:sourceIds[index]})),context.config,signal);
      } finally {clearTimeout(timer);signal?.removeEventListener('abort',cancelBrowser);}
      sources.length=0;sourceOwners.clear();
      if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.', { nodeId: context.nodeId });
      phase = 'save-artifact';
      const mediaId = await saveStitchArtifact(projectId, artifact, signal);
      phase = 'open-artifact';
      const previewUrl = await stitchWait(stitchArtifactUrl(mediaId, projectId), signal);
      const media = { provider: 'GOOGLE_FLOW' as const, type: 'VIDEO' as const, mediaId, projectId,
        previewUrl, mimeType: artifact.blob.type, fileName: `stitch-${mediaId.slice(11)}.${artifact.blob.type==='video/mp4'?'mp4':'webm'}` };
      return { outputs: { video: mediaValue(media) }, result: { ...media, type: 'video' } };
    } catch (error) {
      if (error instanceof RuntimeError) throw error;
      // Classify well-known provider bridge failures without exposing URLs,
      // tokens, raw provider response bodies, or downloaded filenames.
      const detail = error instanceof Error ? error.message : '';
      const safeReason = /Could not attach debugger|Another debugger is already attached/i.test(detail) ? 'CDP_ATTACH'
        : /Exact clip capture did not get an accessible Flow blob/i.test(detail) ? 'NO_CAPTURE_BLOB'
        : /Provider blob capture/i.test(detail) ? 'BLOB_UNREADABLE'
        : /Could not find.*video|Download.*menu|original.*720p/i.test(detail) ? 'DOWNLOAD_UI'
        : /chrome\.runtime\.lastError|Extension context invalidated|Receiving end does not exist/i.test(detail) ? 'BRIDGE_CONTEXT'
        : /timed out|timeout/i.test(detail) ? 'TIMEOUT'
        : /No response|Service worker not reachable/i.test(detail) ? 'BRIDGE_NO_REPLY'
        : 'UNCLASSIFIED';
      const safeBridgeCode = typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' && /^[A-Z_]{2,40}$/.test(error.code) ? error.code : 'UNKNOWN';
      // Preserve only the exception class; raw provider error strings may
      // contain signed media URLs and must never leak into workflow logs.
      const failureClass = error instanceof Error ? error.name : 'UnknownError';
      const knownCode = typeof error === 'object' && error !== null
        && typeof (error as { code?: unknown }).code === 'string'
        && /^[A-Z_]{2,40}$/.test(String((error as { code?: unknown }).code))
        ? String((error as { code?: string }).code) : 'UNKNOWN';
      // Expose only a fixed stage and safe error class/code. Raw errors can
      // contain provider URLs, credentials, or internal browser details.
      throw new RuntimeError('MEDIA_FAILED', 'Stitch failed at ' + phase + ' (' + failureClass + '/' + knownCode + '/' + safeBridgeCode + '/' + safeReason + '); no completed output was published.', { nodeId: context.nodeId });
    } finally { for(const release of releases)release(); }
  }
}
