import type { FlowEdge, FlowNode } from './model';
import { isSafeMediaDisplayUrl } from '../../shared/security';
import { t } from '../i18n/i18n';
import type {
  TemplateBlueprintSection,
  VideoTemplateValues,
  VideoTemplateVarKey,
} from './videoTemplateVariables';
import {
  captureAndPersistCanvasPreview,
  cleanupTemplatePreviewMedia,
  defaultPreviewForTemplate,
  type TemplatePreviewMedia,
  type TemplateSampleAsset,
  type TemplateSampleAssetRole,
  type TemplateSampleCompare,
  type TemplateSampleCompareMode,
  type TemplateSampleMetadata,
  type TemplateSamplePackage,
} from './templatePreviewMedia';

export type {
  TemplatePreviewMedia,
  TemplateSampleAsset,
  TemplateSampleAssetRole,
  TemplateSampleCompare,
  TemplateSampleCompareMode,
  TemplateSampleMetadata,
  TemplateSamplePackage,
};

export interface SampleCharacterOutputSpec {
  characterName: string;
  roleSummary: string;
  visualAppearance: string;
  colorPalette: readonly string[];
  outputFormat: string;
  preview: TemplatePreviewMedia;
  outputNodeId?: string;
  highlights: readonly string[];
}

export interface StandardFlowDurationSpec {
  seconds: number;
  maxSeconds: number;
  extended: false;
  label: string;
}

export interface WorkflowDurationFormulaPreset {
  label: string;
  totalDuration: string;
  formula: string;
}

export interface WorkflowDurationFormulaSpec {
  mode: 'multi-scene-concat' | 'extend-chain' | 'storyboard-grid' | 'hybrid';
  shotCount: number;
  secondsPerShot: number;
  totalSeconds: number;
  extendStages?: number;
  formulaLabel: string;
  presets?: readonly WorkflowDurationFormulaPreset[];
}

export interface WorkflowTemplate {
  id: string;
  title: string;
  description: string;
  category: 'standard' | 'cinematic' | 'experimental' | 'custom';
  templateKind?: 'character' | 'video' | 'workflow';
  tags: string[];
  nodes: FlowNode[];
  edges: FlowEdge[];
  variables?: VideoTemplateVarKey[];
  defaultValues?: VideoTemplateValues;
  promptTemplate?: string;
  blueprintSections?: readonly TemplateBlueprintSection[];
  preview?: TemplatePreviewMedia;
  sample?: TemplateSamplePackage;
  sampleCharacterOutput?: SampleCharacterOutputSpec;
  durationSpec?: StandardFlowDurationSpec;
  durationFormula?: WorkflowDurationFormulaSpec;
}

export const TEMPLATE_STORAGE_KEY = 'flowgraph.customTemplates.v1';
export const CORRUPTED_TEMPLATES_BACKUP_KEY = 'flowgraph.customTemplates.corrupted.v1';

function getStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

const TRANSIENT_TEMPLATE_CONFIG_KEYS = [
  'signedPreviewUrl',
  'transientUrl',
  'localDataUrl',
  'previewDataUrl',
  'resultUrl',
  'previewUrl',
  'outputUrl',
  'thumbnailUrl',
  'posterUrl',
  'mediaId',
  'projectId',
  'flowStartImageMediaId',
  'flowEndImageMediaId',
  'flowReferenceMediaIds',
  'characterId',
  'flowMode',
  'localOnly',
  'handoffOriginalPrompt',
] as const;

/**
 * Strip runtime receipts, cross-project media identities, and transient signed
 * URLs before persisting or applying a template so templates stay portable and
 * never leak signed CDN URLs or stale provider state across projects.
 */
export function sanitizeTemplateNodes(nodes: readonly FlowNode[]): FlowNode[] {
  const cloned: FlowNode[] = JSON.parse(JSON.stringify(nodes));
  return cloned
    .filter(
      (n) =>
        Boolean(n) &&
        typeof n === 'object' &&
        typeof n.id === 'string' &&
        n.id.trim().length > 0 &&
        Boolean(n.data) &&
        typeof n.data === 'object' &&
        typeof n.data.kind === 'string' &&
        n.data.kind.trim().length > 0 &&
        n.data.kind !== 'preview',
    )
    .map((n) => {
      const config = { ...(n.data?.config || {}) };
      for (const key of TRANSIENT_TEMPLATE_CONFIG_KEYS) {
        delete config[key];
      }
      const pos =
        n.position &&
        typeof n.position === 'object' &&
        typeof n.position.x === 'number' &&
        Number.isFinite(n.position.x) &&
        typeof n.position.y === 'number' &&
        Number.isFinite(n.position.y)
          ? n.position
          : { x: 80, y: 160 };
      const nextNode = {
        ...n,
        position: pos,
        data: {
          ...n.data,
          config,
          status: 'idle' as const,
          result: undefined,
          runReceipt: undefined,
          cacheHit: false,
          errorMessage: undefined,
          errorCode: undefined,
          errorRetryable: undefined,
          diagnosticId: undefined,
        },
      };
      delete (nextNode as { selected?: boolean }).selected;
      return nextNode;
    });
}

