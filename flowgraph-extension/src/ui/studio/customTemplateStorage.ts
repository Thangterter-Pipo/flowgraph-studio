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
] as const;

/**
 * Strip runtime receipts, cross-project media identities, and transient signed
 * URLs before persisting or applying a template so templates stay portable and
 * never leak signed CDN URLs or stale provider state across projects.
 */
export function sanitizeTemplateNodes(nodes: readonly FlowNode[]): FlowNode[] {
  const cloned: FlowNode[] = JSON.parse(JSON.stringify(nodes));
  return cloned.map((n) => {
    const config = { ...(n.data?.config || {}) };
    for (const key of TRANSIENT_TEMPLATE_CONFIG_KEYS) {
      delete config[key];
    }
    return {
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
  });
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

function isPreviewStillReferenced(
  custom: readonly WorkflowTemplate[],
  preview: TemplatePreviewMedia,
  ignoreId?: string,
): boolean {
  return custom.some((tpl) => {
    if (ignoreId && tpl.id === ignoreId) return false;
    const samplePreview = tpl.sampleCharacterOutput?.preview;
    return (
      (preview.src?.startsWith('idb:') && (tpl.preview?.src === preview.src || samplePreview?.src === preview.src)) ||
      (preview.poster?.startsWith('idb:') && (tpl.preview?.poster === preview.poster || samplePreview?.poster === preview.poster))
    );
  });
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
  const allClips = [...shotNodes, ...extendNodes];
  const totalSeconds = allClips.reduce((sum, n) => sum + parseSec(n), 0);
  const effectiveShots = Math.max(1, shotCount || extendNodes.length);
  const secondsPerShot = Math.max(1, Math.round(totalSeconds / allClips.length));
  const hasConcat = nodes.some((n) => n.data?.kind === 'videoConcat');
  const hasStoryboard = nodes.some((n) => n.data?.kind === 'storyboardSplit');
  const mode: WorkflowDurationFormulaSpec['mode'] = hasStoryboard
    ? 'storyboard-grid'
    : hasConcat
      ? 'multi-scene-concat'
      : extendNodes.length > 0
        ? 'extend-chain'
        : 'hybrid';

  return {
    mode,
    shotCount: effectiveShots,
    secondsPerShot,
    totalSeconds,
    ...(extendNodes.length > 0 ? { extendStages: extendNodes.length } : {}),
    formulaLabel: `${effectiveShots} cảnh × ${secondsPerShot}s = ${totalSeconds}s`,
  };
}

const MAX_INLINE_PREVIEW_DATA_URL_CHARS = 64_000;

function isOversizedInlinePreview(preview?: TemplatePreviewMedia): boolean {
  return Boolean(
    preview?.src &&
      preview.src.startsWith('data:') &&
      preview.src.length > MAX_INLINE_PREVIEW_DATA_URL_CHARS,
  );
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
  const oversizedExplicitPreview = isOversizedInlinePreview(template.preview)
    ? template.preview
    : isOversizedInlinePreview(template.sampleCharacterOutput?.preview)
      ? template.sampleCharacterOutput?.preview
      : undefined;
  const safeExplicitPreview =
    template.preview && !isOversizedInlinePreview(template.preview) ? template.preview : undefined;
  const preview = safeExplicitPreview ?? defaultPreviewForTemplate(template);
  const safeInputSample =
    template.sampleCharacterOutput && isOversizedInlinePreview(template.sampleCharacterOutput.preview)
      ? { ...template.sampleCharacterOutput, preview }
      : template.sampleCharacterOutput;
  const durationFormula = template.durationFormula ?? inferDurationFormulaFromNodes(template.nodes);
  const sanitizedBaseNodes = sanitizeTemplateNodes(template.nodes);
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
    edges: JSON.parse(JSON.stringify(template.edges)),
    id,
    category: 'custom',
    preview,
    ...(durationFormula ? { durationFormula } : {}),
    ...(sampleCharacterOutput ? { sampleCharacterOutput } : {}),
  };
  try {
    const raw = s.getItem(TEMPLATE_STORAGE_KEY);
    const custom: WorkflowTemplate[] = raw ? JSON.parse(raw) : [];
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
          if (captured?.src) updateCustomTemplate(id, { preview: captured }, storage);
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
    const raw = s.getItem(TEMPLATE_STORAGE_KEY);
    if (!raw) return null;
    const custom: WorkflowTemplate[] = JSON.parse(raw);
    const index = custom.findIndex((t) => t.id === id);
    if (index === -1) return null;

    const previous = custom[index];
    const oversizedUpdatePreview = isOversizedInlinePreview(updates.preview)
      ? updates.preview
      : undefined;
    const sanitizedUpdates: Partial<Omit<WorkflowTemplate, 'id'>> = {
      ...updates,
      ...(oversizedUpdatePreview ? { preview: defaultPreviewForTemplate(previous) } : {}),
      ...(updates.nodes ? { nodes: sanitizeTemplateNodes(updates.nodes) } : {}),
      ...(updates.edges ? { edges: JSON.parse(JSON.stringify(updates.edges)) } : {}),
    };
    if (
      sanitizedUpdates.preview &&
      !sanitizedUpdates.sampleCharacterOutput &&
      previous.sampleCharacterOutput
    ) {
      sanitizedUpdates.sampleCharacterOutput = {
        ...previous.sampleCharacterOutput,
        preview: sanitizedUpdates.preview,
      };
    }

    const mergedCandidate: WorkflowTemplate = {
      ...previous,
      ...sanitizedUpdates,
      id, // id bất biến
    };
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
      const nodesForCapture = buildCaptureCandidateNodes(
        updates.nodes ?? previous.nodes,
        updated.title,
        oversizedUpdatePreview,
      );
      void captureAndPersistCanvasPreview(nodesForCapture, updated.title, updates.edges ?? previous.edges)
        .then((captured) => {
          if (captured?.src) updateCustomTemplate(id, { preview: captured }, storage);
        })
        .catch(() => {});
    }

    const prevPreview = previous.preview;
    if (
      prevPreview &&
      (prevPreview.src?.startsWith('idb:') || prevPreview.poster?.startsWith('idb:')) &&
      (prevPreview.src !== updated.preview?.src || prevPreview.poster !== updated.preview?.poster) &&
      !isPreviewStillReferenced(custom, prevPreview)
    ) {
      void cleanupTemplatePreviewMedia(prevPreview).catch(() => {});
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
    const raw = s.getItem(TEMPLATE_STORAGE_KEY);
    if (!raw) return false;
    const custom: WorkflowTemplate[] = JSON.parse(raw);
    const removed = custom.find((t) => t.id === id);
    if (!removed) return false;
    const filtered = custom.filter((t) => t.id !== id);
    s.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(filtered));
    notifyCustomTemplatesUpdated();
    if (removed.preview && !isPreviewStillReferenced(filtered, removed.preview)) {
      void cleanupTemplatePreviewMedia(removed.preview).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}
