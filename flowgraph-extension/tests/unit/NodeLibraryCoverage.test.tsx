// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NodeLibrary } from '../../src/ui/studio/NodeLibrary';
import { palette } from '../../src/ui/studio/model';

// The executable palette and its category renderer must not silently diverge.
// Live Studio omitted Video Last Frame even though its spec/executor existed.
describe('NodeLibrary palette coverage', () => {
  it('renders every public palette node exactly once', () => {
    const { container } = render(<NodeLibrary search="" setSearch={vi.fn()} locked={false} />);
    const titles = Array.from(container.querySelectorAll('.palette-node-title'))
      .map((element) => element.textContent);
    const HIDDEN_IN_LIBRARY = new Set(['reference']);
    expect(titles).not.toContain('Reference Images Video');
    expect(titles).toContain('Image to Video');
    expect(titles).toContain('Xóa watermark ảnh');
    expect(titles).toContain('Xóa watermark video');
    expect(titles.sort()).toEqual(palette.filter((spec) => !HIDDEN_IN_LIBRARY.has(spec.kind)).map((spec) => spec.title).sort());
  });

  it('keeps Video Last Frame discoverable by search and locked with the project gate', () => {
    render(<NodeLibrary search="videoLastFrame" setSearch={vi.fn()} locked />);
    const item = screen.getByRole('button', { name: /Video Last Frame/ });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAttribute('draggable', 'false');
  });
});
