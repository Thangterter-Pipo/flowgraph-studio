function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidReviewItem(item: unknown): boolean {
  return (
    isRecord(item) &&
    item.evidence === 'CURRENT' &&
    typeof item.mediaId === 'string' &&
    item.mediaId.length > 0 &&
    !item.briefIncomplete &&
    !item.missingRefs
  );
}

/** Only the current, direct user request can authorize a reviewed-build delivery. */
export function explicitMasterSignoff(text: string): boolean {
  const normalized = text
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase();
  return (
    /^(?:toi )?(?:phe duyet|chap thuan) nghiem thu ban dung hien tai\b/.test(normalized) &&
    /\bprepare_master\b/.test(normalized) &&
    /\bverify_master\b/.test(normalized) &&
    /\bdownload_master\b/.test(normalized)
  );
}

export function hasCompleteReviewEvidence(quality: unknown): boolean {
  if (!isRecord(quality) || quality.success === false) return false;
  if (!Number.isSafeInteger(quality.totalShots) || Number(quality.totalShots) <= 0) return false;
  if (quality.currentReviews !== quality.totalShots) return false;
  if (!Array.isArray(quality.shots) || quality.shots.length !== quality.totalShots) return false;
  if (!Array.isArray(quality.finals) || quality.finals.length !== 1) return false;
  if (!isRecord(quality.renderSafety) || quality.renderSafety.allowed !== true) return false;
  return [...quality.shots, ...quality.finals].every(isValidReviewItem);
}

export function masterQualityAuthorized(quality: unknown, signoffValid: boolean): boolean {
  if (!hasCompleteReviewEvidence(quality)) return false;
  return (isRecord(quality) && quality.sampleGate === 'SAMPLED_ACCEPTABLE') || signoffValid;
}
