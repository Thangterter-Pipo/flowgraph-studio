// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmGeneratedImageRightsDialog } from '../../src/background/flowImageUpscaleUi';

function setupDialog(content: string, agreeText = 'I agree') {
  document.body.innerHTML = '<div role="dialog"><h2></h2><p></p><button>Cancel</button><button></button></div>';
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  dialog.querySelector('h2')!.textContent = content;
  dialog.querySelector('p')!.textContent = 'Make sure that you have necessary rights to any content that you upload.';
  const buttons = dialog.querySelectorAll('button');
  buttons[1].textContent = agreeText;
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({width: 300,height:200} as DOMRect);
  for(const b of buttons) vi.spyOn(b, 'getBoundingClientRect').mockReturnValue({width: 90,height:30} as DOMRect);
  const click = vi.spyOn(buttons[1], 'click').mockImplementation(() => { dialog.remove(); });
  return click;
}
afterEach(()=>{ document.body.innerHTML=''; vi.restoreAllMocks(); });
describe('scoped generated-image rights dialog confirmation', () => {
  it('confirms the exact English Google Flow rights dialog once', () => {
    const clicked=setupDialog('Rights to use this image');
    expect(confirmGeneratedImageRightsDialog()).toBe('confirmed');
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(confirmGeneratedImageRightsDialog()).toBe('absent');
  });
  it('does not accept unrelated terms or policy dialogs', () => {
    const clicked=setupDialog('Review updated terms');
    expect(confirmGeneratedImageRightsDialog()).toBe('absent');
    expect(clicked).not.toHaveBeenCalled();
  });
  it('refuses ambiguity when other dialogs are open', () => {
    const clicked=setupDialog('Rights to use this image');
    const second=document.createElement('div');second.setAttribute('role','dialog');second.textContent='Terms of service';
    vi.spyOn(second,'getBoundingClientRect').mockReturnValue({width:400,height:220} as DOMRect);
    document.body.appendChild(second);
    expect(confirmGeneratedImageRightsDialog()).toBe('ambiguous');
    expect(clicked).not.toHaveBeenCalled();
  });
  it('refuses new or unrecognized button language', () => {
    const clicked=setupDialog('Rights to use this image', 'Accept all terms');
    expect(confirmGeneratedImageRightsDialog()).toBe('ambiguous');
    expect(clicked).not.toHaveBeenCalled();
  });
  it('can serialize into the Google Flow page context', () => {
    const clicked=setupDialog('Rights to use this image');
    const inline=new Function('return ('+confirmGeneratedImageRightsDialog.toString()+')()');
    expect(inline()).toBe('confirmed');
    expect(clicked).toHaveBeenCalledTimes(1);
  });
  it('confirms when heading is absent and dialog text starts with the exact rights prompt followed by punctuation', () => {
    document.body.innerHTML = '<div role="dialog"><p>Rights to use this image. Make sure that you have necessary rights.</p><button>Cancel</button><button>I agree</button></div>';
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const buttons = dialog.querySelectorAll('button');
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 200 } as DOMRect);
    for (const b of buttons) vi.spyOn(b, 'getBoundingClientRect').mockReturnValue({ width: 90, height: 30 } as DOMRect);
    const click = vi.spyOn(buttons[1], 'click').mockImplementation(() => { dialog.remove(); });
    expect(confirmGeneratedImageRightsDialog()).toBe('confirmed');
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('confirms Vietnamese rights dialog even with close button and open account popover', () => {
    document.body.innerHTML = [
      '<div role="dialog"><span>Chuyển đổi tài khoản · 25.021 tín dụng Google Flow</span><button>close</button></div>',
      '<mat-dialog-container><div role="dialog">',
      '<h2 class="mdc-dialog__title">Quyền sử dụng hình ảnh này</h2>',
      '<button aria-label="Đóng"><i>close</i></button>',
      '<button>Huỷ</button><button>Tôi đồng ý</button>',
      '</div></mat-dialog-container>',
    ].join('');
    for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"], mat-dialog-container, button')) {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ width: 320, height: 180 } as DOMRect);
    }
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('mat-dialog-container button')];
    const agreeClick = vi.spyOn(buttons[2], 'click').mockImplementation(() => {
      document.querySelector('mat-dialog-container')?.remove();
    });
    expect(confirmGeneratedImageRightsDialog()).toBe('confirmed');
    expect(agreeClick).toHaveBeenCalledTimes(1);
  });
});
