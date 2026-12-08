// @vitest-environment happy-dom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseCss, type Root } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  BUILTIN_TEMPLATES,
  loadAllTemplates,
  saveCustomTemplate,
  type WorkflowTemplate,
} from '../../src/ui/studio/workflowTemplates';
import {
  buildDirectorPromptFromTemplate,
  resolveTemplateWithVariables,
  STANDARD_FLOW_MAX_DURATION_SECONDS,
  validateTemplateDuration,
} from '../../src/ui/studio/videoTemplateVariables';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { validateWorkflowGraph } from '../../src/ui/studio/runWorkflowExecution';
import { node, type FlowNode } from '../../src/ui/studio/model';

const UI_ROOT = resolve(__dirname, '../../src/ui');
const VIDEO_GEN_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'reference']);

function parseDurationSeconds(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.match(/(\d+)/);
  if (!match) return null;
  const sec = Number.parseInt(match[1], 10);
  return Number.isFinite(sec) ? sec : null;
}

function getRuleDecls(root: Root, selectorPattern: RegExp): Record<string, string> {
  const decls: Record<string, string> = {};
  root.walkRules((rule) => {
    if (rule.parent && rule.parent.type === 'atrule' && rule.parent.name === 'media') {
      return;
    }
    const selectors = rule.selectors ?? [rule.selector];
    if (selectors.some((sel) => selectorPattern.test(sel.replace(/\s+/g, ' ').trim()))) {
      rule.walkDecls((decl) => {
        decls[decl.prop.toLowerCase()] = decl.value.replace(/\s+/g, ' ').trim();
      });
    }
  });
  return decls;
}

