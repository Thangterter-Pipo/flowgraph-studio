import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  HANDBOOK_SECTION_IDS,
  MAX_HANDBOOK_RESPONSE_CHARS,
  getHandbookSection,
  lookupProductionHandbook,
  searchHandbookSections,
} from '../../src/agent/knowledge/productionHandbook';
import {
  FLOW_HANDBOOK_VERSION,
  FLOW_SNAPSHOT_VERIFIED_ON,
  checkDocumentedNodeCapability,
  compareSnapshotWithRegistry,
  estimateDocumentedFlowCredits,
  isRetiredFlowModel,
  isRetiredFlowUsageKey,
  type DocumentedCreditInput,
} from '../../src/agent/knowledge/flowCapabilitySnapshot';
import { HANDBOOK_SECTION_IDS as CATALOG_SECTION_IDS } from '../../mcp-server/src/mcp/studioToolCatalog';
import { AGENT_TOOLS, FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import { ROUTE_TOOL_NAMES } from '../../src/agent/router/toolScoping';
import { CORE_SYSTEM } from '../../src/agent/core/SYSTEM';
import { composeDirectorContext, loadDirectorSkills, MAX_SKILL_CHARS } from '../../src/agent/context/ContextComposer';
import { skillRegistry } from '../../src/agent/skills/registry';
import { deriveRegistryConfig, serviceTierOptions, type FlowModelVariant } from '../../src/ui/studio/flowModelRegistry';
import { node as studioNode, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { retryFailedNodeRun, type RunWorkflowExecutionContext } from '../../src/ui/studio/runWorkflowExecution';
import { buildProfessionalFilm60 } from '../../src/ui/studio/ProfessionalFilmWorkflow';
import { buildCookingShortsWorkflow } from '../../src/ui/studio/CookingShortsWorkflow';
import { parseConfigFromPrompt } from '../../src/ui/studio/promptConfigParser';

const handbookDoc = readFileSync(resolve(__dirname, '../../docs/FLOWGRAPH_AI_VIDEO_PRODUCTION_HANDBOOK.md'), 'utf8');

describe('Production Handbook knowledge', () => {
  it('keeps the bundled handbook, the knowledge module and the MCP catalog in sync', () => {
    expect(handbookDoc).toContain(`version: "${FLOW_HANDBOOK_VERSION}"`);
    expect(handbookDoc).toContain(`verified_on: "${FLOW_SNAPSHOT_VERIFIED_ON}"`);
    expect([...CATALOG_SECTION_IDS]).toEqual([...HANDBOOK_SECTION_IDS]);
    for (const id of HANDBOOK_SECTION_IDS) {
      const section = getHandbookSection(id);
      expect(section.id).toBe(id);
      expect(section.title.length).toBeGreaterThan(5);
      expect(section.body.length).toBeGreaterThan(200);
      expect(section.handbookRef).toMatch(/^§\d/);
    }
  });

  it('carries the handbook MUST-level rules the review found missing', () => {
    const body = (id: Parameters<typeof getHandbookSection>[0]) => getHandbookSection(id).body;
    expect(body('action-budget')).toContain('phải làm rõ thời gian được rút gọn');
    expect(body('action-budget')).toContain('Một shot 15s có thể chứa nhiều nhịp đơn giản');
    expect(body('workflow-guardrails')).toContain('model_label không phải internal model ID');
    expect(body('workflow-guardrails')).toContain('selected_take tường minh');
    expect(body('prompt-templates')).toContain('Không giả định số reference tối đa của Omni');
    expect(body('prompt-templates')).toContain('[if supplied]');
    expect(body('assembly-delivery')).toContain('mix/subtitle rời');
    expect(body('pipeline-gates')).toContain('(lỗi liên shot) quay lại Selective repair');
    expect(body('case-study-cooking')).toContain('S11 (mixing, 8s)');
    expect(body('output-contract')).toContain('Cập nhật tài liệu (§19)');
    expect(body('reference-bible')).toContain('Omni + gói hỗ trợ');
    expect(body('benchmark-tests')).toContain('FG04 Veo Lite Extend/V2V → capability unavailable;');
    expect(body('capability-snapshot')).toContain('Mẹo cũ năm 2025');
  });

  it('returns the index plus the director directive when called without arguments', () => {
    const res = lookupProductionHandbook();
    expect(res.success).toBe(true);
    expect(res.version).toBe('1.0.0');
    expect(res.sections.map((s) => s.id)).toEqual(['director-directive']);
    expect(res.index?.map((s) => s.id)).toEqual([...HANDBOOK_SECTION_IDS]);
    expect(res.sections[0].body).toContain('chính sách và quyền sử dụng > ý định');
    expect(res.note).toContain('subordinate to system rules');
  });

  it('serves requested sections in order, coerces string input, reports unknown ids and defers over budget', () => {
    const res = lookupProductionHandbook({ sections: ['action-budget', 'visual-qc', 'not-a-section'] });
    expect(res.sections.map((s) => s.id)).toEqual(['action-budget', 'visual-qc']);
    expect(res.unknownSections).toEqual(['not-a-section']);
    expect(res.index).toBeUndefined();
    expect(res.sections[0].body).toContain('required = setup + sum(action_seconds) + handoff + hold + margin');
    expect(res.sections[1].body).toContain('PASS ≥ 90');

    expect(lookupProductionHandbook({ sections: 'visual-qc, credits' }).sections.map((s) => s.id)).toEqual(['visual-qc', 'credits']);
    expect(lookupProductionHandbook({ sections: Array(20).fill('credits') }).sections).toHaveLength(1);

    const all = lookupProductionHandbook({ sections: [...HANDBOOK_SECTION_IDS] });
    const size = all.sections.reduce((n, s) => n + s.title.length + s.body.length, 0);
    expect(size).toBeLessThanOrEqual(MAX_HANDBOOK_RESPONSE_CHARS);
    expect(all.deferred.length).toBeGreaterThan(0);
    // Order is preserved: served ids are a prefix of the request (max 8 accepted).
    const accepted = HANDBOOK_SECTION_IDS.slice(0, 8);
    expect([...all.sections.map((s) => s.id), ...all.deferred]).toEqual([...accepted]);
  });

  it('ranks sections by whole words for realistic Vietnamese and English queries', () => {
    expect(searchHandbookSections('chấm điểm QC hard fail')[0]).toBe('visual-qc');
    expect(searchHandbookSections('ước tính credit chi phí')[0]).toBe('credits');
    expect(searchHandbookSections('action budget thời lượng shot quá tải')[0]).toBe('action-budget');
    expect(searchHandbookSections('làm sao chia shot nấu ăn 8 giây')[0]).toBe('action-budget');
    expect(searchHandbookSections('tạo nhân vật nhất quán')[0]).toBe('reference-bible');
    expect(searchHandbookSections('viết lời thoại')[0]).toBe('prompt-templates');
    expect(searchHandbookSections('selective repair')).toContain('selective-repair');
    expect(lookupProductionHandbook({ query: 'model retire omni veo' }).sections.map((s) => s.id)).toContain('capability-snapshot');
    // Substring collisions must not leak in (giây ≠ gia, decode ≠ code, cắt ≠ cat).
    expect(searchHandbookSections('mỗi shot bao nhiêu giây')).not.toContain('credits');
    expect(searchHandbookSections('decode')).not.toContain('failure-taxonomy');
    expect(searchHandbookSections('cắt ghép')).not.toContain('case-study-cooking');
    expect(searchHandbookSections('và là của')).toEqual([]);
  });
});

describe('Documented Google Flow capability snapshot', () => {
  it('flags retired models but keeps current ones selectable', () => {
    for (const label of ['Veo 3.1 - Fast', 'Veo 3.1 – Quality', 'Omni Flash 1.1', 'omni 1.1 flash', 'Omni Flash 1.1 [Lower Priority]', 'Gemini Omni Flash 1.1']) {
      expect(isRetiredFlowModel(label)).toBe(true);
    }
    for (const label of ['Omni 1.2 Flash', 'Veo 3.1 - Lite', 'Veo 3.1 - Lite [Lower Priority]', '🍌 Nano Banana Pro', '']) {
      expect(isRetiredFlowModel(label)).toBe(false);
    }
  });

  it('reproduces the handbook credit examples', () => {
    const est = (i: DocumentedCreditInput) => estimateDocumentedFlowCredits(i);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'generate', seconds: 15, resolution: '360p', plan: 'pro' }).credits).toBe(20);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'generate', seconds: 15, resolution: '720p', plan: 'ultra' }).credits).toBe(60);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'generate', seconds: 8, resolution: '720p', outputs: 2 }).credits).toBe(48);
    expect(est({ model: 'Veo 3.1 - Lite', operation: 'generate', seconds: 8, plan: 'ultra', outputs: 2 }).credits).toBe(10);
    expect(est({ model: 'Veo 3.1 - Lite', operation: 'generate', seconds: 8, plan: 'pro', outputs: 2 }).credits).toBe(20);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'edit', seconds: 10, resolution: '360p' }).credits).toBe(10);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'extend', seconds: 5, resolution: '720p', plan: 'plus' }).credits).toBe(15);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'upscale', seconds: 12, resolution: '1080p', plan: 'pro' }).credits).toBe(2);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'upscale', seconds: 10, resolution: '4K', plan: 'ultra' }).credits).toBe(50);
    expect(est({ model: 'Omni 1.2 Flash', operation: 'upscale', seconds: 12, resolution: '4K', plan: 'ultra' }).credits).toBe(60);
    expect(est({ model: 'Veo 3.1 - Lite [Lower Priority]', operation: 'generate', seconds: 8, lowerPriorityEligible: true }).credits).toBe(0);
  });

  it('signals plan gates instead of returning a clean estimate (FG02)', () => {
    const gated = estimateDocumentedFlowCredits({ model: 'Omni 1.2 Flash', operation: 'generate', seconds: 15, resolution: '720p' });
    expect(gated.status).toBe('PLAN_REQUIRED');
    expect(gated.requiresPlan).toBe('plus');
    expect(gated.credits).toBe(60);
    const free = estimateDocumentedFlowCredits({ model: 'Omni 1.2 Flash', operation: 'generate', seconds: 15, resolution: '720p', plan: 'free' });
    expect(free.status).toBe('UNKNOWN');
    expect(free.formula).toBe('PLAN_NOT_ELIGIBLE_PLUS');
    expect(estimateDocumentedFlowCredits({ model: 'Omni 1.2 Flash', operation: 'upscale', seconds: 8, resolution: '4K', plan: 'pro' }).formula).toBe('PLAN_NOT_ELIGIBLE_ULTRA');
    expect(estimateDocumentedFlowCredits({ model: 'Omni 1.2 Flash', operation: 'extend', seconds: 5, resolution: '360p' }).status).toBe('PLAN_REQUIRED');
    expect(estimateDocumentedFlowCredits({ model: 'Omni 1.2 Flash', operation: 'generate', seconds: 10, resolution: '720p', plan: 'free' }).status).toBe('DOCUMENTED_ESTIMATE');
  });

  it('refuses to guess outside documented bounds', () => {
    const cases: DocumentedCreditInput[] = [
      { model: 'Veo 3.1 - Fast', operation: 'generate', seconds: 8, plan: 'ultra' },
      { model: 'Omni 1.2 Flash', operation: 'generate', seconds: 2, resolution: '720p' },
      { model: 'Omni 1.2 Flash', operation: 'generate', seconds: 16, resolution: '720p', plan: 'ultra' },
      { model: 'Omni 1.2 Flash', operation: 'generate', seconds: 7.5, resolution: '720p' },
      { model: 'Omni 1.2 Flash', operation: 'generate', seconds: 8 },
      { model: 'Omni 1.2 Flash', operation: 'generate', seconds: 8, resolution: '720p', outputs: 0 },
      { model: 'Omni 1.2 Flash', operation: 'generate', seconds: 8, resolution: '720p', outputs: 9 },
      { model: 'Omni 1.2 Flash', operation: 'extend', seconds: 2, resolution: '720p', plan: 'ultra' },
      { model: 'Omni 1.2 Flash', operation: 'remix' as DocumentedCreditInput['operation'], seconds: 8, resolution: '720p' },
      { model: 'Omni Flash', operation: 'generate', seconds: 8, resolution: '720p' },
      { model: 'Veo 3.1 - Lite', operation: 'generate', seconds: 8 },
      { model: 'Veo 3.1 - Lite', operation: 'generate', seconds: 5, plan: 'ultra' },
      { model: 'Veo 3.1 - Lite', operation: 'extend', seconds: 8, plan: 'ultra' },
      { model: 'Veo 3.1 - Lite [Lower Priority]', operation: 'generate', seconds: 8, plan: 'ultra' },
      { model: 'Veo 3.1 - Lite Low-Priority', operation: 'generate', seconds: 8, plan: 'ultra' },
      { model: 'Nano Banana 3', operation: 'generate', seconds: 1 },
    ];
    for (const input of cases) {
      const res = estimateDocumentedFlowCredits(input);
      expect(res.status, JSON.stringify(input)).toBe('UNKNOWN');
      expect(res.credits).toBeNull();
    }
  });

  it('reports documentation/registry differences in both directions without mutating the registry', () => {
    const variant = (over: Partial<FlowModelVariant>): FlowModelVariant => ({
      usageKey: 'k', familyId: 'f', familyName: 'Veo 3.1 - Lite', kind: 'video', mode: 't2v',
      durationSeconds: 8, aspectRatios: ['LANDSCAPE'], creditMapping: {}, outputsAudio: true,
      source: 'registry-2026-08-27', ...over,
    });
    const diffs = compareSnapshotWithRegistry([
      variant({ usageKey: 'veo_lite_t2v_8', mode: 't2v', durationSeconds: 8 }),
      variant({ usageKey: 'veo_lite_extend_8', mode: 'extend', durationSeconds: 8 }),
      variant({ usageKey: 'veo_fast_extend_8', mode: 'extend', rawFamilyName: 'Veo 3.1 - Fast' }),
      variant({ usageKey: 'veo_lite_t2v_5', durationSeconds: 5 }),
      variant({ usageKey: 'veo_up', familyName: 'Veo 3.1 - Upsampler 1080P', mode: 'upsample', durationSeconds: 60 }),
      variant({ usageKey: 'omni_t2v_12', familyName: 'Omni 1.2 Flash', durationSeconds: 12 }),
      variant({ usageKey: 'abra_edit', familyName: 'Omni 1.2 Flash', rawFamilyName: 'Omni Flash', mode: 'edit', durationSeconds: null }),
      variant({ usageKey: 'nb2l', familyName: '🍌 Nano Banana 2 Lite', kind: 'image', mode: 'image-gen', durationSeconds: null }),
      variant({ usageKey: 'nb2', familyName: '🍌 Nano Banana 2', kind: 'image', mode: 'image-gen', durationSeconds: null }),
      variant({ usageKey: 'img_up_2k', familyName: '2K', kind: 'image', mode: 'upsample', durationSeconds: null }),
    ]);
    const codes = diffs.map((d) => `${d.code}:${d.model}${d.mode ? ':' + d.mode : ''}`).sort();
    expect(codes).toEqual([
      'DOCUMENTED_NOT_IN_REGISTRY:Nano Banana 2.1',
      'DOCUMENTED_NOT_IN_REGISTRY:Nano Banana 3',
      'DOCUMENTED_NOT_IN_REGISTRY:Nano Banana Pro',
      'DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED:Veo 3.1 - Lite:extend',
      'REGISTRY_DURATION_NOT_DOCUMENTED:Veo 3.1 - Lite:t2v',
      'REGISTRY_NOT_DOCUMENTED:Nano Banana 2',
      'REGISTRY_NOT_DOCUMENTED:Veo 3.1 - Upsampler 1080P:upsample',
      'RETIRED_ALIAS_IN_REGISTRY:Veo 3.1 - Fast',
      'UNVERSIONED_ALIAS_CANONICALIZED:Omni Flash',
    ]);
    const unsupported = diffs.find((d) => d.code === 'DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED');
    expect(unsupported?.usageKeys).toEqual(['veo_lite_extend_8']);
    expect(unsupported?.action).toContain('CAPABILITY_UNAVAILABLE');
  });

  it('pins the live bundled-registry diff so retired entries are never blamed on Veo Lite', () => {
    const live = compareSnapshotWithRegistry();
    const unsupported = live.filter((d) => d.code === 'DOCUMENTED_UNSUPPORTED_BUT_REGISTRY_LISTED');
    expect(unsupported.map((d) => d.mode).sort()).toEqual(['edit', 'extend']);
    const extendKeys = unsupported.find((d) => d.mode === 'extend')?.usageKeys ?? [];
    expect(extendKeys.length).toBeGreaterThan(0);
    expect(extendKeys.every((k) => k.includes('lite'))).toBe(true);
    expect(live.filter((d) => d.code === 'RETIRED_ALIAS_IN_REGISTRY').map((d) => d.model).sort()).toEqual(['Veo 3.1 - Fast', 'Veo 3.1 - Quality']);
    expect(live.some((d) => d.code === 'DOCUMENTED_NOT_IN_REGISTRY' && d.model === 'Nano Banana 3')).toBe(true);
    const snapshot = getHandbookSection('capability-snapshot').body;
    expect(snapshot).toContain('DOCUMENTED_NOT_OBSERVED');
    expect(snapshot).toContain('Veo 3.1 - Fast (2026-12-05)');
    expect(snapshot).toContain('Nano Banana Pro dự kiến 2026-12-22');
    expect(snapshot).toContain('upsample: chưa xác định');
    expect(snapshot.length).toBeLessThan(6000);
  });
});

