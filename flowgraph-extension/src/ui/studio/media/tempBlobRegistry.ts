/**
 * tempBlobRegistry.ts — Centralized lifecycle management for temporary Blob URLs.
 * Prevents Blob URL memory leaks across drag-drop, file pickers, and preview tabs.
 */

const ownerUrls = new Map<string, string>();
const ephemeralUrls = new Set<string>();
let unloadBound = false;

function safeRevoke(url: string): void {
  if (!url || !url.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore
  }
}

function bindPageHideCleanup(): void {
  if (unloadBound || typeof window === 'undefined') return;
  unloadBound = true;
  window.addEventListener('pagehide', revokeAllTrackedBlobUrls);
}

/**
 * Create and track a temporary Blob URL tied to an owner key (e.g. nodeId).
 * If that owner previously held a Blob URL, the previous one is revoked immediately.
 */
export function createTrackedBlobUrl(ownerKey: string, blob: Blob): string {
  bindPageHideCleanup();
  const prev = ownerUrls.get(ownerKey);
  if (prev) {
    safeRevoke(prev);
    ownerUrls.delete(ownerKey);
  }
  const url = URL.createObjectURL(blob);
  ownerUrls.set(ownerKey, url);
  return url;
}

/**
 * Track an already-created Blob URL under an owner key (revoking any prior URL for that owner).
 */
export function registerTrackedBlobUrl(ownerKey: string, url: string): void {
  if (!url || !url.startsWith('blob:')) return;
  bindPageHideCleanup();
  const prev = ownerUrls.get(ownerKey);
  if (prev && prev !== url) {
    safeRevoke(prev);
  }
  ownerUrls.set(ownerKey, url);
}

/**
 * Create a short-lived Blob URL (e.g. opening a data: URL in a new tab) and auto-revoke after ttlMs.
 */
export function createEphemeralBlobUrl(blob: Blob, ttlMs = 60_000): string {
  bindPageHideCleanup();
  const url = URL.createObjectURL(blob);
  ephemeralUrls.add(url);
  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      if (ephemeralUrls.delete(url)) {
        safeRevoke(url);
      }
    }, ttlMs);
  }
  return url;
}

export function revokeTrackedBlobUrl(ownerKey: string): void {
  const existing = ownerUrls.get(ownerKey);
  if (!existing) return;
  ownerUrls.delete(ownerKey);
  safeRevoke(existing);
}

export function revokeTrackedBlobUrlsOutside(activeKeys: Set<string>): void {
  for (const [key, url] of ownerUrls.entries()) {
    if (!activeKeys.has(key)) {
      ownerUrls.delete(key);
      safeRevoke(url);
    }
  }
}

export function revokeAllTrackedBlobUrls(): void {
  for (const url of ownerUrls.values()) {
    safeRevoke(url);
  }
  ownerUrls.clear();
  for (const url of ephemeralUrls.values()) {
    safeRevoke(url);
  }
  ephemeralUrls.clear();
}
