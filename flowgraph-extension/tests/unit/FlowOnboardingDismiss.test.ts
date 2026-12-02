// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  advanceChangelogIframeToLastSlide,
  dismissFlowOnboardingPopup,
  inspectAndDismissOnboardingInMainFrame,
  type OnboardingInspectOptions,
} from '../../src/background/flowOnboardingDismiss';

function markVisible(el: Element, width = 420, height = 560): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      width,
      height,
      top: 40,
      left: 40,
      right: 40 + width,
      bottom: 40 + height,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    }),
  });
}

describe('Flow onboarding / changelog auto-dismissal', () => {
  const originalTopDescriptor = Object.getOwnPropertyDescriptor(window, 'top');

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    if (originalTopDescriptor) {
      Object.defineProperty(window, 'top', originalTopDescriptor);
    }
  });

  it('unlocks disabled "Bắt đầu" via changelog-slide MessageEvent without clicking "Xem tất cả nhật ký thay đổi"', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'Tính năng mới');

    const iframe = document.createElement('iframe');
    iframe.setAttribute(
      'src',
      'https://www.gstatic.com/aitestkitchen/website/flow/changelogs/2026-11-19-v0-example.html',
    );
    iframe.setAttribute('title', 'Nhật ký thay đổi');

    const viewAllBtn = document.createElement('button');
    viewAllBtn.textContent = 'Xem tất cả nhật ký thay đổi';
    const onViewAll = vi.fn();
    viewAllBtn.addEventListener('click', onViewAll);

    const startBtn = document.createElement('button');
    startBtn.textContent = 'Bắt đầu';
    startBtn.disabled = true;
    const onStart = vi.fn(() => {
      dialog.remove();
    });
    startBtn.addEventListener('click', onStart);

    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; slideIndex?: number; totalSlides?: number } | null;
      if (data?.type === 'changelog-slide' && data.slideIndex === data.totalSlides) {
        startBtn.disabled = false;
      }
    };
    window.addEventListener('message', onMessage);

    dialog.append(iframe, viewAllBtn, startBtn);
    document.body.appendChild(dialog);
    markVisible(dialog, 480, 640);
    markVisible(viewAllBtn, 140, 36);
    markVisible(startBtn, 100, 36);

    try {
      // Self-contained serialization check (same constraint as chrome.scripting.executeScript)
      const isolatedMainInspect = new Function(
        'opts',
        `return (${inspectAndDismissOnboardingInMainFrame.toString()})(opts);`,
      ) as (opts?: OnboardingInspectOptions) => ReturnType<typeof inspectAndDismissOnboardingInMainFrame>;

      const pass1 = isolatedMainInspect({ unlockChangelog: false, fallbackClose: false });
      expect(pass1).toEqual({ found: true, clicked: false, unlockedIframe: false });
      expect(onViewAll).not.toHaveBeenCalled();
      expect(onStart).not.toHaveBeenCalled();
      expect(startBtn.disabled).toBe(true);

      const pass2 = isolatedMainInspect({ unlockChangelog: true, fallbackClose: false });
      expect(pass2.found).toBe(true);
      expect(pass2.unlockedIframe).toBe(true);
      expect(startBtn.disabled).toBe(false);
      expect(onViewAll).not.toHaveBeenCalled();

      const pass3 = isolatedMainInspect({ unlockChangelog: false, fallbackClose: false });
      expect(pass3).toEqual({ found: true, clicked: true, unlockedIframe: false });
      expect(onStart).toHaveBeenCalledTimes(1);
      expect(onViewAll).not.toHaveBeenCalled();
      expect(document.body.contains(dialog)).toBe(false);
    } finally {
      window.removeEventListener('message', onMessage);
    }
  });

  it('selects the final .page-radio and dispatches change inside multi-slide changelog iframe', () => {
    Object.defineProperty(window, 'top', {
      configurable: true,
      value: {},
    });

    document.body.innerHTML = `
      <div class="slideshow-card">
        <input class="page-radio" type="radio" id="page-1" name="page" checked />
        <input class="page-radio" type="radio" id="page-2" name="page" />
      </div>
    `;
    const radio2 = document.getElementById('page-2') as HTMLInputElement;
    const onChange = vi.fn();
    radio2.addEventListener('change', onChange);

    const isolatedIframeAdvance = new Function(
      `return (${advanceChangelogIframeToLastSlide.toString()})();`,
    ) as () => boolean;

    const advanced = isolatedIframeAdvance();
    expect(advanced).toBe(true);
    expect(radio2.checked).toBe(true);
    expect(onChange).toHaveBeenCalled();
  });

  it('never touches consent dialogs, delete confirmations, or composer flow-toggles menus', () => {
    const consentDialog = document.createElement('div');
    consentDialog.setAttribute('role', 'dialog');
    consentDialog.innerHTML = `
      <h2>Quyền sử dụng hình ảnh này</h2>
      <p>Do you have the rights to use this image?</p>
      <button>Bắt đầu</button>
    `;

    const deleteDialog = document.createElement('div');
    deleteDialog.setAttribute('role', 'dialog');
    deleteDialog.innerHTML = `
      <h2>Xóa dự án này?</h2>
      <button>Xác nhận</button>
      <button>Đóng</button>
    `;

    const settingsPopover = document.createElement('div');
    settingsPopover.setAttribute('role', 'dialog');
    settingsPopover.innerHTML = `
      <flow-toggles aria-label="Chế độ">
        <button role="radio">Video</button>
        <button role="radio">Hình ảnh</button>
      </flow-toggles>
      <button>Đóng</button>
    `;

    document.body.append(consentDialog, deleteDialog, settingsPopover);
    [consentDialog, deleteDialog, settingsPopover].forEach((d) => {
      markVisible(d);
      d.querySelectorAll('button').forEach((b) => markVisible(b, 80, 32));
    });

    const spyClicks = vi.fn();
    document.body.querySelectorAll('button').forEach((b) => b.addEventListener('click', spyClicks));

    const result = inspectAndDismissOnboardingInMainFrame({
      unlockChangelog: true,
      fallbackClose: true,
    });
    expect(result).toEqual({ found: false, clicked: false, unlockedIframe: false });
    expect(spyClicks).not.toHaveBeenCalled();
  });

  it('orchestrates fast no-op when absent and multi-step unlock+click via dismissFlowOnboardingPopup', async () => {
    const executeScript = vi.fn();
    vi.stubGlobal('chrome', {
      scripting: { executeScript },
    });

    // Case 1: no onboarding modal -> single fast probe returning false
    executeScript.mockResolvedValueOnce([
      { result: { found: false, clicked: false, unlockedIframe: false } },
    ]);
    await expect(dismissFlowOnboardingPopup(11)).resolves.toBe(false);
    expect(executeScript).toHaveBeenCalledTimes(1);

    // Case 2: onboarding modal with initially disabled "Bắt đầu"
    executeScript.mockReset();
    executeScript
      // Pass 1: found, not clicked yet (disabled)
      .mockResolvedValueOnce([{ result: { found: true, clicked: false, unlockedIframe: false } }])
      // Attempt 0: allFrames iframe advance
      .mockResolvedValueOnce([{ frameId: 0, result: false }, { frameId: 5, result: true }])
      // Attempt 0: main frame unlockChangelog
      .mockResolvedValueOnce([{ result: { found: true, clicked: false, unlockedIframe: true } }])
      // Attempt 0: click newly enabled "Bắt đầu"
      .mockResolvedValueOnce([{ result: { found: true, clicked: true, unlockedIframe: false } }])
      // Attempt 0: verify dialog gone
      .mockResolvedValueOnce([{ result: { found: false, clicked: false, unlockedIframe: false } }]);

    await expect(dismissFlowOnboardingPopup(22)).resolves.toBe(true);
    expect(executeScript).toHaveBeenCalledTimes(5);
    expect(executeScript.mock.calls[1][0]).toMatchObject({
      target: { tabId: 22, allFrames: true },
      world: 'MAIN',
    });
  });
});
