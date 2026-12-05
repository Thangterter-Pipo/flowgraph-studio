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
      const editorSubmenu = el.getAttribute('role') === 'menuitem'
        && el.getAttribute('aria-haspopup') === 'menu'
        && /^(download\s+)?download media$/.test(text);
      return shortDownloadMenu || editorSubmenu || (label === 'download media' && el.getAttribute('aria-haspopup') === 'menu' && Boolean(el.closest('flow-editor-header'))) || /^(download|tai noi dung nghe nhin xuong)$/.test(label)
        || (icons.includes('download') && /^(download\s*)?(tai noi dung nghe nhin xuong|download media)$/.test(text));
    }
    // Unknown labels and badges are not silently treated as entitled options.
    return text === `${action.toLowerCase()} da tang do phan giai` || text === `${action.toLowerCase()} upscaled`;
  });
  // Flow may expose both project and active media editor More menus.
  const scoped = matches.filter(el => el.closest('flow-editor-header,flow-more-options-menu'));
  const candidates = scoped.length ? scoped : matches;
  if (candidates.length !== 1) return false;
  // Angular Download media is a toggle. When the menu is already open,
  // clicking it would CLOSE the enabled 2K option before selection.
  if (action === 'download' && candidates[0].getAttribute('aria-expanded') === 'true') {
    return true;
  }
  candidates[0].click();
  return true;
}

/** Observe, but never click, the active Flow resolution choice. A missing
 * item is a menu/readiness problem, NOT proof of account entitlement. */
export function imageResolutionState(resolution: '2K' | '4K'): 'available' | 'disabled' | 'missing' | 'ambiguous' {
  const normalize = (text: string) => text.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
  const matches = [...document.querySelectorAll<HTMLElement>('button,[role="menuitem"]')].filter((element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    if (element.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const text = normalize(element.innerText || element.textContent || '');
    return text === resolution.toLowerCase() + ' upscaled'
      || text === resolution.toLowerCase() + ' da tang do phan giai';
  });
  if (!matches.length) return 'missing';
  if (matches.length !== 1) return 'ambiguous';
  const element = matches[0];
  if (element.matches(':disabled,[aria-disabled="true"]')
    || element.closest('[aria-disabled="true"]')) return 'disabled';
  return 'available';
}

/** One operation-scoped menu transaction inside the Flow page.
 * Never click more than one upscale item. No retry after click. */
export async function selectImageUpscaleFromEditor(
  resolution: '2K' | '4K', expectedEditorPath: string, waitMs = 8_000,
): Promise<{ status: 'clicked' | 'disabled' | 'missing' | 'ambiguous' | 'editor-changed' | 'header-missing' }> {
  if (location.pathname.replace(/\/$/, '') !== expectedEditorPath.replace(/\/$/, '')) {
    return { status: 'editor-changed' };
  }
  const header = document.querySelector<HTMLElement>(
    'flow-editor-header button[aria-label="Download media"][aria-haspopup="menu"], flow-editor-header button[aria-label="Tải nội dung nghe nhìn xuống"][aria-haspopup="menu"], flow-editor-header button[aria-label="Tải xuống"][aria-haspopup="menu"]',
  );
  if (!header || !header.getBoundingClientRect().width) return { status: 'header-missing' };
  if (header.getAttribute('aria-expanded') !== 'true') header.click();
  const normalize = (value: string) => value.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
  const wanted = resolution.toLowerCase() + ' upscaled';
  const localized = resolution.toLowerCase() + ' da tang do phan giai';
  const expires = Date.now() + waitMs;
  while (Date.now() <= expires) {
    if (location.pathname.replace(/\/$/, '') !== expectedEditorPath.replace(/\/$/, '')) {
      return { status: 'editor-changed' };
    }
    const found = [...document.querySelectorAll<HTMLElement>('button[role="menuitem"]')].filter(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
      const text = normalize(el.innerText || el.textContent || '');
      return text === wanted || text === localized;
    });
    if (found.length > 1) return { status: 'ambiguous' };
    if (found.length === 1) {
      const item = found[0];
      if (item.matches(':disabled,[aria-disabled="true"]') || item.closest('[aria-disabled="true"]')) {
        return { status: 'disabled' };
      }
      item.click();
      return { status: 'clicked' };
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return { status: 'missing' };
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
  const sourceLongEdge = Math.max(source.width, source.height);
  const resultLongEdge = Math.max(result.width, result.height);
  const minLongEdge = resolution === '4K' ? 3600 : 1920;
  const minScale = resolution === '4K' ? 2.4 : 1.35;
  const aspectDelta = source.height > 0 && result.height > 0
    ? Math.abs(source.width / source.height - result.width / result.height)
    : Infinity;
  if (!(source.width > 0 && source.height > 0 && result.width > source.width && result.height > source.height)
    || resultLongEdge < minLongEdge
    || resultLongEdge < sourceLongEdge * minScale
    || aspectDelta > 0.03
    || source.pixels.length !== 768 || result.pixels.length !== 768) {
    throw new Error(`Upscale image dimensions were not verified (${source.width}x${source.height} -> ${result.width}x${result.height} for ${resolution}).`);
  }
  let error = 0;
  for (let i = 0; i < 768; i += 1) {
    if (!Number.isFinite(source.pixels[i]) || !Number.isFinite(result.pixels[i])) throw new Error('Invalid decoded image pixels.');
    error += Math.abs(source.pixels[i] - result.pixels[i]);
  }
  const meanDelta = error / 768;
  // Generative 2K/4K upsampling shifts local contrast/sharpening (especially on dense 3x3 grids),
  // whereas an unrelated image has mean RGB delta >> 40. Exact editor referrer + download identity
  // remain required independently.
  const maxMeanDelta = resolution === '4K' ? 45 : 32;
  if (meanDelta > maxMeanDelta) {
    throw new Error(`Downloaded image content did not match the source image (delta=${meanDelta.toFixed(1)}).`);
  }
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
  const images = [...document.querySelectorAll<HTMLImageElement>('img[src*="/image/"], img[data-media-id]')].filter((img) => {
    if (img.alt === fileName || img.closest('button')?.getAttribute('aria-label') === fileName) return true;
    const tile = img.closest('flow-image-tile, div');
    return Boolean(tile?.querySelector(`button[aria-label=${JSON.stringify(fileName)}]`));
  });
  const ids = new Set(images.map((img) => {
    try {
      const url = new URL(img.currentSrc || img.src);
      return url.protocol === 'https:' && url.hostname === 'flow-content.google' ? url.pathname.match(/^\/image\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)?.[1] : undefined;
    } catch { return undefined; }
  }).filter((id): id is string => Boolean(id)));
  if (ids.size === 0) {
    for (const img of images) {
      const attrId = img.getAttribute('data-media-id') || img.closest('[data-media-id]')?.getAttribute('data-media-id') || '';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attrId)) {
        ids.add(attrId);
      }
    }
  }
  if (ids.size !== 1) return '';
  const id = [...ids][0];
  return old.has(id) ? '' : id;
}

