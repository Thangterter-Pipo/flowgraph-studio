// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('Templates Library UI — load every built-in professional workflow from FlowGraph controls', () => {
  it('has a non-empty built-in catalog to exercise', () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThanOrEqual(11);
  });

  it.each(BUILTIN_TEMPLATES)('applies $id via its visible Dùng mẫu button', template => {
    const apply = vi.fn().mockReturnValue(true);
    const close = vi.fn();
    const { container } = render(
      <TemplatesModal isOpen onClose={close} onApplyTemplate={apply} />
    );
    const card = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')]
      .find(element => element.querySelector('h3')?.textContent === template.title);
    expect(card, 'template card was not rendered').toBeDefined();
    expect(card!.textContent).toContain(String(template.nodes.length) + ' node');
    expect(card!.textContent).toContain(String(template.edges.length) + ' dây nối');
    const button = card!.querySelector<HTMLButtonElement>('button.tpl-launch-btn');
    expect(button?.disabled).toBe(false);
    fireEvent.click(button!);
    expect(apply).toHaveBeenCalledOnce();
    expect(apply.mock.calls[0][0].id).toBe(template.id);
    expect(close).toHaveBeenCalledOnce();
  });

  it('does not close when applying a template is rejected by the Studio', () => {
    const apply = vi.fn().mockReturnValue(false);
    const close = vi.fn();
    const { container } = render(
      <TemplatesModal isOpen onClose={close} onApplyTemplate={apply} />
    );
    const button = container.querySelector<HTMLButtonElement>('button.tpl-launch-btn');
    fireEvent.click(button!);
    expect(apply).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
  });
});
