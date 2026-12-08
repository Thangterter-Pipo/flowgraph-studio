import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { validateWorkflowGraph } from '../../src/ui/studio/studioGraphValidation';
import { extractTemplateVariables, resolveTemplateWithVariables } from '../../src/ui/studio/videoTemplateVariables';
import { isLegacyStockPreviewSrc, LEGACY_STOCK_PREVIEW_SRCS } from '../../src/ui/studio/templatePreviewMedia';
import type { WorkflowTemplate } from '../../src/ui/studio/workflowTemplates';

/**
 * Production-grade contract for the professional built-in catalog. Every entry in
 * BUILTIN_TEMPLATES must be a real, Google-Flow-valid workflow — never mock data.
 */

const EXPECTED_IDS = [
  'tpl-pro-character-bible-sheet',
  'tpl-pro-character-consistency-scenes',
  'tpl-pro-product-hero-8s',
  'tpl-pro-cinematic-establishing-8s',
  'tpl-pro-before-after-morph-8s',
  'tpl-pro-storyboard-9grid-film',
  'tpl-pro-dialogue-two-shot-16s',
  'tpl-pro-ugc-ad-32s',
  'tpl-professional-film60-character-lock',
  'tpl-professional-cooking-shorts-com-chien-trung-40s',
  'tpl-professional-cooking-shorts-ga-xao-sa-ot-10shot',
];

function incoming(template: WorkflowTemplate, nodeId: string) {
  return template.edges.filter(e => e.target === nodeId);
}

function kindOf(template: WorkflowTemplate, nodeId: string): string | undefined {
  return template.nodes.find(n => n.id === nodeId)?.data.kind;
}