export function selectNewFileInput(inputs: HTMLInputElement[], before: HTMLInputElement[]): HTMLInputElement | undefined {
  const candidates = inputs.filter((input) => input.type === 'file' && !before.includes(input) && !input.disabled);
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** One exact user-authorized image rights acknowledgement for internally
 * generated or extracted project frames. Other dialogs, terms and policies are never auto-accepted. */
export function confirmGeneratedImageRightsDialog(): 'absent' | 'confirmed' | 'ambiguous' {
  const isHiddenByStyle = (el: HTMLElement): boolean => {
    for (let parent: HTMLElement | null = el; parent; parent = parent.parentElement) {
      if (parent.matches('[hidden],[inert],[aria-hidden="true"]')) return true;
      const style = getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return true;
    }
    return false;
  };
  const visible = [...document.querySelectorAll<HTMLElement>('[role="dialog"], mat-dialog-container')]
    .filter((el) => {
      if (el.parentElement?.closest('[role="dialog"], mat-dialog-container')) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || isHiddenByStyle(el)) return false;
      const raw = (el.textContent || '').normalize('NFC');
      const isAccountPopover = /Chuyển đổi tài khoản|Switch account|Đăng xuất khỏi mọi tài khoản|Sign out of all accounts|Quản lý Tài khoản Google|Manage your Google Account/i.test(raw)
        && !/rights to (?:use )?this image|quyền sử dụng hình ảnh này/i.test(raw);
      return !isAccountPopover;
    });
  const rights = visible.filter(el =>
    /rights to (?:use )?this image|quyền sử dụng hình ảnh này/i.test((el.textContent || '').normalize('NFC'))
  );
  if (!rights.length) return 'absent';
  if (rights.length !== 1 || visible.length !== 1) return 'ambiguous';
  const dialog = rights[0];
  // The matching text must represent the exact dedicated image-rights prompt,
  // not an arbitrary terms page containing those words.
  const heading = (dialog.querySelector('[role="heading"],h1,h2,h3,.mdc-dialog__title,[mat-dialog-title]')?.textContent || '').normalize('NFC').trim();
  if (!/^(?:rights to (?:use )?this image|quyền sử dụng hình ảnh này)$/i.test(heading)) {
    const text = (dialog.textContent || '').normalize('NFC').trim();
    if (!/^(?:rights to (?:use )?this image|quyền sử dụng hình ảnh này)(?=$|[\s.,:;!?—–-])/i.test(text)) return 'ambiguous';
  }
  const cleanLabel = (b: HTMLButtonElement): string => {
    const clone = b.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('i,mat-icon,.material-icons,.material-symbols-outlined,.google-symbols').forEach((n) => n.remove());
    return (clone.textContent || '')
      .normalize('NFC')
      .replace(/^(?:check|done|clear|close)\s+(?=\S)/i, '')
      .trim();
  };
  const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
    .filter(b => b.getBoundingClientRect().width > 0 && !b.disabled && b.getAttribute('aria-disabled') !== 'true')
    .filter((b) => {
      const aria = (b.getAttribute('aria-label') || '').normalize('NFC').trim();
      const raw = (b.textContent || '').trim();
      return !(/^(?:close|đóng)$/i.test(aria) || /^close$/i.test(raw));
    });
  const accept = buttons.filter(b => /^(?:i agree|tôi đồng ý)$/i.test(cleanLabel(b)));
  const cancel = buttons.filter(b => /^(?:cancel|hủy|huỷ)$/i.test(cleanLabel(b)));
  if (accept.length !== 1 || cancel.length !== 1 || buttons.length !== 2) return 'ambiguous';
  accept[0].click();
  return 'confirmed';
}
