// These page functions are self-contained: they are serialized into the Flow tab.
export function imageMenuAction(action: 'more' | 'download' | '2K' | '4K'): boolean {
  const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
  const matches = [...document.querySelectorAll<HTMLElement>('button,[role="menuitem"]')].filter((el) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') || el.matches(':disabled')) return false;
    for (let parent: HTMLElement | null = el; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    }
    const label = normalize(el.getAttribute('aria-label') || '');
    const text = normalize(el.innerText || el.textContent || '');
    const icons = [...el.querySelectorAll('i,mat-icon,.material-icons,.material-symbols-outlined')].map((icon) => icon.textContent?.trim());
    if (action === 'more') return /^(tuy chon khac|more|more options)$/.test(label);
    if (action === 'download') {
      // Current Flow uses the short Vietnamese label for a resolution submenu.
      // Do not admit a direct download action just because it has the same label.
      const shortDownloadMenu = el.getAttribute('aria-haspopup') === 'menu'
        && (label === 'tai xuong' || (icons.includes('download') && /^(download\s*)?tai xuong$/.test(text)));
      return shortDownloadMenu || /^(download|tai noi dung nghe nhin xuong)$/.test(label)
        || (icons.includes('download') && /^(download\s*)?(tai noi dung nghe nhin xuong|download media)$/.test(text));
    }
    // Unknown labels and badges are not silently treated as entitled options.
    return text === `${action.toLowerCase()} da tang do phan giai` || text === `${action.toLowerCase()} upscaled`;
  });
  if (matches.length !== 1) return false;
  matches[0].click();
  return true;
}

export function sameEditorUrl(actual: string, expected: string): boolean {
  try {
    const current = new URL(actual);
    const target = new URL(expected);
    return current.origin === target.origin && current.pathname.replace(/\/$/, '') === target.pathname.replace(/\/$/, '');
  } catch {
    return false;
  }
}

interface DownloadCandidate {
  id: number; state: string; filename: string; url: string; referrer?: string; startTime: string;
}
export function selectUpscaleDownload<T extends DownloadCandidate>(_items: T[], _before: number[], _since: number, _editor: string, _resolution: '2K' | '4K'): T | undefined {
  // Neither a referrer nor raster similarity attributes a download to our action.
  // Do not enable this path until operation-to-download correlation is proven.
  throw new Error('Image upscale is blocked: exact action/download correlation is unavailable.');
}

export interface ImageRaster { width: number; height: number; pixels: number[] }
export function verifyUpscaleRaster(source: ImageRaster, result: ImageRaster, resolution: '2K' | '4K'): void {
  const scale = resolution === '2K' ? 2 : 4;
  if (!(source.width > 0 && source.height > 0 && result.width > source.width && result.height > source.height)
    || Math.abs(result.width / source.width - scale) > 0.02
    || Math.abs(result.height / source.height - scale) > 0.02
    || Math.abs(source.width / source.height - result.width / result.height) > 0.01
    || source.pixels.length !== 768 || result.pixels.length !== 768) throw new Error('Upscale image dimensions were not verified.');
  let error = 0;
  for (let i = 0; i < 768; i += 1) {
    if (!Number.isFinite(source.pixels[i]) || !Number.isFinite(result.pixels[i])) throw new Error('Invalid decoded image pixels.');
    error += Math.abs(source.pixels[i] - result.pixels[i]);
  }
  // A conservative content check, not a claim of cryptographic provenance.
  // Exact editor referrer + download identity remain required independently.
  if (error / 768 > 12) throw new Error('Downloaded image content did not match the source image.');
}

export async function decodeImageFile(file: Blob): Promise<ImageRaster & { base64: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = new OffscreenCanvas(16, 16);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image decoder unavailable.');
    context.drawImage(bitmap, 0, 0, 16, 16);
    const rgba = context.getImageData(0, 0, 16, 16).data;
    const pixels = Array.from(rgba).filter((_, index) => index % 4 !== 3);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return { width: bitmap.width, height: bitmap.height, pixels, base64: btoa(binary), mimeType: file.type };
  } finally { bitmap.close(); }
}

export function uploadedImageIdentity(fileName: string, oldIds: string[]): string {
  const old = new Set(oldIds);
  const images = [...document.querySelectorAll<HTMLImageElement>('img[src*="/image/"]')].filter((img) => {
    if (img.alt === fileName || img.closest('button')?.getAttribute('aria-label') === fileName) return true;
    const tile = img.closest('div');
    return Boolean(tile?.querySelector(`button[aria-label=${JSON.stringify(fileName)}]`));
  });
  const ids = new Set(images.map((img) => {
    try {
      const url = new URL(img.currentSrc || img.src);
      return url.protocol === 'https:' && url.hostname === 'flow-content.google' ? url.pathname.match(/^\/image\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)?.[1] : undefined;
    } catch { return undefined; }
  }).filter((id): id is string => Boolean(id)));
  if (ids.size !== 1) return '';
  const id = [...ids][0];
  return old.has(id) ? '' : id;
}

export function selectNewFileInput(inputs: HTMLInputElement[], before: HTMLInputElement[]): HTMLInputElement | undefined {
  const candidates = inputs.filter((input) => input.type === 'file' && !before.includes(input) && !input.disabled);
  return candidates.length === 1 ? candidates[0] : undefined;
}