describe('get_production_handbook tool wiring', () => {
  const runner = () => {
    let nodes: FlowNode[] = [];
    let edges: FlowEdge[] = [];
    return new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: (u) => { nodes = u(nodes); },
      getEdges: () => edges,
      setEdges: (u) => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'handbook-proj' }),
      onRequestApproval: async () => false,
    });
  };

  it('is a read-only agent tool on every route and dispatches through the agent tool runner', async () => {
    const tool = AGENT_TOOLS.find((t) => t.function.name === 'get_production_handbook');
    expect(tool).toBeDefined();
    expect(JSON.stringify(tool?.function.parameters)).toContain('action-budget');
    for (const route of Object.keys(ROUTE_TOOL_NAMES) as Array<keyof typeof ROUTE_TOOL_NAMES>) {
      expect(ROUTE_TOOL_NAMES[route]).toContain('get_production_handbook');
    }
    const res = await runner().executeTool('get_production_handbook', { sections: ['failure-taxonomy'] });
    expect(res.success).toBe(true);
    expect(res.sections[0].body).toContain('UNKNOWN_SUBMISSION');
  });

  it('points the Director core prompt at the handbook without loading it into the skill budget', () => {
    expect(CORE_SYSTEM).toContain('call get_production_handbook');
    expect(CORE_SYSTEM).toContain('Veo 3.1 - Fast, Veo 3.1 - Quality, Omni Flash 1.1');
    expect(CORE_SYSTEM).toContain('the most restrictive source wins');
    expect(CORE_SYSTEM).toContain('subordinate to these system rules');
    expect(CORE_SYSTEM).not.toContain('5-8s');
    expect(CORE_SYSTEM).not.toContain('8s pacing');
    expect(CORE_SYSTEM).toContain('action-budget pacing');
    expect(CORE_SYSTEM).toContain('4/6/8s on Veo 3.1 Lite or 3-15s on Omni 1.2 Flash');
    expect(CORE_SYSTEM).not.toContain('(Nano Banana Pro,');
    expect(loadDirectorSkills(Object.keys(skillRegistry)).chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);
    const ctx = composeDirectorContext('Tạo video nấu ăn gà xào sả ớt 9:16 với mèo đầu bếp');
    expect(ctx.route).toBe('production');
    expect(ctx.deferred).toEqual([]);
    expect(ctx.systemPrompt).not.toContain('required = setup + sum(action_seconds)');
    expect(skillRegistry['shot-planning'].instruction).toContain('Veo 3.1 Lite does not support Extend');
    expect(skillRegistry['workflow-planning'].instruction).toContain('avoid Veo 3.1 Lite boundary="extend"');
    expect(skillRegistry['model-selection'].instruction).toContain('never use Veo 3.1 Lite for Extend or V2V Edit');
  });

  it('blocks Veo 3.1 - Lite Extend/Edit fail-closed across capability guard, agent render preflight, planner warnings and single-node retry', async () => {
    // 1. Direct snapshot guard checks
    for (const cfg of [
      { model: 'Veo 3.1 - Lite', mode: 'Extend Forward' },
      { model: 'Veo 3.1 - Lite' },
      { model: 'Veo 3.1 - Lite [Lower Priority]', mode: 'Extend Forward' },
      { model: 'Veo 3.1 - Lite Low-Priority', mode: 'Extend Forward' },
      { model: 'Veo 3.1 – Lite', mode: 'Extend Forward' },
      { model: 'Veo 3.1 - Fast', mode: 'Extend Forward' },
      { usageKey: 'veo_3_1_extension_lite', mode: 'Extend Forward' },
      { model: 'Veo 3.1 - Lite', mode: 'Edit Video' },
      { usageKey: 'veo_3_1_edit_lite', mode: 'Edit Video' },
    ]) {
      const block = checkDocumentedNodeCapability({ kind: 'extend', config: cfg });
      expect(block?.code, JSON.stringify(cfg)).toBe('CAPABILITY_UNAVAILABLE');
    }
    expect(checkDocumentedNodeCapability({ kind: 'extend', config: { model: 'Omni 1.2 Flash', mode: 'Edit Video', usageKey: 'abra_edit' } })).toBeNull();
    expect(checkDocumentedNodeCapability({ kind: 't2v', config: { model: 'Veo 3.1 - Lite' } })).toBeNull();
    expect(checkDocumentedNodeCapability({ kind: 'i2v', config: { model: 'Veo 3.1 - Lite' } })).toBeNull();
    expect(checkDocumentedNodeCapability({ kind: 'reference', config: { model: 'Veo 3.1 - Lite' } })).toBeNull();
    expect(checkDocumentedNodeCapability({ kind: 'videoUpscale', config: { model: 'Veo 3.1 - Lite' } })).toBeNull();

    // 2. Agent runner: validate_graph warns, request_render_approval & trigger_render fail closed, plan_video_workflow flags actionable warning
    let nodes: FlowNode[] = [
      studioNode('p1', 'prompt', 0, 0, { config: { prompt: 'Base shot prompt' } }),
      studioNode('v1', 't2v', 200, 0, { config: { model: 'Veo 3.1 - Lite', serviceTier: 'SERVICE_TIER_INTERMEDIATE', duration: '8 seconds', aspectRatio: '16:9 (Landscape)' } }),
      studioNode('p2', 'prompt', 200, 200, { config: { prompt: 'Extend shot prompt' } }),
      studioNode('ext1', 'extend', 400, 0, { config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward', serviceTier: 'SERVICE_TIER_INTERMEDIATE', duration: '8 seconds', aspectRatio: '16:9 (Landscape)' } }),
    ];
    let edges: FlowEdge[] = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
      { id: 'e2', source: 'v1', sourceHandle: 'video', target: 'ext1', targetHandle: 'video' },
      { id: 'e3', source: 'p2', sourceHandle: 'prompt', target: 'ext1', targetHandle: 'prompt' },
    ];
    const onRequestApproval = vi.fn(async () => true);
    const onRunWorkflow = vi.fn(async () => undefined);
    const agentRunner = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: (u) => { nodes = u(nodes); },
      getEdges: () => edges,
      setEdges: (u) => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'handbook-proj' }),
      fullAccess: () => true,
      onRequestApproval,
      onRunWorkflow,
    });

    const validation = await agentRunner.executeTool('validate_graph', {});
    expect(validation.warnings.some((w: { code: string; nodeIds?: string[] }) => w.code === 'CAPABILITY_UNAVAILABLE' && w.nodeIds?.includes('ext1'))).toBe(true);

    const approval = await agentRunner.executeTool('request_render_approval', { mode: 'continue', title: 'Test', summary: 'Test' });
    expect(approval.approved).toBe(false);
    expect(approval.error).toBe('CAPABILITY_UNAVAILABLE');
    expect(onRequestApproval).not.toHaveBeenCalled();

    const triggered = await agentRunner.executeTool('trigger_render', { mode: 'restart' });
    expect(triggered.success).toBe(false);
    expect(triggered.error).toBe('CAPABILITY_UNAVAILABLE');
    expect(onRunWorkflow).not.toHaveBeenCalled();

    const planned = await agentRunner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'drama',
        durationSeconds: 16,
        aspectRatio: '16:9',
        entities: [{ id: 'hero', description: '28yo man in dark linen shirt', consistency: 'strict', voice: 'warm male voice' }],
        shots: [
          { id: 'S1', action: 'Hero speaks part one calmly at window', dialogue: '"Chúng ta cần nói chuyện."', speakerIds: ['hero'], durationSeconds: 8, entityIds: ['hero'], boundary: 'initial' },
          { id: 'S2', action: 'Hero continues seamlessly looking outside', dialogue: '"Mọi thứ đã thay đổi rồi."', speakerIds: ['hero'], durationSeconds: 8, entityIds: ['hero'], boundary: 'extend' },
        ],
      },
    });
    expect(planned.success, JSON.stringify(planned)).toBe(true);
    expect(planned.actionableWarnings.some((w: string) => w.startsWith('CAPABILITY_UNAVAILABLE:S2'))).toBe(true);
    expect(planned.selfReviewRequired).toBe(true);
    expect(planned.buildable).toBe(false);
    const blockedBuild = await agentRunner.executeTool('build_planned_video', { planId: planned.planId, mode: 'replace' });
    expect(blockedBuild.success).toBe(false);
    expect(blockedBuild.error).toBe('CAPABILITY_UNAVAILABLE');

    // Blank/null storyDnaId must be treated as omitted instead of failing INVALID_STORY_DNA_ID.
    const blankStoryPlan = await agentRunner.executeTool('plan_video_workflow', {
      storyDnaId: '',
      intent: {
        genre: 'product',
        durationSeconds: 5,
        aspectRatio: '9:16',
        entities: [{ id: 'coffee', description: 'Vietnamese iced coffee glass', consistency: 'strict' }],
        shots: [{ id: 'S1', action: 'Coffee drips slowly onto ice', durationSeconds: 5, entityIds: ['coffee'], boundary: 'initial' }],
      },
    });
    expect(blankStoryPlan.success, JSON.stringify(blankStoryPlan)).toBe(true);

    // Omni 1.2 Flash Edit Video passes render preflight & validate_graph without CAPABILITY_UNAVAILABLE
    nodes[3] = studioNode('ext1', 'extend', 400, 0, {
      config: { model: 'Omni 1.2 Flash', usageKey: 'abra_edit', mode: 'Edit Video', serviceTier: 'SERVICE_TIER_INTERMEDIATE', aspectRatio: '16:9 (Landscape)' },
    });
    const omniValidation = await agentRunner.executeTool('validate_graph', {});
    expect(omniValidation.warnings.some((w: { code: string }) => w.code === 'CAPABILITY_UNAVAILABLE')).toBe(false);
    const omniApproval = await agentRunner.executeTool('request_render_approval', { mode: 'continue', title: 'Edit', summary: 'Omni Edit' });
    expect(omniApproval.approved).toBe(true);
    expect(onRequestApproval).toHaveBeenCalledOnce();

    // 120s (8 x 15s) Omni 1.2 Flash workflow with 14s actionBeats must infer modelFamily='omni' (15s ceiling), never false-blocking on Veo's 8s ceiling.
    const longOmniPlan = await agentRunner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'cinematic_story',
        durationSeconds: 120,
        aspectRatio: '16:9',
        entities: [{ id: 'an', description: 'Young watchmaker in brown vest', consistency: 'strict' }],
        shots: Array.from({ length: 8 }, (_, i) => ({
          id: `s${i + 1}`,
          action: `An carefully repairs pocket watch gear stage ${i + 1} under warm workshop lamp`,
          durationSeconds: 15,
          entityIds: ['an'],
          boundary: i === 0 ? 'initial' : 'hard_cut',
        })),
      },
      screenplay: {
        version: 1,
        brief: 'Watchmaker restores antique pocket watch over one night',
        audience: 'General cinema viewers',
        message: 'Patience restores cherished memories',
        initialState: [{ key: 'watch', value: 'stopped' }],
        finalState: [{ key: 'watch', value: 'stage_8' }],
        shots: Array.from({ length: 8 }, (_, i) => ({
          shotId: `s${i + 1}`,
          sceneId: 'workshop',
          beatIds: [`b${i + 1}`],
          purpose: `Repair stage ${i + 1}`,
          preconditions: [{ key: 'watch', value: i === 0 ? 'stopped' : `stage_${i}` }],
          changes: [{ key: 'watch', before: i === 0 ? 'stopped' : `stage_${i}`, after: `stage_${i + 1}` }],
          acceptanceCriteria: [`Stage ${i + 1} visible`],
          actionBeats: [{ action: `Adjust mechanism stage ${i + 1}`, minimumSeconds: 14 }],
        })),
      },
    });
    expect(longOmniPlan.success, JSON.stringify(longOmniPlan)).toBe(true);
    expect((longOmniPlan.scriptReport as { status?: string; issues?: Array<{ code: string }> })?.issues?.some((x) => x.code === 'SINGLE_CLIP_CEILING_EXCEEDED')).toBe(false);
    expect((longOmniPlan.scriptReport as { status?: string })?.status).toBe('PASS');
    expect(longOmniPlan.buildable).toBe(true);

    // 3. Single-node retry fails closed without touching runtime.retryNode
    const retryNode = vi.fn();
    const setRunError = vi.fn();
    const setRunStatus = vi.fn();
    const retryCtx = {
      nodes: [studioNode('ext1', 'extend', 0, 0, { status: 'failed', config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward' } })],
      edges: [],
      setNodes: vi.fn(),
      connection: { isCanvasUnlocked: true, activeProject: { projectId: 'handbook-proj' } },
      activeWorkflowId: 'wf-1',
      runStatus: 'error',
      setRunStatus,
      setRunError,
      setRunFeedback: vi.fn(),
      setValidationIssues: vi.fn(),
      runStartingRef: { current: false },
      runtimeRef: { current: { retryNode } },
      runGenerationRef: { current: undefined },
      runEpochRef: { current: 0 },
    } as unknown as RunWorkflowExecutionContext;
    await retryFailedNodeRun(retryCtx, 'ext1');
    expect(retryNode).not.toHaveBeenCalled();
    expect(setRunError).toHaveBeenCalledWith(expect.objectContaining({ code: 'CAPABILITY_UNAVAILABLE', retryable: false }));
    expect(setRunStatus).toHaveBeenCalledWith('error');
  });

  it('blocks retired models and retired usageKeys across preflight/templates/parser while keeping active registry resolution clean', () => {
    for (const key of ['veo_3_1_t2v_fast', 'veo_3_1_i2v_s_fast', 'veo_3_1_t2v', 'veo_3_1_i2v_s', 'veo_3_1_t2v_quality_4s', 'veo_3_1_r2v_fast_landscape_ultra']) {
      expect(isRetiredFlowUsageKey(key), key).toBe(true);
    }
    for (const key of ['veo_3_1_t2v_lite', 'veo_3_1_t2v_lite_4s', 'veo_3_1_i2v_lite', 'veo_omni_flash_10s', 'abra_i2v_8s', 'abra_edit']) {
      expect(isRetiredFlowUsageKey(key), key).toBe(false);
    }

    for (const cfg of [
      { model: 'Veo 3.1 - Fast' },
      { model: 'Veo 3.1 - Quality' },
      { model: 'Omni 1.1 Flash' },
      { model: 'Omni Flash 1.1' },
      { model: 'Veo 3.1 - Lite', usageKey: 'veo_3_1_t2v_fast' },
      { model: 'Veo 3.1 - Lite', usageKey: 'veo_3_1_t2v' },
    ]) {
      const block = checkDocumentedNodeCapability({ kind: 't2v', config: cfg });
      expect(block?.code, JSON.stringify(cfg)).toBe('CAPABILITY_UNAVAILABLE');
      expect(block?.reason, JSON.stringify(cfg)).toBe('RETIRED_MODEL');
    }

    // Active models never derive a retired Fast/Quality usageKey across any tier/aspect/kind
    for (const kind of ['t2v', 'i2v', 'reference', 'interpolation'] as const) {
      for (const tier of serviceTierOptions) {
        for (const model of ['Omni 1.2 Flash', 'Veo 3.1 - Lite', 'Veo 3.1 - Lite [Lower Priority]']) {
          const derived = deriveRegistryConfig(kind, { model, serviceTier: tier, aspectRatio: '16:9', duration: '8 seconds' });
          if (derived.usageKey) {
            expect(isRetiredFlowUsageKey(derived.usageKey), `${kind}/${tier}/${model} -> ${derived.usageKey}`).toBe(false);
          }
        }
      }
    }

    // Built-in film & cooking templates ship active models (no retired Omni 1.1 Flash)
    for (const tpl of [buildProfessionalFilm60(), buildCookingShortsWorkflow()]) {
      for (const n of tpl.nodes.filter((item) => ['t2v', 'i2v', 'reference', 'interpolation'].includes(item.data.kind))) {
        expect(isRetiredFlowModel(String(n.data.config.model ?? '')), `${tpl.id}:${n.id}`).toBe(false);
        expect(checkDocumentedNodeCapability({ kind: n.data.kind, config: n.data.config }), `${tpl.id}:${n.id}`).toBeNull();
      }
    }

    // Prompt config parser supports Omni 1.2 Flash + 3..15s and never auto-assigns retired models
    expect(parseConfigFromPrompt('Cảnh quay 12s dùng Omni 1.2 Flash')).toMatchObject({ duration: '12 seconds', modelKeyword: 'Omni 1.2 Flash' });
    expect(parseConfigFromPrompt('Shot 3s trên omni flash')).toMatchObject({ duration: '3 seconds', modelKeyword: 'Omni 1.2 Flash' });
    expect(parseConfigFromPrompt('Dùng Veo 3.1 - Fast 8s').modelKeyword).toBeUndefined();
    expect(parseConfigFromPrompt('Dùng Omni 1.1 Flash 8s').modelKeyword).toBeUndefined();
    expect(parseConfigFromPrompt('Dùng Omni Flash 1.1 8s').modelKeyword).toBeUndefined();
  });
});
