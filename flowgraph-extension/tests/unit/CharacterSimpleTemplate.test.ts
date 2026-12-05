import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { validateWorkflowGraph } from '../../src/ui/studio/runWorkflowExecution';

describe('Character consistency scenes workflow without Character Creation', () => {
  const template = BUILTIN_TEMPLATES.find(t => t.id === 'tpl-pro-character-consistency-scenes');

  it('exists as a character template and has no intermediate Character Creation node', () => {
    expect(template).toBeDefined();
    expect(template!.templateKind).toBe('character');
    expect(template!.nodes.some(n => n.data.kind === 'characterCreate')).toBe(false);
    expect(template!.nodes.length).toBeGreaterThanOrEqual(4);
    expect(template!.edges.length).toBeGreaterThanOrEqual(3);
  });

  it('passes the character image directly to scene T2I as a typed IMAGE reference', () => {
    const sceneT2is = template!.nodes.filter(n => n.data.kind === 't2i'
      && template!.edges.some(e => e.target === n.id && e.targetHandle === 'references'));
    expect(sceneT2is.length, 'a scene t2i must receive the character through its references port').toBeGreaterThanOrEqual(1);
    for (const scene of sceneT2is) {
      const refEdges = template!.edges.filter(e => e.target === scene.id && e.targetHandle === 'references');
      for (const edge of refEdges) {
        expect(edge.sourceHandle).toBe('image');
        const source = template!.nodes.find(n => n.id === edge.source)!;
        expect(['t2i', 'imageUpscale', 'storyboardSplit', 'imageUpload', 'upload']).toContain(source.data.kind);
      }
      const promptEdge = template!.edges.find(e => e.target === scene.id && e.targetHandle === 'prompt');
      expect(promptEdge, `${scene.id} must have a prompt wire`).toBeDefined();
      const promptNode = template!.nodes.find(n => n.id === promptEdge!.source)!;
      expect(promptNode.data.kind).toBe('prompt');
      expect(String(promptNode.data.config.prompt)).toMatch(/reference image|same character|identity|giữ nguyên/i);
    }
  });

  it('passes the strict graph validator', () => {
    const result = validateWorkflowGraph(template!.nodes, template!.edges, 'default-character-workflow');
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
  });

  it('does not expose the retired node in any built-in workflow', () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThan(0);
    expect(BUILTIN_TEMPLATES.every(t => t.nodes.every(n => n.data.kind !== 'characterCreate'))).toBe(true);
  });
});
