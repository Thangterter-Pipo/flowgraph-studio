// @vitest-environment happy-dom
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import {
  BUILTIN_TEMPLATES,
  loadAllTemplates,
  saveCustomTemplate,
} from '../../src/ui/studio/workflowTemplates';
import {
  CHARACTER_SHEET_BLUEPRINT_SECTIONS,
  extractTemplateVariables,
  resolveTemplateWithVariables,
  substituteTemplateString,
  VIDEO_TEMPLATE_VARIABLES,
} from '../../src/ui/studio/videoTemplateVariables';
import { extractSafeCanvasPreview } from '../../src/ui/studio/templatePreviewMedia';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { validateWorkflowGraph } from '../../src/ui/studio/runWorkflowExecution';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { node, type FlowNode } from '../../src/ui/studio/model';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

const EXPECTED_KEYS = [
  'chủ_đề',
  'thể_loại',
  'nhân_vật',
  'nhân_vật_phụ',
  'ngoại_hình',
  'tính_cách',
  'thế_giới',
  'bối_cảnh',
  'thời_gian',
  'câu_chuyện',
  'mục_tiêu',
  'xung_đột',
  'cao_trào',
  'kết_thúc',
  'phong_cách_hình_ảnh',
  'thời_lượng',
  'tỷ_lệ',
] as const;

