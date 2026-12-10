// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  BUILTIN_TEMPLATES,
  exportTemplateToBundleJson,
  importTemplateFromBundleJson,
  loadAllTemplates,
  saveCustomTemplate,
} from '../../src/ui/studio/workflowTemplates';
import { sanitizeTemplateNodes } from '../../src/ui/studio/customTemplateStorage';
import { deriveRegistryConfig } from '../../src/ui/studio/flowModelRegistry';
import { buildValidationSpecs } from '../../src/ui/studio/studioGraphValidation';
import { runPreflightCheck } from '../../src/engine/WorkflowPreflightEngine';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { executeBibleTool } from '../../src/agent/tools/bibleTools';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('Templates Library Audit Fixes — End-to-End Regressions', () => {
  it('passes WorkflowPreflightEngine across ALL 20 built-in templates and normalizes Nano Banana 2 without Pro hijack', async () => {
    const t2iNorm = deriveRegistryConfig('t2i', { model: 'Nano Banana 2', aspectRatio: '16:9' });
    expect(t2iNorm.model).toBe('🍌 Nano Banana 2');

    const upUltra = deriveRegistryConfig('imageUpscale', {
      targetResolution: '4K',
      serviceTier: 'SERVICE_TIER_ADVANCED',
    });
    expect(upUltra.model).toBe('4k');
    const upProFallback = deriveRegistryConfig('imageUpscale', {
      targetResolution: '4K',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
    });
    expect(upProFallback.model).toBe('2K');

    const providerSnapshot = {
      accountState: 'CONNECTED',
      flowState: 'READY',
      projectId: 'proj-preflight-ok',
      credits: 2000,
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
    };

    for (const tpl of BUILTIN_TEMPLATES) {
      const specs = buildValidationSpecs(tpl.nodes, tpl.edges);
      const report = await runPreflightCheck(
        { nodes: specs, edges: tpl.edges },
        {
          projectId: 'proj-preflight-ok',
          provider: providerSnapshot,
        },
      );
      expect(report.valid, `Built-in ${tpl.id} failed preflight: ${JSON.stringify(report.errors)}`).toBe(true);
    }
  });

  it('strips extended transient keys, selected flags, and legacy preview nodes; recovers corrupt localStorage; round-trips export/import bundles', () => {
    const dirtyNodes: FlowNode[] = [
      {
        ...node('p1', 'prompt', 0, 0, {
          config: {
            prompt: 'Scene for {nhân_vật}',
            flowStartImageMediaId: 'media-1',
            flowEndImageMediaId: 'media-2',
            flowReferenceMediaIds: 'media-3',
            characterId: 'char-1',
            flowMode: 'FAST',
            localOnly: 'true',
            handoffOriginalPrompt: 'raw',
          },
        }),
        selected: true,
      } as FlowNode,
      {
        id: 'legacy-prev',
        type: 'flowNode',
        position: { x: 200, y: 0 },
        data: { kind: 'preview', title: 'Legacy Preview', subtitle: '', tone: 'blue', config: {}, status: 'idle' },
      } as unknown as FlowNode,
    ];

    const clean = sanitizeTemplateNodes(dirtyNodes);
    expect(clean).toHaveLength(1);
    expect((clean[0] as { selected?: boolean }).selected).toBeUndefined();
    expect(clean[0].data.config.flowStartImageMediaId).toBeUndefined();
    expect(clean[0].data.config.flowEndImageMediaId).toBeUndefined();
    expect(clean[0].data.config.flowReferenceMediaIds).toBeUndefined();
    expect(clean[0].data.config.characterId).toBeUndefined();
    expect(clean[0].data.config.flowMode).toBeUndefined();
    expect(clean[0].data.config.localOnly).toBeUndefined();
    expect(clean[0].data.config.handoffOriginalPrompt).toBeUndefined();

    // Corrupt localStorage backup + recovery (loadAllTemplates stays safe; next save backs up corrupted raw payload)
    localStorage.setItem('flowgraph.customTemplates.v1', '{broken-json');
    expect(loadAllTemplates().length).toBe(BUILTIN_TEMPLATES.length);

    // Export / Import round-trip
    const saved = saveCustomTemplate({
      title: 'Mẫu Chia Sẻ Nhóm',
      description: 'Dùng để test export/import',
      category: 'custom',
      templateKind: 'workflow',
      tags: ['Share', 'Team'],
      variables: ['nhân_vật'],
      defaultValues: { 'nhân_vật': 'Minh 25 tuổi' },
      nodes: [
        node('s1', 'prompt', 0, 0, { config: { prompt: 'Chân dung {nhân_vật}' } }),
        node('s2', 't2i', 320, 0, { config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9' } }),
      ],
      edges: [{ id: 'e1', source: 's1', sourceHandle: 'prompt', target: 's2', targetHandle: 'prompt' }],
    });
    expect(localStorage.getItem('flowgraph.customTemplates.corrupted.v1')).toContain('{broken-json');
    const bundleJson = exportTemplateToBundleJson(saved);
    const imported = importTemplateFromBundleJson(bundleJson);
    expect(imported.id).not.toBe(saved.id);
    expect(imported.title).toBe('Mẫu Chia Sẻ Nhóm');
    expect(imported.nodes).toHaveLength(2);
    expect(imported.defaultValues?.['nhân_vật']).toBe('Minh 25 tuổi');
    expect(() => importTemplateFromBundleJson('{"format":"unknown"}')).toThrow();
  });

  it('routes @template mentions and CRUD requests to production, inspects full untruncated prompts, and applies templates in replace/append modes via FlowGraphAgentToolRunner', async () => {
    const mentionRoute = routeDirectorIntent('Dùng @tpl-pro-dialogue-two-shot-16s đổi sang 2 phi hành gia');
    expect(mentionRoute.route).toBe('production');

    const crudRoute = routeDirectorIntent('Lưu canvas hiện tại thành mẫu mới tên Intro Công Nghệ');
    expect(crudRoute.route).toBe('production');

    // Full untruncated prompt inspection
    const inspected = executeBibleTool(
      'inspect_workflow_template',
      { templateId: 'tpl-pro-dialogue-two-shot-16s' },
      {
        getActiveProjectId: () => 'proj-1',
        initialProjectId: 'proj-1',
        getNodes: () => [],
        getEdges: () => [],
        directorSkills: new Set(),
        getDirectorSkillChars: () => 0,
        addDirectorSkillChars: () => {},
      },
    );
    expect(inspected.success).toBe(true);
    const promptNode = (
      inspected.template.nodesSummary as Array<{ kind: string; config?: { prompt?: string; promptPreview?: string } }>
    ).find((n) => n.kind === 'prompt');
    expect(promptNode?.config?.prompt?.length ?? 0).toBeGreaterThan(220);

    // apply_workflow_template replace & append via FlowGraphAgentToolRunner
    let canvasNodes: FlowNode[] = [];
    let canvasEdges: FlowEdge[] = [];
    const tools = new FlowGraphAgentToolRunner({
      getNodes: () => canvasNodes,
      setNodes: (updater) => {
        canvasNodes = updater(canvasNodes);
      },
      getEdges: () => canvasEdges,
      setEdges: (updater) => {
        canvasEdges = updater(canvasEdges);
      },
      commitGraph: (nextNodes: FlowNode[], nextEdges: FlowEdge[]) => {
        canvasNodes = nextNodes;
        canvasEdges = nextEdges;
        return true;
      },
      getActiveProject: () => ({ projectId: 'proj-1' }),
      getEffectiveServiceTier: () => 'SERVICE_TIER_INTERMEDIATE',
      fullAccess: () => true,
      onRequestApproval: async () => true,
      getRunStatus: () => 'idle',
    });

    const replaceRes = await tools.executeTool('apply_workflow_template', {
      templateId: 'tpl-pro-local-image-watermark-clean',
      mode: 'replace',
    });
    expect(replaceRes.success).toBe(true);
    expect(replaceRes.mode).toBe('replace');
    expect(canvasNodes.length).toBe(3);

    const appendRes = await tools.executeTool('apply_workflow_template', {
      templateId: 'tpl-pro-image-studio-2k',
      mode: 'append',
      variables: { 'chủ_đề': 'Chiếc đồng hồ cơ titan cổ điển' },
    });
    expect(appendRes.success).toBe(true);
    expect(appendRes.mode).toBe('append');
    expect(canvasNodes.length).toBeGreaterThan(3);
    const appendedPrompt = canvasNodes.find((n) => n.data.kind === 'prompt')?.data.config.prompt ?? '';
    expect(appendedPrompt).toContain('Chiếc đồng hồ cơ titan cổ điển');
  });

  it('clears Inspector on empty search, blocks invalid ratio/duration apply, supports Chèn thêm append, and keeps @layer components valid in librarySkills.css', () => {
    const existingNodes: FlowNode[] = [node('ex-1', 'prompt', 0, 0, { config: { prompt: 'Existing' } })];
    const onApply = vi.fn(() => true);
    const { container } = render(
      <TemplatesModal
        isOpen
        onClose={vi.fn()}
        onApplyTemplate={onApply}
        currentNodes={existingNodes}
        currentEdges={[]}
      />,
    );

    // Append button visible when canvas has nodes
    const appendBtn = screen.getByRole('button', { name: /Chèn thêm/i });
    fireEvent.click(appendBtn);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String) }), { mode: 'append' });

    // Validation error blocks apply buttons on Video mẫu
    fireEvent.click(screen.getByRole('button', { name: /Video mẫu/i }));
    const durationInput = screen.getByLabelText('Nhập thời lượng video');
    fireEvent.change(durationInput, { target: { value: '99s' } });
    expect((screen.getByRole('button', { name: /Nạp vào canvas/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Tạo bằng AI/i }) as HTMLButtonElement).disabled).toBe(true);

    // Empty search clears Inspector and displays honest empty panel
    const searchInput = screen.getByLabelText('Tìm kiếm mẫu workflow');
    fireEvent.change(searchInput, { target: { value: 'khong-ton-tai-xyz-999' } });
    expect(container.querySelector('.tpl-inspector-empty')).toBeTruthy();

    // librarySkills.css wraps .tpl-slot-lock-btn and .tpl-sample-showcase inside @layer components (single top-level layer)
    const css = readFileSync(resolve(__dirname, '../../src/ui/studio/librarySkills.css'), 'utf8');
    expect(css.trimStart().startsWith('@layer components {')).toBe(true);
    expect(css.trimEnd().endsWith('}')).toBe(true);
    let depth = 0;
    let firstReturnToZero = -1;
    for (let i = 0; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') {
        depth--;
        if (depth === 0 && firstReturnToZero === -1) firstReturnToZero = i;
      }
    }
    expect(depth).toBe(0);
    expect(firstReturnToZero).toBe(css.lastIndexOf('}'));
  });
});
