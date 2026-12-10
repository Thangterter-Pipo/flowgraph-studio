import { node, type FlowEdge, type FlowNode } from './model';
import {
  STANDARD_FLOW_MAX_DURATION_SECONDS,
  STANDARD_FLOW_RECOMMENDED_SECONDS,
  type VideoTemplateValues,
} from './videoTemplateVariables';
import { defaultPreviewForTemplate, isLegacyStockPreviewSrc } from './templatePreviewMedia';
import {
  TEMPLATE_STORAGE_KEY,
  TEMPLATE_BUNDLE_FORMAT,
  attachSampleCharacterOutputToNodes,
  deleteCustomTemplate,
  ensureSampleCharacterOutput,
  exportTemplateToBundleJson,
  importTemplateFromBundleJson,
  inferDurationFormulaFromNodes,
  sanitizeTemplateNodes,
  saveCustomTemplate,
  updateCustomTemplate,
  type ExportedTemplateBundle,
  type SampleCharacterOutputSpec,
  type StandardFlowDurationSpec,
  type TemplatePreviewMedia,
  type TemplateSampleAsset,
  type TemplateSampleAssetRole,
  type TemplateSampleCompare,
  type TemplateSampleCompareMode,
  type TemplateSampleMetadata,
  type TemplateSamplePackage,
  type WorkflowDurationFormulaSpec,
  type WorkflowTemplate,
} from './customTemplateStorage';
import { CHARACTER_AND_SHORT_TEMPLATES } from './builtinTemplates/characterAndShortTemplates';
import { PRODUCTION_WORKFLOW_TEMPLATES } from './builtinTemplates/productionWorkflowTemplates';
import { PRACTICAL_WORKFLOW_TEMPLATES } from './builtinTemplates/practicalWorkflowTemplates';
import { DRAMA_SERIES_WORKFLOW_TEMPLATES } from './builtinTemplates/dramaSeriesWorkflowTemplates';
import { attachBuiltinSampleMedia } from './builtinTemplates/templateSampleMedia';

export {
  TEMPLATE_STORAGE_KEY,
  TEMPLATE_BUNDLE_FORMAT,
  attachSampleCharacterOutputToNodes,
  deleteCustomTemplate,
  ensureSampleCharacterOutput,
  exportTemplateToBundleJson,
  importTemplateFromBundleJson,
  sanitizeTemplateNodes,
  saveCustomTemplate,
  updateCustomTemplate,
  type ExportedTemplateBundle,
  type SampleCharacterOutputSpec,
  type StandardFlowDurationSpec,
  type TemplatePreviewMedia,
  type TemplateSampleAsset,
  type TemplateSampleAssetRole,
  type TemplateSampleCompare,
  type TemplateSampleCompareMode,
  type TemplateSampleMetadata,
  type TemplateSamplePackage,
  type WorkflowDurationFormulaSpec,
  type WorkflowTemplate,
};

// Edge palette — must match wire colors used across the studio.
const W_PROMPT = { stroke: '#9a52f8' };
const W_IMAGE = { stroke: '#4e9fff' };
const W_VIDEO = { stroke: '#3ad39c' };

const edge = (
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  style: { stroke: string },
): FlowEdge => ({
  id,
  source,
  sourceHandle,
  target,
  targetHandle,
  type: 'default',
  animated: false,
  style,
});

export function buildTemplateNodesFromPromptTemplate(
  promptTemplate: string,
  defaults?: VideoTemplateValues,
  templateKind?: WorkflowTemplate['templateKind'],
  sampleCharacterOutput?: SampleCharacterOutputSpec,
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const aspectMatch = defaults?.['tỷ_lệ']?.match(/\b(16:9|9:16|1:1)\b/)?.[1] || '16:9';

  if (templateKind === 'character') {
    const rawNodes: FlowNode[] = [
      node('ctpl-char-p', 'prompt', 80, 160, {
        title: '01 · Công thức Nhân vật',
        config: { prompt: promptTemplate.trim() },
      }),
      node('ctpl-char-img', 't2i', 460, 160, {
        title: '02 · Tạo Nhân vật mẫu (Nano Banana 2)',
        config: {
          model: '🍌 Nano Banana 2',
          aspectRatio: aspectMatch,
          batchCount: '1',
          promptSource: 'Input',
        },
      }),
      node('ctpl-char-out', 'download', 860, 160, {
        title: '03 · Xuất Nhân vật mẫu',
        config: { format: 'Original media', fileName: 'custom-character-sample.png' },
      }),
    ];
    const resolvedNodes = sampleCharacterOutput
      ? attachSampleCharacterOutputToNodes(rawNodes, { ...sampleCharacterOutput, outputNodeId: 'ctpl-char-out' })
      : rawNodes;
    return {
      nodes: resolvedNodes,
      edges: [
        edge('ctpl-char-e1', 'ctpl-char-p', 'prompt', 'ctpl-char-img', 'prompt', W_PROMPT),
        edge('ctpl-char-e2', 'ctpl-char-img', 'image', 'ctpl-char-out', 'media', W_IMAGE),
      ],
    };
  }

  const defaultSec = templateKind === 'video' ? STANDARD_FLOW_RECOMMENDED_SECONDS : 10;
  const secRaw = Number.parseInt(defaults?.['thời_lượng']?.match(/(\d+)/)?.[1] || String(defaultSec), 10);
  const clampedSec = Number.isFinite(secRaw)
    ? Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, secRaw))
    : defaultSec;
  return {
    nodes: [
      node('ctpl-p', 'prompt', 80, 160, {
        title: 'Prompt Mẫu (Biến)',
        config: { prompt: promptTemplate.trim() },
      }),
      node('ctpl-v', 't2v', 460, 160, {
        title: templateKind === 'video' ? `Text to Video (Chuẩn Flow ${clampedSec}s)` : 'Text to Video',
        config: {
          model: 'Omni 1.2 Flash',
          duration: `${clampedSec} seconds`,
          targetResolution: '720p',
          aspectRatio: aspectMatch === '1:1' ? '16:9' : aspectMatch,
        },
      }),
      node('ctpl-out', 'download', 860, 160, {
        title: 'Xuất Video',
        config: { format: 'Original media', fileName: 'custom-video-template' },
      }),
    ],
    edges: [
      edge('ctpl-e1', 'ctpl-p', 'prompt', 'ctpl-v', 'prompt', W_PROMPT),
      edge('ctpl-e2', 'ctpl-v', 'video', 'ctpl-out', 'media', W_VIDEO),
    ],
  };
}

