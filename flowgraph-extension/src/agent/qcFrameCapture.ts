/** Collects actual media pixels, without inventing previews. */
export type VisualFrame = { label: string; dataUrl: string };

export interface DenseTemporalFrame extends VisualFrame {
  timestampSec: number;
  frameIndex: number;
  width: number;
  height: number;
  rgba?: Uint8ClampedArray;
}

export interface DenseFrameCaptureOptions {
  /** Sampling interval in seconds for Level 2 dense sweep (default 0.25s). */
  intervalSec?: number;
  /** Maximum frames extracted in a single sweep (default 64, max 240). */
  maxSamples?: number;
  /** Explicit timestamps in seconds (e.g. Level 3 burst window [t*-0.25, t*, t*+0.25, t*+0.50]). */
  timestampsSec?: number[];
  /** Maximum longer-edge dimension in pixels (default 640). */
  maxWidth?: number;
  /** JPEG encoding quality in (0, 1] (default 0.68). */
  quality?: number;
  /** Whether to populate raw RGBA pixels for CanvasAnomalyDetector (default true). */
  includeRgba?: boolean;
  signal?: AbortSignal;
}

export interface DenseFrameCaptureResult {
  frames: DenseTemporalFrame[];
  durationSec: number;
  width: number;
  height: number;
  decoder: 'mediabunny_webcodecs' | 'html_video_seek';
  intervalSec: number;
}

export class FrameCaptureError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'FrameCaptureError';
  }
}

const LIMIT = 400000;
const TIMEOUT = 18000;

function loadWithTimeout<T>(
  work: (ok: (value: T) => void, bad: (error: unknown) => void) => void,
  onTimeout?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      onTimeout?.();
      reject(new FrameCaptureError('MEDIA_TIMEOUT', 'Media không phản hồi kịp thời.'));
    }, TIMEOUT);
    work(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

function create2dSurface(
  width: number,
  height: number,
): {
  width: number;
  height: number;
  ctx: CanvasRenderingContext2D;
  toJpegDataUrl: (quality: number) => string;
  dispose: () => void;
} {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new FrameCaptureError('NO_CANVAS', 'Trình duyệt không hỗ trợ trích frame.');
    return {
      width,
      height,
      ctx,
      toJpegDataUrl: (q: number) => canvas.toDataURL('image/jpeg', q),
      dispose: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }
  throw new FrameCaptureError('NO_CANVAS', 'Trình duyệt không hỗ trợ trích frame.');
}

function frame(element: HTMLImageElement | HTMLVideoElement, label: string): VisualFrame {
  const width = element instanceof HTMLVideoElement ? element.videoWidth : element.naturalWidth;
  const height = element instanceof HTMLVideoElement ? element.videoHeight : element.naturalHeight;
  if (!width || !height)
    throw new FrameCaptureError('INVALID_DIMENSIONS', 'Media không có kích thước hình hợp lệ.');
  const scale = Math.min(1, 640 / Math.max(width, height));
  const surface = create2dSurface(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale)),
  );
  let dataUrl = '';
  try {
    surface.ctx.drawImage(element, 0, 0, surface.width, surface.height);
    dataUrl = surface.toJpegDataUrl(0.68);
  } catch {
    throw new FrameCaptureError(
      'CORS',
      'Không có quyền đọc pixel của media, cần URL có CORS hoặc nguồn cục bộ.',
    );
  } finally {
    surface.dispose();
  }
  if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > LIMIT)
    throw new FrameCaptureError('FRAME_TOO_LARGE', 'Frame vượt giới hạn kích thước gửi AI.');
  return { label, dataUrl };
}

function sourceCheck(src: string, type: 'image' | 'video') {
  if (
    !src ||
    src.length > 2000000 ||
    !/^(https:\/\/|http:\/\/localhost[:/]|http:\/\/127\.0\.0\.1[:/]|blob:|data:image\/)/i.test(src)
  )
    throw new FrameCaptureError('UNSUPPORTED_URL', 'URL media không được hỗ trợ để đọc frame.');
  if (type === 'video' && /^data:/i.test(src))
    throw new FrameCaptureError('UNSUPPORTED_VIDEO_URL', 'Chưa hỗ trợ data URL video.');
}