export function appendTemplateNodesToGraph(
  existingNodes: readonly FlowNode[],
  existingEdges: readonly FlowEdge[],
  templateNodes: readonly FlowNode[],
  templateEdges: readonly FlowEdge[],
): { nodes: FlowNode[]; edges: FlowEdge[]; appendedNodeIds: string[] } {
  if (existingNodes.length === 0) {
    return {
      nodes: [...templateNodes],
      edges: [...templateEdges],
      appendedNodeIds: templateNodes.map((n) => n.id),
    };
  }
  const existingNodeIds = new Set(existingNodes.map((n) => n.id));
  const existingEdgeIds = new Set(existingEdges.map((e) => e.id));
  const maxX = Math.max(...existingNodes.map((n) => n.position.x));
  const minTplX = templateNodes.length > 0 ? Math.min(...templateNodes.map((n) => n.position.x)) : 0;
  const offsetX = maxX + 480 - minTplX;
  const suffix = Date.now().toString(36).slice(-4);
  const idMap = new Map<string, string>();
  const appendedNodes = templateNodes.map((n) => {
    let nextId = existingNodeIds.has(n.id) ? `${n.id}_${suffix}` : n.id;
    let counter = 2;
    while (existingNodeIds.has(nextId)) {
      nextId = `${n.id}_${suffix}_${counter++}`;
    }
    existingNodeIds.add(nextId);
    idMap.set(n.id, nextId);
    return {
      ...n,
      id: nextId,
      position: { x: Math.round(n.position.x + offsetX), y: n.position.y },
    };
  });
  const appendedEdges = templateEdges.map((e) => {
    let nextEdgeId = existingEdgeIds.has(e.id) ? `${e.id}_${suffix}` : e.id;
    let counter = 2;
    while (existingEdgeIds.has(nextEdgeId)) {
      nextEdgeId = `${e.id}_${suffix}_${counter++}`;
    }
    existingEdgeIds.add(nextEdgeId);
    return {
      ...e,
      id: nextEdgeId,
      source: idMap.get(e.source) ?? e.source,
      target: idMap.get(e.target) ?? e.target,
    };
  });
  return {
    nodes: appendedNodes,
    edges: appendedEdges,
    appendedNodeIds: appendedNodes.map((n) => n.id),
  };
}

function sanitizeTemplateEdges(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): FlowEdge[] {
  const validNodeIds = new Set(nodes.map((n) => n.id));
  const rawEdges: FlowEdge[] = Array.isArray(edges) ? JSON.parse(JSON.stringify(edges)) : [];
  return rawEdges.filter((e) => e && validNodeIds.has(e.source) && validNodeIds.has(e.target));
}

function readCustomTemplatesSafe(s: Pick<Storage, 'getItem' | 'setItem'>): WorkflowTemplate[] {
  const raw = s.getItem(TEMPLATE_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is WorkflowTemplate =>
          Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string'),
      );
    }
  } catch {
    // Fall through to backup & reset
  }
  try {
    s.setItem(
      CORRUPTED_TEMPLATES_BACKUP_KEY,
      JSON.stringify({ backedUpAt: new Date().toISOString(), raw }),
    );
  } catch {
    // Best-effort backup
  }
  return [];
}

const DEFAULT_CHARACTER_PALETTE: readonly string[] = [
  '#356BE6',
  '#F59E0B',
  '#1E293B',
  '#E2E8F0',
  '#F8FAFC',
];

function findPreferredCharacterOutputNodeId(nodes: readonly FlowNode[], preferredId?: string): string | undefined {
  if (preferredId && nodes.some((n) => n.id === preferredId)) return preferredId;
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (nodes[i].data?.kind === 'download') return nodes[i].id;
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (nodes[i].data?.kind === 't2i') return nodes[i].id;
  }
  return nodes[nodes.length - 1]?.id;
}

