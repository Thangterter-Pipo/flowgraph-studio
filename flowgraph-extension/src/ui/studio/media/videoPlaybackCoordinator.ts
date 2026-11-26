/**
 * videoPlaybackCoordinator.ts — Single-Active Video Mutual Exclusion & Decoder Release
 *
 * Designed for 8 GB RAM laptops running multi-scene video graphs:
 * - At most ONE <video> element may play across Studio at any instant.
 * - Automatically pauses active video playback when document.hidden becomes true.
 * - Releases native media decoder buffers via removeAttribute('src') + load() on unmount/offscreen.
 */

type RegisteredVideoEntry = {
  video: HTMLVideoElement;
  onForcePause?: () => void;
  onNativePlay: () => void;
};

const registeredVideos = new Map<HTMLVideoElement, RegisteredVideoEntry>();
let activePlayingVideo: HTMLVideoElement | null = null;
let visibilityListenerAttached = false;

function handleVisibilityChange(): void {
  if (typeof document !== 'undefined' && document.hidden) {
    pauseAllVideos();
  }
}

function ensureVisibilityListener(): void {
  if (visibilityListenerAttached || typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', handleVisibilityChange);
  visibilityListenerAttached = true;
}

/**
 * Pause every registered video except an optional keeper element.
 */
export function pauseAllVideos(except?: HTMLVideoElement | null): void {
  for (const [video, entry] of registeredVideos.entries()) {
    if (except && video === except) continue;
    let wasPlaying = false;
    try {
      wasPlaying = !video.paused || activePlayingVideo === video;
      if (!video.paused) {
        video.pause();
      }
    } catch {
      // Ignore synthetic/detached DOM pause failures.
    }
    if (wasPlaying) {
      entry.onForcePause?.();
    }
  }
  if (!except || !registeredVideos.has(except)) {
    activePlayingVideo = null;
  }
}

/**
 * Claim exclusive playback for `video`, immediately pausing any other active player.
 */
export function claimVideoPlayback(video: HTMLVideoElement | null): void {
  if (!video) return;
  ensureVisibilityListener();
  if (typeof document !== 'undefined' && document.hidden) {
    try {
      video.pause();
    } catch {
      // ignore
    }
    registeredVideos.get(video)?.onForcePause?.();
    activePlayingVideo = null;
    return;
  }
  pauseAllVideos(video);
  activePlayingVideo = video;
}

/**
 * Register a mounted <video> element with the mutual-exclusion coordinator.
 * Native `play` events also claim exclusivity (e.g. clicking browser video controls).
 */
export function registerVideoElement(
  video: HTMLVideoElement,
  onForcePause?: () => void,
): () => void {
  ensureVisibilityListener();
  const existing = registeredVideos.get(video);
  if (existing) {
    video.removeEventListener('play', existing.onNativePlay);
  }
  const onNativePlay = () => {
    claimVideoPlayback(video);
  };
  video.addEventListener('play', onNativePlay);
  registeredVideos.set(video, { video, onForcePause, onNativePlay });

  return () => {
    const entry = registeredVideos.get(video);
    if (entry && entry.onNativePlay === onNativePlay) {
      video.removeEventListener('play', onNativePlay);
      registeredVideos.delete(video);
    }
    if (activePlayingVideo === video) {
      activePlayingVideo = null;
    }
  };
}

/**
 * Release Chromium's media decoder & frame buffers immediately when a <video>
 * leaves the viewport or unmounts.
 */
export function releaseVideoDecoder(video: HTMLVideoElement | null): void {
  if (!video) return;
  if (activePlayingVideo === video) {
    activePlayingVideo = null;
  }
  try {
    if (!video.paused) {
      video.pause();
    }
  } catch {
    // ignore
  }
  try {
    video.removeAttribute('src');
    for (const source of Array.from(video.querySelectorAll('source'))) {
      source.removeAttribute('src');
    }
    video.load();
  } catch {
    // happy-dom/jsdom may not implement HTMLMediaElement.load completely.
  }
}

export function getActivePlayingVideo(): HTMLVideoElement | null {
  return activePlayingVideo;
}

export function getRegisteredVideoCount(): number {
  return registeredVideos.size;
}

export function resetVideoPlaybackCoordinatorForTests(): void {
  for (const [video, entry] of registeredVideos.entries()) {
    video.removeEventListener('play', entry.onNativePlay);
  }
  registeredVideos.clear();
  activePlayingVideo = null;
  if (visibilityListenerAttached && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityListenerAttached = false;
  }
}
