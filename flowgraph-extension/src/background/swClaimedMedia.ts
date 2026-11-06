// swClaimedMedia.ts — Persistent media-id claim set (dedupe generate attribution).
// Stored in chrome.storage.local: session storage is wiped by an extension
// reload, which let an older same-prompt clip be claimed again (live 2026-10-30).
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.

const claimedVideoIds = new Set<string>();
const claimedImageIds = new Set<string>();

function claimSet(type: 'IMAGE' | 'VIDEO'): Set<string> {
  return type === 'IMAGE' ? claimedImageIds : claimedVideoIds;
}

function storageKeyFor(type: 'IMAGE' | 'VIDEO'): string {
  return type === 'IMAGE' ? 'flowgraph_claimed_image_ids' : 'flowgraph_claimed_video_ids';
}

/** Most recent claims kept per media type (memory and chrome.storage.local). */
export const MAX_CLAIMED_MEDIA_IDS = 500;
const loadedTypes = new Set<'IMAGE' | 'VIDEO'>();

// Merge persisted claims into memory once per worker lifetime, keeping order
// (oldest first) so trimming always drops the oldest claim.
async function ensureLoaded(type: 'IMAGE' | 'VIDEO'): Promise<Set<string>> {
  const set = claimSet(type);
  if (loadedTypes.has(type)) return set;
  try {
    const storageKey = storageKeyFor(type);
    const data = await chrome.storage.local.get(storageKey);
    if (Array.isArray(data?.[storageKey])) {
      const current = Array.from(set);
      set.clear();
      for (const id of data[storageKey]) if (typeof id === 'string') set.add(id);
      for (const id of current) { set.delete(id); set.add(id); }
    }
    loadedTypes.add(type);
  } catch {
    // storage may be unavailable in some test harnesses
  }
  return set;
}

export async function isMediaIdClaimed(
  projectId: string,
  mediaId: string,
  type: 'IMAGE' | 'VIDEO',
): Promise<boolean> {
  const key = `${projectId}:${mediaId}`;
  if (claimSet(type).has(key)) return true;
  return (await ensureLoaded(type)).has(key);
}

export async function markMediaIdClaimed(
  projectId: string,
  mediaId: string,
  type: 'IMAGE' | 'VIDEO',
): Promise<void> {
  // Load first: writing an in-memory-only set right after a worker restart
  // would overwrite (and lose) every claim persisted before the reload.
  const set = await ensureLoaded(type);
  const key = `${projectId}:${mediaId}`;
  set.delete(key);
  set.add(key);
  while (set.size > MAX_CLAIMED_MEDIA_IDS) set.delete(set.values().next().value!);
  try {
    await chrome.storage.local.set({ [storageKeyFor(type)]: Array.from(set) });
  } catch {
    // best-effort persistence
  }
}

export async function isVideoIdClaimed(projectId: string, mediaId: string): Promise<boolean> {
  return isMediaIdClaimed(projectId, mediaId, 'VIDEO');
}

export async function markVideoIdClaimed(projectId: string, mediaId: string): Promise<void> {
  return markMediaIdClaimed(projectId, mediaId, 'VIDEO');
}