function denseVideoUrlCheck(src: string) {
  if (!src || src.length > 35_000_000) {
    throw new FrameCaptureError('UNSUPPORTED_URL', 'URL media không được hỗ trợ để đọc frame.');
  }
  if (/^data:/i.test(src) && !/^data:video\/(?:mp4|webm);base64,/i.test(src)) {
    throw new FrameCaptureError('UNSUPPORTED_VIDEO_URL', 'Chưa hỗ trợ data URL phi-video.');
  }
  if (
    !/^(https:\/\/|http:\/\/localhost[:/]|http:\/\/127\.0\.0\.1[:/]|blob:|data:video\/(?:mp4|webm);base64,)/i.test(
      src,
    )
  ) {
    throw new FrameCaptureError('UNSUPPORTED_URL', 'URL media không được hỗ trợ để đọc frame.');
  }
}

export async function captureVisualFrames(
  src: string,
  type: 'image' | 'video',
  signal?: AbortSignal,
): Promise<VisualFrame[]> {
  sourceCheck(src, type);
  if (signal?.aborted) throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
  if (type === 'image') {
    let cleanup = () => {};
    return loadWithTimeout<VisualFrame[]>(
      (resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        let finished = false;
        cleanup = () => {
          img.onload = null;
          img.onerror = null;
          signal?.removeEventListener('abort', abort);
        };
        const abort = () => {
          if (finished) return;
          finished = true;
          cleanup();
          img.src = '';
          reject(new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.'));
        };
        signal?.addEventListener('abort', abort, { once: true });
        img.onload = () => {
          if (finished) return;
          finished = true;
          cleanup();
          try {
            resolve([frame(img, 'Ảnh đầu ra')]);
          } catch (e) {
            reject(e);
          }
        };
        img.onerror = () => {
          if (finished) return;
          finished = true;
          cleanup();
          reject(new FrameCaptureError('IMAGE_LOAD_FAILED', 'Không thể tải ảnh đầu ra.'));
        };
        img.src = src;
      },
      () => {
        cleanup();
      },
    );
  }
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  try {
    let cleanupLoad = () => {};
    await loadWithTimeout<void>(
      (resolve, reject) => {
        cleanupLoad = () => {
          video.onloadedmetadata = null;
          video.onerror = null;
          signal?.removeEventListener('abort', abort);
        };
        const abort = () => {
          cleanupLoad();
          reject(new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.'));
        };
        signal?.addEventListener('abort', abort, { once: true });
        video.onloadedmetadata = () => {
          cleanupLoad();
          resolve();
        };
        video.onerror = () => {
          cleanupLoad();
          reject(new FrameCaptureError('VIDEO_LOAD_FAILED', 'Không thể tải video.'));
        };
        video.src = src;
        video.load();
      },
      () => {
        cleanupLoad();
      },
    );
    if (!Number.isFinite(video.duration) || video.duration <= 0)
      throw new FrameCaptureError('INVALID_DURATION', 'Video không có thời lượng hợp lệ.');
    const frames: VisualFrame[] = [];
    for (const [i, fraction] of [0.1, 0.5, 0.9].entries()) {
      if (signal?.aborted) throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
      const time = Math.min(
        Math.max(0.01, video.duration * fraction),
        Math.max(0.01, video.duration - 0.01),
      );
      let cleanupSeek = () => {};
      await loadWithTimeout<void>(
        (resolve, reject) => {
          cleanupSeek = () => {
            video.onseeked = null;
            video.onerror = null;
            signal?.removeEventListener('abort', abort);
          };
          const abort = () => {
            cleanupSeek();
            reject(new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.'));
          };
          signal?.addEventListener('abort', abort, { once: true });
          video.onseeked = () => {
            cleanupSeek();
            resolve();
          };
          video.onerror = () => {
            cleanupSeek();
            reject(new FrameCaptureError('SEEK_FAILED', 'Không thể tìm đến frame video.'));
          };
          try {
            video.currentTime = time;
          } catch (error) {
            cleanupSeek();
            reject(error);
          }
        },
        () => {
          cleanupSeek();
        },
      );
      frames.push(frame(video, 'Frame ' + (i + 1) + ' @ ' + time.toFixed(2) + 's'));
    }
    return frames;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

/**
 * Generates monotonically sorted sample timestamps in [0, durationSec),
 * supporting either explicit burst timestamps or regular `intervalSec` (0.25s) grids.
 */
export function buildDenseSampleTimestamps(
  durationSec: number,
  options: Pick<DenseFrameCaptureOptions, 'intervalSec' | 'maxSamples' | 'timestampsSec'> = {},
): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new FrameCaptureError('INVALID_DURATION', 'Video không có thời lượng hợp lệ.');
  }
  const maxSamples = Math.max(1, Math.min(240, Math.floor(options.maxSamples ?? 64)));
  const safeEnd = Math.max(0, durationSec - 0.01);

  if (Array.isArray(options.timestampsSec) && options.timestampsSec.length > 0) {
    const valid = options.timestampsSec
      .filter((t) => typeof t === 'number' && Number.isFinite(t))
      .map((t) => Number(Math.min(safeEnd, Math.max(0, t)).toFixed(4)))
      .sort((a, b) => a - b);
    const deduped: number[] = [];
    for (const t of valid) {
      if (deduped.length === 0 || Math.abs(t - deduped[deduped.length - 1]) >= 0.005) {
        deduped.push(t);
      }
      if (deduped.length >= maxSamples) break;
    }
    return deduped.length > 0 ? deduped : [0];
  }

  const requestedInterval = Math.max(0.05, options.intervalSec ?? 0.25);
  const rawSteps = Math.floor(safeEnd / requestedInterval) + 1;
  const effectiveInterval =
    rawSteps > maxSamples && maxSamples > 1 ? safeEnd / (maxSamples - 1) : requestedInterval;

  const stamps: number[] = [];
  for (let i = 0; i < maxSamples; i += 1) {
    const t = Number(Math.min(safeEnd, i * effectiveInterval).toFixed(4));
    if (stamps.length === 0 || Math.abs(t - stamps[stamps.length - 1]) >= 0.01) {
      stamps.push(t);
    }
    if (t >= safeEnd) break;
  }
  if (stamps.length < maxSamples && safeEnd - (stamps[stamps.length - 1] ?? 0) > 0.04) {
    stamps.push(Number(safeEnd.toFixed(4)));
  }
  return stamps.length > 0 ? stamps : [0];
}

function extractSurfaceFrame(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  rawWidth: number,
  rawHeight: number,
  frameIndex: number,
  timestampSec: number,
  maxWidth: number,
  quality: number,
  includeRgba: boolean,
): DenseTemporalFrame {
  if (!rawWidth || !rawHeight) {
    throw new FrameCaptureError('INVALID_DIMENSIONS', 'Media không có kích thước hình hợp lệ.');
  }
  const scale = Math.min(1, maxWidth / Math.max(rawWidth, rawHeight));
  const w = Math.max(1, Math.round(rawWidth * scale));
  const h = Math.max(1, Math.round(rawHeight * scale));
  const surface = create2dSurface(w, h);
  let dataUrl = '';
  let rgba: Uint8ClampedArray | undefined;
  try {
    draw(surface.ctx, w, h);
    dataUrl = surface.toJpegDataUrl(quality);
    if (dataUrl.length > LIMIT) {
      dataUrl = surface.toJpegDataUrl(Math.min(quality, 0.45));
    }
    if (includeRgba && typeof surface.ctx.getImageData === 'function') {
      const imgData = surface.ctx.getImageData(0, 0, w, h);
      if (imgData?.data) {
        rgba = new Uint8ClampedArray(imgData.data);
      }
    }
  } catch (err) {
    if (err instanceof FrameCaptureError) throw err;
    throw new FrameCaptureError(
      'CORS',
      'Không có quyền đọc pixel của media, cần URL có CORS hoặc nguồn cục bộ.',
    );
  } finally {
    surface.dispose();
  }
  if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > LIMIT) {
    throw new FrameCaptureError('FRAME_TOO_LARGE', 'Frame vượt giới hạn kích thước gửi AI.');
  }
  return {
    label: `Dense #${frameIndex + 1} @ ${timestampSec.toFixed(2)}s`,
    dataUrl,
    timestampSec,
    frameIndex,
    width: w,
    height: h,
    ...(rgba ? { rgba } : {}),
  };
}

async function tryFetchVideoBlob(url: string, signal?: AbortSignal): Promise<Blob | undefined> {
  if (typeof fetch !== 'function') return undefined;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!blob || blob.size <= 0 || blob.size > 128 * 1024 * 1024) return undefined;
    return blob;
  } catch (err) {
    if (signal?.aborted) throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
    return undefined;
  }
}

