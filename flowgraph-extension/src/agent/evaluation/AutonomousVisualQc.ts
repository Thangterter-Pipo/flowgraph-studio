import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { runNodeSignatures } from '../../ui/studio/workflowRunMode';
import { RealGoogleFlowAdapter } from '../../adapters/google-flow/GoogleFlowAdapter';
import { isStitchArtifact, acquireStitchArtifactUrl } from '../../runtime/stitch/StitchArtifactStore';
import { isImageArtifact, acquireImageArtifactUrl } from '../../runtime/image/ImageArtifactStore';
import {
  captureDenseTemporalFrames,
  captureVisualFrames,
  type DenseFrameCaptureOptions,
  type DenseFrameCaptureResult,
  type DenseTemporalFrame,
  type VisualFrame,
} from '../qcFrameCapture';
import { inspectMediaWithVision, type VisionReview } from '../visionQcReview';
import { readVisionReviews, saveVisionReview } from '../visionQcEvidence';
import type { FilmBible } from '../filmBible';
import { qcPromptFingerprint, qcShotPrompt } from '../qcPromptIdentity';
import {
  evaluateCrossShotContinuity,
  evaluateFinalFilmReview,
  resolveHonestCoverageScope,
  runTemporalVisualQc,
  type CrossShotContinuityReport,
  type FinalFilmAudioHygieneInput,
  type FinalFilmReviewReport,
  type ShotBoundaryType,
  type TemporalClipQcReport,
  type TemporalCoverageScope,
  type TemporalQcLevelNumber,
  type TemporalQcSummary,
  type VisionAnalyzeClient,
} from './TemporalVisualQc';

export const SHOT_KINDS = new Set(['t2v', 'i2v', 'reference', 'interpolation', 'extend']);
export const IMAGE_QC_KINDS = new Set(['t2i', 'imageUpscale', 'imageWatermarkRemove', 'videoLastFrame']);
export const MAX_QC_BATCH = 4;

export type QcSnapshot = {
  projectId: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  bible: FilmBible;
};

export type AutoReview = VisionReview & {
  sourceFingerprint: string;
  referenceMediaIds: string[];
};

export type QcDependencies = {
  capture: (
    mediaId: string,
    projectId: string,
    type: 'image' | 'video',
    signal?: AbortSignal,
  ) => Promise<VisualFrame[]>;
  captureDense?: (
    mediaId: string,
    projectId: string,
    options?: DenseFrameCaptureOptions,
  ) => Promise<DenseFrameCaptureResult>;
  review: typeof inspectMediaWithVision;
  client?: VisionAnalyzeClient;
  read: (projectId: string) => VisionReview[];
  save: (r: VisionReview) => void;
};

const abortCheck = (s?: AbortSignal) => {
  if (s?.aborted) throw Error('QC_ABORTED');
};

const provenance = (n: FlowNode, projectId: string) => {
  const r = n.data.result;
  return (
    n.data.status === 'success' &&
    r?.projectId === projectId &&
    !!r.mediaId &&
    !/^(local-|mock:|data:|blob:)/i.test(r.mediaId)
  );
};

/**
 * Resolves the creative prompt for both video shots and image nodes (`t2i`,
 * `imageSelect`, `imageUpscale`, `videoLastFrame`). Preserves exact `qcShotPrompt`
 * output whenever a direct prompt or `videoWatermarkRemove` lineage exists.
 */
export function resolveQcNodePrompt(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
): string {
  const direct = qcShotPrompt(node, nodes, edges);
  if (direct || !IMAGE_QC_KINDS.has(node.data.kind)) {
    return direct;
  }
  const visited = new Set<string>([node.id]);
  let current = node;
  for (let depth = 0; depth < 6; depth += 1) {
    const incoming = edges.filter(
      (e) =>
        e.target === current.id &&
        ['image', 'images', 'video', 'media', 'startImage'].includes(e.targetHandle ?? ''),
    );
    if (incoming.length === 0) break;
    const parent = nodes.find((n) => n.id === incoming[0].source);
    if (!parent || visited.has(parent.id)) break;
    visited.add(parent.id);
    const parentPrompt = qcShotPrompt(parent, nodes, edges);
    if (parentPrompt) return parentPrompt;
    current = parent;
  }
  return '';
}

