import type { RecentProjectUpload } from './projectMediaUploadUi';

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO_MODEL_RE = /(?:^|\/)(?:veo|omni|abra|macaron)_|(?:_t2v_|_r2v_|_i2v_|_extend_|_extension_|_upsampler_|video)/i;

function isProviderVideoRecord(record: unknown[]): boolean {
  const details = Array.isArray(record[5]) ? record[5] : [];
  const spec = Array.isArray(details[6]) ? details[6] : [];
  const variants = Array.isArray(spec[1]) ? spec[1] : [];
  const firstVariant = Array.isArray(variants[0]) ? variants[0] : [];
  const primaryModel = firstVariant[0];
  if (typeof primaryModel === 'string' && VIDEO_MODEL_RE.test(primaryModel)) return true;
  const metadata = Array.isArray(record[7]) ? record[7] : [];
  const metaPrimary = Array.isArray(metadata[0]) ? metadata[0] : [];
  const secondaryModel = metaPrimary[12];
  return typeof secondaryModel === 'string' && VIDEO_MODEL_RE.test(secondaryModel);
}

function imageThumbnail(record: unknown): string | undefined {
  const asbUrls: string[] = [];
  const googleCdnUrls: string[] = [];
  const flowContentUrls: string[] = [];
  const visit = (node: unknown, depth: number): void => {
    if (depth > 20 || asbUrls.length >= 8) return;
    if (typeof node === 'string') {
      if (/^https:\/\/[^/]+\/(?:u\/\d+\/)?asb\/\S+/i.test(node)) {
        asbUrls.push(node);
      } else if (/^\/(?:u\/\d+\/)?asb\/\S+/i.test(node)) {
        asbUrls.push(`https://flow.google.com${node}`);
      } else if (flowContentUrls.length < 8 && /^https:\/\/flow-content\.google\/image\/\S+/i.test(node)) {
        flowContentUrls.push(node);
      } else if (
        googleCdnUrls.length < 8
        && /^https:\/\/(?:[a-z0-9-]+\.googleusercontent\.com|storage\.googleapis\.com)\/\S+/i.test(node)
        && !/\/video\//i.test(node)
      ) {
        googleCdnUrls.push(node);
      }
      return;
    }
    if (Array.isArray(node)) for (const child of node) visit(child, depth + 1);
  };
  visit(record, 0);
  return (
    asbUrls[0]
    ?? flowContentUrls.find((u) => u.includes('?'))
    ?? googleCdnUrls[0]
    ?? flowContentUrls[0]
  );
}

function extractRawImagePrompt(record: unknown[]): string | undefined {
  const row5 = Array.isArray(record[5]) ? record[5] : [];
  const row6 = Array.isArray(record[6]) ? record[6] : [];
  const nested = Array.isArray(row5[6]) ? row5[6] : [];
  const generated = Array.isArray(nested[2]) ? nested[2] : [];
  const first = Array.isArray(generated[0]) ? generated[0] : [];
  const secondary = Array.isArray(row6[0]) ? row6[0] : [];
  const options = [first[0], row5[1], secondary[7]];
  const prompt = options.find(value => typeof value === 'string'
    && value.length >= 10 && !/^https?:/i.test(value)
    && !ID_RE.test(value) && !/^[A-Z0-9_]+$/.test(value));
  return typeof prompt === 'string'
    ? prompt.replace(/\s+/g, ' ').trim().slice(0, 4000)
    : undefined;
}

function imageTitle(record: unknown[], mediaId: string): string {
  const prompt = extractRawImagePrompt(record);
  return prompt
    ? prompt.slice(0, 180)
    : 'Flow image · ' + mediaId.slice(0, 8);
}

export interface ProviderProjectMediaEntry {
  mediaId: string;
  mediaType: 'IMAGE' | 'VIDEO';
  prompt: string;
  previewUrl?: string;
  thumbnailUrl?: string;
  assetId?: string;
}

/**
 * Lightweight zero-click attribution index built from Flow's Zzl0ze project
 * listing. Preserves full prompts (up to 4000 chars, unlike display fileName)
 * and only includes exact UUID assets owned by `projectId`.
 */
