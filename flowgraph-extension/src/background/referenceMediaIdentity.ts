/**
 * Identity probes for Google Flow's reference-media picker.
 * The gallery carries a UUID, while the Angular virtualized picker may only
 * expose an /asb/ thumbnail and a searchable media title.
 * Never match an image on the title alone.
 */
export function asbFingerprint(url: string): string | undefined {
  const match = url.match(/\/asb\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/);
  return match?.[1];
}

export function sameReferenceThumbnail(galleryUrl: string, pickerUrl: string): boolean {
  const gallery = asbFingerprint(galleryUrl);
  return Boolean(gallery && gallery === asbFingerprint(pickerUrl));
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MEDIA_IMAGE = new RegExp('/image/(' + ID + ')(?:[/?#]|$)', 'i');
const EXACT = new RegExp('^' + ID + '$', 'i');

export function chipReferenceIdentity(source: string, attrMediaId?: string | null): string | undefined {
  const attr = (attrMediaId ?? '').trim();
  if (EXACT.test(attr)) return attr.toLowerCase();
  return source.match(MEDIA_IMAGE)?.[1]?.toLowerCase();
}
