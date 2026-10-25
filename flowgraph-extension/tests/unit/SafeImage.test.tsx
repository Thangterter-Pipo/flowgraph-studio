// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// mediaStorage touches IndexedDB; stub it so the component under test stays pure.
vi.mock('../../src/ui/studio/mediaStorage', () => ({
  getMediaBlob: vi.fn(async () => null),
}));

import { SafeImage } from '../../src/ui/studio/media/SafeImage';

describe('SafeImage', () => {
  it('shows a placeholder when there is no src and no mediaId', () => {
    render(<SafeImage src="" alt="empty" />);
    expect(screen.getByText('No photo available')).toBeInTheDocument();
  });

  it('renders a data: URL directly as an <img>', () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ';
    render(<SafeImage src={dataUrl} alt="hero frame" />);
    const img = screen.getByAltText('hero frame') as HTMLImageElement;
    expect(img).toBeInTheDocument();
    expect(img.getAttribute('src')).toBe(dataUrl);
  });

  it('renders a blob: URL directly as an <img>', () => {
    render(<SafeImage src="blob:https://x/abc" alt="clip" />);
    const img = screen.getByAltText('clip') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('blob:https://x/abc');
  });

  it('treats the dummy sentinel data URL as empty (no fake preview)', () => {
    // ZHVtbXk= is the sentinel for a dummy/placeholder payload — it must never
    // be shown as a real image.
    render(<SafeImage src="data:image/png;base64,ZHVtbXk=" alt="dummy" />);
    expect(screen.getByText('No photo available')).toBeInTheDocument();
  });
});
