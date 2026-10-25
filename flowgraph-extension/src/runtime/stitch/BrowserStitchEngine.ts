import { RuntimeError } from '../RuntimeError';
import type { StitchArtifact } from './StitchArtifactStore';
import { finalizeWebmDuration } from './WebmDuration';

/**
 * Edit duration is independent of model-generation duration. Cooking/tutorial
 * Shorts can use a 10s source for a 3s hook or 9s sauté shot. Never pad,
 * duplicate, or extend a source silently to meet the plan.
 */
export function selectStitchClipDurations(
  sourceDurations: number[],
  config: Record<string, unknown>,
): number[] {
  const raw = config.clipDurationsSeconds;
  if (raw === undefined || raw === null || raw === '') return [...sourceDurations];
  let requested: unknown;
  try {
    requested = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new RuntimeError('INVALID_INPUT', 'Stitch clipDurationsSeconds must be a JSON array of seconds.');
  }
  if (!Array.isArray(requested) || requested.length !== sourceDurations.length) {
    throw new RuntimeError('INVALID_INPUT', 'Stitch clip duration count must match the number of source clips.');
  }
  return requested.map((entry, i) => {
    const seconds = Number(entry);
    const sourceSeconds = sourceDurations[i];
    if (!Number.isFinite(seconds) || seconds < 0.5 || !Number.isFinite(sourceSeconds)
      || sourceSeconds < seconds - 0.12) {
      throw new RuntimeError('INVALID_INPUT', 'Stitch segment ' + (i + 1) + ' requests ' +
        String(entry) + ' seconds but its decoded source lasts ' + String(sourceSeconds) + '.');
    }
    return seconds;
  });
}

export function planStitchTimeline(durations: number[], config: Record<string, unknown>) {
  const transition = config.transition ?? 'cut';
  if (!['cut', 'crossfade', 'crossfade_1s'].includes(String(transition))) {
    throw new RuntimeError('INVALID_INPUT', 'Unsupported Stitch transition.');
  }
  const raw = String(config.transitionDuration ?? '0.5s');
  const overlap = transition === 'cut' ? 0 : transition === 'crossfade_1s' ? 1
    : /^(?:0\.5|1)(?:s)?$/.test(raw) ? Number(raw.replace(/s$/, '')) : NaN;
  if (!durations.length || !Number.isFinite(overlap) || durations.some((duration, index) =>
    !Number.isFinite(duration) || duration <= 0 || (durations.length > 1
      && duration <= overlap * (index > 0 && index < durations.length - 1 ? 2 : 1)))) {
    throw new RuntimeError('INVALID_INPUT', 'Stitch requires finite clip durations longer than their transition overlaps.');
  }
  const starts: number[] = [];
  let duration = 0;
  durations.forEach((length, index) => {
    starts.push(duration);
    duration += length - (index < durations.length - 1 ? overlap : 0);
  });
  return { starts, duration, overlap };
}