/** Bind evidence to execution config, ordered incoming ports and ancestor media, not transient preview URLs. */
export function qcSourceFingerprint(nodeId: string, s: QcSnapshot) {
  const ancestors = new Set([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of s.edges)
      if (ancestors.has(e.target) && !ancestors.has(e.source)) {
        ancestors.add(e.source);
        changed = true;
      }
  }
  const signatures = runNodeSignatures(s.nodes, s.edges, s.projectId);
  return qcPromptFingerprint(
    JSON.stringify(
      [...ancestors].sort().map((id) => {
        const n = s.nodes.find((x) => x.id === id);
        return [
          id,
          signatures.get(id),
          n?.data.status,
          n?.data.result?.projectId,
          n?.data.result?.mediaId,
          n?.data.result?.type,
        ];
      }),
    ),
  );
}

export function isCurrentAutoReview(
  r: VisionReview | undefined,
  n: FlowNode,
  s: QcSnapshot,
): r is AutoReview {
  const a = r as AutoReview | undefined;
  return (
    !!a &&
    provenance(n, s.projectId) &&
    a.projectId === s.projectId &&
    a.nodeId === n.id &&
    a.mediaId === n.data.result?.mediaId &&
    a.mediaType === n.data.result?.type &&
    a.bibleRevision === s.bible.revision &&
    a.promptFingerprint === qcPromptFingerprint(resolveQcNodePrompt(n, s.nodes, s.edges)) &&
    a.sourceFingerprint === qcSourceFingerprint(n.id, s) &&
    Array.isArray(a.referenceMediaIds) &&
    a.referenceMediaIds.length === a.referenceFrameCount
  );
}

function relevantReferences(n: FlowNode, s: QcSnapshot) {
  // Only image inputs actually connected to the node (never self, and not unrelated Film Bible characters).
  const inputIds = s.edges
    .filter(
      (e) =>
        e.target === n.id &&
        e.source !== n.id &&
        ['references', 'image', 'startImage', 'endImage'].includes(e.targetHandle ?? ''),
    )
    .map((e) => e.source);
  const available = inputIds
    .map((id) => s.nodes.find((x) => x.id === id))
    .filter(
      (x): x is FlowNode =>
        !!x && provenance(x, s.projectId) && x.data.result?.type === 'image',
    );
  const canonIds = new Set(s.bible.characters.map((c) => c.referenceMediaId).filter(Boolean));
  return available.sort(
    (a, b) =>
      Number(canonIds.has(b.data.result?.mediaId)) -
      Number(canonIds.has(a.data.result?.mediaId)),
  );
}

async function fetchExactProviderVideoBlob(
  mediaId: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const adapter = new RealGoogleFlowAdapter();
  let r: Awaited<ReturnType<RealGoogleFlowAdapter['captureStitchVideo']>> | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    abortCheck(signal);
    try {
      r = await adapter.captureStitchVideo(mediaId, projectId);
      break;
    } catch (e) {
      const detail = e instanceof Error ? e.message : '';
      if (
        attempt !== 0 ||
        !/Exact clip capture did not get an accessible Flow blob|Provider blob capture: Failed to fetch|Could not find.*video|Download.*menu/i.test(
          detail,
        )
      )
        throw e;
      await new Promise((resolve) => setTimeout(resolve, 800));
      abortCheck(signal);
    }
  }
  abortCheck(signal);
  if (!r) throw Error('QC_NO_CAPTURE_BLOB');
  if (
    r.mediaId !== mediaId ||
    r.projectId !== projectId ||
    r.mimeType !== 'video/mp4' ||
    !r.dataUrl.startsWith('data:video/mp4;base64,') ||
    r.dataUrl.length > 34_000_000
  )
    throw Error('QC_EXACT_VIDEO_IDENTITY_MISMATCH');
  const blob = await (await fetch(r.dataUrl)).blob();
  abortCheck(signal);
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (header.length < 12 || String.fromCharCode(...header.slice(4, 8)) !== 'ftyp')
    throw Error('QC_INVALID_MP4_BYTES');
  return blob;
}

