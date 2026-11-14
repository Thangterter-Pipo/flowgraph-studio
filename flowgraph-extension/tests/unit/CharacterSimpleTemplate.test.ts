import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { validateWorkflowGraph } from '../../src/ui/studio/runWorkflowExecution';

describe('Ordinary character image workflow without Character Creation', () => {
  const template = BUILTIN_TEMPLATES.find(t => t.id === 'tpl-character-consistency');

  it('retains existing stable template ID and removes intermediate Character Creation node', () => {
    expect(template).toBeDefined();
    expect(template!.nodes).toHaveLength(5);
    expect(template!.edges).toHaveLength(4);
    expect(template!.nodes.some(n => n.data.kind === 'characterCreate')).toBe(false);
    expect(template!.nodes.some(n => n.id === 'char-node')).toBe(false);
  });

  it('passes original portrait directly to scene T2I as a typed IMAGE reference', () => {
    expect(template!.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'char-init-img', sourceHandle: 'image',
        target: 'char-t2i', targetHandle: 'references' }),
      expect.objectContaining({ source: 'char-prompt', sourceHandle: 'prompt',
        target: 'char-t2i', targetHandle: 'prompt' }),
      expect.objectContaining({ source: 'char-t2i', sourceHandle: 'image',
        target: 'char-out', targetHandle: 'media' }),
    ]));
    const scenePrompt = template!.nodes.find(n => n.id === 'char-prompt')!.data.config.prompt;
    expect(scenePrompt).toMatch(/same futuristic cyberpunk detective/i);
    expect(scenePrompt).toMatch(/reference image/i);
  });

  it('passes the strict graph validator', () => {
    const result = validateWorkflowGraph(template!.nodes, template!.edges, 'default-character-workflow');
    expect(result.valid, JSON.stringify(result.errors)).toBe(true);
  });

  it('does not expose the retired node in any built-in workflow', () => {
    expect(BUILTIN_TEMPLATES.every(t => t.nodes.every(n => n.data.kind !== 'characterCreate'))).toBe(true);
  });
});