/**
 * Professional built-in catalog: character/short templates plus production-grade
 * multi-stage workflows. Built-ins attach verified live-run samples via
 * `templateSampleMedia.ts`; any template without a sample yet shows an honest
 * neutral empty state and is never backed by stock art.
 */
export const BUILTIN_TEMPLATES: WorkflowTemplate[] = [
  ...CHARACTER_AND_SHORT_TEMPLATES,
  ...PRODUCTION_WORKFLOW_TEMPLATES,
  ...DRAMA_SERIES_WORKFLOW_TEMPLATES,
  ...PRACTICAL_WORKFLOW_TEMPLATES,
].map(attachBuiltinSampleMedia);

export function loadAllTemplates(storage?: Pick<Storage, 'getItem'>): WorkflowTemplate[] {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return BUILTIN_TEMPLATES;
    const raw = s.getItem(TEMPLATE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const custom: WorkflowTemplate[] = [];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const tpl = item as Partial<WorkflowTemplate>;
        if (typeof tpl.id !== 'string' || !tpl.id.trim() || typeof tpl.title !== 'string' || !tpl.title.trim()) {
          continue;
        }
        try {
          const sanitizedNodes = Array.isArray(tpl.nodes) ? sanitizeTemplateNodes(tpl.nodes) : [];
          const validNodeIds = new Set(sanitizedNodes.map((n) => n.id));
          const safeEdges = Array.isArray(tpl.edges)
            ? tpl.edges.filter((e) => e && validNodeIds.has(e.source) && validNodeIds.has(e.target))
            : [];
          const hasLegacyStockPreview = Boolean(
            isLegacyStockPreviewSrc(tpl.preview?.src) || isLegacyStockPreviewSrc(tpl.preview?.poster),
          );
          const preview = (!tpl.preview || hasLegacyStockPreview)
            ? defaultPreviewForTemplate({ ...tpl, nodes: sanitizedNodes })
            : tpl.preview;
          const durationFormula = tpl.durationFormula ?? inferDurationFormulaFromNodes(sanitizedNodes);
          const sampleCharacterOutput = ensureSampleCharacterOutput(
            { ...tpl, nodes: sanitizedNodes, preview },
            preview,
          );
          custom.push({
            ...tpl,
            id: tpl.id,
            title: tpl.title,
            description: typeof tpl.description === 'string' ? tpl.description : '',
            category: 'custom',
            tags: Array.isArray(tpl.tags) ? tpl.tags.filter((t): t is string => typeof t === 'string') : [],
            nodes:
              tpl.templateKind === 'character' && sampleCharacterOutput
                ? attachSampleCharacterOutputToNodes(sanitizedNodes, sampleCharacterOutput)
                : sanitizedNodes,
            edges: safeEdges,
            preview,
            ...(durationFormula ? { durationFormula } : {}),
            ...(sampleCharacterOutput ? { sampleCharacterOutput } : {}),
          });
        } catch {
          // Skip malformed custom item instead of hiding all valid custom templates
        }
      }
    }
    return [...BUILTIN_TEMPLATES, ...custom];
  } catch {
    return BUILTIN_TEMPLATES;
  }
}

export function cloneAsCustomTemplate(
  source: WorkflowTemplate,
  newTitle?: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): WorkflowTemplate {
  const title = newTitle || `${source.title} (Bản sao)`;
  return saveCustomTemplate(
    {
      title,
      description: source.description,
      category: 'custom',
      tags: Array.from(new Set([...source.tags, 'Custom'])),
      nodes: sanitizeTemplateNodes(source.nodes),
      edges: JSON.parse(JSON.stringify(source.edges)),
      preview: source.preview ? { ...source.preview } : defaultPreviewForTemplate(source),
      ...(source.templateKind ? { templateKind: source.templateKind } : {}),
      ...(source.blueprintSections ? { blueprintSections: [...source.blueprintSections] } : {}),
      ...(source.variables ? { variables: [...source.variables] } : {}),
      ...(source.defaultValues ? { defaultValues: { ...source.defaultValues } } : {}),
      ...(source.promptTemplate ? { promptTemplate: source.promptTemplate } : {}),
      ...(source.sampleCharacterOutput
        ? {
            sampleCharacterOutput: {
              ...source.sampleCharacterOutput,
              colorPalette: [...source.sampleCharacterOutput.colorPalette],
              highlights: [...source.sampleCharacterOutput.highlights],
              preview: { ...source.sampleCharacterOutput.preview },
            },
          }
        : {}),
      ...(source.durationSpec ? { durationSpec: { ...source.durationSpec } } : {}),
      ...(source.durationFormula
        ? {
            durationFormula: {
              ...source.durationFormula,
              ...(source.durationFormula.presets
                ? { presets: source.durationFormula.presets.map((p) => ({ ...p })) }
                : {}),
            },
          }
        : {}),
    },
    storage,
  );
}