export function extractProviderProjectMediaIndex(
  payload: unknown,
  projectId: string,
): ProviderProjectMediaEntry[] {
  if (!ID_RE.test(projectId) || !Array.isArray(payload)
    || !Array.isArray(payload[1]) || !Array.isArray(payload[2])) {
    return [];
  }
  const operationPrompts = new Map<string, string>();
  for (const record of payload[1]) {
    if (!Array.isArray(record) || record[4] !== projectId || !Array.isArray(record[3])) continue;
    const assetId = record[3][4];
    const title = record[3][0];
    if (typeof assetId === 'string' && typeof title === 'string') {
      operationPrompts.set(assetId.toLowerCase(), title.replace(/\s+/g, ' ').trim().slice(0, 4000));
    }
  }
  const seen = new Set<string>();
  const entries: ProviderProjectMediaEntry[] = [];
  for (const record of payload[2]) {
    if (!Array.isArray(record) || record[1] !== projectId) continue;
    const mediaId = record[0];
    if (typeof mediaId !== 'string' || !ID_RE.test(mediaId)) continue;
    const normalizedId = mediaId.toLowerCase();
    if (seen.has(normalizedId)) continue;
    seen.add(normalizedId);
    const isVideo = isProviderVideoRecord(record);
    const opPrompt = operationPrompts.get(normalizedId) ?? '';
    const rawPrompt = extractRawImagePrompt(record) ?? '';
    const prompt = rawPrompt.length > opPrompt.length ? rawPrompt : opPrompt;
    const thumb = imageThumbnail(record);
    const secondaryId = typeof record[2] === 'string' && ID_RE.test(record[2])
      ? record[2].toLowerCase()
      : undefined;
    entries.push({
      mediaId: normalizedId,
      mediaType: isVideo ? 'VIDEO' : 'IMAGE',
      prompt,
      previewUrl: isVideo ? undefined : thumb,
      thumbnailUrl: thumb,
      ...(secondaryId && secondaryId !== normalizedId ? { assetId: secondaryId } : {}),
    });
  }
  return entries;
}

export interface ProviderProjectMediaListing {
  projectId: string;
  items: RecentProjectUpload[];
  imageCount: number;
  videoCount: number;
}

/**
 * Zzl0ze read-only project listing. Slots 1 and 2 are distinct collections
 * (video operations and images). Slot 3 is the model catalogue, NOT media.
 * All IDs and project ownership must match the selected project.
 */
export function parseProviderProjectMediaListing(payload: unknown, projectId: string): ProviderProjectMediaListing {
  if (!ID_RE.test(projectId) || !Array.isArray(payload)
    || !Array.isArray(payload[1]) || !Array.isArray(payload[2])) {
    throw new Error('Google Flow project media listing returned an unexpected schema.');
  }
  const seen = new Set<string>();
  const items: RecentProjectUpload[] = [];
  let imageCount = 0;
  let videoCount = 0;
  const operationTitles = new Map<string, string>();
  // PROJECT_MEDIA slot 1 contains operations, NOT separate assets. Link their
  // human-friendly titles to the actual asset ids in slot 2.
  for (const record of payload[1]) {
    if (!Array.isArray(record) || record[4] !== projectId || !Array.isArray(record[3])) continue;
    const assetId = record[3][4];
    const title = record[3][0];
    if (typeof assetId === 'string' && typeof title === 'string') {
      operationTitles.set(assetId, title.slice(0, 180));
    }
  }

  for (const record of payload[2]) {
    if (!Array.isArray(record) || record[1] !== projectId) continue;
    const mediaId = record[0];
    // Flow also exposes a genuine upsampled rendition as <uuid>_upsampled.
    // It can be listed, but the UI must not bind non-UUID IDs to graph nodes.
    if (typeof mediaId !== 'string'
      || !(ID_RE.test(mediaId) || (mediaId.endsWith('_upsampled') && ID_RE.test(mediaId.slice(0, -10))))
      || seen.has(mediaId)) continue;
    seen.add(mediaId);
    const isVideo = isProviderVideoRecord(record);
    const title = operationTitles.get(mediaId)
      || (isVideo
        ? mediaId.endsWith('_upsampled') ? 'Video Upscaled' : 'Flow video · ' + mediaId.slice(0, 8)
        : imageTitle(record, mediaId));
    const mediaType = isVideo ? 'VIDEO' : 'IMAGE';
    items.push({
      id: projectId + ':' + mediaId,
      mediaId, projectId, mediaType,
      fileName: title,
      previewUrl: isVideo ? undefined : imageThumbnail(record),
    });
    if (isVideo) videoCount++;
    else imageCount++;
  }
  return { projectId, items, imageCount, videoCount };
}
