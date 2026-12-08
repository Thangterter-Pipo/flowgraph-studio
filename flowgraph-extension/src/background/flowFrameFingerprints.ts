// flowFrameFingerprints.ts — verified /asb/ fingerprints for exact Start/End frame identity.
//
// Google Flow can serve the same asset under several /asb/ tokens: the gallery tile
// keeps the token it was rendered with, while the frame picker's detail preview and
// the bound frame chip use a FRESH token (live 2026-12-06, before/after morph End
// Frame: gallery ANqvLOYCDzqP… vs bound chip ANqvLOY5EgH… for the same mediaId).
//
// A fingerprint is recorded here ONLY after the frame picker proved it: the single
// active picker row named the exact UUID, the preview showed exactly one token that
// was not the pre-selection (stale) preview, no other picker row or mounted gallery
// tile owned it, and it was stable across two reads. Binding verifiers
// (FLOW_FRAME_BINDING_SRC) still reject a token claimed by another mounted tile.

const VERIFIED_FP_TTL_MS = 2 * 60 * 60_000;
const MAX_ENTRIES = 200;
const FP_RE = /^[A-Za-z0-9_-]{20,}$/;

const verified = new Map<string, { fps: string[]; at: number }>();

const keyOf = (projectId: string, mediaId: string) => `${projectId.toLowerCase()}:${mediaId.toLowerCase()}`;

export function isAsbFingerprint(value: unknown): value is string {
  return typeof value === 'string' && FP_RE.test(value);
}

export function rememberVerifiedFrameFps(
  projectId: string | undefined,
  mediaId: string | undefined,
  fps: ReadonlyArray<string | undefined>,
  now: number = Date.now(),
): void {
  if (!projectId || !mediaId) return;
  const clean = fps.filter(isAsbFingerprint);
  if (clean.length === 0) return;
  const key = keyOf(projectId, mediaId);
  const prev = verified.get(key);
  const merged = [...(prev && now - prev.at < VERIFIED_FP_TTL_MS ? prev.fps : []), ...clean]
    .filter((fp, index, all) => all.indexOf(fp) === index)
    .slice(-8);
  verified.delete(key);
  verified.set(key, { fps: merged, at: now });
  while (verified.size > MAX_ENTRIES) {
    const oldest = verified.keys().next().value;
    if (oldest === undefined) break;
    verified.delete(oldest);
  }
}

/** Verified fingerprints for (projectId, mediaId), merged with caller-supplied ones. */
export function verifiedFrameFps(
  projectId: string | undefined,
  mediaId: string | undefined,
  extra: ReadonlyArray<string | undefined> = [],
  now: number = Date.now(),
): string[] {
  const out = extra.filter(isAsbFingerprint);
  if (projectId && mediaId) {
    const entry = verified.get(keyOf(projectId, mediaId));
    if (entry && now - entry.at < VERIFIED_FP_TTL_MS) out.push(...entry.fps);
  }
  return out.filter((fp, index, all) => all.indexOf(fp) === index);
}

export function clearVerifiedFrameFps(): void {
  verified.clear();
}
