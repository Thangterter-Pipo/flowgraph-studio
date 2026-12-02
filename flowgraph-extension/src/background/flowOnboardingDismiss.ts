// Auto-dismiss Google Flow first-login onboarding / multi-slide changelog modals
// ("Tính năng mới" / "What's new") without ever touching consent/delete/settings dialogs.

export interface OnboardingInspectOptions {
  unlockChangelog?: boolean;
  fallbackClose?: boolean;
}

export interface OnboardingInspectResult {
  found: boolean;
  clicked: boolean;
  unlockedIframe: boolean;
}

/**
 * Executed via chrome.scripting.executeScript in the Flow main frame (world: 'MAIN').
 * MUST remain 100% self-contained: no outer imports, helpers, or constants.
 */
export function inspectAndDismissOnboardingInMainFrame(
  options?: OnboardingInspectOptions,
): OnboardingInspectResult {
  const unlockChangelog = Boolean(options?.unlockChangelog);
  const fallbackClose = Boolean(options?.fallbackClose);

  const normalize = (raw: string | null | undefined): string =>
    (raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

  const isVisible = (el: Element): boolean => {
    const htmlEl = el as HTMLElement;
    const rect = htmlEl.getBoundingClientRect();
    const style = window.getComputedStyle(htmlEl);
    return (
      rect.width > 0
      && rect.height > 0
      && style.visibility !== 'hidden'
      && style.display !== 'none'
    );
  };

  const isDisabledBtn = (btn: HTMLElement): boolean =>
    Boolean((btn as HTMLButtonElement).disabled)
    || btn.getAttribute('aria-disabled') === 'true'
    || btn.classList.contains('mat-mdc-button-disabled');

  const isExternalChangelogOrSecondary = (label: string): boolean =>
    /nhật ký thay đổi|changelog|see all|view all|xem tất cả|learn more|tìm hiểu thêm|tính năng mới|what['’]?s new/i.test(
      label,
    );

  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      'dialog[open], [role="dialog"], [aria-modal="true"], .mdc-dialog--open, mat-dialog-container',
    ),
  ).filter((el) => {
    if (!isVisible(el)) return false;
    const parentDialog = el.parentElement?.closest(
      'dialog[open], [role="dialog"], [aria-modal="true"], .mdc-dialog--open, mat-dialog-container',
    );
    return !parentDialog;
  });

  const blocklistRe =
    /(?:rights to this image|rights to use this image|quyền sử dụng hình ảnh này|delete project|xóa dự án|xoá dự án|permanently delete|xóa vĩnh viễn)/i;
  const iframeMatchRe =
    /\/flow\/changelogs\/|gstatic\.com\/aitestkitchen\/website\/flow\/|nhật ký thay đổi|changelog|what['’]?s new|tính năng mới/i;
  const headingMatchRe =
    /(?:tính năng mới|nhật ký thay đổi|what['’]?s new|new in flow|welcome to flow|chào mừng|faster.*flow agent)/i;
  const triggerBtnRe =
    /^(?:bắt đầu|get started|got it|đã hiểu|xem tất cả nhật ký thay đổi|see all changelogs?|view all changelogs?)$/i;

  const dismissLabels = [
    'bắt đầu',
    'get started',
    'got it',
    'đã hiểu',
    'done',
    'xong',
    'skip',
    'bỏ qua',
    'dismiss',
    'close',
    'đóng',
    'tiếp tục',
    'continue',
  ];

  const onboardingDialogs = candidates.filter((dialog) => {
    if (dialog.querySelector('flow-toggles')) return false;
    const fullText = normalize(dialog.textContent);
    if (blocklistRe.test(fullText)) return false;

    const iframes = Array.from(dialog.querySelectorAll<HTMLIFrameElement>('iframe'));
    const hasChangelogIframe = iframes.some((frame) => {
      const src = frame.getAttribute('src') ?? '';
      const title = normalize(frame.getAttribute('title'));
      const aria = normalize(frame.getAttribute('aria-label'));
      return iframeMatchRe.test(src) || iframeMatchRe.test(title) || iframeMatchRe.test(aria);
    });
    if (hasChangelogIframe) return true;

    const dialogAria = normalize(dialog.getAttribute('aria-label'));
    if (headingMatchRe.test(dialogAria)) return true;

    const headings = Array.from(
      dialog.querySelectorAll<HTMLElement>('h1, h2, h3, [role="heading"]'),
    );
    if (headings.some((h) => headingMatchRe.test(normalize(h.textContent)))) {
      return true;
    }

    const hasTextInput = Boolean(
      dialog.querySelector(
        'textarea, [contenteditable="true"], input:not([type="radio"]):not([type="checkbox"])',
      ),
    );
    if (!hasTextInput) {
      const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button, [role="button"]'));
      if (
        buttons.some((btn) =>
          triggerBtnRe.test(normalize(btn.innerText || btn.textContent || btn.getAttribute('aria-label'))),
        )
      ) {
        return true;
      }
    }

    return false;
  });

  if (onboardingDialogs.length === 0) {
    return { found: false, clicked: false, unlockedIframe: false };
  }

  for (const dialog of onboardingDialogs) {
    const enabledButtons = Array.from(
      dialog.querySelectorAll<HTMLElement>('button, [role="button"]'),
    ).filter((btn) => isVisible(btn) && !isDisabledBtn(btn));

    const targetBtn = enabledButtons.find((btn) => {
      const text = normalize(
        btn.innerText || btn.textContent || btn.getAttribute('aria-label'),
      ).toLowerCase();
      if (!text || text.length > 40 || isExternalChangelogOrSecondary(text)) return false;
      return dismissLabels.some(
        (label) => text === label || text.startsWith(`${label} `) || text.endsWith(` ${label}`),
      );
    });

    if (targetBtn) {
      targetBtn.click();
      return { found: true, clicked: true, unlockedIframe: false };
    }
  }

  let unlockedIframe = false;
  if (unlockChangelog) {
    for (const dialog of onboardingDialogs) {
      const iframe = dialog.querySelector<HTMLIFrameElement>('iframe');
      const totals = [2, 3, 4];
      for (let i = 0; i < totals.length; i += 1) {
        const total = totals[i];
        const payload = {
          type: 'changelog-slide',
          slideIndex: total,
          totalSlides: total,
          isWelcomeSlide: false,
        };
        try {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: payload,
              origin: 'https://www.gstatic.com',
              source: iframe?.contentWindow ?? null,
            }),
          );
          unlockedIframe = true;
        } catch {
          try {
            window.dispatchEvent(
              new MessageEvent('message', {
                data: payload,
                origin: 'https://www.gstatic.com',
              }),
            );
            unlockedIframe = true;
          } catch {
            // Best-effort MessageEvent unlock
          }
        }
      }

      const nextBtn = Array.from(
        dialog.querySelectorAll<HTMLElement>('button, [role="button"]'),
      ).find((btn) => {
        if (!isVisible(btn) || isDisabledBtn(btn)) return false;
        const text = normalize(
          btn.innerText || btn.textContent || btn.getAttribute('aria-label'),
        ).toLowerCase();
        if (!text || isExternalChangelogOrSecondary(text)) return false;
        return /^(?:next|tiếp|tiếp theo)$/i.test(text);
      });
      if (nextBtn) {
        nextBtn.click();
        return { found: true, clicked: true, unlockedIframe };
      }
    }
  }

  if (fallbackClose) {
    for (const dialog of onboardingDialogs) {
      const closeIconBtn = Array.from(
        dialog.querySelectorAll<HTMLElement>('button, [role="button"]'),
      ).find((btn) => {
        if (!isVisible(btn) || isDisabledBtn(btn)) return false;
        const aria = normalize(btn.getAttribute('aria-label')).toLowerCase();
        return /^(?:close|đóng)$/i.test(aria);
      });
      if (closeIconBtn) {
        closeIconBtn.click();
        return { found: true, clicked: true, unlockedIframe };
      }

      const escDown = new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
      });
      const escUp = new KeyboardEvent('keyup', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
      });
      dialog.dispatchEvent(escDown);
      dialog.dispatchEvent(escUp);
      document.dispatchEvent(escDown);
      document.dispatchEvent(escUp);
    }
  }

  return { found: true, clicked: false, unlockedIframe };
}