export function formatSampleCharacterOutputSummary(sample: SampleCharacterOutputSpec): string {
  const paletteText = sample.colorPalette.slice(0, 5).join(', ');
  return [
    t('Nhân vật mẫu: {name}', 'Sample character: {name}', { name: sample.characterName }),
    sample.roleSummary ? t('Vai trò: {role}', 'Role: {role}', { role: sample.roleSummary }) : '',
    sample.visualAppearance
      ? t('Ngoại hình: {appearance}', 'Appearance: {appearance}', { appearance: sample.visualAppearance })
      : '',
    sample.outputFormat ? t('Đầu ra: {format}', 'Output: {format}', { format: sample.outputFormat }) : '',
    paletteText ? t('Bảng màu: {palette}', 'Color palette: {palette}', { palette: paletteText }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function ensureSampleCharacterOutput(
  template: {
    title?: string;
    description?: string;
    templateKind?: 'character' | 'video' | 'workflow';
    nodes?: readonly FlowNode[];
    defaultValues?: VideoTemplateValues;
    preview?: TemplatePreviewMedia;
    sampleCharacterOutput?: SampleCharacterOutputSpec;
  },
  fallbackPreview?: TemplatePreviewMedia,
): SampleCharacterOutputSpec | undefined {
  if (template.templateKind !== 'character') return template.sampleCharacterOutput;
  const nodes = template.nodes ?? [];
  const nonEmptySamplePreview = template.sampleCharacterOutput?.preview?.src
    ? template.sampleCharacterOutput.preview
    : undefined;
  const nonEmptyTemplatePreview = template.preview?.src ? template.preview : undefined;
  const nonEmptyFallback = fallbackPreview?.src ? fallbackPreview : undefined;
  const basePreview =
    nonEmptySamplePreview ??
    nonEmptyTemplatePreview ??
    nonEmptyFallback ??
    template.sampleCharacterOutput?.preview ??
    template.preview ??
    fallbackPreview ??
    defaultPreviewForTemplate({
      title: template.title,
      templateKind: 'character',
      nodes,
    });
  const outputNodeId = findPreferredCharacterOutputNodeId(
    nodes,
    template.sampleCharacterOutput?.outputNodeId,
  );
  const existing = template.sampleCharacterOutput;
  return {
    characterName:
      existing?.characterName?.trim() ||
      template.defaultValues?.['nhân_vật']?.trim() ||
      template.title?.trim() ||
      t('Nhân vật mẫu tùy chỉnh', 'Custom sample character'),
    roleSummary:
      existing?.roleSummary?.trim() ||
      template.defaultValues?.['tính_cách']?.trim() ||
      template.description?.trim() ||
      t('Công thức tạo nhân vật đồng nhất đa góc nhìn', 'Multi-angle consistent character recipe'),
    visualAppearance:
      existing?.visualAppearance?.trim() ||
      template.defaultValues?.['ngoại_hình']?.trim() ||
      t(
        'Khóa nhận diện khuôn mặt, kiểu tóc, bảng màu và trang phục đặc trưng',
        'Locks face identity, hairstyle, color palette, and signature wardrobe',
      ),
    colorPalette:
      existing?.colorPalette && existing.colorPalette.length >= 3
        ? [...existing.colorPalette]
        : [...DEFAULT_CHARACTER_PALETTE],
    outputFormat:
      existing?.outputFormat?.trim() ||
      t('Bảng Nhân vật mẫu (Character Sheet / Ref 16:9)', 'Sample Character Sheet (Character Sheet / Ref 16:9)'),
    preview: basePreview,
    ...(outputNodeId ? { outputNodeId } : {}),
    highlights:
      existing?.highlights && existing.highlights.length >= 2
        ? [...existing.highlights]
        : [
            t('Khóa khuôn mặt & trang phục', 'Locks face & wardrobe'),
            t('Ảnh nhân vật mẫu đầu ra', 'Sample character output image'),
          ],
  };
}

export function attachSampleCharacterOutputToNodes(
  nodes: readonly FlowNode[],
  sample?: SampleCharacterOutputSpec,
): FlowNode[] {
  if (!sample || nodes.length === 0) return nodes.map((n) => n);
  const targetId = findPreferredCharacterOutputNodeId(nodes, sample.outputNodeId);
  if (!targetId) return nodes.map((n) => n);
  const summary = formatSampleCharacterOutputSummary(sample);
  const subtitle = t('Đầu ra nhân vật mẫu: {name} · {format}', 'Sample character output: {name} · {format}', {
    name: sample.characterName,
    format: sample.outputFormat,
  });
  return nodes.map((n) => {
    if (n.id !== targetId) return n;
    return {
      ...n,
      data: {
        ...n.data,
        subtitle,
        config: {
          ...(n.data?.config || {}),
          sampleCharacterName: sample.characterName,
          sampleCharacterOutput: summary,
        },
      },
    };
  });
}

const captureEpochById = new Map<string, number>();

function bumpCaptureEpoch(id: string): number {
  const next = (captureEpochById.get(id) ?? 0) + 1;
  captureEpochById.set(id, next);
  return next;
}

function isKeyReferencedInTemplates(
  custom: readonly WorkflowTemplate[],
  key: string,
  ignoreId?: string,
): boolean {
  if (!key.startsWith('idb:')) return false;
  return custom.some((tpl) => {
    if (ignoreId && tpl.id === ignoreId) return false;
    const samplePreview = tpl.sampleCharacterOutput?.preview;
    return (
      tpl.preview?.src === key ||
      tpl.preview?.poster === key ||
      samplePreview?.src === key ||
      samplePreview?.poster === key
    );
  });
}

function cleanupUnreferencedPreviewKeys(
  custom: readonly WorkflowTemplate[],
  preview?: TemplatePreviewMedia,
): void {
  if (!preview) return;
  const dropSrc = Boolean(preview.src && !isKeyReferencedInTemplates(custom, preview.src));
  const dropPoster = Boolean(preview.poster && !isKeyReferencedInTemplates(custom, preview.poster));
  if (!dropSrc && !dropPoster) return;
  if (dropSrc && (!preview.poster || dropPoster)) {
    void cleanupTemplatePreviewMedia(preview).catch(() => {});
    return;
  }
  const toDelete: TemplatePreviewMedia = {
    ...preview,
    src: dropSrc ? preview.src : '',
    poster: dropPoster ? preview.poster : undefined,
  };
  void cleanupTemplatePreviewMedia(toDelete).catch(() => {});
}

function notifyCustomTemplatesUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('flowgraph:custom-templates-updated'));
  }
}

const VIDEO_SHOT_NODE_KINDS = new Set(['t2v', 'i2v', 'interpolation', 'reference']);

