// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  resetProviderMediaCacheForTests,
  readCachedProviderMediaUrl,
} from '../../src/runtime/assets/ProviderMediaCache';

// mediaStorage touches IndexedDB; stub it so the component under test stays pure.
vi.mock('../../src/ui/studio/mediaStorage', () => ({
  getMediaBlob: vi.fn(async () => null),
}));

import { SafeImage, resetSafeImageInFlightForTests } from '../../src/ui/studio/media/SafeImage';

const TEST_PROJECT_ID = '11111111-1111-1111-1111-111111111111';
const TEST_MEDIA_ID = '22222222-2222-2222-2222-222222222222';
// Minimal 1x1 valid PNG (68 bytes).
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const PNG_DATA_URL = `data:image/png;base64,${PNG_BASE64}`;

describe('SafeImage', () => {
  const originalFetch = globalThis.fetch;
  const originalChrome = (globalThis as { chrome?: unknown }).chrome;
  let blobCounter = 0;

  beforeEach(() => {
    blobCounter = 0;
    resetSafeImageInFlightForTests();
    resetProviderMediaCacheForTests();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test-safe-img-${++blobCounter}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalChrome === undefined) {
      delete (globalThis as { chrome?: unknown }).chrome;
    } else {
      (globalThis as { chrome?: unknown }).chrome = originalChrome;
    }
    vi.restoreAllMocks();
    resetSafeImageInFlightForTests();
    resetProviderMediaCacheForTests();
  });

  it('shows a placeholder when there is no src and no mediaId', () => {
    render(<SafeImage src="" alt="empty" />);
    expect(screen.getByText('Chưa có ảnh')).toBeInTheDocument();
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
    expect(screen.getByText('Chưa có ảnh')).toBeInTheDocument();
  });

  it('fetches Flow /asb/ image URLs with credentials: include instead of racing a raw <img>', async () => {
    const flowUrl = `https://flow.google.com/asb/tok-${TEST_MEDIA_ID}`;
    let resolveFetch!: (value: Response) => void;
    const fetchMock = vi.fn(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(
      <SafeImage
        src={flowUrl}
        mediaId={TEST_MEDIA_ID}
        projectId={TEST_PROJECT_ID}
        alt="product ref"
      />,
    );

    // While loading a Flow-protected URL, never mount a raw <img> that could fire
    // a premature onError and permanently lock the retry placeholder.
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Đang tải bản xem trước…')).toBeInTheDocument();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(flowUrl, { credentials: 'include' }));

    resolveFetch({
      ok: true,
      blob: async () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }),
    } as Response);

    const img = await screen.findByAltText('product ref');
    expect(img.getAttribute('src')).toBe('blob:test-safe-img-1');
  });

  it('falls back to FLOWGRAPH_IMAGE_CAPTURE when direct fetch fails or src is empty after reload', async () => {
    const flowUrl = `https://flow.google.com/asb/test-token-123`;
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      blob: async () => new Blob(['<html>login</html>'], { type: 'text/html' }),
    } as Response)) as unknown as typeof fetch;

    const sendMessage = vi.fn((message: { type?: string; requestId?: string; payload?: Record<string, unknown> }, cb: (res: unknown) => void) => {
      if (message.type === 'FLOWGRAPH_IMAGE_CAPTURE') {
        cb({
          ok: true,
          requestId: message.requestId,
          data: {
            mediaId: TEST_MEDIA_ID,
            projectId: TEST_PROJECT_ID,
            mimeType: 'image/png',
            dataUrl: PNG_DATA_URL,
          },
        });
        return;
      }
      cb({ ok: false, requestId: message.requestId, error: { code: 'UNEXPECTED', message: 'unexpected' } });
    });
    (globalThis as { chrome?: unknown }).chrome = { runtime: { sendMessage, lastError: undefined } };

    render(
      <SafeImage
        src={flowUrl}
        mediaId={TEST_MEDIA_ID}
        projectId={TEST_PROJECT_ID}
        alt="captured ref"
      />,
    );

    const img = await screen.findByAltText('captured ref');
    expect(img.getAttribute('src')).toMatch(/^blob:test-safe-img-/);
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'FLOWGRAPH_IMAGE_CAPTURE',
        payload: expect.objectContaining({
          mediaId: TEST_MEDIA_ID,
          projectId: TEST_PROJECT_ID,
          url: flowUrl,
        }),
      }),
      expect.any(Function),
    );
  });

  it('fails closed on cross-project capture responses and recovers cleanly when user clicks Retry', async () => {
    let attempt = 0;
    const sendMessage = vi.fn((message: { type?: string; requestId?: string }, cb: (res: unknown) => void) => {
      if (message.type === 'FLOWGRAPH_IMAGE_CAPTURE') {
        attempt += 1;
        if (attempt === 1) {
          cb({
            ok: true,
            requestId: message.requestId,
            data: {
              mediaId: TEST_MEDIA_ID,
              projectId: '99999999-9999-9999-9999-999999999999',
              mimeType: 'image/png',
              dataUrl: PNG_DATA_URL,
            },
          });
          return;
        }
        cb({
          ok: true,
          requestId: message.requestId,
          data: {
            mediaId: TEST_MEDIA_ID,
            projectId: TEST_PROJECT_ID,
            mimeType: 'image/png',
            dataUrl: PNG_DATA_URL,
          },
        });
        return;
      }
      cb({ ok: false, requestId: message.requestId, error: { code: 'MEDIA_FAILED', message: 'unavailable' } });
    });
    (globalThis as { chrome?: unknown }).chrome = { runtime: { sendMessage, lastError: undefined } };

    render(
      <SafeImage
        src=""
        mediaId={TEST_MEDIA_ID}
        projectId={TEST_PROJECT_ID}
        alt="retryable ref"
      />,
    );

    const retryBtn = await screen.findByRole('button', { name: /Thử tải lại bản xem trước ảnh đã tạo/i });
    expect(retryBtn).toBeInTheDocument();

    fireEvent.click(retryBtn);

    const img = await screen.findByAltText('retryable ref');
    expect(img.getAttribute('src')).toMatch(/^blob:test-safe-img-/);
    expect(attempt).toBe(2);
    // In happy-dom without IndexedDB, readCachedProviderMediaUrl returns null cleanly.
    expect(await readCachedProviderMediaUrl(TEST_PROJECT_ID, TEST_MEDIA_ID)).toBeNull();
  });

  it('deduplicates concurrent FLOWGRAPH_IMAGE_CAPTURE calls for the same project/media pair', async () => {
    let resolveCapture!: () => void;
    let captureCalls = 0;
    const sendMessage = vi.fn((message: { type?: string; requestId?: string }, cb: (res: unknown) => void) => {
      if (message.type === 'FLOWGRAPH_IMAGE_CAPTURE') {
        captureCalls += 1;
        resolveCapture = () => cb({
          ok: true,
          requestId: message.requestId,
          data: {
            mediaId: TEST_MEDIA_ID,
            projectId: TEST_PROJECT_ID,
            mimeType: 'image/png',
            dataUrl: PNG_DATA_URL,
          },
        });
        return;
      }
      cb({ ok: false, requestId: message.requestId, error: { code: 'UNEXPECTED', message: 'unexpected' } });
    });
    (globalThis as { chrome?: unknown }).chrome = { runtime: { sendMessage, lastError: undefined } };

    render(
      <>
        <SafeImage src="" mediaId={TEST_MEDIA_ID} projectId={TEST_PROJECT_ID} alt="node-a" />
        <SafeImage src="" mediaId={TEST_MEDIA_ID} projectId={TEST_PROJECT_ID} alt="node-b" />
      </>,
    );

    await waitFor(() => expect(captureCalls).toBe(1));
    resolveCapture();

    const imgA = await screen.findByAltText('node-a');
    const imgB = await screen.findByAltText('node-b');
    expect(imgA.getAttribute('src')).toMatch(/^blob:test-safe-img-/);
    expect(imgB.getAttribute('src')).toMatch(/^blob:test-safe-img-/);
    expect(captureCalls).toBe(1);
  });

  it('falls back to direct no-cors <img> for lh3 /asb/ or flow-content URLs when fetch and capture fail CORS, and shows Retry if <img> errors', async () => {
    const lh3AsbUrl = 'https://lh3.googleusercontent.com/asb/live-token=s1600-rw';
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('CORS blocked');
    }) as unknown as typeof fetch;

    const sendMessage = vi.fn((message: { type?: string; requestId?: string }, cb: (res: unknown) => void) => {
      cb({ ok: false, requestId: message.requestId, error: { code: 'MEDIA_FAILED', message: 'cors' } });
    });
    (globalThis as { chrome?: unknown }).chrome = { runtime: { sendMessage, lastError: undefined } };

    render(
      <SafeImage
        src={lh3AsbUrl}
        mediaId={TEST_MEDIA_ID}
        projectId={TEST_PROJECT_ID}
        alt="lh3 asb ref"
      />,
    );

    const img = await screen.findByAltText('lh3 asb ref');
    expect(img.getAttribute('src')).toBe(lh3AsbUrl);

    fireEvent.error(img);
    expect(await screen.findByRole('button', { name: /Thử tải lại bản xem trước ảnh đã tạo/i })).toBeInTheDocument();
  });
});
