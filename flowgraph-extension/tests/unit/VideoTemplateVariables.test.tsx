// @vitest-environment happy-dom
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import {
  BUILTIN_TEMPLATES,
  loadAllTemplates,
  saveCustomTemplate,
} from '../../src/ui/studio/workflowTemplates';
import {
  buildDirectorPromptFromTemplate,
  CHARACTER_SHEET_BLUEPRINT_SECTIONS,
  extractTemplateVariables,
  resolveTemplateWithVariables,
  substituteTemplateString,
  VIDEO_TEMPLATE_VARIABLES,
} from '../../src/ui/studio/videoTemplateVariables';
import {
  defaultPreviewForTemplate,
  isLegacyStockPreviewSrc,
  LEGACY_STOCK_PREVIEW_SRCS,
} from '../../src/ui/studio/templatePreviewMedia';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { validateWorkflowGraph } from '../../src/ui/studio/runWorkflowExecution';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { node, type FlowNode } from '../../src/ui/studio/model';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

const VIDEO_GEN_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'reference']);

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
    const charTemplates = BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'character');
    const bibleSheet = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-character-bible-sheet');
    const consistency = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-character-consistency-scenes');

    expect(bibleSheet).toBeDefined();
    expect(consistency).toBeDefined();
    expect(charTemplates.length).toBeGreaterThanOrEqual(2);
    expect(bibleSheet?.templateKind).toBe('character');
    expect(consistency?.templateKind).toBe('character');
    expect(bibleSheet?.blueprintSections).toHaveLength(CHARACTER_SHEET_BLUEPRINT_SECTIONS.length);

    const sheetReport = validateWorkflowGraph(bibleSheet!.nodes, bibleSheet!.edges, 'char-sheet-proj');
    expect(sheetReport.valid, JSON.stringify(sheetReport.errors)).toBe(true);

    const resolvedValues = {
      'nhân_vật': 'Naya, nữ 26 tuổi',
      'ngoại_hình': 'Tóc búi cao nâu đậm, áo thun coral, quần ống suông kem',
      'tỷ_lệ': '9:16',
    };
    for (const tpl of charTemplates) {
      const resolved = resolveTemplateWithVariables(tpl, { ...tpl.defaultValues, ...resolvedValues });
      const prompts = resolved.nodes
        .filter((n) => n.data.kind === 'prompt')
        .map((n) => String(n.data.config.prompt))
        .join('\n');
      expect(prompts, `${tpl.id} prompts must carry the swapped character`).toContain('Naya, nữ 26 tuổi');
      expect(prompts).not.toMatch(/\{(?:nhân_vật|ngoại_hình|tỷ_lệ)\}/);
      const report = validateWorkflowGraph(resolved.nodes, resolved.edges, 'char-video-proj');
      expect(report.valid, `${tpl.id}: ${JSON.stringify(report.errors)}`).toBe(true);
    }
  });

  it('resolves a stitched workflow template: prompts, aspectRatio, per-clip duration and concat budget stay consistent and pass validator', () => {
    const raw = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-ugc-ad-32s');
    expect(raw).toBeDefined();
    expect(raw!.templateKind).toBe('workflow');
    expect(extractTemplateVariables(raw!).length).toBeGreaterThanOrEqual(3);

    const resolved = resolveTemplateWithVariables(raw!, {
      ...raw!.defaultValues,
      'nhân_vật': 'Chú Bé Gốm',
      'bối_cảnh': 'Làng gốm Bát Tràng',
    });

    const promptNodes = resolved.nodes.filter((n) => n.data.kind === 'prompt');
    expect(promptNodes.length).toBeGreaterThan(0);
    for (const p of promptNodes) {
      expect(p.data.config.prompt).not.toMatch(/\{(?:chủ_đề|nhân_vật|bối_cảnh|tỷ_lệ)\}/);
    }
    expect(promptNodes.some((p) => p.data.config.prompt.includes('Chú Bé Gốm'))).toBe(true);
    expect(promptNodes.some((p) => p.data.config.prompt.includes('Làng gốm Bát Tràng'))).toBe(true);

    const aspect = String(raw!.defaultValues?.['tỷ_lệ'] ?? '').match(/(16:9|9:16)/)?.[1];
    if (aspect) {
      for (const m of resolved.nodes.filter((n) => ['i2v', 't2v'].includes(n.data.kind))) {
        expect(m.data.config.aspectRatio).toContain(aspect);
      }
    }

    const clipSeconds = resolved.nodes
      .filter((n) => VIDEO_GEN_KINDS.has(n.data.kind))
      .map((n) => Number.parseInt(String(n.data.config.duration), 10));
    expect(clipSeconds.length).toBeGreaterThanOrEqual(2);
    for (const sec of clipSeconds) {
      expect(sec).toBeGreaterThanOrEqual(3);
      expect(sec).toBeLessThanOrEqual(10);
    }

    const concatNode = resolved.nodes.find((n) => n.data.kind === 'videoConcat');
    expect(concatNode, 'stitched template must contain a videoConcat').toBeDefined();
    expect(Number(concatNode?.data.config.expectedDurationSeconds)).toBe(
      clipSeconds.reduce((sum, sec) => sum + sec, 0),
    );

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

      // Default selected template is the first built-in Character Sheet: shows blueprint cells, zero manual 17-field form wall!
      expect(container.querySelectorAll('.tpl-blueprint-cell')).toHaveLength(CHARACTER_SHEET_BLUEPRINT_SECTIONS.length);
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
      expect(videoCards).toHaveLength(BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'video').length);
      expect(videoCards.length).toBeGreaterThanOrEqual(3);

      // Switch back to Nhân vật filter & click Tạo bằng AI (tự điền mẫu)
      fireEvent.click(getByRole('button', { name: /^Nhân vật \(\d+\)$/i }));
      const charCards = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')];
      expect(charCards).toHaveLength(BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'character').length);
      expect(charCards.length).toBeGreaterThanOrEqual(2);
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
    // Custom templates never inherit bundled stock art: preview is either a captured canvas image or the empty placeholder.
    expect(created?.preview).toBeDefined();
    expect(String(created?.preview?.src ?? '')).not.toContain('template-previews/');

    const validation = validateWorkflowGraph(created!.nodes, created!.edges, 'custom-var-tpl');
    expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
  });

  it('ships no built-in that references stock art; verified live-run samples exist on disk and unverified templates omit previews', () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThanOrEqual(11);
    const publicDir = resolve(__dirname, '../../public');

    for (const tpl of BUILTIN_TEMPLATES) {
      const sample = tpl.sample;
      const srcs = [
        tpl.preview?.src,
        tpl.preview?.poster,
        tpl.sampleCharacterOutput?.preview?.src,
        sample?.thumbnail?.src,
        sample?.preview?.src,
        sample?.preview?.poster,
        sample?.sampleOutput?.src,
        ...(sample?.referenceAssets?.flatMap((a) => [a.media.src, a.media.poster]) ?? []),
        ...(sample?.compare?.items?.flatMap((a) => [a.media.src, a.media.poster]) ?? []),
      ].filter((value): value is string => typeof value === 'string' && value.length > 0);

      for (const src of srcs) {
        expect(LEGACY_STOCK_PREVIEW_SRCS.has(src), `${tpl.id} reuses legacy stock preview ${src}`).toBe(false);
        expect(isLegacyStockPreviewSrc(src), `${tpl.id} uses flat legacy stock path ${src}`).toBe(false);
        if (src.includes('template-previews/')) {
          expect(sample?.metadata.source, `${tpl.id} references ${src} without verified live-run sample`).toBe('flowgraph-live-run');
          expect(src.startsWith(`template-previews/${tpl.id}/`), `${tpl.id} asset ${src} must live under its own folder`).toBe(true);
        }
        if (!/^(data:|blob:|https?:|idb:)/.test(src)) {
          expect(existsSync(resolve(publicDir, src)), `${tpl.id} dangling preview ${src}`).toBe(true);
        }
      }
      if (tpl.preview) expect(tpl.preview.alt.trim().length).toBeGreaterThan(0);
    }

    const placeholderPreview = defaultPreviewForTemplate({ id: 'x', title: 'Mẫu', templateKind: 'video' });
    expect(placeholderPreview.src).toBe('');
  });

  it('renders the honest "Chưa có mẫu thực tế" placeholder when previews are omitted and real samples when present', () => {
    const closeModal = vi.fn();
    const { container, getByRole, queryByRole } = render(
      <TemplatesModal isOpen onClose={closeModal} onApplyTemplate={vi.fn(() => true)} />,
    );

    const cards = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')];
    expect(cards).toHaveLength(BUILTIN_TEMPLATES.length);
    const withoutPreview = BUILTIN_TEMPLATES.filter((t) => !t.sample && !t.preview).length;
    const placeholders = cards.filter((card) => card.querySelector('.tpl-card-media')?.textContent?.includes('Chưa có mẫu thực tế'));
    expect(placeholders).toHaveLength(withoutPreview);
    for (const card of cards) {
      const media = card.querySelector('.tpl-card-media');
      expect(media, 'every card keeps a media slot').toBeTruthy();
      for (const el of media!.querySelectorAll('img, video')) {
        const src = el.getAttribute('src') ?? '';
        expect(isLegacyStockPreviewSrc(src)).toBe(false);
      }
    }

    // Default selected template: if it has no sample yet, shows honest empty state with no zoom/lightbox.
    const first = BUILTIN_TEMPLATES[0];
    if (!first.sample && !first.preview) {
      expect(container.querySelector('.tpl-inspector-media')?.textContent).toContain('Chưa có mẫu thực tế');
      expect(container.querySelector('.tpl-inspector-media img')).toBeNull();
      expect(container.querySelector('.tpl-inspector-media video')).toBeNull();
      expect(queryByRole('button', { name: /Phóng to/i })).toBeNull();
    }

    // Switching to Video mẫu: any template without a sample keeps the honest placeholder.
    fireEvent.click(getByRole('button', { name: /Video mẫu/i }));
    const firstVideo = BUILTIN_TEMPLATES.find((t) => t.templateKind === 'video');
    if (firstVideo && !firstVideo.sample && !firstVideo.preview) {
      expect(container.querySelector('.tpl-inspector-media')?.textContent).toContain('Chưa có mẫu thực tế');
      expect(container.querySelector('.tpl-inspector-media video')).toBeNull();
    }
    expect(closeModal).not.toHaveBeenCalled();
  });

  it('saveCustomTemplate never inlines raw canvas data URLs or signed provider https URLs synchronously into localStorage', () => {
    const withDataUrl: FlowNode[] = [
      node('n1', 't2i', 0, 0, {
        title: 'Ảnh 1',
        result: { type: 'image', previewUrl: 'data:image/png;base64,AAAA_RAW_CANVAS' },
      }),
    ];
    const savedLocal = saveCustomTemplate({
      title: 'Canvas Image Template',
      description: 'desc',
      category: 'custom',
      tags: [],
      nodes: withDataUrl,
      edges: [],
    });
    expect(savedLocal.preview?.src).toBe('');

    const withSignedHttps: FlowNode[] = [
      node('n2', 't2i', 0, 0, {
        title: 'Ảnh Flow',
        result: { type: 'image', previewUrl: 'https://storage.googleapis.com/signed-secret-url' },
      }),
    ];
    const savedSigned = saveCustomTemplate({
      title: 'Signed Flow Template',
      description: 'desc',
      category: 'custom',
      tags: [],
      nodes: withSignedHttps,
      edges: [],
    });
    expect(savedSigned.preview?.src).toBe('');
    expect(localStorage.getItem('flowgraph.customTemplates.v1') || '').not.toContain('signed-secret-url');
    expect(localStorage.getItem('flowgraph.customTemplates.v1') || '').not.toContain('AAAA_RAW_CANVAS');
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

  it('respects lockedSlots without polluting canvas prompts and forwards extended slots cleanly to AI Director', () => {
    const storyTpl = BUILTIN_TEMPLATES.find(
      (t) =>
        Boolean(t.defaultValues?.['nhân_vật']) &&
        Boolean(t.defaultValues?.['bối_cảnh']) &&
        t.nodes.some((n) => n.data.kind === 'prompt' && (n.data.config.prompt ?? '').includes('{bối_cảnh}')),
    )!;
    const defaultChar = storyTpl.defaultValues?.['nhân_vật'] ?? '';
    const extendedSlots = {
      'sản_phẩm_món_ăn': 'Đèn lồng tre thủ công',
      'âm_thanh_hiện_trường': 'Tiếng mưa rơi trên mái ngói, không nhạc nền',
    };
    const resolved = resolveTemplateWithVariables(
      storyTpl,
      {
        'nhân_vật': 'Nhân vật bị chặn đổi',
        'bối_cảnh': 'Phố cổ Hội An đêm mưa đèn lồng',
      },
      '',
      extendedSlots,
      {
        'nhân_vật': true,
      },
    );

    const promptNodes = resolved.nodes.filter((n) => n.data.kind === 'prompt');
    const joined = promptNodes.map((n) => n.data.config.prompt).join('\n');
    expect(joined).toContain(defaultChar);
    expect(joined).not.toContain('Nhân vật bị chặn đổi');
    expect(joined).toContain('Phố cổ Hội An đêm mưa đèn lồng');
    // Direct canvas apply must NOT append noisy Vietnamese wrapper labels onto English Veo prompts
    expect(joined).not.toContain('[Google Flow]');
    expect(joined).not.toContain('[Tùy chỉnh quy trình]');

    // AI Director handoff carries full lockedSlots + extendedSlots + apply_workflow_template instructions
    const directorPrompt = buildDirectorPromptFromTemplate(
      storyTpl,
      {
        'nhân_vật': 'Nhân vật bị chặn đổi',
        'bối_cảnh': 'Phố cổ Hội An đêm mưa đèn lồng',
      },
      '',
      extendedSlots,
      { 'nhân_vật': true },
    );
    expect(directorPrompt).toContain(storyTpl.id);
    expect(directorPrompt).toContain('apply_workflow_template');
    expect(directorPrompt).toContain('nhân_vật');
    expect(directorPrompt).toContain('Đèn lồng tre thủ công');
    expect(directorPrompt).toContain('Tiếng mưa rơi trên mái ngói');
  });
});
