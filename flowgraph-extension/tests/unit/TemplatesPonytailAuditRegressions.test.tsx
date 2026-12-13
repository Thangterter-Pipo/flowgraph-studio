// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CompletionGate } from '../../src/agent/CompletionGate';
import { selectToolsForRoute } from '../../src/agent/router/toolScoping';
import { AGENT_TOOLS, FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { executeBibleTool } from '../../src/agent/tools/bibleTools';
import {
  BUILTIN_TEMPLATES,
  exportTemplateToBundleJson,
  importTemplateFromBundleJson,
  loadAllTemplates,
  saveCustomTemplate,
} from '../../src/ui/studio/workflowTemplates';
import {
  inferDurationFormulaFromNodes,
  sanitizeTemplateNodes,
} from '../../src/ui/studio/customTemplateStorage';
import { resolveBundledPreviewUrl } from '../../src/ui/studio/templatePreviewMedia';
import {
  extractEditableTemplateSlots,
  resolveTemplateWithVariables,
  substituteTemplateString,
} from '../../src/ui/studio/videoTemplateVariables';
import { TemplateMediaPreview } from '../../src/ui/studio/TemplateMediaPreview';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Templates Library Ponytail Audit Regressions', () => {
  it('permits apply_workflow_template under CompletionGate and preserves template tools on @templateId & repair', () => {
    const gate = new CompletionGate('Tạo video từ @tpl-pro-dialogue-two-shot-16s');
    expect(gate.requiresBuild).toBe(true);
    expect(gate.permits('apply_workflow_template')).toBe(true);
    gate.observe('apply_workflow_template', { success: true, changed: true, validated: true });
    expect(gate.phase).toBe('COMPLETE');
    expect(gate.next()).toBeUndefined();

    const fastScoped = selectToolsForRoute('production', AGENT_TOOLS, {
      fastBuild: true,
      hasTemplateIntent: true,
    }).map((t) => t.function.name);
    expect(fastScoped).toEqual(
      expect.arrayContaining([
        'list_workflow_templates',
        'inspect_workflow_template',
        'apply_workflow_template',
        'save_workflow_template',
        'update_workflow_template',
        'delete_workflow_template',
      ]),
    );

    const repairScoped = selectToolsForRoute('repair', AGENT_TOOLS, {
      hasTemplateIntent: true,
    }).map((t) => t.function.name);
    expect(repairScoped).toContain('apply_workflow_template');
    expect(repairScoped).toContain('update_workflow_template');

    const agentSrc = readFileSync(resolve(__dirname, '../../src/agent/FlowGraphAgent.ts'), 'utf8');
    expect(agentSrc).toContain('[TEMPLATE_MENTION');
  });

  it('validates retired/invalid template models, substitutes variables in promptOverrides + customPrompt, advances node counter, and updates title', async () => {
    const badTpl = saveCustomTemplate({
      title: 'Bad Model Template',
      description: 'Uses retired model',
      category: 'custom',
      templateKind: 'video',
      tags: ['Test'],
      nodes: [
        node('p1', 'prompt', 0, 0, { config: { prompt: 'Test clip' } }),
        {
          ...node('v1', 't2v', 300, 0),
          data: {
            ...node('v1', 't2v', 300, 0).data,
            config: { model: 'Veo 3.1 - Fast', duration: '8 seconds', aspectRatio: '16:9' },
          },
        },
        node('d1', 'download', 600, 0, { config: { format: 'Original media', fileName: 'out.mp4' } }),
      ],
      edges: [
        { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
        { id: 'e2', source: 'v1', sourceHandle: 'video', target: 'd1', targetHandle: 'media' },
      ],
    });

    const numericTpl = saveCustomTemplate({
      title: 'Custom Numeric Prompt Override',
      description: 'Numeric node ids + customPrompt',
      category: 'custom',
      templateKind: 'workflow',
      tags: ['Test'],
      defaultValues: { 'chủ_đề': 'Gốm Bát Tràng' },
      nodes: [
        node('4', 't2i', 0, 0, {
          config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9', promptSource: 'Custom', customPrompt: 'Initial' },
        }),
        node('5', 'download', 320, 0, { config: { format: 'Original media', fileName: 'out.png' } }),
      ],
      edges: [{ id: 'e1', source: '4', sourceHandle: 'image', target: '5', targetHandle: 'media' }],
    });

    let canvasNodes: FlowNode[] = [];
    let canvasEdges: FlowEdge[] = [];
    const onTitle = vi.fn();
    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => canvasNodes,
      setNodes: (u) => { canvasNodes = u(canvasNodes); },
      getEdges: () => canvasEdges,
      setEdges: (u) => { canvasEdges = u(canvasEdges); },
      commitGraph: (n, e) => { canvasNodes = n; canvasEdges = e; return true; },
      getActiveProject: () => ({ projectId: 'proj-audit' }),
      getEffectiveServiceTier: () => 'SERVICE_TIER_INTERMEDIATE',
      onRequestApproval: async () => true,
      getRunStatus: () => 'ready',
      onWorkflowTitleChange: onTitle,
    });

    const failRes = await runner.executeTool('apply_workflow_template', { templateId: badTpl.id });
    expect(failRes.success).toBe(false);
    expect(failRes.error).toBe('WORKFLOW_VALIDATION_FAILED');

    const okRes = await runner.executeTool('apply_workflow_template', {
      templateId: numericTpl.id,
      mode: 'replace',
      variables: { 'chủ_đề': 'Lồng đèn Hội An' },
      promptOverrides: { '4': 'Chế tác {chủ_đề} thủ công' },
    });
    expect(okRes.success).toBe(true);
    expect(onTitle).toHaveBeenCalledWith('Custom Numeric Prompt Override');
    expect(canvasNodes.find((n) => n.id === '4')?.data.config.customPrompt).toBe('Chế tác Lồng đèn Hội An thủ công');

    const added = await runner.executeTool('add_node', { kind: 'prompt', config: { prompt: 'Next' } });
    expect((added as { node?: { id?: string } }).node?.id).toBe('6');
  });

  it('parses JSON clipDurationsSeconds in inferDurationFormulaFromNodes, filters unsafe preview URLs, and round-trips character bundles', () => {
    const cooking = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-professional-cooking-shorts-com-chien-trung-40s')!;
    const formula = inferDurationFormulaFromNodes(cooking.nodes);
    expect(formula?.totalSeconds).toBe(40);

    expect(resolveBundledPreviewUrl('http://evil.example/x.png')).toBe('');
    expect(resolveBundledPreviewUrl('//evil.example/x.png')).toBe('');
    expect(resolveBundledPreviewUrl('data:image/svg+xml,<svg/>')).toBe('');
    expect(resolveBundledPreviewUrl('template-previews/demo/sample.webp')).toContain('template-previews/demo/sample.webp');

    expect(sanitizeTemplateNodes([{ foo: 1 } as unknown as FlowNode])).toEqual([]);

    const charTpl = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-character-bible-sheet')!;
    const exported = exportTemplateToBundleJson({
      ...charTpl,
      preview: { kind: 'video', src: 'template-previews/x/v.mp4', poster: 'idb:local-poster', alt: 'V' },
    });
    const parsedExport = JSON.parse(exported) as { template: { preview?: { poster?: string }; blueprintSections?: unknown[] } };
    expect(parsedExport.template.preview?.poster).toBeUndefined();
    expect(parsedExport.template.blueprintSections?.length).toBeGreaterThan(0);

    const imported = importTemplateFromBundleJson(exported);
    expect(imported.blueprintSections?.length).toBeGreaterThan(0);
    expect(imported.sampleCharacterOutput?.characterName).toBe(charTpl.sampleCharacterOutput?.characterName);

    // Malformed durationFormula.presets must never crash TemplatesModal
    const badFormulaJson = JSON.stringify({
      title: 'Malformed Formula Import',
      nodes: [node('p1', 'prompt', 0, 0, { config: { prompt: 'Hello' } })],
      edges: [],
      templateKind: 'workflow',
      durationFormula: {
        mode: 'multi-scene-concat',
        shotCount: 1,
        secondsPerShot: 8,
        totalSeconds: 8,
        formulaLabel: '8s',
        presets: 'not-an-array',
      },
    });
    const safeImported = importTemplateFromBundleJson(badFormulaJson);
    expect(safeImported.durationFormula?.presets).toBeUndefined();
  });

  it('supports {{vars}}, custom keys, model/chuyển_cảnh overrides, honest ai_remix slot classification, and bibleTools merge/clear', () => {
    expect(
      substituteTemplateString('{{nhân_vật}} cầm {prop} gặp {unknown}', {
        'nhân_vật': 'Lan',
        prop: 'đèn lồng',
      } as Record<string, string>),
    ).toBe('Lan cầm đèn lồng gặp {unknown}');

    const dlg = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-dialogue-two-shot-16s')!;
    const overridden = resolveTemplateWithVariables(dlg, {
      model: 'Omni 1.2 Flash',
      'chuyển_cảnh': 'crossfade_1s',
    } as Record<string, string>);
    expect(overridden.nodes.find((n) => n.data.kind === 'i2v')?.data.config.model).toBe('Omni 1.2 Flash');
    expect(overridden.nodes.find((n) => n.data.kind === 'videoConcat')?.data.config.transition).toBe('crossfade_1s');

    const watermark = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-local-image-watermark-clean')!;
    const watermarkAnalysis = extractEditableTemplateSlots(watermark);
    expect(watermarkAnalysis.contentSlots.every((s) => s.changeMode === 'ai_remix')).toBe(true);

    const rt = {
      getActiveProjectId: () => 'proj-1',
      initialProjectId: 'proj-1',
      getNodes: () => [],
      getEdges: () => [],
      directorSkills: new Set<never>(),
      getDirectorSkillChars: () => 0,
      addDirectorSkillChars: () => {},
    };
    const cloned = executeBibleTool('save_workflow_template', {
      title: 'Merged Defaults Copy',
      sourceTemplateId: dlg.id,
      defaultValues: { 'chủ_đề': 'Chủ đề mới' },
    }, rt);
    expect(cloned.success).toBe(true);
    const loadedCloned = loadAllTemplates().find((t) => t.id === cloned.template.id)!;
    expect(loadedCloned.defaultValues?.['chủ_đề']).toBe('Chủ đề mới');
    expect(loadedCloned.defaultValues?.['tỷ_lệ']).toBe(dlg.defaultValues?.['tỷ_lệ']);

    const cleared = executeBibleTool('update_workflow_template', {
      templateId: cloned.template.id,
      promptTemplate: 'Plain prompt with zero tokens',
    }, rt);
    expect(cleared.success).toBe(true);
    const afterClear = loadAllTemplates().find((t) => t.id === cloned.template.id)!;
    expect(afterClear.variables).toBeUndefined();
  });

  it('prevents infinite img<->video onError loop and keeps newly cloned selection when search does not match', () => {
    const { container } = render(
      <TemplateMediaPreview
        preview={{
          kind: 'video',
          src: 'template-previews/bad/vid.mp4',
          poster: 'template-previews/bad/poster.jpg',
          alt: 'Broken Video',
        }}
        variant="card"
      />,
    );

    const img = container.querySelector('img');
    expect(img).toBeTruthy();
    fireEvent.error(img!);
    const video = container.querySelector('video');
    expect(video).toBeTruthy();
    fireEvent.error(video!);
    expect(container.querySelector('.tpl-media-empty-state')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('video')).toBeNull();
    cleanup();

    const modal = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );
    const searchInput = modal.getByLabelText('Tìm kiếm mẫu workflow') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'khong-khop-gi-het' } });
    expect(modal.container.querySelector('.tpl-inspector-empty')).toBeTruthy();

    // Clear search -> clone first template -> clone under non-matching search by firing search before clone
    fireEvent.change(searchInput, { target: { value: '' } });
    const firstTitle = modal.container.querySelector('.tpl-card-showcase h3')?.textContent ?? '';
    fireEvent.change(searchInput, { target: { value: firstTitle } });
    fireEvent.click(screen.getByRole('button', { name: /Nhân bản/i }));
    expect((modal.getByLabelText('Tìm kiếm mẫu workflow') as HTMLInputElement).value).toBe('');
    expect(modal.container.querySelector('.tpl-inspector-panel h3')?.textContent).toContain('(Bản sao)');
  });
});
