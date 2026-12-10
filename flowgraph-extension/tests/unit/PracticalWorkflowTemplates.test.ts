import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { resolveTemplateWithVariables } from '../../src/ui/studio/videoTemplateVariables';
import { validateWorkflowGraph } from '../../src/ui/studio/studioGraphValidation';

const get = (id: string) => BUILTIN_TEMPLATES.find(t => t.id === id)!;

describe('Practical template production contracts', () => {
  it('selects from a real IMAGE_LIST batch and never auto-downloads', () => {
    const t = get('tpl-pro-image-batch-select');
    expect(t.nodes.find(n => n.data.kind === 't2i')?.data.config.batchCount).toBe('2');
    expect(t.edges.find(e => e.target === 'ibs-select')).toMatchObject({sourceHandle:'images',targetHandle:'images'});
    expect(t.nodes.find(n => n.data.kind === 'download')?.data.config.autoDownload).toBe('false');
  });

  it('uses two real image references with no start frame on Reference Video', () => {
    const t = get('tpl-pro-reference-scene');
    expect(t.edges.filter(e => e.target === 'rfs-v' && e.targetHandle === 'references')).toHaveLength(2);
    expect(t.edges.some(e => e.target === 'rfs-v' && e.targetHandle === 'image')).toBe(false);
  });

  it('extracts a real final frame and retains both source clips in ordered Stitch', () => {
    const t = get('tpl-pro-last-frame-continuity');
    expect(t.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({source:'lfc-v1',sourceHandle:'video',target:'lfc-frame',targetHandle:'video'}),
      expect.objectContaining({source:'lfc-frame',sourceHandle:'image',target:'lfc-v2',targetHandle:'image'}),
    ]));
    expect(t.edges.filter(e => e.target === 'lfc-stitch').map(e => e.source)).toEqual(['lfc-v1','lfc-v2']);
    const applied = resolveTemplateWithVariables(t, {'thời_lượng':'10s'});
    expect(applied.nodes.find(n => n.id === 'lfc-stitch')?.data.config.expectedDurationSeconds).toBe('10');
    expect(validateWorkflowGraph(applied.nodes, applied.edges, 'project-test').valid).toBe(true);
  });

  it('continues two-shot dialogue via LastFrame + 2-clip Stitch so preflight never fails on Lite Extend', () => {
    const t = get('tpl-pro-dialogue-two-shot-16s');
    expect(t.nodes.some((n) => n.data.kind === 'extend')).toBe(false);
    expect(t.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'dlg-i2v', sourceHandle: 'video', target: 'dlg-last-frame', targetHandle: 'video' }),
      expect.objectContaining({ source: 'dlg-last-frame', sourceHandle: 'image', target: 'dlg-i2v-2', targetHandle: 'image' }),
    ]));
    expect(t.edges.filter(e => e.target === 'dlg-stitch').map(e => e.source)).toEqual(['dlg-i2v', 'dlg-i2v-2']);
    expect(t.edges.find(e => e.target === 'dlg-download')?.source).toBe('dlg-stitch');
    for (const seconds of [12, 16]) {
      const applied = resolveTemplateWithVariables(t, {'thời_lượng':seconds+'s'});
      const cfg = applied.nodes.find(n => n.id === 'dlg-stitch')?.data.config;
      expect(cfg?.expectedDurationSeconds).toBe(String(seconds));
      expect(cfg?.expectedClipCount).toBe('2');
      expect(validateWorkflowGraph(applied.nodes, applied.edges, 'project-test').valid).toBe(true);
    }
  });

  it('never sends a local Stitch result to Video Upscale', () => {
    const t = get('tpl-pro-video-delivery-1080p');
    expect(t.edges.find(e => e.target === 'vd-up')?.source).toBe('vd-v');
    expect(t.nodes.find(n => n.id === 'vd-up')?.data.config.targetResolution).toBe('1080p');
  });
});
