// Self-contained DOM helpers serialized into the Flow /edit/<mediaId> tab via
// chrome.scripting.executeScript({ world: 'MAIN' }). Each function must avoid
// external module closures so Chromium can serialize it directly.

export interface EditorDownloadControlPoint {
  x: number;
  y: number;
  mode: 'direct' | 'overflow';
}

export interface MenuItemPoint {
  x: number;
  y: number;
  disabled?: false;
}

export type ResolutionMenuProbe = MenuItemPoint | { disabled: true } | null;

export function findEditorDownloadControl(
  mediaId: string,
  captureForStitch: boolean,
): EditorDownloadControlPoint | null {
  if (!location.pathname.endsWith('/edit/' + mediaId)) return null;
  const normalize = (value: string) => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
  const visible = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => {
    if (b.disabled || b.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = b.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  });
  const icon = (b: HTMLButtonElement) =>
    (b.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim();
  const isExactDlAria = (aria: string) => {
    const n = normalize(aria);
    return n === 'download media' || n === 'tai noi dung nghe nhin xuong';
  };
  const isHeaderDlButton = (b: HTMLButtonElement) => {
    if (!b.closest('flow-editor-header')) return false;
    const aria = normalize(b.getAttribute('aria-label') || '');
    return isExactDlAria(aria)
      || aria === 'download'
      || aria === 'tai xuong'
      || icon(b) === 'download';
  };
  const isHeaderOverflowButton = (b: HTMLButtonElement) => {
    if (!b.closest('flow-editor-header')) return false;
    const aria = normalize(b.getAttribute('aria-label') || '');
    return icon(b) === 'more_vert'
      || aria === 'tuy chon khac'
      || aria === 'more'
      || aria === 'more options';
  };

  const directHeader = visible.filter(isHeaderDlButton);
  const directAny = directHeader.length
    ? directHeader
    : visible.filter((b) => isExactDlAria(b.getAttribute('aria-label') || ''));
  if (directAny.length === 1) {
    const r = directAny[0].getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), mode: 'direct' };
  }

  // On narrow/side-by-side Flow windows (e.g. <= 600px), flow-editor-header
  // collapses "Download media" into its "More options" / "Tuỳ chọn khác"
  // (more_vert) overflow menu. Keep this strictly scoped to flow-editor-header
  // on the verified /edit/<mediaId> route so provenance stays fail-closed.
  const headerOverflow = visible.filter(isHeaderOverflowButton);
  if (headerOverflow.length === 1) {
    const r = headerOverflow[0].getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), mode: 'overflow' };
  }

  if (captureForStitch) return null;

  const fallback = visible.find((b) => normalize(b.getAttribute('aria-label') || '') === 'download')
    || visible.find((b) => icon(b) === 'download')
    || visible.find((b) => icon(b) === 'more_vert');
  if (!fallback) return null;
  const r = fallback.getBoundingClientRect();
  return {
    x: Math.round(r.left + r.width / 2),
    y: Math.round(r.top + r.height / 2),
    mode: icon(fallback) === 'more_vert' ? 'overflow' : 'direct',
  };
}

export function clickEditorDownloadControl(mediaId: string): 'already-open' | 'direct' | 'overflow' | null {
  if (!location.pathname.endsWith('/edit/' + mediaId)) return null;
  const hasVisibleMenu = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].some((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && !el.closest('[hidden],[inert],[aria-hidden="true"]');
  });
  if (hasVisibleMenu) return 'already-open';
  const normalize = (value: string) => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
  const visible = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => {
    if (b.disabled || b.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = b.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  });
  const icon = (b: HTMLButtonElement) =>
    (b.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim();
  const isExactDlAria = (aria: string) => {
    const n = normalize(aria);
    return n === 'download media' || n === 'tai noi dung nghe nhin xuong';
  };
  const directHeader = visible.filter((b) => {
    if (!b.closest('flow-editor-header')) return false;
    const aria = normalize(b.getAttribute('aria-label') || '');
    return isExactDlAria(aria) || aria === 'download' || aria === 'tai xuong' || icon(b) === 'download';
  });
  const direct = directHeader.length
    ? directHeader
    : visible.filter((b) => isExactDlAria(b.getAttribute('aria-label') || ''));
  if (direct.length === 1) {
    direct[0].click();
    return 'direct';
  }
  const overflow = visible.filter((b) => {
    if (!b.closest('flow-editor-header')) return false;
    const aria = normalize(b.getAttribute('aria-label') || '');
    return icon(b) === 'more_vert' || aria === 'tuy chon khac' || aria === 'more' || aria === 'more options';
  });
  if (overflow.length === 1) {
    overflow[0].click();
    return 'overflow';
  }
  return null;
}

