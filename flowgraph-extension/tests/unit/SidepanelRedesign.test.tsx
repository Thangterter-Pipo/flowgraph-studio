// @vitest-environment happy-dom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';
import { THEME_SETTINGS_STORAGE_KEY } from '../../src/ui/themeSystem';

describe('Sidepanel professional redesign UX & CSS architecture', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-theme', 'modern-minimal-dark');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('shows inline search clear button and resets filter when clicked', async () => {
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'CONNECTED', email: 'creator@example.com' },
          flow: { state: 'READY', projectId: 'p-1' },
        }),
        listProjects: async () => ({
          projects: [
            { projectId: 'p-1', projectTitle: 'Cinematic Short', creationTime: '2026-11-26T00:00:00Z' },
            { projectId: 'p-2', projectTitle: 'Documentary Draft', creationTime: '2026-11-25T00:00:00Z' },
          ],
          source: 'runtime',
        }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();
    await controller.loadProjects();

    render(<SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />);

    expect(screen.queryByRole('button', { name: 'Xóa từ khóa tìm kiếm' })).toBeNull();
    const search = screen.getByRole('searchbox', { name: 'Tìm dự án theo tên hoặc ID' });
    fireEvent.change(search, { target: { value: 'Docu' } });

    expect(screen.getByText('Hiển thị 1/2')).toBeTruthy();
    const clearBtn = screen.getByRole('button', { name: 'Xóa từ khóa tìm kiếm' });
    fireEvent.click(clearBtn);

    expect((search as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Xóa từ khóa tìm kiếm' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Chọn dự án Cinematic Short' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chọn dự án Documentary Draft' })).toBeTruthy();
  });

  it('toggles Light/Dark mode in header and preserves unrelated Studio settings', async () => {
    localStorage.setItem(
      THEME_SETTINGS_STORAGE_KEY,
      JSON.stringify({ theme: 'modern-minimal-dark', gridSnap: true, edgeType: 'bezier' }),
    );
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'CONNECTED', email: 'creator@example.com' },
          flow: { state: 'READY', projectId: 'p-1' },
        }),
        listProjects: async () => ({
          projects: [{ projectId: 'p-1', projectTitle: 'Cinematic Short' }],
          source: 'runtime',
        }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();
    await controller.loadProjects();

    render(<SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />);

    const toLight = screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' });
    fireEvent.click(toLight);

    expect(document.documentElement.getAttribute('data-theme')).toBe('modern-minimal-light');
    const saved = JSON.parse(localStorage.getItem(THEME_SETTINGS_STORAGE_KEY)!);
    expect(saved).toEqual({ theme: 'modern-minimal-light', gridSnap: true, edgeType: 'bezier' });

    const toDark = screen.getByRole('button', { name: 'Chuyển sang giao diện tối' });
    fireEvent.click(toDark);
    expect(document.documentElement.getAttribute('data-theme')).toBe('modern-minimal-dark');
  });

  it('uses container queries, scroll-state shadows, and guarded scrollbar fallbacks in CSS', () => {
    const baseCss = readFileSync(resolve(__dirname, '../../src/ui/sidepanel/sidepanel.css'), 'utf8');
    const polishCss = readFileSync(resolve(__dirname, '../../src/ui/sidepanel/workspace-polish.css'), 'utf8');

    expect(baseCss).toContain('container-type: inline-size;');
    expect(polishCss).toContain('container-type: scroll-state;');
    expect(polishCss).toContain('@container (max-width: 390px)');
    expect(polishCss).toContain('@container scroll-state(scrollable: block-end)');
    expect(polishCss).toContain('@supports not (scrollbar-color: auto)');
    expect(polishCss).toContain('scrollbar-width: auto;');
    expect(polishCss).toContain('.sp-header-ambient-img');
    expect(polishCss).toContain('.sp-project-cover');
    expect(polishCss).toContain('.sp-poster-stage');
    expect(polishCss).toContain('.sp-poster-fade');
    expect(polishCss).toContain('.sp-poster-pipeline');
    expect(polishCss).toContain('.sp-app .sp-project-cover .sp-open-studio-btn');
  });

  it('renders Cinematic Poster Fade hero and floating alert pill on disconnected Welcome screen', async () => {
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'DISCONNECTED' },
          flow: { state: 'DISCONNECTED', error: 'Chỉ kết nối khi trang Google Flow đang mở.' },
        }),
        listProjects: async () => ({ projects: [], source: 'runtime' }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();

    const { container } = render(
      <SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />,
    );

    const stage = container.querySelector('.sp-poster-stage');
    expect(stage).not.toBeNull();
    expect(stage?.querySelector('img.sp-poster-img')?.getAttribute('src')).toBe('./sidepanel-hero.jpg');
    expect(stage?.querySelector('.sp-poster-fade')).not.toBeNull();
    const pipeline = stage?.querySelector('.sp-poster-pipeline');
    expect(pipeline?.textContent).toContain('Keyframe');
    expect(pipeline?.textContent).toContain('Veo 3.1');
    expect(pipeline?.textContent).toContain('Master');

    const alert = container.querySelector('.sp-poster-alerts [role="alert"].sp-error');
    expect(alert?.textContent).toContain('Chỉ kết nối khi trang Google Flow đang mở.');
    expect(alert?.classList.contains('sp-error-neutral')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Workflow AI trực quan cho Google Flow' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mở Google Flow' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kiểm tra lại kết nối' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xóa watermark ảnh' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa watermark video' })).toBeNull();
    expect(container.querySelectorAll('.sp-quickstart-step').length).toBe(3);
    expect(container.querySelector('.sp-browser-art')).toBeNull();
    expect(container.textContent).not.toContain('ĐƯỜNG ỐNG LÀM PHIM AI');
  });

  it('renders selected project as Cover Card and active thumbnail as Header Ambient Backdrop', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
    }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:thumb-1');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'CONNECTED', email: 'creator@example.com' },
          flow: { state: 'READY', projectId: 'p-1' },
        }),
        listProjects: async () => ({
          projects: [
            {
              projectId: 'p-1',
              projectTitle: 'Rừng Trúc Sương Mai',
              thumbnailUrl: 'https://lh3.googleusercontent.com/asb/fake-thumb',
              creationTime: '2026-11-26T00:00:00Z',
            },
            {
              projectId: 'p-2',
              projectTitle: 'Phố Đêm Sau Mưa',
              creationTime: '2026-11-25T00:00:00Z',
            },
          ],
          source: 'runtime',
        }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();
    await controller.loadProjects();

    const view = render(<SidepanelView state={controller.getSnapshot()} controller={controller} lastRun={null} />);

    const selectedBtn = screen.getByRole('button', { name: 'Chọn dự án Rừng Trúc Sương Mai' });
    const otherBtn = screen.getByRole('button', { name: 'Chọn dự án Phố Đêm Sau Mưa' });
    expect(selectedBtn.classList.contains('is-cover-select')).toBe(true);
    expect(selectedBtn.querySelector('.sp-project-cover')).not.toBeNull();
    expect(otherBtn.classList.contains('is-cover-select')).toBe(false);
    expect(otherBtn.querySelector('.sp-project-cover')).toBeNull();

    await waitFor(() => {
      const header = view.container.querySelector('.sp-header');
      expect(header?.classList.contains('has-ambient')).toBe(true);
      expect(header?.querySelector('.sp-header-ambient-img')?.getAttribute('src')).toBe('blob:thumb-1');
    });
  });

  it('clears stale run error banner when clicking Làm mới kết nối or the dismiss button', async () => {
    const controller = createSidepanelController(
      {
        healthCheck: async () => ({
          account: { state: 'CONNECTED', email: 'creator@example.com' },
          flow: { state: 'READY', projectId: 'p-1' },
        }),
        listProjects: async () => ({
          projects: [{ projectId: 'p-1', projectTitle: 'Cinematic Short' }],
          source: 'runtime',
        }),
        selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
      },
      async () => false,
    );
    await controller.refresh();
    await controller.loadProjects();

    function Harness() {
      const [snap, setSnap] = React.useState(() => controller.getSnapshot());
      React.useEffect(() => controller.subscribe(() => setSnap(controller.getSnapshot())), []);
      return <SidepanelView state={snap} controller={controller} lastRun={null} />;
    }

    render(<Harness />);

    controller.runtimeEvent({
      kind: 'run:error',
      runId: 'run-15s',
      error: { message: 'Flow duration slider supports 3s–10s, cannot set 15s.' },
    });

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Lỗi lượt chạy: Flow duration slider supports 3s–10s, cannot set 15s.',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới kết nối' }));

    await waitFor(() => {
      expect(screen.queryByText(/Flow duration slider supports 3s–10s/)).toBeNull();
    });

    controller.runtimeEvent({
      kind: 'run:error',
      runId: 'run-15s-2',
      error: { message: 'Flow duration slider supports 3s–10s, cannot set 15s.' },
    });

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Flow duration slider supports 3s–10s');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Đóng thông báo lỗi lượt chạy' }));

    await waitFor(() => {
      expect(screen.queryByText(/Flow duration slider supports 3s–10s/)).toBeNull();
    });
  });
});