async function decodeDenseViaMediabunny(
  blob: Blob,
  options: Required<
    Pick<DenseFrameCaptureOptions, 'intervalSec' | 'maxSamples' | 'maxWidth' | 'quality' | 'includeRgba'>
  > &
    Pick<DenseFrameCaptureOptions, 'timestampsSec' | 'signal'>,
): Promise<DenseFrameCaptureResult | undefined> {
  const { Input, BlobSource, MP4, WEBM, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ formats: [MP4, WEBM], source: new BlobSource(blob) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return undefined;
    const duration = await track.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0) return undefined;

    const timestamps = buildDenseSampleTimestamps(duration, {
      intervalSec: options.intervalSec,
      maxSamples: options.maxSamples,
      timestampsSec: options.timestampsSec,
    });

    const sink = new VideoSampleSink(track);
    const frames: DenseTemporalFrame[] = [];
    let trackWidth = 0;
    let trackHeight = 0;
    let idx = 0;

    for await (const sample of sink.samplesAtTimestamps(timestamps)) {
      if (options.signal?.aborted) {
        sample?.close();
        throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
      }
      if (!sample) {
        idx += 1;
        continue;
      }
      try {
        const sw = sample.displayWidth;
        const sh = sample.displayHeight;
        if (!sw || !sh) return undefined;
        trackWidth = sw;
        trackHeight = sh;
        const ts = Number.isFinite(sample.timestamp) ? sample.timestamp : timestamps[idx] ?? 0;
        frames.push(
          extractSurfaceFrame(
            (ctx, w, h) => sample.draw(ctx, 0, 0, w, h),
            sw,
            sh,
            frames.length,
            Number(Math.max(0, ts).toFixed(4)),
            options.maxWidth,
            options.quality,
            options.includeRgba,
          ),
        );
      } finally {
        sample.close();
      }
      idx += 1;
    }

    if (frames.length === 0) return undefined;
    return {
      frames,
      durationSec: Number(duration.toFixed(4)),
      width: trackWidth,
      height: trackHeight,
      decoder: 'mediabunny_webcodecs',
      intervalSec: options.intervalSec,
    };
  } finally {
    input.dispose();
  }
}