export function parseClipDurationsArray(
  raw: unknown,
  maxClipSec = 15,
  expectedCount?: number,
): number[] | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  let items: unknown[] | null = null;
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      items = Array.isArray(parsed) ? parsed : null;
    } catch {
      return undefined;
    }
  } else {
    items = trimmed.split(',').map((s) => s.trim());
  }
  if (!items || items.length === 0) return undefined;
  if (expectedCount !== undefined && Number.isFinite(expectedCount) && expectedCount > 0 && items.length !== expectedCount) {
    return undefined;
  }
  const nums: number[] = [];
  for (const item of items) {
    const sec =
      typeof item === 'number'
        ? item
        : typeof item === 'string' && item.trim() !== ''
          ? Number(item)
          : Number.NaN;
    if (!Number.isFinite(sec) || sec < 0.5 || sec > maxClipSec) return undefined;
    nums.push(sec);
  }
  return nums;
}

export function inferDurationFormulaFromNodes(
  nodes: readonly FlowNode[],
): WorkflowDurationFormulaSpec | undefined {
  const shotNodes = nodes.filter((n) => VIDEO_SHOT_NODE_KINDS.has(n.data?.kind));
  const extendNodes = nodes.filter((n) => n.data?.kind === 'extend');
  const shotCount = shotNodes.length;
  if (shotCount === 0 && extendNodes.length === 0) return undefined;

  const parseSec = (node: FlowNode): number => {
    const raw = String(node.data?.config?.duration ?? '');
    const m = raw.match(/(\d+)/);
    const parsed = m ? Number.parseInt(m[1], 10) : 8;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 8;
  };
  const concatNode = nodes.find((n) => n.data?.kind === 'videoConcat');
  const clipTrims = parseClipDurationsArray(
    concatNode?.data?.config?.clipDurationsSeconds,
    15,
    shotNodes.length,
  ) ?? [];

  const baseSeconds = shotNodes.reduce((sum, n) => sum + parseSec(n), 0);
  const extendSeconds = extendNodes.length * 4;
  const rawTotal = baseSeconds + extendSeconds;
  const totalSeconds =
    clipTrims.length > 0 && clipTrims.length === shotNodes.length
      ? Math.round(clipTrims.reduce((sum, v) => sum + v, 0))
      : rawTotal;
  const effectiveShots = Math.max(1, shotCount || extendNodes.length);
  const secondsPerShot = Math.max(
    1,
    Math.round((shotCount > 0 ? baseSeconds / shotCount : 4)),
  );
  const hasConcat = Boolean(concatNode);
  const hasStoryboard = nodes.some((n) => n.data?.kind === 'storyboardSplit');
  const mode: WorkflowDurationFormulaSpec['mode'] = hasStoryboard
    ? 'storyboard-grid'
    : extendNodes.length > 0
      ? 'extend-chain'
      : hasConcat
        ? 'multi-scene-concat'
        : 'hybrid';

  const formulaLabel =
    clipTrims.length > 0 && clipTrims.length === shotNodes.length
      ? t('{shots} cảnh (cắt thông minh) = {total}s', '{shots} scenes (smart trim) = {total}s', {
          shots: effectiveShots,
          total: totalSeconds,
        })
      : extendNodes.length > 0 && shotCount > 0
        ? t(
            '{shots} gốc ({base}s) + {ext} extend × 4s = {total}s',
            '{shots} base ({base}s) + {ext} extend × 4s = {total}s',
            {
              shots: shotCount,
              base: baseSeconds,
              ext: extendNodes.length,
              total: totalSeconds,
            },
          )
        : t('{shots} cảnh × {per}s = {total}s', '{shots} scenes × {per}s = {total}s', {
            shots: effectiveShots,
            per: secondsPerShot,
            total: totalSeconds,
          });

  return {
    mode,
    shotCount: effectiveShots,
    secondsPerShot,
    totalSeconds,
    ...(extendNodes.length > 0 ? { extendStages: extendNodes.length } : {}),
    formulaLabel,
  };
}

const MAX_INLINE_PREVIEW_DATA_URL_CHARS = 64_000;

function isSafeStoredPreviewUrl(url: string | undefined, allowIdb: boolean): boolean {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  if (!trimmed) return false;
  if (trimmed.startsWith('idb:')) {
    return allowIdb && trimmed.length > 4 && !/\s/.test(trimmed);
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('blob:')) return false;
  if (trimmed.startsWith('data:')) return isSafeMediaDisplayUrl(trimmed);
  return (
    trimmed.startsWith('./') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//') && isSafeMediaDisplayUrl(trimmed)) ||
    (/^[a-z0-9_./-]+$/i.test(trimmed) && !trimmed.includes('..'))
  );
}

function isOversizedInlinePreview(preview?: TemplatePreviewMedia): boolean {
  const srcLen = preview?.src && preview.src.startsWith('data:') ? preview.src.length : 0;
  const posterLen = preview?.poster && preview.poster.startsWith('data:') ? preview.poster.length : 0;
  return srcLen + posterLen > MAX_INLINE_PREVIEW_DATA_URL_CHARS;
}