export function findEditorDownloadSubmenuItem(mediaId: string): MenuItemPoint | null {
  if (!location.pathname.endsWith('/edit/' + mediaId)) return null;
  const normalize = (value: string) => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"], mat-menu-item')].filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  });
  const matches = items.filter((el) => {
    const ic = (el.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim();
    const aria = normalize(el.getAttribute('aria-label') || '');
    const txt = normalize(el.innerText || el.textContent || '');
    // Reject unrelated project-level downloads.
    if (/project|du an/.test(txt) || /project|du an/.test(aria)) return false;
    if (/^(download\s+)?(download media|tai noi dung nghe nhin xuong)$/.test(txt)) return true;
    if (/^(download media|tai noi dung nghe nhin xuong)$/.test(aria)) return true;
    return ic === 'download' && (el.getAttribute('aria-haspopup') === 'menu' || /^(download\s+)?(download|tai xuong)$/.test(txt));
  });
  if (matches.length !== 1) return null;
  const r = matches[0].getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

export function clickEditorDownloadSubmenuItem(mediaId: string): boolean {
  if (!location.pathname.endsWith('/edit/' + mediaId)) return false;
  const normalize = (value: string) => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"], mat-menu-item')].filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  });
  const matches = items.filter((el) => {
    const ic = (el.querySelector('mat-icon,i,.google-symbols,.material-icons,.material-symbols-outlined')?.textContent || '').trim();
    const aria = normalize(el.getAttribute('aria-label') || '');
    const txt = normalize(el.innerText || el.textContent || '');
    if (/project|du an/.test(txt) || /project|du an/.test(aria)) return false;
    if (/^(download\s+)?(download media|tai noi dung nghe nhin xuong)$/.test(txt)) return true;
    if (/^(download media|tai noi dung nghe nhin xuong)$/.test(aria)) return true;
    return ic === 'download' && (el.getAttribute('aria-haspopup') === 'menu' || /^(download\s+)?(download|tai xuong)$/.test(txt));
  });
  if (matches.length !== 1) return false;
  matches[0].click();
  return true;
}

export function findEditorResolutionMenuItem(
  mediaId: string,
  label: string,
  expectUpscale: boolean,
): ResolutionMenuProbe {
  if (!location.pathname.endsWith('/edit/' + mediaId)) return null;
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const matching = items.filter((el) => {
    if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    const txt = (el.innerText || el.textContent || '').normalize('NFC').trim();
    return r.width > 2
      && r.height > 2
      && txt.toLowerCase().startsWith(label.toLowerCase())
      && (expectUpscale ? /Upscaled|Nâng cấp|Đã tăng độ phân giải/i : /Original size|Kích thước gốc/i).test(txt);
  });
  if (matching.length !== 1) return null;
  const el = matching[0];
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return { disabled: true };
  }
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}

export function clickEditorResolutionMenuItem(
  mediaId: string,
  label: string,
  expectUpscale: boolean,
): boolean {
  if (!location.pathname.endsWith('/edit/' + mediaId)) return false;
  const matches = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((el) => {
    if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    const txt = (el.innerText || el.textContent || '').normalize('NFC').trim();
    return r.width > 2
      && r.height > 2
      && txt.toLowerCase().startsWith(label.toLowerCase())
      && (expectUpscale ? /Upscaled|Nâng cấp|Đã tăng độ phân giải/i : /Original size|Kích thước gốc/i).test(txt)
      && !el.hasAttribute('disabled')
      && el.getAttribute('aria-disabled') !== 'true';
  });
  if (matches.length !== 1) return false;
  matches[0].click();
  return true;
}