async function decodeDenseViaHtmlVideo(
  playbackUrl: string,
  options: Required<
    Pick<DenseFrameCaptureOptions, 'intervalSec' | 'maxSamples' | 'maxWidth' | 'quality' | 'includeRgba'>
  > &
    Pick<DenseFrameCaptureOptions, 'timestampsSec' | 'signal'>,
): Promise<DenseFrameCaptureResult> {
  if (typeof document === 'undefined') {
    throw new FrameCaptureError('NO_CANVAS', 'Trình duyệt không hỗ trợ trích frame.');
  }
  const video = document.createElement('video');
  if (!/^(?:blob|data):/i.test(playbackUrl)) {
    video.crossOrigin = 'anonymous';
  }
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;

  try {
    let cleanupLoad = () => {};
    await loadWithTimeout<void>(
      (resolve, reject) => {
        cleanupLoad = () => {
          video.onloadedmetadata = null;
          video.onerror = null;
          options.signal?.removeEventListener('abort', abort);
        };
        const abort = () => {
          cleanupLoad();
          reject(new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.'));
        };
        options.signal?.addEventListener('abort', abort, { once: true });
        video.onloadedmetadata = () => {
          cleanupLoad();
          resolve();
        };
        video.onerror = () => {
          cleanupLoad();
          reject(new FrameCaptureError('VIDEO_LOAD_FAILED', 'Không thể tải video.'));
        };
        video.src = playbackUrl;
        video.load();
      },
      () => {
        cleanupLoad();
      },
    );

    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new FrameCaptureError('INVALID_DURATION', 'Video không có thời lượng hợp lệ.');
    }

    const timestamps = buildDenseSampleTimestamps(video.duration, {
      intervalSec: options.intervalSec,
      maxSamples: options.maxSamples,
      timestampsSec: options.timestampsSec,
    });

    const frames: DenseTemporalFrame[] = [];
    for (let i = 0; i < timestamps.length; i += 1) {
      if (options.signal?.aborted) {
        throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
      }
      const targetTime = timestamps[i];
      let cleanupSeek = () => {};
      await loadWithTimeout<void>(
        (resolve, reject) => {
          cleanupSeek = () => {
            video.onseeked = null;
            video.onerror = null;
            options.signal?.removeEventListener('abort', abort);
          };
          const abort = () => {
            cleanupSeek();
            reject(new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.'));
          };
          options.signal?.addEventListener('abort', abort, { once: true });
          video.onseeked = () => {
            cleanupSeek();
            resolve();
          };
          video.onerror = () => {
            cleanupSeek();
            reject(new FrameCaptureError('SEEK_FAILED', 'Không thể tìm đến frame video.'));
          };
          try {
            video.currentTime = targetTime;
          } catch (error) {
            cleanupSeek();
            reject(error);
          }
        },
        () => {
          cleanupSeek();
        },
      );

      frames.push(
        extractSurfaceFrame(
          (ctx, w, h) => ctx.drawImage(video, 0, 0, w, h),
          video.videoWidth,
          video.videoHeight,
          frames.length,
          targetTime,
          options.maxWidth,
          options.quality,
          options.includeRgba,
        ),
      );
    }

    return {
      frames,
      durationSec: Number(video.duration.toFixed(4)),
      width: video.videoWidth,
      height: video.videoHeight,
      decoder: 'html_video_seek',
      intervalSec: options.intervalSec,
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

/**
 * Extracts 0.25s dense temporal frames (or targeted burst timestamps) using
 * `mediabunny` WebCodecs (`Input` + `BlobSource` + `MP4`/`WEBM` + `VideoSampleSink`)
 * with graceful sequential `<video>` seeking fallback.
 */
export async function captureDenseTemporalFrames(
  mediaBlobOrUrl: Blob | string,
  options: DenseFrameCaptureOptions = {},
): Promise<DenseFrameCaptureResult> {
  if (options.signal?.aborted) {
    throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
  }

  let blob: Blob | undefined;
  let sourceUrl: string | undefined;

  if (typeof mediaBlobOrUrl === 'string') {
    denseVideoUrlCheck(mediaBlobOrUrl);
    sourceUrl = mediaBlobOrUrl;
    blob = await tryFetchVideoBlob(mediaBlobOrUrl, options.signal);
  } else if (mediaBlobOrUrl instanceof Blob) {
    if (mediaBlobOrUrl.size <= 0) {
      throw new FrameCaptureError('INVALID_VIDEO_BLOB', 'Blob video rỗng hoặc không hợp lệ.');
    }
    blob = mediaBlobOrUrl;
  } else {
    throw new FrameCaptureError('UNSUPPORTED_URL', 'Nguồn video không hợp lệ.');
  }

  const normalized = {
    intervalSec: Math.max(0.05, options.intervalSec ?? 0.25),
    maxSamples: Math.max(1, Math.min(240, Math.floor(options.maxSamples ?? 64))),
    timestampsSec: options.timestampsSec,
    maxWidth: Math.max(32, Math.min(1280, Math.floor(options.maxWidth ?? 640))),
    quality: Math.min(0.95, Math.max(0.3, options.quality ?? 0.68)),
    includeRgba: options.includeRgba !== false,
    signal: options.signal,
  };

  if (blob) {
    try {
      const decoded = await decodeDenseViaMediabunny(blob, normalized);
      if (decoded && decoded.frames.length > 0) {
        return decoded;
      }
    } catch (err) {
      if (options.signal?.aborted) {
        throw new FrameCaptureError('ABORTED', 'Đã hủy kiểm tra.');
      }
      if (
        err instanceof FrameCaptureError &&
        ['ABORTED', 'FRAME_TOO_LARGE', 'CORS'].includes(err.code)
      ) {
        throw err;
      }
      // Graceful fallback to sequential HTMLVideoElement decode when WebCodecs / demuxer is unavailable.
    }
  }

  let tempObjectUrl: string | undefined;
  try {
    let playbackUrl = sourceUrl;
    if (!playbackUrl && blob) {
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw new FrameCaptureError('NO_CANVAS', 'Trình duyệt không hỗ trợ Object URL cho video.');
      }
      tempObjectUrl = URL.createObjectURL(blob);
      playbackUrl = tempObjectUrl;
    }
    if (!playbackUrl) {
      throw new FrameCaptureError('VIDEO_LOAD_FAILED', 'Không thể tạo URL phát video.');
    }
    return await decodeDenseViaHtmlVideo(playbackUrl, normalized);
  } finally {
    if (tempObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(tempObjectUrl);
    }
  }
}