function sanitizePreviewForPersistence(
  preview?: TemplatePreviewMedia,
  allowIdb = true,
): TemplatePreviewMedia | undefined {
  if (!preview || typeof preview !== 'object') return undefined;
  const cleanSrc = isSafeStoredPreviewUrl(preview.src, allowIdb) ? preview.src.trim() : '';
  if (!cleanSrc) return undefined;
  const cleanPoster = isSafeStoredPreviewUrl(preview.poster, allowIdb)
    ? preview.poster!.trim()
    : undefined;
  return {
    kind: preview.kind === 'video' ? 'video' : 'image',
    src: cleanSrc,
    ...(cleanPoster ? { poster: cleanPoster } : {}),
    alt: typeof preview.alt === 'string' ? preview.alt : '',
    ...(preview.aspect === '16/9' || preview.aspect === '9/16' || preview.aspect === '1/1'
      ? { aspect: preview.aspect }
      : {}),
  };
}

function buildCaptureCandidateNodes(
  nodes: readonly FlowNode[],
  title: string,
  oversizedPreview?: TemplatePreviewMedia,
): readonly FlowNode[] {
  if (!oversizedPreview?.src) return nodes;
  return [
    ...nodes,
    {
      id: '__explicit_preview__',
      type: 'flowNode',
      position: { x: 0, y: 0 },
      data: {
        kind: oversizedPreview.kind === 'video' ? 't2v' : 't2i',
        title,
        subtitle: '',
        tone: 'blue',
        config: {},
        status: 'idle',
        result: {
          type: oversizedPreview.kind,
          previewUrl: oversizedPreview.src,
        },
      },
    } as FlowNode,
  ];
}

