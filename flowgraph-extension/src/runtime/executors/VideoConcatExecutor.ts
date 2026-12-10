import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { asMediaList, mediaValue } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';
import { stitchInBrowser, stitchWait } from '../stitch/BrowserStitchEngine';
import { NativeStitchBridge, nativeCompatible } from '../stitch/NativeStitchBridge';
import type { StitchArtifact } from '../stitch/StitchArtifactStore';
import { isStitchArtifact, loadStitchArtifact, saveStitchArtifact, stitchArtifactUrl, acquireStitchArtifactUrl } from '../stitch/StitchArtifactStore';
import {
  EXTEND_DEDUP_DONE_KEY,
  EXTEND_LINEAGE_CONFIG_KEY,
  EXTEND_PRUNED_INDICES_KEY,
  expandStitchLineage,
} from '../stitch/ExtendPrefixDedup';
import { readCachedProviderVideoBlob, saveCachedProviderMedia } from '../assets/ProviderMediaCache';

const MP4_DATA_URL_PREFIX = 'data:video/mp4;base64,';
const MIN_REAL_MP4_BYTES = 1_000;
const MAX_REAL_MP4_BYTES = 128 * 1024 * 1024;

function compactBytesDigest(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((b + i) & 0xff), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ b, 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ ((b ^ (i & 0xff)) & 0xff), 0x27d4eb2f) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0')
    + h2.toString(16).padStart(8, '0')
    + h3.toString(16).padStart(8, '0')
    + h4.toString(16).padStart(8, '0')
    + ':'
    + bytes.byteLength.toString(36)
  );
}