/** Category tab (not a template card whose title may also start with the same words). */
function categoryButton(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll<HTMLButtonElement>('.tpl-category-filters .tpl-cat-btn')].find((b) =>
    (b.textContent ?? '').replace(/\s+/g, ' ').trim().startsWith(label),
  );
  if (!match) throw new Error('category tab not found: ' + label);
  return match;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Templates Library 5-Category Taxonomy & Spec Enforcement', () => {
  it('exposes the 5 crisp categories (Tất cả, Nhân vật, Video mẫu, Quy trình, Của tôi) with Tất cả containing every template', () => {
    const customChar = saveCustomTemplate({
      title: 'Nhân vật Custom Miu',
      description: 'Công thức nhân vật mèo Miu tùy chỉnh',
      category: 'custom',
      templateKind: 'character',
      tags: ['Character', 'Custom'],
      nodes: [
        node('cm-p', 'prompt', 0, 0, { config: { prompt: 'Character sheet for Miu' } }),
        node('cm-img', 't2i', 300, 0, { config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
        node('cm-out', 'download', 600, 0, { config: { fileName: 'miu-sheet.png' } }),
      ],
      edges: [
        { id: 'cm-e1', source: 'cm-p', sourceHandle: 'prompt', target: 'cm-img', targetHandle: 'prompt' },
        { id: 'cm-e2', source: 'cm-img', sourceHandle: 'image', target: 'cm-out', targetHandle: 'media' },
      ],
    });

    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );

    const catButtons = [...container.querySelectorAll<HTMLButtonElement>('.tpl-category-filters .tpl-cat-btn')];
    expect(catButtons).toHaveLength(5);
    expect(catButtons.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      expect.stringMatching(/^Tất cả \(\d+\)$/),
      expect.stringMatching(/^Nhân vật \(\d+\)$/),
      expect.stringMatching(/^Video mẫu \(\d+\)$/),
      expect.stringMatching(/^Quy trình \(\d+\)$/),
      expect.stringMatching(/^Của tôi \(1\)$/),
    ]);

    // Tất cả contains EVERY built-in + custom template
    const allCards = [...container.querySelectorAll<HTMLElement>('.tpl-card-showcase')];
    expect(allCards).toHaveLength(BUILTIN_TEMPLATES.length + 1);
    expect(allCards.some((card) => card.textContent?.includes(customChar.title))).toBe(true);
  });

  it('guarantees EVERY built-in Nhân vật recipe includes a sample character output in metadata, Inspector UI, and applied graph', () => {
    const charTemplates = BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'character');
    expect(charTemplates.length).toBeGreaterThanOrEqual(2);

    for (const tpl of charTemplates) {
      expect(tpl.sampleCharacterOutput, `missing sampleCharacterOutput on ${tpl.id}`).toBeDefined();
      const sample = tpl.sampleCharacterOutput!;
      expect(sample.characterName.trim().length).toBeGreaterThan(0);
      expect(sample.roleSummary.trim().length).toBeGreaterThan(0);
      expect(sample.visualAppearance.trim().length).toBeGreaterThan(0);
      expect(sample.outputFormat.trim().length).toBeGreaterThan(0);
      expect(sample.colorPalette.length).toBeGreaterThanOrEqual(3);
      expect(sample.highlights.length).toBeGreaterThanOrEqual(2);
      // Sample preview may only reference template-previews/<id>/ when backed by a verified live-run sample.
      expect(sample.preview, `missing preview slot on ${tpl.id}`).toBeDefined();
      const previewSrc = String(sample.preview.src ?? '');
      if (previewSrc.includes('template-previews/')) {
        expect(tpl.sample?.metadata.source).toBe('flowgraph-live-run');
        expect(previewSrc.startsWith(`template-previews/${tpl.id}/`)).toBe(true);
      }
      expect(sample.outputNodeId).toBeTruthy();

      const outputNode = tpl.nodes.find((n) => n.id === sample.outputNodeId);
      expect(outputNode, `outputNodeId ${sample.outputNodeId} missing in ${tpl.id}`).toBeDefined();

      // Resolved / applied graph carries explicit sample character output metadata and passes strict validation
      const resolved = resolveTemplateWithVariables(tpl, tpl.defaultValues ?? {});
      const resolvedOutNode = resolved.nodes.find((n) => n.id === sample.outputNodeId);
      expect(resolvedOutNode?.data.config.sampleCharacterOutput).toBeTruthy();
      expect(resolvedOutNode?.data.subtitle).toMatch(/nhân vật mẫu|sample/i);

      const report = validateWorkflowGraph(resolved.nodes, resolved.edges, 'char-taxonomy-proj');
      expect(report.valid, JSON.stringify(report.errors)).toBe(true);
    }

    // Inspector UI displays Sample Character Output card for Nhân vật templates
    const apply = vi.fn().mockReturnValue(true);
    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={apply} />,
    );
    fireEvent.click(categoryButton('Nhân vật'));
    const sampleCard = container.querySelector('.tpl-char-sample-card');
    expect(sampleCard).toBeTruthy();
    expect(sampleCard?.textContent).toContain('Đầu ra nhân vật mẫu');
    expect(sampleCard?.textContent).toContain(charTemplates[0].sampleCharacterOutput!.characterName);
    expect(container.querySelectorAll('.tpl-char-palette-swatch').length).toBeGreaterThanOrEqual(3);
  });

  it('allows users to create and save custom Nhân vật recipes (with sample character output) that appear in Nhân vật, Của tôi, and Tất cả', () => {
    const canvasNodes: FlowNode[] = [
      node('can-p', 'prompt', 0, 0, { config: { prompt: 'Studio portrait of Luna the Starlight Weaver' } }),
      node('can-img', 't2i', 320, 0, { config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('can-out', 'download', 640, 0, { config: { fileName: 'luna-character.png' } }),
    ];
    const canvasEdges = [
      { id: 'can-e1', source: 'can-p', sourceHandle: 'prompt', target: 'can-img', targetHandle: 'prompt' },
      { id: 'can-e2', source: 'can-img', sourceHandle: 'image', target: 'can-out', targetHandle: 'media' },
    ];

    const { container } = render(
      <TemplatesModal
        isOpen
        onClose={vi.fn()}
        onApplyTemplate={vi.fn(() => true)}
        currentNodes={canvasNodes}
        currentEdges={canvasEdges}
      />,
    );

    // Switch to Nhân vật tab and click "Lưu canvas thành mẫu" -> opens editor defaulting to Nhân vật
    fireEvent.click(categoryButton('Nhân vật'));
    fireEvent.click(screen.getByRole('button', { name: /Lưu canvas thành mẫu/i }));

    const kindSelect = screen.getByLabelText('Loại mẫu') as HTMLSelectElement;
    expect(kindSelect.value).toBe('character');

    fireEvent.change(screen.getByLabelText(/Tên Template/i), { target: { value: 'Công thức Luna Starlight' } });
    fireEvent.change(screen.getByLabelText(/Tên nhân vật mẫu đầu ra/i), { target: { value: 'Luna · Pháp sư Ánh Sao' } });
    fireEvent.change(screen.getByLabelText(/Ngoại hình & đặc điểm đầu ra mẫu/i), {
      target: { value: 'Tóc bạch kim dài, áo choàng xanh đêm đính sao vàng' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo Mẫu' }));

    const allTemplates = loadAllTemplates();
    const created = allTemplates.find((t) => t.title === 'Công thức Luna Starlight');
    expect(created).toBeDefined();
    expect(created?.category).toBe('custom');
    expect(created?.templateKind).toBe('character');
    expect(created?.sampleCharacterOutput?.characterName).toBe('Luna · Pháp sư Ánh Sao');
    expect(created?.sampleCharacterOutput?.visualAppearance).toContain('Tóc bạch kim');

    // Visible in Nhân vật
    fireEvent.click(categoryButton('Nhân vật'));
    expect(container.textContent).toContain('Công thức Luna Starlight');

    // Visible in Của tôi
    fireEvent.click(categoryButton('Của tôi'));
    expect(container.textContent).toContain('Công thức Luna Starlight');

    // Visible in Tất cả
    fireEvent.click(categoryButton('Tất cả'));
    expect(container.textContent).toContain('Công thức Luna Starlight');

    // Validation passes cleanly
    const resolved = resolveTemplateWithVariables(created!, created!.defaultValues ?? {});
    const validation = validateWorkflowGraph(resolved.nodes, resolved.edges, 'custom-char-proj');
    expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
  });

  it('strictly enforces standard Google Flow un-extended duration limits (no extend, no concat, <= 10s single gen) in Video mẫu', () => {
    const videoTemplates = BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'video');
    expect(videoTemplates.length).toBeGreaterThanOrEqual(3);

    // Multi-scene / extended films must NOT be in Video mẫu
    const videoIds = new Set(videoTemplates.map((t) => t.id));
    expect(videoIds.has('tpl-pro-storyboard-9grid-film')).toBe(false);
    expect(videoIds.has('tpl-pro-dialogue-two-shot-16s')).toBe(false);
    expect(videoIds.has('tpl-pro-ugc-ad-32s')).toBe(false);
    expect(videoIds.has('tpl-professional-film60-character-lock')).toBe(false);
    for (const id of ['tpl-pro-product-hero-8s', 'tpl-pro-cinematic-establishing-8s', 'tpl-pro-before-after-morph-8s']) {
      expect(videoIds.has(id), `${id} must be a Video mẫu`).toBe(true);
    }

    for (const tpl of videoTemplates) {
      // Zero extend nodes and zero videoConcat stitch nodes
      expect(tpl.nodes.some((n) => n.data.kind === 'extend'), `${tpl.id} must not have extend nodes`).toBe(false);
      expect(tpl.nodes.some((n) => n.data.kind === 'videoConcat'), `${tpl.id} must not have videoConcat`).toBe(false);

      // Single-generation video node strictly within standard Google Flow un-extended limit (<= 10s)
      const videoNodes = tpl.nodes.filter((n) => VIDEO_GEN_KINDS.has(n.data.kind));
      expect(videoNodes, `${tpl.id} must have exactly 1 single-gen video node`).toHaveLength(1);

      const sec = parseDurationSeconds(videoNodes[0].data.config.duration);
      expect(sec, `${tpl.id} missing numeric duration`).not.toBeNull();
      expect(sec!).toBeGreaterThanOrEqual(3);
      expect(sec!).toBeLessThanOrEqual(STANDARD_FLOW_MAX_DURATION_SECONDS);

      expect(tpl.durationSpec, `${tpl.id} missing durationSpec`).toBeDefined();
      expect(tpl.durationSpec?.extended).toBe(false);
      expect(tpl.durationSpec?.seconds).toBe(sec);
      expect(tpl.durationSpec?.label).toMatch(/Chuẩn Flow/i);

      const report = validateWorkflowGraph(tpl.nodes, tpl.edges, 'video-sample-proj');
      expect(report.valid, JSON.stringify(report.errors)).toBe(true);
    }

    // Duration validator enforces un-extended maxSeconds when requested
    expect(validateTemplateDuration('8s', { maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS })).toBeNull();
    expect(validateTemplateDuration('30s', { maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS })).toMatch(/Chuẩn Google Flow|không extend|Quy trình/i);

    // Inspector UI shows "Chuẩn Flow" un-extended badge and rejects 30s on Video mẫu
    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );
    fireEvent.click(categoryButton('Video mẫu'));
    expect(container.querySelector('.tpl-duration-badge')?.textContent).toMatch(/Chuẩn Flow/i);

    const durationInput = screen.getByLabelText('Nhập thời lượng video');
    fireEvent.change(durationInput, { target: { value: '30s' } });
    expect(durationInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toMatch(/Quy trình/i);
  });

  it('equips Quy trình short-film workflows with editable Nhân vật, Bối cảnh, Câu chuyện & Công thức thời lượng controls', () => {
    const workflowTemplates = BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'workflow');
    expect(workflowTemplates.length).toBeGreaterThanOrEqual(6);

    const workflowIds = new Set(workflowTemplates.map((t) => t.id));
    for (const id of [
      'tpl-pro-storyboard-9grid-film',
      'tpl-pro-dialogue-two-shot-16s',
      'tpl-pro-ugc-ad-32s',
      'tpl-professional-film60-character-lock',
      'tpl-professional-cooking-shorts-com-chien-trung-40s',
      'tpl-professional-cooking-shorts-ga-xao-sa-ot-10shot',
    ]) {
      expect(workflowIds.has(id), `${id} must be a Quy trình`).toBe(true);
    }

    for (const tpl of workflowTemplates) {
      if (tpl.nodes.some(n => VIDEO_GEN_KINDS.has(n.data.kind) || n.data.kind === 'extend')) {
        expect(tpl.durationFormula).toBeDefined();
        expect(tpl.durationFormula?.formulaLabel.trim().length).toBeGreaterThan(0);
      } else {
        expect(tpl.durationFormula).toBeUndefined();
        expect(tpl.variables).not.toContain('thời_lượng');
      }
    }

    // UI flow: swap character, setting, story, and duration formula in Quy trình inspector -> applies to canvas & AI Director!
    const apply = vi.fn().mockReturnValue(true);
    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={apply} />,
    );

    fireEvent.click(categoryButton('Quy trình'));
    expect(container.querySelector('.tpl-workflow-customizer')).toBeTruthy();

    const charInput = screen.getByLabelText('Nhân vật quy trình') as HTMLInputElement;
    const settingInput = screen.getByLabelText('Bối cảnh quy trình') as HTMLInputElement;
    const storyInput = screen.getByLabelText('Câu chuyện quy trình') as HTMLTextAreaElement;

    fireEvent.change(charInput, { target: { value: 'Sora, phi công tàu lượn 22 tuổi' } });
    fireEvent.change(settingInput, { target: { value: 'Quần đảo gió nổi trên tầng mây bạc' } });
    fireEvent.change(storyInput, { target: { value: 'Sora vượt bão sét để giao bản đồ hải trình cổ' } });

    // Pick a duration formula preset (e.g., 24s = 3 × 8s on 3-act workflow)
    const formulaPresetBtn = container.querySelector<HTMLButtonElement>('.tpl-formula-preset-btn');
    expect(formulaPresetBtn).toBeTruthy();
    fireEvent.click(formulaPresetBtn!);

    // Live prompt preview reflects custom character, setting, and story
    const livePreview = screen.getByLabelText('Xem trước Prompt trực tiếp');
    expect(livePreview.textContent).toContain('Sora, phi công tàu lượn 22 tuổi');
    expect(livePreview.textContent).toContain('Quần đảo gió nổi trên tầng mây bạc');
    expect(livePreview.textContent).toContain('Sora vượt bão sét');

    // Apply to canvas -> resolved nodes carry customized fields & pass validator
    fireEvent.click(screen.getByRole('button', { name: /Nạp vào canvas/i }));
    expect(apply).toHaveBeenCalledOnce();
    const applied: WorkflowTemplate = apply.mock.calls[0][0];
    const allPrompts = applied.nodes
      .filter((n) => n.data.kind === 'prompt')
      .map((n) => n.data.config.prompt)
      .join('\n');
    expect(allPrompts).toContain('Sora, phi công tàu lượn 22 tuổi');
    expect(allPrompts).toContain('Quần đảo gió nổi trên tầng mây bạc');
    expect(allPrompts).toContain('Sora vượt bão sét');

    const report = validateWorkflowGraph(applied.nodes, applied.edges, 'workflow-custom-proj');
    expect(report.valid, JSON.stringify(report.errors)).toBe(true);

    // Director prompt also carries the duration formula & swapped inputs
    const ugcAd = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-ugc-ad-32s')!;
    const directorPrompt = buildDirectorPromptFromTemplate(ugcAd, {
      'nhân_vật': 'Sora, phi công tàu lượn 22 tuổi',
      'bối_cảnh': 'Quần đảo gió nổi trên tầng mây bạc',
      'câu_chuyện': 'Sora vượt bão sét để giao bản đồ hải trình cổ',
      'thời_lượng': '24s',
    });
    expect(directorPrompt).toContain('Sora, phi công tàu lượn 22 tuổi');
    expect(directorPrompt).toContain('Quần đảo gió nổi trên tầng mây bạc');
    expect(directorPrompt).toContain('24s');
  });

  it('keeps image-only workflows in Quy trình without a film duration formula panel', () => {
    const {container} = render(<TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />);
    fireEvent.click(categoryButton('Quy trình'));
    const t = BUILTIN_TEMPLATES.find(t => t.id === 'tpl-pro-image-studio-2k')!;
    fireEvent.click(screen.getByRole('button', {name: t.title}));
    expect(container.querySelector('.tpl-workflow-customizer')).toBeNull();
    expect(container.querySelector('.tpl-formula-preset-btn')).toBeNull();
  });

  it('allows saving custom templates as Nhân vật, Video mẫu, or Quy trình and routes them across Của tôi + category tabs', () => {
    const customWf = saveCustomTemplate({
      title: 'Phim ngắn Custom 24s',
      description: 'Quy trình phim ngắn tùy chỉnh',
      category: 'custom',
      templateKind: 'workflow',
      tags: ['ShortFilm', 'Custom'],
      nodes: [
        node('cwf-p', 'prompt', 0, 0, { config: { prompt: 'Phim về {nhân_vật} tại {bối_cảnh}: {câu_chuyện}' } }),
        node('cwf-v', 't2v', 300, 0, { config: { model: 'Omni 1.2 Flash', duration: '8 seconds', aspectRatio: '16:9' } }),
        node('cwf-out', 'download', 600, 0, { config: { fileName: 'custom-short.mp4' } }),
      ],
      edges: [
        { id: 'cwf-e1', source: 'cwf-p', sourceHandle: 'prompt', target: 'cwf-v', targetHandle: 'prompt' },
        { id: 'cwf-e2', source: 'cwf-v', sourceHandle: 'video', target: 'cwf-out', targetHandle: 'media' },
      ],
    });

    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );

    // Visible in Của tôi
    fireEvent.click(categoryButton('Của tôi'));
    expect(container.textContent).toContain(customWf.title);

    // Visible in Quy trình
    fireEvent.click(categoryButton('Quy trình'));
    expect(container.textContent).toContain(customWf.title);

    // Visible in Tất cả
    fireEvent.click(categoryButton('Tất cả'));
    expect(container.textContent).toContain(customWf.title);
  });

  it('enforces uniform 32px category tabs, borderless tonal pills, and hover/focus-only subtle textbox borders in librarySkills.css', () => {
    const libCss = readFileSync(resolve(UI_ROOT, 'studio/librarySkills.css'), 'utf8');
    const root = parseCss(libCss);

    // Uniform 32px category tabs, borderless at rest, FlowGraph Blue active pill
    const catBtn = getRuleDecls(root, /(?:^|\s)\.tpl-cat-btn$/);
    expect(catBtn['min-block-size'] || catBtn['height']).toBe('32px');
    expect(catBtn['border-color'] || catBtn['border']).toContain('transparent');

    const catBtnActive = getRuleDecls(root, /\.tpl-cat-btn\.active$/);
    expect(catBtnActive['background']).toContain('--accent-soft');

    // Search wrap: 32px height, borderless at rest, inner input border: 0 (no double border!)
    const searchWrap = getRuleDecls(root, /\.tpl-search-input-wrap$/);
    expect(searchWrap['border-color'] || searchWrap['border']).toContain('transparent');
    const searchWrapHover = getRuleDecls(root, /\.tpl-search-input-wrap:hover$/);
    expect(searchWrapHover['border-color']).toBeTruthy();
    const searchInnerInput = getRuleDecls(root, /\.tpl-search-input-wrap input$/);
    expect(searchInnerInput['border']).toMatch(/^0|none/);
    expect(searchInnerInput['background']).toBe('transparent');

    // Textboxes inside TemplatesModal: transparent border at rest, subtle border on hover & focus
    const briefTextarea = getRuleDecls(root, /\.tpl-brief-textarea$/);
    expect(briefTextarea['border-color'] || briefTextarea['border']).toContain('transparent');
    const briefHover = getRuleDecls(root, /\.tpl-brief-textarea:hover$/);
    expect(briefHover['border-color']).toBeTruthy();

    const varInput = getRuleDecls(root, /\.tpl-var-input$/);
    expect(varInput['border-color'] || varInput['border']).toContain('transparent');
    const varInputHover = getRuleDecls(root, /\.tpl-var-input:hover$/);
    expect(varInputHover['border-color']).toBeTruthy();

    const editorInput = getRuleDecls(root, /\.tpl-editor-field input$/);
    expect(editorInput['border-color'] || editorInput['border']).toContain('transparent');
    const editorInputHover = getRuleDecls(root, /\.tpl-editor-field input:hover$/);
    expect(editorInputHover['border-color']).toBeTruthy();

    // AI Skills form inputs sit inside --panel surfaces, so they use tonal --panel-2 at rest (never white-on-white in Light mode) and switch to --surface-input on focus
    const skInput = getRuleDecls(root, /(?:^|\s)\.sk-input$/);
    expect(skInput['background']).toContain('--panel-2');
    expect(skInput['border-color'] || skInput['border']).toContain('transparent');
    const skInputFocus = getRuleDecls(root, /(?:^|\s)\.sk-input:focus$/);
    expect(skInputFocus['background']).toContain('--surface-input');

    // Badges/pills avoid heavy rest borders
    const badgeBase = getRuleDecls(root, /\.tpl-badge$/);
    expect(badgeBase['border-color'] || badgeBase['border']).toContain('transparent');

    // Subbar uses var(--panel) so --panel-2 tonal category pills remain distinct in Light & Dark
    const subbarOverride = getRuleDecls(root, /\.templates-modal-window \.tpl-modal-subbar$/);
    expect(subbarOverride['background']).toBe('var(--panel)');

    // Active category pills use WCAG AA FlowGraph Blue in Light & Dark
    expect(libCss).toMatch(/html\[data-theme="modern-minimal-light"\]\s+\.templates-modal-window\s+\.tpl-cat-btn\.active[\s\S]*?color:\s*#1d4ed8/i);
    expect(libCss).toMatch(/forced-colors:\s*active/);
    expect(libCss).toMatch(/\.tpl-char-palette-swatch[\s\S]*?forced-color-adjust:\s*none/);

    // 04-film-and-modals.css must not out-specify composite search input resets in Light or Dark
    const modalsCss = readFileSync(resolve(UI_ROOT, 'styles/04-film-and-modals.css'), 'utf8');
    expect(modalsCss).not.toMatch(/\[data-theme="modern-minimal-light"\]\s+input:not\(\[type="search"\]\):hover/);
    expect(modalsCss).toMatch(/html\[data-theme="modern-minimal-light"\]\s+\.tpl-search-input-wrap\s+input:hover/);
  });

  it('exposes aria-pressed on all 5 category buttons, renders sample output captions on Nhân vật cards, and restricts manual duration presets on Video mẫu', () => {
    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );

    const catButtons = [...container.querySelectorAll<HTMLButtonElement>('.tpl-category-filters .tpl-cat-btn')];
    expect(catButtons[0].getAttribute('aria-pressed')).toBe('true');
    expect(catButtons.slice(1).every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);

    // Switch to Nhân vật -> aria-pressed updates and cards show sample character output caption
    fireEvent.click(categoryButton('Nhân vật'));
    expect(catButtons[1].getAttribute('aria-pressed')).toBe('true');
    const sampleCaptions = [...container.querySelectorAll('.tpl-card-sample-caption')];
    expect(sampleCaptions.length).toBe(BUILTIN_TEMPLATES.filter((t) => t.templateKind === 'character').length);
    expect(sampleCaptions.length).toBeGreaterThanOrEqual(2);
    expect(sampleCaptions[0].textContent).toMatch(/Mẫu đầu ra:/i);

    // Switch to Video mẫu -> quick presets include 5s, 8s, 10s, 15s (and manual drawer also restricts thời_lượng presets to <=15s!)
    fireEvent.click(categoryButton('Video mẫu'));
    const quickDurationGroup = screen.getByLabelText('Nhập thời lượng video').closest('.tpl-quick-group')!;
    const quickPresetLabels = [...quickDurationGroup.querySelectorAll<HTMLButtonElement>('.tpl-var-preset-btn')].map(
      (b) => b.textContent?.trim(),
    );
    expect(quickPresetLabels).toEqual(['5s', '8s', '10s', '15s']);

    fireEvent.click(screen.getByRole('button', { name: /Chỉnh tay từng biến/i }));
    const manualDurationField = document.getElementById('tpl-var-thời_lượng')!.closest('.tpl-var-field')!;
    const manualPresetLabels = [...manualDurationField.querySelectorAll<HTMLButtonElement>('.tpl-var-preset-btn')].map(
      (b) => b.textContent?.trim(),
    );
    expect(manualPresetLabels).toEqual(['5s', '8s', '10s', '15s']);
  });

  it('guards Video mẫu creation against extend/concat graphs and synthesizes valid character recipes even from an empty prompt', () => {
    const extendedCanvasNodes: FlowNode[] = [
      node('ex-p', 'prompt', 0, 0, { config: { prompt: 'Astronaut walking on Mars' } }),
      node('ex-v', 't2v', 300, 0, { config: { model: 'Omni 1.2 Flash', duration: '8 seconds', aspectRatio: '16:9' } }),
      node('ex-e1', 'extend', 600, 0, { config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward' } }),
      node('ex-out', 'download', 900, 0, { config: { fileName: 'mars-extended.mp4' } }),
    ];
    const extendedCanvasEdges = [
      { id: 'ex-1', source: 'ex-p', sourceHandle: 'prompt', target: 'ex-v', targetHandle: 'prompt' },
      { id: 'ex-2', source: 'ex-v', sourceHandle: 'video', target: 'ex-e1', targetHandle: 'video' },
      { id: 'ex-3', source: 'ex-e1', sourceHandle: 'video', target: 'ex-out', targetHandle: 'media' },
    ];

    const { container } = render(
      <TemplatesModal
        isOpen
        onClose={vi.fn()}
        onApplyTemplate={vi.fn(() => true)}
        currentNodes={extendedCanvasNodes}
        currentEdges={extendedCanvasEdges}
      />,
    );

    // Go to Video mẫu and click "Lưu canvas thành mẫu" -> warns because canvas has extend node!
    fireEvent.click(categoryButton('Video mẫu'));
    fireEvent.click(screen.getByRole('button', { name: /Lưu canvas thành mẫu/i }));

    const guardNote = container.querySelector('.tpl-editor-video-guard-note');
    expect(guardNote).toBeTruthy();
    expect(guardNote?.textContent).toMatch(/extend|Quy trình/i);

    // One-click switch to Quy trình clears the Video mẫu guard
    fireEvent.click(screen.getByRole('button', { name: /Chuyển sang Quy trình/i }));
    expect((screen.getByLabelText('Loại mẫu') as HTMLSelectElement).value).toBe('workflow');
    expect(container.querySelector('.tpl-editor-video-guard-note')).toBeNull();

    // Now switch Loại mẫu to character, uncheck canvas graph, leave prompt empty -> still synthesizes valid character graph!
    fireEvent.change(screen.getByLabelText('Loại mẫu'), { target: { value: 'character' } });
    const useCanvasCheckbox = container.querySelector<HTMLInputElement>('.tpl-editor-checkbox input[type="checkbox"]')!;
    fireEvent.click(useCanvasCheckbox);
    fireEvent.change(screen.getByLabelText(/Tên Template/i), { target: { value: 'Nhân vật Khởi Tạo Nhanh' } });
    fireEvent.change(screen.getByLabelText(/Tên nhân vật mẫu đầu ra/i), { target: { value: 'Kai · Thợ Đồng Hồ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo Mẫu' }));

    const created = loadAllTemplates().find((t) => t.title === 'Nhân vật Khởi Tạo Nhanh');
    expect(created).toBeDefined();
    expect(created?.templateKind).toBe('character');
    expect(created?.nodes.some((n) => n.data.kind === 't2i')).toBe(true);
    expect(created?.nodes.some((n) => n.data.kind === 't2v')).toBe(false);
    expect(created?.sampleCharacterOutput?.characterName).toBe('Kai · Thợ Đồng Hồ');
    const report = validateWorkflowGraph(created!.nodes, created!.edges, 'char-synth-proj');
    expect(report.valid, JSON.stringify(report.errors)).toBe(true);
  });
});