/**
 * Executed via chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: 'MAIN' }).
 * Advances gstatic Pure-CSS changelog slideshows to their final slide so the host enables "Bắt đầu".
 * MUST remain 100% self-contained: no outer imports, helpers, or constants.
 */
export function advanceChangelogIframeToLastSlide(): boolean {
  let inSubframe = false;
  try {
    inSubframe = window !== window.top;
  } catch {
    inSubframe = true;
  }

  const isChangelogDoc =
    /\/flow\/changelogs\//i.test(location.pathname)
    || location.hostname.endsWith('gstatic.com')
    || Boolean(document.querySelector('.slideshow-card, .page-radio'));
  if (!inSubframe && !isChangelogDoc) return false;
  if (!inSubframe) return false;

  const radios = Array.from(
    document.querySelectorAll<HTMLInputElement>('input.page-radio, input[type="radio"][id^="page-"]'),
  );
  if (radios.length > 0) {
    const last = radios[radios.length - 1];
    if (!last.checked) {
      last.checked = true;
      last.click();
      last.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      last.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }

  let clicked = false;
  for (let step = 0; step < 5; step += 1) {
    const nextEl = Array.from(
      document.querySelectorAll<HTMLElement>('.next-btn, [aria-label="Next"], button[aria-label*="Next" i]'),
    ).find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !(el as HTMLButtonElement).disabled;
    });
    if (!nextEl) break;
    nextEl.click();
    clicked = true;
  }
  return clicked;
}