export async function captureExactQcFrames(
  mediaId: string,
  projectId: string,
  type: 'image' | 'video',
  signal?: AbortSignal,
) {
  abortCheck(signal);
  if (isStitchArtifact(mediaId)) {
    if (type !== 'video') throw Error('QC_MEDIA_TYPE_MISMATCH');
    const lease = await acquireStitchArtifactUrl(mediaId, projectId, 'visual-qc');
    try {
      return await captureVisualFrames(lease.url, type, signal);
    } finally {
      lease.release();
    }
  }
  if (isImageArtifact(mediaId)) {
    if (type !== 'image') throw Error('QC_MEDIA_TYPE_MISMATCH');
    const lease = await acquireImageArtifactUrl(mediaId, projectId, 'visual-qc');
    try {
      return await captureVisualFrames(lease.url, 'image', signal);
    } finally {
      lease.release();
    }
  }
  if (type === 'video') {
    const blob = await fetchExactProviderVideoBlob(mediaId, projectId, signal);
    const url = URL.createObjectURL(blob);
    try {
      return await captureVisualFrames(url, 'video', signal);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const adapter = new RealGoogleFlowAdapter();
  const r = await adapter.waitForMedia({ mediaId, projectId, mediaType: 'IMAGE' });
  abortCheck(signal);
  if (
    r.status !== 'SUCCESSFUL' ||
    r.media?.mediaId !== mediaId ||
    r.media.projectId !== projectId ||
    r.media.type !== 'IMAGE' ||
    !r.media.previewUrl
  )
    throw Error('QC_EXACT_IMAGE_IDENTITY_UNVERIFIED');
  return captureVisualFrames(r.media.previewUrl, 'image', signal);
}

export async function captureExactDenseQcFrames(
  mediaId: string,
  projectId: string,
  options: DenseFrameCaptureOptions = {},
): Promise<DenseFrameCaptureResult> {
  abortCheck(options.signal);
  if (isStitchArtifact(mediaId)) {
    const lease = await acquireStitchArtifactUrl(mediaId, projectId, 'visual-qc-dense');
    try {
      return await captureDenseTemporalFrames(lease.url, options);
    } finally {
      lease.release();
    }
  }
  const blob = await fetchExactProviderVideoBlob(mediaId, projectId, options.signal);
  return captureDenseTemporalFrames(blob, options);
}

const defaults: QcDependencies = {
  capture: captureExactQcFrames,
  captureDense: captureExactDenseQcFrames,
  review: inspectMediaWithVision,
  read: readVisionReviews,
  save: saveVisionReview,
};

export type AutoQcItem = {
  nodeId: string;
  mediaType?: 'image' | 'video';
  stage?: 'capture' | 'reference' | 'vision' | 'persist';
  status: 'reviewed' | 'reused' | 'unverified' | 'stale' | 'cancelled';
  review?: AutoReview;
  temporalSummary?: TemporalQcSummary;
  reason?: string;
};

function inferBoundaryType(
  shotA: FlowNode,
  shotB: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  explicitMap?: Record<string, ShotBoundaryType>,
): ShotBoundaryType {
  const key = `${shotA.id}->${shotB.id}`;
  if (explicitMap?.[key]) return explicitMap[key];
  if (shotB.data.kind === 'extend') {
    const direct = edges.some((e) => e.source === shotA.id && e.target === shotB.id);
    if (direct) return 'continuous';
  }
  // Check if shotA feeds a videoLastFrame node that feeds shotB's startImage/image handle.
  const lastFrameNodes = nodes.filter((n) => n.data.kind === 'videoLastFrame');
  for (const lf of lastFrameNodes) {
    const fromA = edges.some((e) => e.source === shotA.id && e.target === lf.id);
    const toB = edges.some(
      (e) =>
        e.source === lf.id &&
        e.target === shotB.id &&
        ['image', 'startImage', 'references'].includes(e.targetHandle ?? ''),
    );
    if (fromA && toB) return 'continuous';
  }
  return 'same_scene_cut';
}

const activeQcRuns = new Set<string>();

export async function runAutonomousQc(args: {
  snapshot: () => QcSnapshot;
  nodeIds?: string[];
  includeImages?: boolean;
  qcLevel?: TemporalQcLevelNumber;
  expectedRepetitionsByNode?: Record<string, number>;
  actionBeatTimestampsByNode?: Record<string, number[]>;
  boundaryTypesByPair?: Record<string, ShotBoundaryType>;
  audioHygiene?: FinalFilmAudioHygieneInput;
  limit?: number;
  signal?: AbortSignal;
  fresh?: boolean;
  dependencies?: QcDependencies;
  onProgress?: (done: number, total: number, nodeId: string) => void;
}) {
  const dep = args.dependencies ?? defaults;
  const initial = structuredClone(args.snapshot());
  if (activeQcRuns.size) throw Error('QC_ALREADY_RUNNING');
  activeQcRuns.add(initial.projectId);

  try {
    const limit = args.limit ?? MAX_QC_BATCH;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_QC_BATCH) throw Error('QC_BATCH_LIMIT');
    if (initial.nodes.some((n) => n.data.status === 'running' || n.data.status === 'queued'))
      throw Error('QC_RUNTIME_BUSY');
    if (
      args.nodeIds &&
      (!Array.isArray(args.nodeIds) ||
        args.nodeIds.length > 100 ||
        args.nodeIds.some((id) => typeof id !== 'string' || !initial.nodes.some((n) => n.id === id)))
    )
      throw Error('QC_UNKNOWN_NODE');

    const targetedSet = args.nodeIds ? new Set(args.nodeIds) : undefined;
    const candidates = initial.nodes.filter((n) => {
      const isVideoTarget = SHOT_KINDS.has(n.data.kind) || n.data.kind === 'videoConcat';
      const isImageTarget =
        IMAGE_QC_KINDS.has(n.data.kind) &&
        (args.includeImages === true || Boolean(targetedSet?.has(n.id)));
      if (!isVideoTarget && !isImageTarget) return false;
      return !targetedSet || targetedSet.has(n.id);
    });

    const existing = dep.read(initial.projectId);
    const items: AutoQcItem[] = [];
    const queue: FlowNode[] = [];

    for (const n of candidates) {
      const expectedType: 'image' | 'video' = IMAGE_QC_KINDS.has(n.data.kind) ? 'image' : 'video';
      if (!provenance(n, initial.projectId) || n.data.result?.type !== expectedType) {
        items.push({ nodeId: n.id, status: 'unverified', reason: 'QC_MEDIA_NOT_READY' });
        continue;
      }
      const cached = existing.find((r) => r.nodeId === n.id);
      const resolvedPrompt = resolveQcNodePrompt(n, initial.nodes, initial.edges);
      const canReuseWithoutPrompt =
        n.data.kind === 'videoConcat' ||
        (IMAGE_QC_KINDS.has(n.data.kind) && !resolvedPrompt.trim());
      const meetsRequestedTemporalLevel =
        !args.qcLevel ||
        args.qcLevel === 1 ||
        expectedType === 'image' ||
        (cached?.temporal?.maxLevelExecuted ?? 1) >= Math.min(3, args.qcLevel);

      if (
        !args.fresh &&
        isCurrentAutoReview(cached, n, initial) &&
        meetsRequestedTemporalLevel &&
        (canReuseWithoutPrompt || cached.briefCoverage === 'complete_input')
      ) {
        items.push({
          nodeId: n.id,
          status: 'reused',
          review: cached,
          ...(cached.temporal ? { temporalSummary: cached.temporal } : {}),
        });
        continue;
      }
      queue.push(n);
    }

    const selected = queue.slice(0, limit);
    const stillCurrent = (n: FlowNode) => {
      const now = args.snapshot();
      const current = now.nodes.find((x) => x.id === n.id);
      return (
        now.projectId === initial.projectId &&
        now.bible.revision === initial.bible.revision &&
        !now.nodes.some((x) => x.data.status === 'running' || x.data.status === 'queued') &&
        !!current &&
        provenance(current, now.projectId) &&
        qcSourceFingerprint(n.id, now) === qcSourceFingerprint(n.id, initial)
      );
    };

    const capturedFramesByNode = new Map<string, DenseTemporalFrame[] | VisualFrame[]>();
    const clipReportsByNode = new Map<string, TemporalClipQcReport>();

    for (const [index, n] of selected.entries()) {
      if (args.signal?.aborted) {
        items.push({ nodeId: n.id, status: 'cancelled' });
        break;
      }
      args.onProgress?.(index, selected.length, n.id);
      if (!stillCurrent(n)) {
        items.push({ nodeId: n.id, status: 'stale', reason: 'QC_SOURCE_CHANGED' });
        break;
      }

      const expectedType: 'image' | 'video' = IMAGE_QC_KINDS.has(n.data.kind) ? 'image' : 'video';
      let stage: AutoQcItem['stage'] = 'capture';

      try {
        const result = n.data.result!;
        const useDenseTemporal =
          expectedType === 'video' && typeof args.qcLevel === 'number' && args.qcLevel >= 2;

        if (useDenseTemporal) {
          const denseCaptureFn = dep.captureDense ?? captureExactDenseQcFrames;
          let denseFrames: DenseTemporalFrame[] = [];
          let durationSec: number | undefined;
          if (dep.captureDense || dep === defaults) {
            const denseRes = await denseCaptureFn(result.mediaId!, initial.projectId, {
              intervalSec: 0.25,
              signal: args.signal,
            });
            denseFrames = denseRes.frames;
            durationSec = denseRes.durationSec;
          } else {
            // Fallback when a caller supplied a custom v1 `dependencies.capture` without `captureDense`.
            const sparse = await dep.capture(
              result.mediaId!,
              initial.projectId,
              'video',
              args.signal,
            );
            denseFrames = sparse.map((f, idx) => ({
              ...f,
              timestampSec: idx * 0.5,
              frameIndex: idx,
              width: 0,
              height: 0,
            }));
          }
          abortCheck(args.signal);
          if (!stillCurrent(n)) throw Error('QC_SOURCE_CHANGED');
          capturedFramesByNode.set(n.id, denseFrames);

          stage = 'reference';
          const refs = relevantReferences(n, initial);
          let referenceFrames: VisualFrame[] = [];
          let referenceMediaIds: string[] = [];
          if (refs.length) {
            try {
              const r = refs[0].data.result!;
              referenceFrames = await dep.capture(
                r.mediaId!,
                initial.projectId,
                'image',
                args.signal,
              );
              abortCheck(args.signal);
              if (referenceFrames.length === 1) referenceMediaIds = [r.mediaId!];
              else referenceFrames = [];
            } catch {
              abortCheck(args.signal);
              referenceFrames = [];
            }
          }
          if (!stillCurrent(n)) throw Error('QC_SOURCE_CHANGED');

          const prompt = resolveQcNodePrompt(n, initial.nodes, initial.edges);
          const sourceFp = qcSourceFingerprint(n.id, initial);
          stage = 'vision';
          const clipReport = await runTemporalVisualQc({
            projectId: initial.projectId,
            nodeId: n.id,
            mediaId: result.mediaId!,
            mediaType: 'video',
            mediaFingerprint: sourceFp,
            shotPrompt: prompt,
            bible: initial.bible,
            maxLevel: Math.min(3, args.qcLevel!) as 2 | 3,
            denseFrames,
            containerDurationSec: durationSec,
            referenceFrames,
            expectedRepetitions: args.expectedRepetitionsByNode?.[n.id],
            actionBeatTimestamps: args.actionBeatTimestampsByNode?.[n.id],
            client: dep.client,
            signal: args.signal,
          });
          abortCheck(args.signal);
          if (!stillCurrent(n)) throw Error('QC_SOURCE_CHANGED');
          clipReportsByNode.set(n.id, clipReport);

          if (clipReport.visionStatus === 'REVIEW_REQUIRED') {
            items.push({
              nodeId: n.id,
              mediaType: 'video',
              stage: 'vision',
              status: 'unverified',
              reason: 'REVIEW_REQUIRED',
              temporalSummary: clipReport.temporalSummary,
            });
            continue;
          }

          const anchorFrameCount = Math.min(3, Math.max(1, denseFrames.length));
          const evidence: AutoReview = {
            status: 'reviewed',
            projectId: initial.projectId,
            nodeId: n.id,
            mediaId: result.mediaId!,
            mediaType: 'video',
            referenceFrameCount: referenceFrames.length,
            referenceMediaIds,
            briefCoverage: !prompt.trim()
              ? 'absent'
              : prompt.length > 12000
                ? 'truncated_input'
                : 'complete_input',
            sourceFingerprint: sourceFp,
            promptFingerprint: qcPromptFingerprint(prompt),
            bibleRevision: initial.bible.revision,
            model: clipReport.model,
            frameCount: anchorFrameCount,
            checkedAt: Date.now(),
            verdict: clipReport.verdict,
            summary: clipReport.summary,
            findings: clipReport.legacyFindings,
            limitations: [
              ...clipReport.limitations,
              ...(refs.length > 1
                ? [`Only one of ${refs.length} connected image references was compared.`]
                : []),
              ...(!referenceFrames.length ? ['No verified reference still was available.'] : []),
            ].slice(0, 12),
            temporal: clipReport.temporalSummary,
          };

          stage = 'persist';
          dep.save(evidence);
          const saved = dep.read(initial.projectId).find((r) => r.nodeId === n.id);
          if (
            !isCurrentAutoReview(saved, n, initial) ||
            saved.checkedAt !== evidence.checkedAt ||
            saved.briefCoverage !== evidence.briefCoverage
          )
            throw Error('QC_PERSISTENCE_UNCONFIRMED');
          items.push({
            nodeId: n.id,
            mediaType: 'video',
            status: 'reviewed',
            review: evidence,
            temporalSummary: clipReport.temporalSummary,
          });
          continue;
        }

        // Standard Level 1 / Image QC path
        const frames = await dep.capture(
          result.mediaId!,
          initial.projectId,
          expectedType,
          args.signal,
        );
        abortCheck(args.signal);
        if (!stillCurrent(n)) throw Error('QC_SOURCE_CHANGED');
        capturedFramesByNode.set(n.id, frames);

        stage = 'reference';
        const refs = relevantReferences(n, initial);
        let referenceFrames: VisualFrame[] = [];
        let referenceMediaIds: string[] = [];
        if (refs.length) {
          try {
            const r = refs[0].data.result!;
            referenceFrames = await dep.capture(
              r.mediaId!,
              initial.projectId,
              'image',
              args.signal,
            );
            abortCheck(args.signal);
            if (referenceFrames.length === 1) referenceMediaIds = [r.mediaId!];
            else referenceFrames = [];
          } catch {
            abortCheck(args.signal);
            referenceFrames = [];
          }
        }
        if (!stillCurrent(n)) throw Error('QC_SOURCE_CHANGED');

        const prompt = resolveQcNodePrompt(n, initial.nodes, initial.edges);
        stage = 'vision';

        if (
          args.qcLevel !== undefined &&
          dep.client &&
          typeof dep.client.getConfig === 'function' &&
          !dep.client.getConfig().hasToken
        ) {
          items.push({
            nodeId: n.id,
            mediaType: expectedType,
            stage: 'vision',
            status: 'unverified',
            reason: 'REVIEW_REQUIRED',
          });
          continue;
        }

        const review = await dep.review({
          projectId: initial.projectId,
          nodeId: n.id,
          mediaId: result.mediaId!,
          mediaType: expectedType,
          bible: initial.bible,
          shotPrompt: prompt,
          frames,
          referenceFrames,
          signal: args.signal,
          ...(dep.client ? { client: dep.client } : {}),
        });
        abortCheck(args.signal);
        if (!stillCurrent(n)) throw Error('QC_SOURCE_CHANGED');
        if (
          review.nodeId !== n.id ||
          review.projectId !== initial.projectId ||
          review.mediaId !== result.mediaId ||
          review.mediaType !== expectedType ||
          review.bibleRevision !== initial.bible.revision ||
          review.promptFingerprint !== qcPromptFingerprint(prompt) ||
          review.frameCount !== frames.length ||
          review.referenceFrameCount !== referenceFrames.length
        )
          throw Error('QC_REVIEW_IDENTITY_MISMATCH');

        const sourceFp = qcSourceFingerprint(n.id, initial);
        const level1Temporal: TemporalQcSummary | undefined =
          args.qcLevel !== undefined
            ? {
                maxLevelExecuted: 1,
                levelsCompleted: ['basic_sample'],
                coverageScope: resolveHonestCoverageScope({
                  mediaType: expectedType,
                  sampledStillsCount: frames.length,
                  denseSampleCount: frames.length,
                  burstWindowCount: 0,
                  maxLevelExecuted: 1,
                }),
                denseSampleCount: frames.length,
                burstWindowCount: 0,
                visionBatchCount: 1,
                hardCutCount: 0,
                teleportSpikeCount: 0,
                motionPeakCount: 0,
                frozenHoldCount: 0,
                blackFrameCount: 0,
                blurMeltFrameCount: 0,
                temporalGate:
                  review.verdict === 'needs_regeneration'
                    ? 'NEEDS_REGENERATION'
                    : review.verdict === 'needs_review'
                      ? 'REVIEW_REQUIRED'
                      : 'PASS',
                visionStatus: 'VERIFIED',
                temporalFindings: [],
              }
            : undefined;

        const scopeLimitation =
          expectedType === 'image'
            ? 'Single still image only; motion and audio do not apply.'
            : 'Sampled stills only; full motion, audio and identity are not verified.';

        const evidence: AutoReview = {
          ...review,
          sourceFingerprint: sourceFp,
          referenceMediaIds,
          limitations: [
            ...review.limitations,
            scopeLimitation,
            ...(refs.length > 1
              ? ['Only one of ' + refs.length + ' connected image references was compared.']
              : []),
            ...(!referenceFrames.length ? ['No verified reference still was available.'] : []),
          ].slice(0, 12),
          ...(level1Temporal ? { temporal: level1Temporal } : {}),
        };

        stage = 'persist';
        dep.save(evidence);
        const saved = dep.read(initial.projectId).find((r) => r.nodeId === n.id);
        if (
          !isCurrentAutoReview(saved, n, initial) ||
          saved.checkedAt !== evidence.checkedAt ||
          saved.briefCoverage !== evidence.briefCoverage
        )
          throw Error('QC_PERSISTENCE_UNCONFIRMED');
        items.push({
          nodeId: n.id,
          ...(expectedType === 'image' ? { mediaType: 'image' } : {}),
          status: 'reviewed',
          review: evidence,
          ...(level1Temporal ? { temporalSummary: level1Temporal } : {}),
        });
      } catch (e) {
        const reason = e instanceof Error ? e.message : 'QC_FAILED';
        const stale = reason === 'QC_SOURCE_CHANGED';
        const missingGatewayToken =
          args.qcLevel !== undefined &&
          /Chưa cấu hình AI Gateway token|Chưa thiết lập AI Token|VISION_TOKEN_MISSING/i.test(
            reason,
          );
        const code = typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : '';
        const safeCode = missingGatewayToken
          ? 'REVIEW_REQUIRED'
          : /^(QC|VISION)_[A-Z_]+$/.test(reason)
            ? reason
            : /NO_CAPTURE_BLOB|exact clip capture did not get an accessible Flow blob/i.test(reason)
              ? 'QC_NO_CAPTURE_BLOB'
              : /Provider blob capture|Failed to fetch/i.test(reason) && stage === 'capture'
                ? 'QC_BLOB_UNREADABLE'
                : /^(MEDIA_TIMEOUT|INVALID_DIMENSIONS|NO_CANVAS|CORS|FRAME_TOO_LARGE|IMAGE_LOAD_FAILED|VIDEO_LOAD_FAILED|INVALID_DURATION|SEEK_FAILED|TIMEOUT|MEDIA_FAILED|PROJECT_ISOLATION|CANCELLED|UI_NOT_READY)$/.test(
                      code,
                    )
                  ? code
                  : /timeout|timed out/i.test(reason)
                    ? 'QC_STEP_TIMEOUT'
                    : /quota|429|rate limit/i.test(reason)
                      ? 'QC_RATE_LIMIT'
                      : /401|403|token|unauthorized/i.test(reason)
                        ? 'QC_AUTH_OR_TOKEN'
                        : /invalid json|invalid schema/i.test(reason)
                          ? 'VISION_INVALID_RESPONSE'
                          : 'QC_' + String(stage).toUpperCase() + '_FAILED';
        items.push({
          nodeId: n.id,
          status: args.signal?.aborted ? 'cancelled' : stale ? 'stale' : 'unverified',
          stage,
          reason: safeCode,
        });
        if (stale || args.signal?.aborted) break;
      }
    }

    // Level 4: Cross-Shot Continuity (when qcLevel >= 4)
    let crossShotContinuity: CrossShotContinuityReport | undefined;
    if (args.qcLevel && args.qcLevel >= 4 && !args.signal?.aborted) {
      const orderedShots = initial.nodes.filter(
        (n) =>
          SHOT_KINDS.has(n.data.kind) &&
          provenance(n, initial.projectId) &&
          n.data.result?.type === 'video' &&
          capturedFramesByNode.has(n.id),
      );
      if (orderedShots.length >= 2) {
        crossShotContinuity = await evaluateCrossShotContinuity({
          projectId: initial.projectId,
          bible: initial.bible,
          shots: orderedShots.map((shot, idx) => {
            const frames = capturedFramesByNode.get(shot.id) ?? [];
            const nextShot = orderedShots[idx + 1];
            return {
              nodeId: shot.id,
              mediaId: shot.data.result!.mediaId!,
              mediaFingerprint: qcSourceFingerprint(shot.id, initial),
              shotPrompt: resolveQcNodePrompt(shot, initial.nodes, initial.edges),
              boundaryToNext: nextShot
                ? inferBoundaryType(
                    shot,
                    nextShot,
                    initial.nodes,
                    initial.edges,
                    args.boundaryTypesByPair,
                  )
                : 'same_scene_cut',
              startFrames: frames.slice(0, 2),
              endFrames: frames.slice(-2),
            };
          }),
          client: dep.client,
          signal: args.signal,
        });
      }
    }

    // Level 5: Final Film Review (when qcLevel === 5)
    let finalFilmReview: FinalFilmReviewReport | undefined;
    if (args.qcLevel === 5 && !args.signal?.aborted) {
      const stitchNode = initial.nodes.find((n) => n.data.kind === 'videoConcat');
      finalFilmReview = await evaluateFinalFilmReview({
        projectId: initial.projectId,
        bible: initial.bible,
        clipReports: [...clipReportsByNode.values()],
        continuityReport: crossShotContinuity,
        audioHygiene: args.audioHygiene,
        delivery: stitchNode?.data.result
          ? {
              stitchNodeId: stitchNode.id,
              stitchMediaId: stitchNode.data.result.mediaId,
              stitchProjectId: stitchNode.data.result.projectId,
              watermarkStatus: stitchNode.data.result.watermarkStatus ?? 'unverified',
            }
          : undefined,
        stitchedFrames: stitchNode ? capturedFramesByNode.get(stitchNode.id) : undefined,
        client: dep.client,
        signal: args.signal,
      });
    }

    const processed = new Set(items.map((i) => i.nodeId));
    const summaries = items
      .map((i) => i.temporalSummary ?? i.review?.temporal)
      .filter((s): s is TemporalQcSummary => Boolean(s));
    const aggregateCoverage: TemporalCoverageScope =
      summaries.length > 0 && summaries.every((s) => s.coverageScope === 'dense_025s_plus_bursts')
        ? 'dense_025s_plus_bursts'
        : 'sampled_stills';

    return {
      projectId: initial.projectId,
      items,
      remainingNodeIds: candidates.filter((n) => !processed.has(n.id)).map((n) => n.id),
      scope:
        args.qcLevel && args.qcLevel >= 2 && aggregateCoverage === 'dense_025s_plus_bursts'
          ? 'dense_025s_plus_bursts'
          : 'sampled_frames_only',
      coverageScope: aggregateCoverage,
      ...(args.qcLevel !== undefined ? { qcLevel: args.qcLevel } : {}),
      ...(crossShotContinuity ? { crossShotContinuity } : {}),
      ...(finalFilmReview ? { finalFilmReview } : {}),
      renderDispatched: false,
      reviewedCount: items.filter((i) => i.status === 'reviewed').length,
      note:
        args.qcLevel && args.qcLevel >= 2
          ? 'Actual 0.25s dense temporal frames + localized burst windows; audio and sub-250ms native frames remain unverified unless explicitly proven. No media generation.'
          : 'Only actual sampled video/image frames; no full motion, audio or final delivery PASS. No media generation.',
    };
  } finally {
    activeQcRuns.delete(initial.projectId);
  }
}

export { runAutonomousQc as runAutonomousVisualQc };
