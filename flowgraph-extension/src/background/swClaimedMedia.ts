// swClaimedMedia.ts — In-session media-id claim set (dedupe generate attribution).
// Extracted from service-worker.ts. DO NOT import service-worker.ts from here.

const claimedVideoIds = new Set<string>();
const claimedImageIds = new Set<string>();

function claimSet(type: 'IMAGE' | 'VIDEO'): Set<string> {
  return type === 'IMAGE' ? claimedImageIds : claimedVideoIds;
}

function storageKeyFor(type: 'IMAGE' | 'VIDEO'): string {
  return type === 'IMAGE' ? 'flowgraph_claimed_image_ids' : 'flowgraph_claimed_video_ids';
}

export async function isMediaIdClaimed(
  projectId: string,
  mediaId: string,
  type: 'IMAGE' | 'VIDEO',
): Promise<boolean> {
  const set = claimSet(type);
  const key = `${projectId}:${mediaId}`;
  if (set.has(key)) return true;
  try {
    const storageKey = storageKeyFor(type);
    const data = await chrome.storage.session.get(storageKey);
    if (Array.isArray(data?.[storageKey])) {
      for (const id of data[storageKey]) set.add(id);
    }
  } catch {
    // session storage may be unavailable in some test harnesses
  }
  return set.has(key);
}

export async function markMediaIdClaimed(
  projectId: string,
  mediaId: string,
  type: 'IMAGE' | 'VIDEO',
): Promise<void> {
  const set = claimSet(type);
  const key = `${projectId}:${mediaId}`;
  set.add(key);
  if (set.size > 512) set.delete(set.values().next().value!);
  try {
    const storageKey = storageKeyFor(type);
    await chrome.storage.session.set({
      [storageKey]: Array.from(set),
    });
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