describe('Studio Character Sheet Templates & 17-Variable Video Templates', () => {
  it('defines all 17 exact variables from the specification', () => {
    const keys = VIDEO_TEMPLATE_VARIABLES.map((v) => v.key);
    expect(keys).toHaveLength(17);
    expect(new Set(keys)).toEqual(new Set(EXPECTED_KEYS));
  });

  it('substitutes accented and ASCII variable tokens cleanly and strips empty optional gaps', () => {
    const template = 'Chủ đề {chủ_đề}: {nhan_vat} ({nhân_vật_phụ}), tỉ lệ {tỷ_lệ}, {unknown_token}.';
    const resolved = substituteTemplateString(template, {
      'chủ_đề': 'Phiêu lưu',
      'nhân_vật': 'Mèo Mướp',
      'nhân_vật_phụ': '',
      'tỷ_lệ': '16:9',
    });
    expect(resolved).toBe('Chủ đề Phiêu lưu: Mèo Mướp, tỉ lệ 16:9, {unknown_token}.');
    expect(
      substituteTemplateString('{chu_de} - {thoi_luong}', {
        'chủ_đề': 'Ẩm thực',
        'thời_lượng': '15s',
      }),
    ).toBe('Ẩm thực - 15s');
  });

  it('provides valid Bimo/Naya-style 6-section Character Sheet templates that pass validator', () => {
    const studioSheet = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-character-sheet-studio');
    const sheetToVideo = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-character-sheet-to-video');

    expect(studioSheet).toBeDefined();
    expect(sheetToVideo).toBeDefined();
    expect(studioSheet?.templateKind).toBe('character');
    expect(sheetToVideo?.templateKind).toBe('character');
    expect(studioSheet?.blueprintSections).toHaveLength(CHARACTER_SHEET_BLUEPRINT_SECTIONS.length);
    expect(sheetToVideo?.blueprintSections).toHaveLength(6);

    const sheetReport = validateWorkflowGraph(studioSheet!.nodes, studioSheet!.edges, 'char-sheet-proj');
    expect(sheetReport.valid, JSON.stringify(sheetReport.errors)).toBe(true);

    const videoResolved = resolveTemplateWithVariables(sheetToVideo!, {
      'nhân_vật': 'Naya, nữ 26 tuổi',
      'ngoại_hình': 'Tóc búi cao nâu đậm, áo thun coral, quần ống suông kem',
      'tỷ_lệ': '9:16',
      'thời_lượng': '12s',
    });

    const masterSheetImg = videoResolved.nodes.find((n) => n.id === 'csv-sheet-img');
    const sceneImg = videoResolved.nodes.find((n) => n.id === 'csv-scene-img');
    const vid = videoResolved.nodes.find((n) => n.id === 'csv-vid');
    expect(masterSheetImg?.data.config.aspectRatio).toBe('16:9');
    expect(sceneImg?.data.config.aspectRatio).toContain('9:16');
    expect(vid?.data.config.duration).toBe('12 seconds');

    const videoReport = validateWorkflowGraph(videoResolved.nodes, videoResolved.edges, 'char-video-proj');
    expect(videoReport.valid, JSON.stringify(videoReport.errors)).toBe(true);
  });

  it('resolves tpl-video-template-story-3act prompts, aspectRatio, duration, and concat budget cleanly and passes validator', () => {
    const raw = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-video-template-story-3act');
    expect(raw).toBeDefined();
    expect(extractTemplateVariables(raw!)).toHaveLength(17);

    const resolved = resolveTemplateWithVariables(raw!, {
      'nhân_vật': 'Chú Bé Gốm',
      'bối_cảnh': 'Làng gốm Bát Tràng',
      'thời_lượng': '15s',
      'tỷ_lệ': '16:9',
    });

    const promptNodes = resolved.nodes.filter((n) => n.data.kind === 'prompt');
    expect(promptNodes.length).toBeGreaterThan(0);
    for (const p of promptNodes) {
      expect(p.data.config.prompt).not.toMatch(/\{(?:chủ_đề|nhân_vật|bối_cảnh|tỷ_lệ)\}/);
    }
    expect(promptNodes.some((p) => p.data.config.prompt.includes('Chú Bé Gốm'))).toBe(true);
    expect(promptNodes.some((p) => p.data.config.prompt.includes('Làng gốm Bát Tràng'))).toBe(true);

    const mediaNodes = resolved.nodes.filter((n) => ['t2i', 'i2v'].includes(n.data.kind));
    for (const m of mediaNodes) {
      expect(m.data.config.aspectRatio).toContain('16:9');
    }

    const i2vNodes = resolved.nodes.filter((n) => n.data.kind === 'i2v');
    for (const vid of i2vNodes) {
      expect(vid.data.config.duration).toBe('5 seconds');
    }

    const concatNode = resolved.nodes.find((n) => n.data.kind === 'videoConcat');
    expect(concatNode?.data.config.expectedDurationSeconds).toBe('15');

    const validation = validateWorkflowGraph(resolved.nodes, resolved.edges, 'template-var-project');
    expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
  });

  it('shows visual 6-section blueprint + 1-line AI brief (collapsed manual 17 vars by default), filters cleanly, and sends auto-fill prompt', () => {
    const apply = vi.fn().mockReturnValue(true);
    const close = vi.fn();
    const directorEvents: Array<{ prompt: string; autoSend: boolean }> = [];
    const onDirector = (e: Event) => {
      directorEvents.push((e as CustomEvent).detail);
    };
    window.addEventListener('flowgraph:director-prompt', onDirector);

    try {
      const { container, getByLabelText, getByRole, queryByLabelText } = render(
        <TemplatesModal isOpen onClose={close} onApplyTemplate={apply} />,
      );

      // Default selected template is Character Sheet Studio: shows 6 blueprint cells, zero manual 17-field form wall!
      expect(container.querySelectorAll('.tpl-blueprint-cell')).toHaveLength(6);
      expect(container.querySelectorAll('.tpl-var-field')).toHaveLength(0);

      const briefInput = getByLabelText('Mô tả ngắn cho AI tự điền mẫu') as HTMLTextAreaElement;
      fireEvent.change(briefInput, {
        target: { value: 'Nữ đầu bếp Naya 26 tuổi, tóc búi cao nâu đậm, áo thun coral' },
      });
      fireEvent.click(getByRole('button', { name: 'Anime' }));

      // Toggle manual variables & verify 17 fields expand only when clicked
      const manualToggle = getByRole('button', { name: /Chỉnh tay từng biến/i });
      expect(manualToggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(manualToggle);
      expect(manualToggle.getAttribute('aria-expanded')).toBe('true');
      expect(container.querySelectorAll('.tpl-var-field')).toHaveLength(17);

      // Filter by Video mẫu & verify un-extended standard Google Flow video cards render
      fireEvent.click(getByRole('button', { name: /Video mẫu/i }));
      const videoCards = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')];
      expect(videoCards).toHaveLength(5);

      // Switch back to Nhân vật filter & click Tạo bằng AI (tự điền mẫu)
      fireEvent.click(getByRole('button', { name: /Nhân vật/i }));
      const charCards = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')];
      expect(charCards).toHaveLength(3);
      const studioBrief = getByLabelText('Mô tả ngắn cho AI tự điền mẫu') as HTMLTextAreaElement;
      fireEvent.change(studioBrief, {
        target: { value: 'Nữ đầu bếp Naya 26 tuổi, tóc búi cao nâu đậm, áo thun coral' },
      });
      fireEvent.click(getByRole('button', { name: /Tạo bằng AI/i }));
      expect(directorEvents).toHaveLength(1);
      expect(directorEvents[0].autoSend).toBe(false);
      expect(directorEvents[0].prompt).toContain('Naya 26 tuổi');
      expect(directorEvents[0].prompt).toContain('8 Biểu cảm');
      expect(close).toHaveBeenCalledOnce();
      expect(queryByLabelText('Mô tả ngắn cho AI tự điền mẫu')).not.toBeNull();
    } finally {
      window.removeEventListener('flowgraph:director-prompt', onDirector);
    }
  });

  it('routes standalone Character Sheet / Bimo prompts to production with character-consistency', () => {
    const res = routeDirectorIntent('Tạo character sheet nhân vật Bimo 27 tuổi áo thun vàng phong cách 3D Pixar');
    expect(res.route).toBe('production');
    expect(res.skills).toContain('character-consistency');
  });

  it('creates a custom parameterized template with clickable {biến} token chips', () => {
    const { container, getByPlaceholderText, getByRole, queryByPlaceholderText } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );

    const searchInput = container.querySelector<HTMLInputElement>('#templates-search-input')!;
    fireEvent.change(searchInput, { target: { value: 'khong-co-mau-nay-123' } });
    fireEvent.click(getByRole('button', { name: /Tạo mẫu mới/i }));

    fireEvent.change(getByPlaceholderText('Ví dụ: Character Sheet Hoạt Hình 3D'), {
      target: { value: 'Mẫu Review Du Lịch' },
    });

    const promptBox = queryByPlaceholderText(/\{phong_cách_hình_ảnh\}/)!;
    fireEvent.change(promptBox, { target: { value: 'Video về ' } });
    fireEvent.click(getByRole('button', { name: '{nhân_vật}' }));
    fireEvent.click(getByRole('button', { name: '{bối_cảnh}' }));
    fireEvent.click(getByRole('button', { name: 'Tạo Mẫu' }));

    const allTemplates = loadAllTemplates();
    const created = allTemplates.find((t) => t.title === 'Mẫu Review Du Lịch');
    expect(created).toBeDefined();
    expect(created?.variables).toEqual(['nhân_vật', 'bối_cảnh']);
    expect(created?.nodes.some((n) => n.data.kind === 't2v')).toBe(true);
    expect(created?.preview?.src).toBeTruthy();

    const validation = validateWorkflowGraph(created!.nodes, created!.edges, 'custom-var-tpl');
    expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
  });

  it('ships every built-in template (all 16) with existing preview media files on disk', () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThanOrEqual(16);
    const publicDir = resolve(__dirname, '../../public');

    for (const tpl of BUILTIN_TEMPLATES) {
      expect(tpl.preview, `missing preview on ${tpl.id}`).toBeDefined();
      expect(tpl.preview?.src).toBeTruthy();
      expect(tpl.preview?.alt.trim().length).toBeGreaterThan(0);

      const srcPath = resolve(publicDir, tpl.preview!.src);
      expect(existsSync(srcPath), `missing file ${srcPath}`).toBe(true);
      expect(statSync(srcPath).size).toBeGreaterThan(0);

      if (tpl.preview!.kind === 'video') {
        expect(tpl.preview!.poster, `missing video poster on ${tpl.id}`).toBeTruthy();
        const posterPath = resolve(publicDir, tpl.preview!.poster!);
        expect(existsSync(posterPath), `missing poster file ${posterPath}`).toBe(true);
        expect(statSync(posterPath).size).toBeGreaterThan(0);
      }
    }
  });

  it('renders image/video sample previews on every card, Inspector player, and Escape-closable Lightbox', () => {
    const closeModal = vi.fn();
    const { container, getByRole, queryByRole } = render(
      <TemplatesModal isOpen onClose={closeModal} onApplyTemplate={vi.fn(() => true)} />,
    );

    const cardMediaImgs = [...container.querySelectorAll<HTMLImageElement>('.tpl-card-showcase .tpl-card-media img')];
    expect(cardMediaImgs).toHaveLength(BUILTIN_TEMPLATES.length);
    for (const img of cardMediaImgs) {
      expect(img.getAttribute('src')).toBeTruthy();
      expect((img.getAttribute('alt') || '').trim().length).toBeGreaterThan(0);
    }

    // Default first template is tpl-character-sheet-studio (image)
    const inspectorImg = container.querySelector<HTMLImageElement>('.tpl-inspector-media img');
    expect(inspectorImg?.getAttribute('src')).toContain('tpl-character-sheet-studio.jpg');

    // Open Lightbox & verify Escape closes lightbox without closing parent modal
    fireEvent.click(getByRole('button', { name: /Phóng to/i }));
    expect(getByRole('dialog', { name: 'Xem mẫu kích thước lớn' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(queryByRole('dialog', { name: 'Xem mẫu kích thước lớn' })).toBeNull();
    expect(closeModal).not.toHaveBeenCalled();

    // Select video template & verify <video> renders with src and poster in Inspector
    fireEvent.click(getByRole('button', { name: /Video mẫu/i }));
    const inspectorVideo = container.querySelector<HTMLVideoElement>('.tpl-inspector-media video');
    expect(inspectorVideo?.getAttribute('src')).toContain('tpl-video-template-short-t2v.mp4');
    expect(inspectorVideo?.getAttribute('poster')).toContain('tpl-video-template-short-t2v.jpg');
  });

  it('extractSafeCanvasPreview keeps local data URLs and rejects signed provider https URLs', () => {
    const withDataUrl: FlowNode[] = [
      node('n1', 't2i', 0, 0, {
        title: 'Ảnh 1',
        result: { type: 'image', previewUrl: 'data:image/png;base64,AAAA' },
      }),
    ];
    expect(extractSafeCanvasPreview(withDataUrl)?.src).toBe('data:image/png;base64,AAAA');

    const withSignedHttps: FlowNode[] = [
      node('n2', 't2i', 0, 0, {
        title: 'Ảnh Flow',
        result: { type: 'image', previewUrl: 'https://storage.googleapis.com/signed-secret-url' },
      }),
    ];
    expect(extractSafeCanvasPreview(withSignedHttps)).toBeUndefined();
  });

  it('sanitizes transient signed URLs, runReceipt, status, and project provenance when saving custom templates', () => {
    const baseNode = node('n-t2i', 't2i', 0, 0, {
      title: 'Hero Image',
      tone: 'blue',
      status: 'success',
      cacheHit: true,
      runReceipt: {
        runId: 'run-1',
        nodeId: 'n-t2i',
        kind: 't2i',
        status: 'succeeded',
        completedAt: '2026-12-01T00:00:00Z',
      },
      result: {
        type: 'image',
        mediaId: '11111111-1111-4111-8111-111111111111',
        projectId: 'proj-secret',
        previewUrl: 'https://storage.googleapis.com/signed-secret-token-url',
      },
    });
    const dirtyNode: FlowNode = {
      ...baseNode,
      data: {
        ...baseNode.data,
        config: {
          model: 'Nano Banana 2',
          aspectRatio: '16:9',
          signedPreviewUrl: 'https://signed.invalid/foo',
          transientUrl: 'blob:chrome-extension://xyz/123',
          projectId: 'proj-secret',
          mediaId: '11111111-1111-4111-8111-111111111111',
        },
      },
    };
    const saved = saveCustomTemplate({
      title: 'Sanitized Custom',
      description: 'desc',
      category: 'custom',
      tags: ['Custom'],
      nodes: [dirtyNode],
      edges: [],
    });
    const persistedRaw = localStorage.getItem('flowgraph.customTemplates.v1') || '';
    expect(persistedRaw).not.toContain('signed-secret-token-url');
    expect(persistedRaw).not.toContain('signed.invalid');
    expect(persistedRaw).not.toContain('proj-secret');
    expect(saved.nodes[0].data.status).toBe('idle');
    expect(saved.nodes[0].data.result).toBeUndefined();
    expect(saved.nodes[0].data.runReceipt).toBeUndefined();
    expect(saved.nodes[0].data.config.projectId).toBeUndefined();
    expect(saved.nodes[0].data.config.mediaId).toBeUndefined();
    expect(saved.nodes[0].data.config.model).toBe('Nano Banana 2');
  });

  it('respects lockedSlots and injects Google Flow extended slots cleanly for manual template reuse', () => {
    const storyTpl = BUILTIN_TEMPLATES.find(
      (t) => Boolean(t.defaultValues?.['nhân_vật']) && t.nodes.some((n) => n.data.kind === 'prompt'),
    )!;
    const defaultChar = storyTpl.defaultValues?.['nhân_vật'] ?? '';
    const resolved = resolveTemplateWithVariables(
      storyTpl,
      {
        'nhân_vật': 'Nhân vật bị chặn đổi',
        'bối_cảnh': 'Phố cổ Hội An đêm mưa đèn lồng',
      },
      '',
      {
        'sản_phẩm_món_ăn': 'Đèn lồng tre thủ công',
        'âm_thanh_hiện_trường': 'Tiếng mưa rơi trên mái ngói, không nhạc nền',
      },
      {
        'nhân_vật': true,
      },
    );

    const promptNodes = resolved.nodes.filter((n) => n.data.kind === 'prompt');
    const joined = promptNodes.map((n) => n.data.config.prompt).join('\n');
    expect(joined).toContain(defaultChar);
    expect(joined).not.toContain('Nhân vật bị chặn đổi');
    expect(joined).toContain('Phố cổ Hội An đêm mưa đèn lồng');
    expect(joined).toContain('[Google Flow]');
    expect(joined).toContain('Đèn lồng tre thủ công');
    expect(joined).toContain('Tiếng mưa rơi trên mái ngói');
  });
});