describe('Professional built-in template catalog', () => {
  it('ships the full professional catalog with unique non-empty ids and titles', () => {
    const ids = BUILTIN_TEMPLATES.map(t => t.id);
    const titles = BUILTIN_TEMPLATES.map(t => t.title);
    for (const expected of EXPECTED_IDS) {
      expect(ids, `missing built-in ${expected}`).toContain(expected);
    }
    expect(ids.every(id => id.trim().length > 0)).toBe(true);
    expect(titles.every(title => title.trim().length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('exposes every template kind (character, video, workflow) so each library tab is populated', () => {
    const kinds = new Set(BUILTIN_TEMPLATES.map(t => t.templateKind));
    expect(kinds.has('character')).toBe(true);
    expect(kinds.has('video')).toBe(true);
    expect(kinds.has('workflow')).toBe(true);
    expect(BUILTIN_TEMPLATES.every(t => t.templateKind !== undefined)).toBe(true);
  });

  it.each(BUILTIN_TEMPLATES.map(t => [t.id, t] as const))('%s: validator reports 0 errors', (_id, template) => {
    const nodeIds = template.nodes.map(n => n.id);
    expect(new Set(nodeIds).size, 'duplicate node ids').toBe(nodeIds.length);
    expect(new Set(template.edges.map(e => e.id)).size, 'duplicate edge ids').toBe(template.edges.length);
    const report = validateWorkflowGraph(template.nodes, template.edges, 'proj-test');
    expect(report.errors, JSON.stringify(report.errors, null, 2)).toHaveLength(0);
    expect(report.valid).toBe(true);
  });

  it.each(BUILTIN_TEMPLATES.map(t => [t.id, t] as const))('%s: has >=3 variables with non-empty defaultValues', (_id, template) => {
    const variables = extractTemplateVariables(template);
    const defaults = template.defaultValues ?? {};
    const withDefaults = variables.filter(key => String(defaults[key] ?? '').trim().length > 0);
    expect(withDefaults.length, `variables=${variables.join(',')}`).toBeGreaterThanOrEqual(3);
    for (const declared of template.variables ?? []) {
      expect(String(defaults[declared] ?? '').trim().length, `declared variable ${declared} lacks a default`)
        .toBeGreaterThan(0);
    }
  });

  it.each(BUILTIN_TEMPLATES.map(t => [t.id, t] as const))('%s: obeys Google Flow wiring rules', (_id, template) => {
    for (const edge of template.edges) {
      const sourceKind = kindOf(template, edge.source);
      const targetKind = kindOf(template, edge.target);
      expect(sourceKind, `edge ${edge.id} source missing`).toBeDefined();
      expect(targetKind, `edge ${edge.id} target missing`).toBeDefined();
      // A raw T2I grid must be upscaled to 4K before it is split into panels.
      expect(
        sourceKind === 't2i' && targetKind === 'storyboardSplit',
        `${edge.id}: t2i must not feed storyboardSplit directly (insert imageUpscale)`,
      ).toBe(false);
      // Stitched output is not a Flow clip: it can never be upscaled or extended.
      expect(
        sourceKind === 'videoConcat' && (targetKind === 'videoUpscale' || targetKind === 'extend'),
        `${edge.id}: videoConcat must not feed videoUpscale/extend`,
      ).toBe(false);
    }

    for (const n of template.nodes.filter(item => item.data.kind === 'i2v')) {
      const handles = new Set(incoming(template, n.id).map(e => e.targetHandle));
      expect(
        handles.has('image') && handles.has('references'),
        `${n.id}: i2v must use Start image XOR references, never both`,
      ).toBe(false);
    }

    for (const n of template.nodes.filter(item => item.data.kind === 'imageUpscale')) {
      for (const e of incoming(template, n.id)) {
        expect(kindOf(template, e.source), `${n.id}: imageUpscale only accepts Flow t2i/i2i output`)
          .toMatch(/^(t2i|storyboardSplit|imageUpscale)$/);
      }
    }
  });

  it.each(BUILTIN_TEMPLATES.map(t => [t.id, t] as const))('%s: applying with its own defaults is a no-op on clip config and stays valid', (_id, template) => {
    const resolved = resolveTemplateWithVariables(template, template.defaultValues ?? {});
    const byId = new Map(resolved.nodes.map(n => [n.id, n]));
    for (const original of template.nodes) {
      const after = byId.get(original.id);
      expect(after, `${original.id} vanished after apply`).toBeDefined();
      if (['t2v', 'i2v', 'interpolation', 'reference', 't2i'].includes(original.data.kind)) {
        expect(after!.data.config.duration, `${original.id} duration rewritten by apply-defaults`)
          .toBe(original.data.config.duration);
        expect(after!.data.config.aspectRatio, `${original.id} aspectRatio rewritten by apply-defaults`)
          .toBe(original.data.config.aspectRatio);
      }
      if (original.data.kind === 'videoConcat') {
        expect(after!.data.config.expectedDurationSeconds, `${original.id} concat budget rewritten`)
          .toBe(original.data.config.expectedDurationSeconds);
      }
    }
    const report = validateWorkflowGraph(resolved.nodes, resolved.edges, 'proj-test');
    expect(report.errors, JSON.stringify(report.errors, null, 2)).toHaveLength(0);
  });

  it.each(BUILTIN_TEMPLATES.map(t => [t.id, t] as const))('%s: node positions never overlap', (_id, template) => {
    const seen = new Map<string, string>();
    for (const n of template.nodes) {
      const key = `${n.position.x},${n.position.y}`;
      expect(seen.has(key), `${n.id} overlaps ${seen.get(key)} at ${key}`).toBe(false);
      seen.set(key, n.id);
    }
  });

  it.each(BUILTIN_TEMPLATES.map(t => [t.id, t] as const))('%s: ships sanitized (no runtime state, no stock art)', (_id, template) => {
    for (const n of template.nodes) {
      expect(n.data.result, `${n.id} carries a stale result`).toBeUndefined();
      expect(n.data.runReceipt, `${n.id} carries a stale runReceipt`).toBeUndefined();
      expect(n.data.status ?? 'idle').toBe('idle');
      expect(n.data.config.mediaId, `${n.id} leaks mediaId`).toBeUndefined();
      expect(n.data.config.projectId, `${n.id} leaks projectId`).toBeUndefined();
    }
    const publicDir = resolve(__dirname, '../../public');
    const previewSrcs = [
      template.preview?.src,
      template.preview?.poster,
      template.sampleCharacterOutput?.preview?.src,
      template.sample?.thumbnail?.src,
      template.sample?.preview?.src,
      template.sample?.preview?.poster,
      template.sample?.sampleOutput?.src,
      ...(template.sample?.referenceAssets?.flatMap((a) => [a.media.src, a.media.poster]) ?? []),
      ...(template.sample?.compare?.items?.flatMap((a) => [a.media.src, a.media.poster]) ?? []),
    ].filter((src): src is string => typeof src === 'string' && src.length > 0);
    for (const src of previewSrcs) {
      expect(LEGACY_STOCK_PREVIEW_SRCS.has(src), `${template.id} uses legacy stock ${src}`).toBe(false);
      expect(isLegacyStockPreviewSrc(src), `${template.id} uses flat legacy stock path ${src}`).toBe(false);
      if (src.includes('template-previews/')) {
        expect(template.sample?.metadata.source, `${template.id} references ${src} without live-run metadata`).toBe('flowgraph-live-run');
        expect(src.startsWith(`template-previews/${template.id}/`), `${template.id} asset ${src} must be scoped to its folder`).toBe(true);
        expect(existsSync(resolve(publicDir, src)), `${template.id} missing bundled asset ${src}`).toBe(true);
      }
    }
  });
});