const inFlightByTab = new Map<number, Promise<boolean>>();

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function runMainFrameInspect(
  tabId: number,
  options: OnboardingInspectOptions,
): Promise<OnboardingInspectResult | undefined> {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [options],
      func: inspectAndDismissOnboardingInMainFrame,
    });
    return res?.[0]?.result as OnboardingInspectResult | undefined;
  } catch {
    return undefined;
  }
}

async function runIframeAdvance(tabId: number): Promise<boolean> {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: advanceChangelogIframeToLastSlide,
    });
    return Boolean(res?.some((entry) => Boolean(entry?.result)));
  } catch {
    return false;
  }
}

export async function dismissFlowOnboardingPopup(tabId: number): Promise<boolean> {
  const existing = inFlightByTab.get(tabId);
  if (existing) return existing;

  const task = (async (): Promise<boolean> => {
    const first = await runMainFrameInspect(tabId, {
      unlockChangelog: false,
      fallbackClose: false,
    });
    if (!first?.found) return false;

    if (first.clicked) {
      await waitMs(120);
      const recheck = await runMainFrameInspect(tabId, {
        unlockChangelog: false,
        fallbackClose: false,
      });
      if (!recheck?.found) return true;
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await runIframeAdvance(tabId);
      await runMainFrameInspect(tabId, {
        unlockChangelog: true,
        fallbackClose: false,
      });
      await waitMs(140);
      await runMainFrameInspect(tabId, {
        unlockChangelog: false,
        fallbackClose: attempt === 2,
      });
      await waitMs(120);
      const probe = await runMainFrameInspect(tabId, {
        unlockChangelog: false,
        fallbackClose: false,
      });
      if (!probe?.found) return true;
    }

    return false;
  })();

  inFlightByTab.set(tabId, task);
  try {
    return await task;
  } finally {
    if (inFlightByTab.get(tabId) === task) {
      inFlightByTab.delete(tabId);
    }
  }
}