/** All asynchronous browser boundaries are bounded and cancellation-aware. */
export async function stitchWait<T>(promise: Promise<T>, signal?: AbortSignal, timeoutMs = 15_000): Promise<T> {
  if (signal?.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
  return new Promise<T>((resolve, reject) => {
    const finish = (error?: unknown, value?: T) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(value as T);
    };
    const abort = () => finish(new RuntimeError('CANCELLED', 'Stitch was cancelled.'));
    const timer = setTimeout(() => finish(new RuntimeError('TIMEOUT', 'Stitch media operation timed out.')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    promise.then((value) => finish(undefined, value), (error) => finish(error));
  });
}

function mediaReady(video: HTMLVideoElement, signal?: AbortSignal): Promise<void> {
  return stitchWait(new Promise<void>((resolve, reject) => {
    // Gắn vào DOM ẩn để trình duyệt ưu tiên nạp và kích hoạt loadeddata cho media decoder
    video.style.position = 'fixed';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    video.style.width = '16px';
    video.style.height = '16px';
    if (!video.isConnected && document.body) {
      document.body.appendChild(video);
    }
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new RuntimeError('MEDIA_FAILED', 'Stitch source could not be decoded.'));
    video.load();
  }), signal);
}

/** Real-time native compositor. Never substitutes frames or silently drops audio.
 * Requires an active document; background throttling fails rather than truncating.
 * Sources are fetched as same-origin Blobs before decoding: this prevents Web Audio
 * from silently replacing cross-origin audio with silence.
 */
export async function stitchInBrowser(sources: string[], config: Record<string, unknown>, signal?: AbortSignal): Promise<StitchArtifact> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined') {
    throw new RuntimeError('MEDIA_FAILED', 'Stitch requires browser media and audio APIs.');
  }
  if (!sources.length || sources.some((source) => !source)) throw new RuntimeError('INVALID_INPUT', 'Stitch requires resolved video sources.');
  const fps = Number(config.fps ?? 30);
  if (![24, 25, 30, 60].includes(fps)) throw new RuntimeError('INVALID_INPUT', 'Unsupported Stitch frame rate.');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  const operationSignal = controller.signal;
  const videos: HTMLVideoElement[] = [];
  const urls: string[] = [];
  const nodes: AudioNode[] = [];
  const streams: MediaStream[] = [];
  let audio: AudioContext | undefined;
  let recorder: MediaRecorder | undefined;
  let frame = 0;
  try {
    for (const source of sources) {
      const response = await stitchWait(fetch(source, { signal: operationSignal }), operationSignal);
      if (!response.ok) throw new RuntimeError('MEDIA_FAILED', 'Stitch source fetch failed.');
      const blob = await stitchWait(response.blob(), operationSignal);
      if (!blob.size) throw new RuntimeError('MEDIA_FAILED', 'Stitch source is empty.');
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const video = document.createElement('video');
      videos.push(video);
      video.preload = 'auto';
      video.playsInline = true;
      video.src = url;
      await mediaReady(video, operationSignal);
      if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0) {
        throw new RuntimeError('MEDIA_FAILED', 'Stitch requires a decoded video with finite duration.');
      }
    }
    const editDurations = selectStitchClipDurations(videos.map((video) => video.duration), config);
    const timeline = planStitchTimeline(editDurations, config);
    if (config.expectedDurationSeconds !== undefined) {
      const expected = Number(config.expectedDurationSeconds);
      if (!Number.isFinite(expected) || expected <= 0 || Math.abs(timeline.duration - expected) > Math.max(0.75, expected * 0.015)) {
        throw new RuntimeError('INVALID_INPUT', 'Stitch cannot deliver target duration ' + String(config.expectedDurationSeconds) + 's; decoded sources total ' + timeline.duration.toFixed(2) + 's.');
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = videos[0].videoWidth;
    canvas.height = videos[0].videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx || !canvas.captureStream) throw new RuntimeError('MEDIA_FAILED', 'Stitch canvas capture is unavailable.');
    audio = new AudioContext();
    await stitchWait(audio.resume(), operationSignal);
    if (audio.state !== 'running') throw new RuntimeError('USER_ACTION_REQUIRED', 'Activate the Stitch tab to enable audio.');
    const destination = audio.createMediaStreamDestination();
    const silentMonitor = audio.createGain();
    silentMonitor.gain.value = 0;
    silentMonitor.connect(audio.destination);
    nodes.push(silentMonitor);
    const gains = videos.map((video) => {
      const source = audio!.createMediaElementSource(video);
      const gain = audio!.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(destination);
      gain.connect(silentMonitor);
      nodes.push(source, gain);
      return gain;
    });
    const stream = canvas.captureStream(fps);
    streams.push(stream, destination.stream);
    destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'].find((mime) => MediaRecorder.isTypeSupported(mime));
    if (!mimeType || !stream.getVideoTracks().length || !stream.getAudioTracks().length) {
      throw new RuntimeError('MEDIA_FAILED', 'Stitch requires WebM video and Opus audio recording.');
    }
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
    const chunks: Blob[] = [];
    let recordingError = false;
    let recordingStopped = false;
    const recorded = new Promise<Blob>((resolve) => {
      recorder!.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder!.onerror = () => { recordingError = true; };
      recorder!.onstop = () => { recordingStopped = true; resolve(new Blob(chunks, { type: mimeType })); };
    });
    const draw = (video: HTMLVideoElement, alpha: number) => {
      const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const width = video.videoWidth * scale;
      const height = video.videoHeight * scale;
      ctx.globalAlpha = alpha;
      ctx.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    };
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    draw(videos[0], 1);
    // Throw on tainted canvas before recording anything.
    ctx.getImageData(0, 0, 1, 1);
    const started = new Set<number>([0]);
    const videoPlayErrors: Record<number, unknown> = {};
    const progress = videos.map(() => ({ lastTime: -1, lastAdvance: performance.now() }));
    gains[0].gain.value = 1;
    // Cho video[0] thực sự bắt đầu phát frame đầu tiên
    await stitchWait(videos[0].play(), operationSignal);
    // A paused/hidden tab can starve requestAnimationFrame indefinitely.
    // Bound the first decoded frame before starting the recorder, and cancel
    // its callback on abort/timeout so a failed run cannot later restart.
    let firstFrame = 0;
    try {
      await stitchWait(new Promise<void>((resolve, reject) => {
        const checkFirstFrame = () => {
          if (operationSignal.aborted) {
            reject(new RuntimeError('CANCELLED', 'Stitch was cancelled before first frame.'));
            return;
          }
          if (document.hidden) {
            reject(new RuntimeError('USER_ACTION_REQUIRED', 'Keep Studio visible while Stitch starts.'));
            return;
          }
          if (videos[0].error) {
            reject(new RuntimeError('MEDIA_FAILED', 'First Stitch video failed decoding.'));
            return;
          }
          if (videos[0].currentTime > 0.01) {
            resolve();
            return;
          }
          firstFrame = requestAnimationFrame(checkFirstFrame);
        };
        checkFirstFrame();
      }), operationSignal, 12_000);
    } finally {
      cancelAnimationFrame(firstFrame);
    }

    // Keep bounded MediaRecorder chunks. Some Chrome versions emit a trailing
    // Opus packet warning; final MP4 delivery is independently decoded/QC'd.
    recorder.start(250);
    // Cho recorder khởi tạo xong capture stream qua 1 animation frame rồi mới chốt mốc epoch
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const epoch = performance.now() - videos[0].currentTime * 1000;
    progress[0].lastTime = videos[0].currentTime;
    progress[0].lastAdvance = performance.now();

    let lastTick = performance.now();
    await stitchWait(new Promise<void>((resolve, reject) => {
      const tick = () => {
        try {
          if (operationSignal.aborted) throw new RuntimeError('CANCELLED', 'Stitch was cancelled.');
          const now = performance.now();
          if (document.hidden || now - lastTick > 350 || audio!.state !== 'running') {
            throw new RuntimeError('MEDIA_FAILED', 'Stitch was throttled or audio suspended; keep the tab active and retry.');
          }
          if (recordingError || recordingStopped) throw new RuntimeError('MEDIA_FAILED', 'Stitch recorder stopped unexpectedly.');
          lastTick = now;
          const time = (now - epoch) / 1000;
          for (let i = 0; i < videos.length; i++) {
            if (time >= timeline.starts[i] && !started.has(i)) {
              started.add(i);
              progress[i].lastAdvance = now;
              void videos[i].play().catch((err) => {
                if (!operationSignal.aborted) videoPlayErrors[i] = err;
              });
            }
          }
          ctx.globalAlpha = 1;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          let activeCount = 0;
          videos.forEach((video, i) => {
            const localTime = time - timeline.starts[i];
            const active = localTime >= 0 && localTime < editDurations[i];
            if (!active) { gains[i].gain.value = 0; if (localTime >= editDurations[i]) video.pause(); return; }
            if (video.error || videoPlayErrors[i]) {
              throw new RuntimeError('MEDIA_FAILED', `Stitch source ${i + 1} decode error.`);
            }
            if (video.readyState < 2 && localTime > 1.2) {
              throw new RuntimeError('MEDIA_FAILED', `Stitch source ${i + 1} not ready after startup.`);
            }
            // Dung sai drift: 1.0s trong 1.5s đầu khi decoder khởi động, 0.75s khi đã phát ổn định
            const maxDrift = localTime < 1.5 ? 1.0 : 0.75;
            const drift = Math.abs(video.currentTime - localTime);
            if (drift > maxDrift) {
              throw new RuntimeError('MEDIA_FAILED', `Stitch source ${i + 1} stalled or drifted (expected ${localTime.toFixed(3)}s, decoded ${video.currentTime.toFixed(3)}s, ready ${video.readyState}, audio ${audio!.currentTime.toFixed(3)}s, paused ${video.paused}).`);
            }
            // Phát hiện đóng băng playback thực tế (không nhích frame > 2.5s)
            if (Math.abs(video.currentTime - progress[i].lastTime) > 0.001) {
              progress[i].lastTime = video.currentTime;
              progress[i].lastAdvance = now;
            } else if (now - progress[i].lastAdvance > 2500 && !video.paused) {
              throw new RuntimeError('MEDIA_FAILED', `Stitch source ${i + 1} playback frozen at ${video.currentTime.toFixed(3)}s.`);
            }

            const fadeIn = i > 0 && timeline.overlap ? Math.min(1, localTime / timeline.overlap) : 1;
            const fadeOut = i < videos.length - 1 && timeline.overlap ? Math.min(1, (editDurations[i] - localTime) / timeline.overlap) : 1;
            gains[i].gain.setValueAtTime(Math.max(0, Math.min(fadeIn, fadeOut)), audio!.currentTime);
            draw(video, activeCount++ === 0 ? 1 : fadeIn);
          });
          if (time >= timeline.duration) {
            if (videos.some((video, i) => video.currentTime < editDurations[i] - 0.5)) throw new RuntimeError('MEDIA_FAILED', 'Stitch did not reach every planned clip ending.');
            resolve();
          } else frame = requestAnimationFrame(() => { tick(); });
        } catch (error) { reject(error); }
      };
      frame = requestAnimationFrame(() => { tick(); });
    }), operationSignal, timeline.duration * 1000 + 10_000);
    recorder.stop();
    const blob = await stitchWait(finalizeWebmDuration(await stitchWait(recorded, operationSignal), timeline.duration), operationSignal);
    if (recordingError || !blob.size) throw new RuntimeError('MEDIA_FAILED', 'Stitch produced no valid recording.');
    return { blob, duration: timeline.duration, width: canvas.width, height: canvas.height };
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError('MEDIA_FAILED', 'Stitch failed to fetch, decode or record its sources.');
  } finally {
    controller.abort();
    signal?.removeEventListener('abort', cancel);
    cancelAnimationFrame(frame);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    videos.forEach((video) => {
      video.pause();
      video.onloadeddata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      // mediaReady() temporarily appended these decoders to the document.
      // Always remove them, including aborted/error runs, or repeated film
      // stitching leaks hidden players and degrades playback scheduling.
      video.remove();
    });
    nodes.forEach((node) => node.disconnect());
    streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    if (audio && audio.state !== 'closed') await audio.close();
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
}