export function saveCustomTemplate(
  template: Omit<WorkflowTemplate, 'id'>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): WorkflowTemplate {
  const s = getStorage(storage);
  if (!s) {
    throw new Error(
      t(
        'Không thể lưu mẫu quy trình: bộ nhớ lưu trữ không khả dụng.',
        'Unable to save workflow template: local storage is unavailable.',
      ),
    );
  }
  const id = `custom-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const captureEpoch = bumpCaptureEpoch(id);
  const cleanInputPreview = sanitizePreviewForPersistence(template.preview);
  const cleanSamplePreview = sanitizePreviewForPersistence(template.sampleCharacterOutput?.preview);
  const oversizedExplicitPreview = isOversizedInlinePreview(cleanInputPreview)
    ? cleanInputPreview
    : isOversizedInlinePreview(cleanSamplePreview)
      ? cleanSamplePreview
      : undefined;
  const safeExplicitPreview =
    cleanInputPreview && !isOversizedInlinePreview(cleanInputPreview) ? cleanInputPreview : undefined;
  const preview = safeExplicitPreview ?? defaultPreviewForTemplate(template);
  const safeInputSample =
    template.sampleCharacterOutput &&
    (!cleanSamplePreview || isOversizedInlinePreview(cleanSamplePreview))
      ? { ...template.sampleCharacterOutput, preview }
      : template.sampleCharacterOutput;
  const sanitizedBaseNodes = sanitizeTemplateNodes(template.nodes);
  const sanitizedEdges = sanitizeTemplateEdges(sanitizedBaseNodes, template.edges);
  const durationFormula =
    !template.templateKind || template.templateKind === 'workflow'
      ? (template.durationFormula ?? inferDurationFormulaFromNodes(sanitizedBaseNodes))
      : template.durationFormula;
  const sampleCharacterOutput = ensureSampleCharacterOutput(
    { ...template, sampleCharacterOutput: safeInputSample, nodes: sanitizedBaseNodes, preview },
    preview,
  );
  const sanitizedNodes =
    template.templateKind === 'character' && sampleCharacterOutput
      ? attachSampleCharacterOutputToNodes(sanitizedBaseNodes, sampleCharacterOutput)
      : sanitizedBaseNodes;
  const newTpl: WorkflowTemplate = {
    ...template,
    nodes: sanitizedNodes,
    edges: sanitizedEdges,
    id,
    category: 'custom',
    tags: Array.isArray(template.tags) ? [...template.tags] : [],
    preview,
    ...(durationFormula ? { durationFormula } : {}),
    ...(sampleCharacterOutput ? { sampleCharacterOutput } : {}),
  };
  try {
    const custom = readCustomTemplatesSafe(s);
    custom.unshift(newTpl);
    s.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(custom));
    notifyCustomTemplatesUpdated();
  } catch (err) {
    captureEpochById.delete(id);
    console.warn('Failed to save custom template:', err);
    throw err instanceof Error ? err : new Error(String(err));
  }
  if (!safeExplicitPreview?.src) {
    const nodesForCapture = buildCaptureCandidateNodes(
      template.nodes,
      template.title,
      oversizedExplicitPreview,
    );
    if (nodesForCapture.length > 0) {
      void captureAndPersistCanvasPreview(nodesForCapture, template.title, template.edges)
        .then((captured) => {
          if (!captured?.src) return;
          if (captureEpochById.get(id) !== captureEpoch) {
            void cleanupTemplatePreviewMedia(captured).catch(() => {});
            return;
          }
          const updated = updateCustomTemplate(id, { preview: captured }, storage);
          if (!updated) {
            void cleanupTemplatePreviewMedia(captured).catch(() => {});
          }
        })
        .catch(() => {});
    }
  }
  return newTpl;
}

export function updateCustomTemplate(
  id: string,
  updates: Partial<Omit<WorkflowTemplate, 'id'>>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): WorkflowTemplate | null {
  const s = getStorage(storage);
  if (!s) return null;
  try {
    const custom = readCustomTemplatesSafe(s);
    const index = custom.findIndex((t) => t.id === id);
    if (index === -1) return null;

    const previous = custom[index];
    const hasExplicitPreviewUpdate = Object.prototype.hasOwnProperty.call(updates, 'preview');
    const cleanUpdatePreview = hasExplicitPreviewUpdate
      ? sanitizePreviewForPersistence(updates.preview)
      : undefined;
    const cleanSampleUpdatePreview = updates.sampleCharacterOutput?.preview
      ? sanitizePreviewForPersistence(updates.sampleCharacterOutput.preview)
      : undefined;
    const oversizedUpdatePreview = isOversizedInlinePreview(cleanUpdatePreview)
      ? cleanUpdatePreview
      : isOversizedInlinePreview(cleanSampleUpdatePreview)
        ? cleanSampleUpdatePreview
        : undefined;

    const nextNodes = updates.nodes ? sanitizeTemplateNodes(updates.nodes) : previous.nodes;
    const nextEdges = updates.edges
      ? sanitizeTemplateEdges(nextNodes, updates.edges)
      : updates.nodes
        ? sanitizeTemplateEdges(nextNodes, previous.edges)
        : previous.edges;

    const resolvedPreview = hasExplicitPreviewUpdate
      ? oversizedUpdatePreview
        ? defaultPreviewForTemplate(previous)
        : (cleanUpdatePreview ?? defaultPreviewForTemplate({ ...previous, ...updates, nodes: nextNodes }))
      : previous.preview;

    const sanitizedUpdates: Partial<Omit<WorkflowTemplate, 'id'>> = {
      ...updates,
      category: 'custom',
      preview: resolvedPreview,
      nodes: nextNodes,
      edges: nextEdges,
    };

    if (updates.sampleCharacterOutput) {
      const samplePreview =
        cleanSampleUpdatePreview && !isOversizedInlinePreview(cleanSampleUpdatePreview)
          ? cleanSampleUpdatePreview
          : resolvedPreview;
      sanitizedUpdates.sampleCharacterOutput = {
        ...updates.sampleCharacterOutput,
        ...(samplePreview ? { preview: samplePreview } : {}),
      };
    } else if (hasExplicitPreviewUpdate && previous.sampleCharacterOutput && resolvedPreview) {
      sanitizedUpdates.sampleCharacterOutput = {
        ...previous.sampleCharacterOutput,
        preview: resolvedPreview,
      };
    }

    const nextKind = updates.templateKind ?? previous.templateKind;
    if (!Object.prototype.hasOwnProperty.call(updates, 'durationFormula')) {
      if (nextKind && nextKind !== 'workflow') {
        sanitizedUpdates.durationFormula = undefined;
      } else if (updates.nodes || updates.templateKind) {
        sanitizedUpdates.durationFormula = inferDurationFormulaFromNodes(nextNodes);
      }
    }

    if (hasExplicitPreviewUpdate || updates.nodes || updates.edges) {
      bumpCaptureEpoch(id);
    }

    const mergedCandidate: WorkflowTemplate = {
      ...previous,
      ...sanitizedUpdates,
      id, // id bất biến
      category: 'custom',
    };
    if (mergedCandidate.templateKind !== 'character') {
      delete mergedCandidate.sampleCharacterOutput;
    }
    const nextSampleOutput = ensureSampleCharacterOutput(mergedCandidate, mergedCandidate.preview);
    const updated: WorkflowTemplate = {
      ...mergedCandidate,
      ...(nextSampleOutput
        ? {
            sampleCharacterOutput: nextSampleOutput,
            nodes: attachSampleCharacterOutputToNodes(mergedCandidate.nodes, nextSampleOutput),
          }
        : {}),
    };
    custom[index] = updated;
    s.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(custom));
    notifyCustomTemplatesUpdated();

    if (oversizedUpdatePreview?.src) {
      const epoch = bumpCaptureEpoch(id);
      const nodesForCapture = buildCaptureCandidateNodes(
        updates.nodes ?? previous.nodes,
        updated.title,
        oversizedUpdatePreview,
      );
      void captureAndPersistCanvasPreview(nodesForCapture, updated.title, updates.edges ?? previous.edges)
        .then((captured) => {
          if (!captured?.src) return;
          if (captureEpochById.get(id) !== epoch) {
            void cleanupTemplatePreviewMedia(captured).catch(() => {});
            return;
          }
          const applied = updateCustomTemplate(id, { preview: captured }, storage);
          if (!applied) void cleanupTemplatePreviewMedia(captured).catch(() => {});
        })
        .catch(() => {});
    }

    cleanupUnreferencedPreviewKeys(custom, previous.preview);
    if (previous.sampleCharacterOutput?.preview) {
      cleanupUnreferencedPreviewKeys(custom, previous.sampleCharacterOutput.preview);
    }

    return updated;
  } catch (err) {
    console.warn('Failed to update custom template:', err);
    return null;
  }
}

export function deleteCustomTemplate(
  id: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  const s = getStorage(storage);
  if (!s) return false;
  try {
    const custom = readCustomTemplatesSafe(s);
    const removed = custom.find((t) => t.id === id);
    if (!removed) return false;
    captureEpochById.delete(id);
    const filtered = custom.filter((t) => t.id !== id);
    s.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(filtered));
    notifyCustomTemplatesUpdated();
    cleanupUnreferencedPreviewKeys(filtered, removed.preview);
    if (removed.sampleCharacterOutput?.preview) {
      cleanupUnreferencedPreviewKeys(filtered, removed.sampleCharacterOutput.preview);
    }
    return true;
  } catch {
    return false;
  }
}

export const TEMPLATE_BUNDLE_FORMAT = 'flowgraph.template.v1' as const;

export interface ExportedTemplateBundle {
  format: typeof TEMPLATE_BUNDLE_FORMAT;
  exportedAt: string;
  template: Omit<WorkflowTemplate, 'id' | 'sample'>;
}

export function exportTemplateToBundleJson(template: WorkflowTemplate): string {
  const sanitizedNodes = sanitizeTemplateNodes(template.nodes);
  const sanitizedEdges = sanitizeTemplateEdges(sanitizedNodes, template.edges);
  const portablePreview = sanitizePreviewForPersistence(template.preview, false);
  const portableSamplePreview = template.sampleCharacterOutput
    ? sanitizePreviewForPersistence(template.sampleCharacterOutput.preview, false) ??
      portablePreview ??
      defaultPreviewForTemplate(template)
    : undefined;
  const bundle: ExportedTemplateBundle = {
    format: TEMPLATE_BUNDLE_FORMAT,
    exportedAt: new Date().toISOString(),
    template: {
      title: template.title,
      description: template.description || '',
      category: 'custom',
      ...(template.templateKind ? { templateKind: template.templateKind } : {}),
      tags: Array.isArray(template.tags) ? [...template.tags] : [],
      nodes: sanitizedNodes,
      edges: sanitizedEdges,
      ...(portablePreview ? { preview: portablePreview } : {}),
      ...(template.blueprintSections ? { blueprintSections: [...template.blueprintSections] } : {}),
      ...(template.variables ? { variables: [...template.variables] } : {}),
      ...(template.defaultValues ? { defaultValues: { ...template.defaultValues } } : {}),
      ...(template.promptTemplate ? { promptTemplate: template.promptTemplate } : {}),
      ...(template.sampleCharacterOutput && portableSamplePreview
        ? {
            sampleCharacterOutput: {
              ...template.sampleCharacterOutput,
              preview: portableSamplePreview,
            },
          }
        : {}),
      ...(template.durationSpec ? { durationSpec: { ...template.durationSpec } } : {}),
      ...(template.durationFormula ? { durationFormula: { ...template.durationFormula } } : {}),
    },
  };
  return JSON.stringify(bundle, null, 2);
}

function validateImportedDurationSpec(raw: unknown): StandardFlowDurationSpec | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.seconds !== 'number' ||
    !Number.isFinite(obj.seconds) ||
    typeof obj.maxSeconds !== 'number' ||
    !Number.isFinite(obj.maxSeconds) ||
    typeof obj.label !== 'string'
  ) {
    return undefined;
  }
  return {
    seconds: obj.seconds,
    maxSeconds: obj.maxSeconds,
    extended: false,
    label: obj.label,
  };
}

function validateImportedDurationFormula(raw: unknown): WorkflowDurationFormulaSpec | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const mode =
    obj.mode === 'multi-scene-concat' ||
    obj.mode === 'extend-chain' ||
    obj.mode === 'storyboard-grid' ||
    obj.mode === 'hybrid'
      ? obj.mode
      : null;
  if (
    !mode ||
    typeof obj.shotCount !== 'number' ||
    !Number.isFinite(obj.shotCount) ||
    typeof obj.secondsPerShot !== 'number' ||
    !Number.isFinite(obj.secondsPerShot) ||
    typeof obj.totalSeconds !== 'number' ||
    !Number.isFinite(obj.totalSeconds) ||
    typeof obj.formulaLabel !== 'string'
  ) {
    return undefined;
  }
  const presets = Array.isArray(obj.presets)
    ? obj.presets.filter(
        (p): p is WorkflowDurationFormulaPreset =>
          Boolean(p) &&
          typeof p === 'object' &&
          !Array.isArray(p) &&
          typeof (p as WorkflowDurationFormulaPreset).label === 'string' &&
          typeof (p as WorkflowDurationFormulaPreset).totalDuration === 'string' &&
          typeof (p as WorkflowDurationFormulaPreset).formula === 'string',
      )
    : undefined;
  return {
    mode,
    shotCount: obj.shotCount,
    secondsPerShot: obj.secondsPerShot,
    totalSeconds: obj.totalSeconds,
    ...(typeof obj.extendStages === 'number' && Number.isFinite(obj.extendStages)
      ? { extendStages: obj.extendStages }
      : {}),
    formulaLabel: obj.formulaLabel,
    ...(presets && presets.length > 0 ? { presets } : {}),
  };
}

function sanitizeImportedSampleCharacterOutput(
  raw: unknown,
  fallbackPreview?: TemplatePreviewMedia,
): SampleCharacterOutputSpec | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const characterName = typeof obj.characterName === 'string' ? obj.characterName.trim() : '';
  if (!characterName) return undefined;
  const safeColors = Array.isArray(obj.colorPalette)
    ? obj.colorPalette.filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c.trim()))
    : [];
  const samplePreview =
    sanitizePreviewForPersistence(obj.preview as TemplatePreviewMedia | undefined, false) ?? fallbackPreview;
  if (!samplePreview) return undefined;
  return {
    characterName,
    roleSummary: typeof obj.roleSummary === 'string' ? obj.roleSummary : '',
    visualAppearance: typeof obj.visualAppearance === 'string' ? obj.visualAppearance : '',
    colorPalette: safeColors.length > 0 ? safeColors : DEFAULT_CHARACTER_PALETTE,
    outputFormat: typeof obj.outputFormat === 'string' ? obj.outputFormat : '',
    preview: samplePreview,
    ...(typeof obj.outputNodeId === 'string' && obj.outputNodeId.trim()
      ? { outputNodeId: obj.outputNodeId.trim() }
      : {}),
    highlights: Array.isArray(obj.highlights)
      ? obj.highlights.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
      : [],
  };
}

export function importTemplateFromBundleJson(
  rawJson: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): WorkflowTemplate {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error(t('Tệp mẫu không đúng định dạng JSON hợp lệ.', 'Template file is not valid JSON.'));
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(t('Nội dung tệp mẫu không hợp lệ.', 'Invalid template file contents.'));
  }
  const envelope = parsed as Partial<ExportedTemplateBundle> & Partial<WorkflowTemplate>;
  const candidate =
    envelope.format === TEMPLATE_BUNDLE_FORMAT && envelope.template && typeof envelope.template === 'object'
      ? envelope.template
      : (envelope as Partial<WorkflowTemplate>);

  const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
  if (!title) {
    throw new Error(t('Tệp mẫu thiếu tên mẫu (title).', 'Template file is missing a title.'));
  }
  if (!Array.isArray(candidate.nodes) || candidate.nodes.length === 0) {
    throw new Error(t('Tệp mẫu phải chứa ít nhất 1 node hợp lệ.', 'Template file must contain at least 1 valid node.'));
  }
  const nodes = sanitizeTemplateNodes(candidate.nodes as FlowNode[]);
  if (nodes.length === 0) {
    throw new Error(
      t(
        'Không tìm thấy node hợp lệ sau khi chuẩn hóa tệp mẫu.',
        'No valid nodes found after sanitizing the template file.',
      ),
    );
  }
  const edges = sanitizeTemplateEdges(nodes, Array.isArray(candidate.edges) ? (candidate.edges as FlowEdge[]) : []);
  const rawDefaults =
    candidate.defaultValues && typeof candidate.defaultValues === 'object' && !Array.isArray(candidate.defaultValues)
      ? Object.fromEntries(
          Object.entries(candidate.defaultValues).filter(([, v]) => typeof v === 'string'),
        )
      : undefined;
  const kind: WorkflowTemplate['templateKind'] =
    candidate.templateKind === 'character' || candidate.templateKind === 'video' || candidate.templateKind === 'workflow'
      ? candidate.templateKind
      : nodes.some((n) => VIDEO_SHOT_NODE_KINDS.has(n.data?.kind))
        ? nodes.filter((n) => VIDEO_SHOT_NODE_KINDS.has(n.data?.kind)).length === 1 && !nodes.some((n) => n.data?.kind === 'videoConcat' || n.data?.kind === 'extend')
          ? 'video'
          : 'workflow'
        : 'workflow';

  const safePreview = sanitizePreviewForPersistence(candidate.preview, false);
  const safeBlueprintSections = Array.isArray(candidate.blueprintSections)
    ? candidate.blueprintSections.filter(
        (s): s is TemplateBlueprintSection =>
          Boolean(s) &&
          typeof s === 'object' &&
          !Array.isArray(s) &&
          typeof s.title === 'string' &&
          typeof s.detail === 'string',
      )
    : undefined;
  const safeSampleCharacter = sanitizeImportedSampleCharacterOutput(
    candidate.sampleCharacterOutput,
    safePreview ?? defaultPreviewForTemplate({ title, templateKind: kind, nodes }),
  );
  const safeDurationSpec = validateImportedDurationSpec(candidate.durationSpec);
  const safeDurationFormula = validateImportedDurationFormula(candidate.durationFormula);

  return saveCustomTemplate(
    {
      title,
      description: typeof candidate.description === 'string' ? candidate.description : '',
      category: 'custom',
      templateKind: kind,
      tags: Array.isArray(candidate.tags)
        ? candidate.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 12)
        : ['Imported'],
      nodes,
      edges,
      ...(safePreview ? { preview: safePreview } : {}),
      ...(safeBlueprintSections && safeBlueprintSections.length > 0
        ? { blueprintSections: safeBlueprintSections }
        : {}),
      ...(Array.isArray(candidate.variables)
        ? {
            variables: candidate.variables.filter(
              (v): v is VideoTemplateVarKey => typeof v === 'string' && v.trim().length > 0,
            ),
          }
        : {}),
      ...(rawDefaults && Object.keys(rawDefaults).length > 0 ? { defaultValues: rawDefaults } : {}),
      ...(typeof candidate.promptTemplate === 'string' && candidate.promptTemplate.trim()
        ? { promptTemplate: candidate.promptTemplate }
        : {}),
      ...(safeSampleCharacter ? { sampleCharacterOutput: safeSampleCharacter } : {}),
      ...(safeDurationSpec ? { durationSpec: safeDurationSpec } : {}),
      ...(safeDurationFormula ? { durationFormula: safeDurationFormula } : {}),
    },
    storage,
  );
}
