import type { FlowEdge, FlowNode } from './model';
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
    .filter((n) => n && typeof n === 'object' && n.data?.kind !== 'preview')
    .map((n) => {
      const config = { ...(n.data?.config || {}) };
      for (const key of TRANSIENT_TEMPLATE_CONFIG_KEYS) {
        delete config[key];
      }
      const nextNode = {
        ...n,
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
    `Nhân vật mẫu: ${sample.characterName}`,
    sample.roleSummary ? `Vai trò: ${sample.roleSummary}` : '',
    sample.visualAppearance ? `Ngoại hình: ${sample.visualAppearance}` : '',
    sample.outputFormat ? `Đầu ra: ${sample.outputFormat}` : '',
    paletteText ? `Bảng màu: ${paletteText}` : '',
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
      'Nhân vật mẫu tùy chỉnh',
    roleSummary:
      existing?.roleSummary?.trim() ||
      template.defaultValues?.['tính_cách']?.trim() ||
      template.description?.trim() ||
      'Công thức tạo nhân vật đồng nhất đa góc nhìn',
    visualAppearance:
      existing?.visualAppearance?.trim() ||
      template.defaultValues?.['ngoại_hình']?.trim() ||
      'Khóa nhận diện khuôn mặt, kiểu tóc, bảng màu và trang phục đặc trưng',
    colorPalette:
      existing?.colorPalette && existing.colorPalette.length >= 3
        ? [...existing.colorPalette]
        : [...DEFAULT_CHARACTER_PALETTE],
    outputFormat:
      existing?.outputFormat?.trim() || 'Bảng Nhân vật mẫu (Character Sheet / Ref 16:9)',
    preview: basePreview,
    ...(outputNodeId ? { outputNodeId } : {}),
    highlights:
      existing?.highlights && existing.highlights.length >= 2
        ? [...existing.highlights]
        : ['Khóa khuôn mặt & trang phục', 'Ảnh nhân vật mẫu đầu ra'],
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
  const subtitle = `Đầu ra nhân vật mẫu: ${sample.characterName} · ${sample.outputFormat}`;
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
  const clipTrimRaw = String(concatNode?.data?.config?.clipDurationsSeconds ?? '').trim();
  const clipTrims = clipTrimRaw
    ? clipTrimRaw
        .split(',')
        .map((s) => Number.parseFloat(s.trim()))
        .filter((v) => Number.isFinite(v) && v > 0)
    : [];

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
      ? `${effectiveShots} cảnh (cắt thông minh) = ${totalSeconds}s`
      : extendNodes.length > 0 && shotCount > 0
        ? `${shotCount} gốc (${baseSeconds}s) + ${extendNodes.length} extend × 4s = ${totalSeconds}s`
        : `${effectiveShots} cảnh × ${secondsPerShot}s = ${totalSeconds}s`;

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

function isTransientRemoteUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function isOversizedInlinePreview(preview?: TemplatePreviewMedia): boolean {
  const srcOversized = Boolean(
    preview?.src &&
      preview.src.startsWith('data:') &&
      preview.src.length > MAX_INLINE_PREVIEW_DATA_URL_CHARS,
  );
  const posterOversized = Boolean(
    preview?.poster &&
      preview.poster.startsWith('data:') &&
      preview.poster.length > MAX_INLINE_PREVIEW_DATA_URL_CHARS,
  );
  return srcOversized || posterOversized;
}

function sanitizePreviewForPersistence(preview?: TemplatePreviewMedia): TemplatePreviewMedia | undefined {
  if (!preview) return undefined;
  const cleanSrc = isTransientRemoteUrl(preview.src) ? '' : preview.src;
  const cleanPoster = isTransientRemoteUrl(preview.poster) ? undefined : preview.poster;
  if (!cleanSrc) return undefined;
  return {
    ...preview,
    src: cleanSrc,
    ...(cleanPoster ? { poster: cleanPoster } : { poster: undefined }),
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
    throw new Error('Không thể lưu mẫu quy trình: bộ nhớ lưu trữ không khả dụng.');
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

    if (hasExplicitPreviewUpdate) {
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
    bumpCaptureEpoch(id);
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
  const portablePreview =
    template.preview && !template.preview.src?.startsWith('idb:') && !isTransientRemoteUrl(template.preview.src)
      ? template.preview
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
      ...(template.sampleCharacterOutput
        ? {
            sampleCharacterOutput: {
              ...template.sampleCharacterOutput,
              preview: portablePreview ?? defaultPreviewForTemplate(template),
            },
          }
        : {}),
      ...(template.durationSpec ? { durationSpec: { ...template.durationSpec } } : {}),
      ...(template.durationFormula ? { durationFormula: { ...template.durationFormula } } : {}),
    },
  };
  return JSON.stringify(bundle, null, 2);
}

export function importTemplateFromBundleJson(
  rawJson: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): WorkflowTemplate {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Tệp mẫu không đúng định dạng JSON hợp lệ.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Nội dung tệp mẫu không hợp lệ.');
  }
  const envelope = parsed as Partial<ExportedTemplateBundle> & Partial<WorkflowTemplate>;
  const candidate =
    envelope.format === TEMPLATE_BUNDLE_FORMAT && envelope.template && typeof envelope.template === 'object'
      ? envelope.template
      : (envelope as Partial<WorkflowTemplate>);

  const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
  if (!title) {
    throw new Error('Tệp mẫu thiếu tên mẫu (title).');
  }
  if (!Array.isArray(candidate.nodes) || candidate.nodes.length === 0) {
    throw new Error('Tệp mẫu phải chứa ít nhất 1 node hợp lệ.');
  }
  const nodes = sanitizeTemplateNodes(candidate.nodes as FlowNode[]);
  if (nodes.length === 0) {
    throw new Error('Không tìm thấy node hợp lệ sau khi chuẩn hóa tệp mẫu.');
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
      ...(candidate.durationSpec ? { durationSpec: candidate.durationSpec } : {}),
      ...(candidate.durationFormula ? { durationFormula: candidate.durationFormula } : {}),
    },
    storage,
  );
}
