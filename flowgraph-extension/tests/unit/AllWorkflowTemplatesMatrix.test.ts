import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { validateWorkflowGraph } from '../../src/ui/studio/runWorkflowExecution';
import { planGraph } from '../../src/runtime/GraphPlanner';
import { deriveRegistryConfig, durationOptions, modelFamilyOptions } from '../../src/ui/studio/flowModelRegistry';
import { SceneGroupExecutor } from '../../src/runtime/executors/SceneGroupExecutor';
import { mediaValue } from '../../src/runtime/RuntimeValue';

describe('All built-in FlowGraph workflow templates — automated acceptance matrix', () => {
  it('has unique, non-empty template ids and titles', () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThan(0);
    expect(new Set(BUILTIN_TEMPLATES.map(t => t.id)).size).toBe(BUILTIN_TEMPLATES.length);
    expect(new Set(BUILTIN_TEMPLATES.map(t => t.title)).size).toBe(BUILTIN_TEMPLATES.length);
  });

  it.each(BUILTIN_TEMPLATES)('$id: graph, ports, models and execution plan are valid', (template) => {
    const ids = template.nodes.map(n => n.id);
    expect(new Set(ids).size, 'duplicate node ids').toBe(ids.length);
    expect(new Set(template.edges.map(e => e.id)).size, 'duplicate edge ids').toBe(template.edges.length);
    const result = validateWorkflowGraph(template.nodes, template.edges, 'matrix-live-project');
    expect(result.valid, JSON.stringify({ template: template.id, errors: result.errors, warnings: result.warnings }, null, 2)).toBe(true);
    const plan = planGraph(template.nodes.map(n => ({id:n.id, kind:n.data.kind})),
      template.edges.map(e => ({...e, sourceHandle:e.sourceHandle ?? undefined, targetHandle:e.targetHandle ?? undefined})));
    expect(plan.cycles, 'cycle detected').toEqual([]);
  });
});

describe('Template-mode fixes and typed Scene Group passthrough', () => {
  it('preserves 6s Reference selection while offering the new 3..15s Length slider', () => {
    const config = deriveRegistryConfig('reference', { model: 'Omni 1.2 Flash', duration: '6s', aspectRatio: '16:9' });
    expect(durationOptions('reference', config)).toEqual(Array.from({length:13}, (_,n)=> (n+3)+' seconds'));
    expect(config.duration).toBe('6 seconds');
    expect(config.usageKey).toBe('abra_r2v_6s');
  });

  it('does not advertise Omni for Extend and uses the live registry profile', () => {
    expect(modelFamilyOptions('extend', {})).not.toContain('Omni 1.2 Flash');
    const config = deriveRegistryConfig('extend', { model: 'Omni 1.2 Flash', mode: 'Extend Forward' });
    expect(config.model).toBe('Veo 3.1 - Lite');
    expect(config.duration).toBe('8 seconds');
    expect(config.usageKey).toBe('veo_3_1_extension_lite');
  });

  it('passes the precise image MediaRef through Scene Group without a MEDIA downcast', async () => {
    const ref = mediaValue({ provider: 'GOOGLE_FLOW', type: 'IMAGE', projectId: 'project', mediaId: 'real-id' });
    const result = await new SceneGroupExecutor().execute({
      nodeId: 'scene-1', config: { sceneName: 'Shot 1' }, inputs: { imageIn: ref },
    } as any);
    expect(result.outputs.imageOut).toEqual(ref);
    expect(result.outputs.mediaOut).toBeUndefined();
    expect(result.result?.mediaId).toBe('real-id');
    expect(result.result?.type).toBe('image');
  });

  it('rejects VIDEO runtime values on the typed imageIn port', async () => {
    const ref = mediaValue({ provider: 'GOOGLE_FLOW', type: 'VIDEO', projectId: 'project', mediaId: 'real-id' });
    await expect(new SceneGroupExecutor().execute({
      nodeId: 'scene-1', config: {}, inputs: { imageIn: ref },
    } as any)).rejects.toThrow('IMAGE runtime value');
  });
});