function compactStringDigest(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((c + i) & 0xffff), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}:${text.length.toString(36)}`;
}

function tryDecodeMp4DataUrlToBlob(dataUrl: string): Blob | null {
  if (!dataUrl.startsWith(MP4_DATA_URL_PREFIX)) return null;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const raw = dataUrl.slice(MP4_DATA_URL_PREFIX.length);
  const b64 = /\s/.test(raw) ? raw.replace(/\s+/g, '') : raw;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const expectedBytes = Math.floor((b64.length * 3) / 4) - padding;
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < MIN_REAL_MP4_BYTES || expectedBytes > MAX_REAL_MP4_BYTES) {
    return null;
  }
  try {
    const headerBin = atob(b64.slice(0, 16));
    if (
      headerBin.length < 8
      || headerBin.charCodeAt(4) !== 0x66
      || headerBin.charCodeAt(5) !== 0x74
      || headerBin.charCodeAt(6) !== 0x79
      || headerBin.charCodeAt(7) !== 0x70
    ) {
      return null;
    }
    const out = new Uint8Array(new ArrayBuffer(expectedBytes));
    const CHAR_CHUNK = 4 * 1024 * 1024;
    let outOffset = 0;
    for (let i = 0; i < b64.length; i += CHAR_CHUNK) {
      const bin = atob(b64.slice(i, i + CHAR_CHUNK));
      for (let j = 0; j < bin.length; j += 1) {
        out[outOffset++] = bin.charCodeAt(j);
      }
    }
    return new Blob([outOffset === expectedBytes ? out : out.subarray(0, outOffset)], { type: 'video/mp4' });
  } catch {
    return null;
  }
}

async function blobToMp4DataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += 32_768) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 32_768)));
  }
  return MP4_DATA_URL_PREFIX + btoa(chunks.join(''));
}

const MIN_BROWSER_STITCH_TIMEOUT_MS = 1_000;
const BASE_BROWSER_STITCH_TIMEOUT_MS = 180_000;
const MAX_DYNAMIC_BROWSER_STITCH_TIMEOUT_MS = 600_000;
const MAX_EXPLICIT_BROWSER_STITCH_TIMEOUT_MS = 900_000;

function estimateTargetSeconds(clipCount: number, config: Record<string, unknown>): number {
  const expected = Number(config.expectedDurationSeconds);
  if (Number.isFinite(expected) && expected > 0) return Math.min(180, expected);
  const rawDurations = config.clipDurationsSeconds;
  if (rawDurations !== undefined && rawDurations !== null && rawDurations !== '') {
    try {
      const parsed = typeof rawDurations === 'string' ? JSON.parse(rawDurations) : rawDurations;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const nums = parsed.map((entry) => Number(entry));
        if (nums.every((n) => Number.isFinite(n) && n > 0)) {
          return Math.min(180, nums.reduce((sum, n) => sum + n, 0));
        }
      }
    } catch { /* ignore malformed override here; StitchTimeline fails closed later */ }
  }
  return Math.min(180, clipCount * 8);
}

function hasAudioMasteringConfig(config: Record<string, unknown>): boolean {
  if (config.normalizeAudioLoudness === true || config.normalizeAudioLoudness === 'true') return true;
  const fade = config.audioCrossfadeSeconds;
  if (fade === undefined || fade === null || fade === '') return false;
  if (typeof fade === 'number') return Number.isFinite(fade) && fade > 0;
  const trimmed = String(fade).trim();
  if (/^\d+(?:\.\d+)?ms$/i.test(trimmed)) return Number(trimmed.slice(0, -2)) > 0;
  if (/^\d+(?:\.\d+)?s?$/i.test(trimmed)) return Number(trimmed.replace(/s$/i, '')) > 0;
  return false;
}

/**
 * Scales the Browser Stitch deadline with clip count, target timeline duration,
 * and audio mastering work (LUFS loudness / crossfades), while keeping a bounded
 * upper cap (`600s` dynamic / `900s` explicit) and instant AbortSignal cancellation.
 */
export function computeBrowserStitchTimeoutMs(
  clipCount: number,
  config: Record<string, unknown>,
): number {
  const explicitRaw = config.browserStitchTimeoutMs;
  if (explicitRaw !== undefined && explicitRaw !== null && explicitRaw !== '') {
    const explicit = Number(explicitRaw);
    if (Number.isFinite(explicit)) {
      return Math.max(MIN_BROWSER_STITCH_TIMEOUT_MS, Math.min(MAX_EXPLICIT_BROWSER_STITCH_TIMEOUT_MS, Math.round(explicit)));
    }
  }
  const safeClips = Math.max(1, Math.min(32, Math.floor(Number.isFinite(clipCount) ? clipCount : 1)));
  const targetSeconds = estimateTargetSeconds(safeClips, config);
  const audioHeadroomMs = hasAudioMasteringConfig(config) ? 60_000 : 0;
  const dynamicMs = 60_000 + Math.round(targetSeconds * 4_500) + safeClips * 12_000 + audioHeadroomMs;
  return Math.max(BASE_BROWSER_STITCH_TIMEOUT_MS, Math.min(MAX_DYNAMIC_BROWSER_STITCH_TIMEOUT_MS, dynamicMs));
}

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
    // it and record which adjacent pairs originated from Extend lineage so
    // OfflineStitchEngine can deduplicate already-merged Flow Extend outputs
    // (proven via prefix duration + frame verification) without touching
    // explicitly user-wired clips or standalone continuations.
    const { videos, extendContinuationIndices } = expandStitchLineage(this.inputs(context));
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
      const sourceBlobs: Array<Blob | null> = [];
      const sourceOwners = new Map<string, string>();
      const sourceIds: string[] = [];
      const registerOwner = (ownerKey: string, mediaId: string): void => {
        const owner = sourceOwners.get(ownerKey);
        if (owner && owner !== mediaId) {
          throw new RuntimeError('MEDIA_FAILED', 'Different video media IDs resolved to identical source bytes or CDN object. Stitch stopped to prevent repeated or wrong footage.', { nodeId: context.nodeId });
        }
        sourceOwners.set(ownerKey, mediaId);
      };
      const addBlobSource = async (mediaId: string, blob: Blob): Promise<void> => {
        const ownerKey = 'digest:' + compactBytesDigest(new Uint8Array(await blob.arrayBuffer()));
        registerOwner(ownerKey, mediaId);
        const blobUrl = URL.createObjectURL(blob);
        releases.push(() => {
          try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
        });
        sources.push(blobUrl);
        sourceBlobs.push(blob);
        sourceIds.push(mediaId);
      };
      const addSource = async (mediaId: string, url: string): Promise<void> => {
        // Two distinct provider media IDs must not silently share one CDN object.
        // Live 2026-11-12: as29s returned the same /video/<cdn-id> URL for
        // two separately generated clips with different original Flow downloads.
        if (url.startsWith(MP4_DATA_URL_PREFIX)) {
          const decodedBlob = tryDecodeMp4DataUrlToBlob(url);
          if (decodedBlob) {
            void saveCachedProviderMedia(projectId, mediaId, decodedBlob);
            await addBlobSource(mediaId, decodedBlob);
            return;
          }
        }
        const key = url.startsWith('data:')
          ? 'digest:' + compactStringDigest(url)
          : url.startsWith('blob:')
            ? url
            : (() => { const parsed = new URL(url); return parsed.origin + parsed.pathname; })();
        registerOwner(key, mediaId);
        sources.push(url);
        sourceBlobs.push(null);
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
          try {
            const loaded = await stitchWait(loadStitchArtifact(video.mediaId, projectId), signal, 15000);
            await addBlobSource(video.mediaId, loaded.blob);
          } catch {
            const lease=await stitchWait(acquireStitchArtifactUrl(video.mediaId,projectId,'stitch-source'),signal,15000,l=>l.release());
            releases.push(lease.release);
            await addSource(video.mediaId,lease.url);
          }
          continue;
        }
        if (this.options.adapter?.captureStitchVideo) {
          const cachedBlob = await readCachedProviderVideoBlob(projectId, video.mediaId);
          if (cachedBlob) {
            await addBlobSource(video.mediaId, cachedBlob);
            continue;
          }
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
          await addSource(video.mediaId, captured.dataUrl);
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
          await addSource(video.mediaId, candidate);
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
          const cachedBlob = await readCachedProviderVideoBlob(projectId, video.mediaId);
          if (cachedBlob) {
            await addBlobSource(video.mediaId, cachedBlob);
            continue;
          }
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
        await addSource(video.mediaId, sourceUrl);
      }
      phase = 'offline-render';
      let artifact: StitchArtifact;
      const browserAbort = new AbortController();
      const cancelBrowser = () => browserAbort.abort();
      signal?.addEventListener('abort', cancelBrowser, {once:true});
      if(signal?.aborted) cancelBrowser();
      const timeout = computeBrowserStitchTimeoutMs(sources.length, context.config);
      let deadlineReached = false;
      const timer = setTimeout(()=>{deadlineReached=true;browserAbort.abort();},timeout);
      const prunedExtendParents: number[] = [];
      let extendDedupCompleted = false;
      const stitchConfig = extendContinuationIndices.length > 0
        ? {
            ...context.config,
            [EXTEND_LINEAGE_CONFIG_KEY]: extendContinuationIndices,
            [EXTEND_PRUNED_INDICES_KEY]: prunedExtendParents,
            [EXTEND_DEDUP_DONE_KEY]: () => { extendDedupCompleted = true; },
          }
        : context.config;
      try {
        // Await compositor cleanup before starting a different render engine.
        artifact = await (this.options.browserStitch ?? stitchInBrowser)(sources,stitchConfig,browserAbort.signal);
        if(deadlineReached) throw new RuntimeError('TIMEOUT','Browser Stitch exceeded its deadline.');
      } catch(error) {
        if(signal?.aborted) throw new RuntimeError('CANCELLED','Stitch was cancelled.');
        const effectiveError = deadlineReached && (!(error instanceof RuntimeError) || error.code === 'CANCELLED' || error.code === 'TIMEOUT')
          ? new RuntimeError('TIMEOUT', 'Browser Stitch exceeded its deadline.')
          : error;
        const recoverable = effectiveError instanceof RuntimeError && (
          effectiveError.code==='TIMEOUT'||effectiveError.code==='MEDIA_FAILED');
        if (!recoverable || (effectiveError instanceof RuntimeError && effectiveError.reason === 'RENDER_CLEANUP_UNCONFIRMED')
          || !nativeCompatible(context.config)) {
          throw effectiveError;
        }
        if (extendContinuationIndices.length > 0 && !extendDedupCompleted) {
          throw new RuntimeError(
            'MEDIA_FAILED',
            'Extend lineage deduplication did not complete before Browser Stitch failed; refusing Native Stitch fallback to prevent duplicate scenes.',
            { nodeId: context.nodeId, reason: 'EXTEND_DEDUP_INCOMPLETE' },
          );
        }
        const prunedSet = new Set(prunedExtendParents);
        const survivingIndices = sources
          .map((_, index) => index)
          .filter((index) => !prunedSet.has(index));
        if (survivingIndices.length < 2
          || survivingIndices.some((index) => !sources[index].startsWith(MP4_DATA_URL_PREFIX) && !sourceBlobs[index])) {
          throw effectiveError;
        }
        phase='native-fallback';
        console.warn('[FlowGraph] FALLBACK_TRIGGERED', {nodeId:context.nodeId,reason:deadlineReached?'TIMEOUT':effectiveError instanceof RuntimeError?effectiveError.reason??effectiveError.code:'UNKNOWN'});
        const nativeClips = await Promise.all(survivingIndices.map(async (index) => ({
          mediaId: sourceIds[index],
          source: sources[index].startsWith(MP4_DATA_URL_PREFIX)
            ? sources[index]
            : await blobToMp4DataUrl(sourceBlobs[index]!),
        })));
        artifact = await (this.options.nativeBridge ?? new NativeStitchBridge()).executeConcat(
          nativeClips,context.config,signal);
      } finally {clearTimeout(timer);signal?.removeEventListener('abort',cancelBrowser);}
      sources.length=0;sourceBlobs.length=0;sourceOwners.clear();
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
