// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentClient } from '../../src/agent/AgentClient';
import { blankFilmBible } from '../../src/agent/filmBible';
import {
  ANOMALY_LOCATOR_DISCLAIMER,
  analyzeFrameSequence,
  selectCriticalBurstWindows,
  type RgbaFrameSample,
} from '../../src/agent/evaluation/CanvasAnomalyDetector';
import {
  MAX_FRAMES_PER_VISION_CALL,
  MAX_VISION_BATCHES_PER_CLIP,
  TEMPORAL_DEFECT_TAXONOMY,
  TEMPORAL_QC_LEVELS,
  evaluateCrossShotContinuity,
  evaluateFinalFilmReview,
  resolveHonestCoverageScope,
  runTemporalVisualQc,
  type TemporalQcSummary,
} from '../../src/agent/evaluation/TemporalVisualQc';
import {
  IMAGE_QC_KINDS,
  runAutonomousQc,
  type QcDependencies,
} from '../../src/agent/evaluation/AutonomousVisualQc';
import {
  FrameCaptureError,
  buildDenseSampleTimestamps,
  captureDenseTemporalFrames,
  type DenseTemporalFrame,
  type VisualFrame,
} from '../../src/agent/qcFrameCapture';
import { qcPromptFingerprint } from '../../src/agent/qcPromptIdentity';
import {
  currentVisionReview,
  readVisionReviews,
  saveVisionReview,
} from '../../src/agent/visionQcEvidence';
import type { VisionReview } from '../../src/agent/visionQcReview';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { createRunReceipt, runNodeSignatures } from '../../src/ui/studio/workflowRunMode';

const VALID_JPEG = 'data:image/jpeg;base64,/9j/2Q==';

function makeSolidRgbaFrame(
  width: number,
  height: number,
  rgb: [number, number, number],
  timestampSec: number,
  frameIndex: number,
): RgbaFrameSample {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = rgb[0];
    rgba[i + 1] = rgb[1];
    rgba[i + 2] = rgb[2];
    rgba[i + 3] = 255;
  }
  return { timestampSec, width, height, rgba, frameIndex };
}

function paintBlock4x4(
  frame: RgbaFrameSample,
  blockIndex: number,
  rgb: [number, number, number],
): RgbaFrameSample {
  const copy = new Uint8ClampedArray(frame.rgba);
  const r = Math.floor(blockIndex / 4);
  const c = blockIndex % 4;
  const y0 = Math.floor((r * frame.height) / 4);
  const y1 = Math.floor(((r + 1) * frame.height) / 4);
  const x0 = Math.floor((c * frame.width) / 4);
  const x1 = Math.floor(((c + 1) * frame.width) / 4);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const off = (y * frame.width + x) * 4;
      copy[off] = rgb[0];
      copy[off + 1] = rgb[1];
      copy[off + 2] = rgb[2];
      copy[off + 3] = 255;
    }
  }
  return { ...frame, rgba: copy };
}

function makeCheckerboardRgbaFrame(
  width: number,
  height: number,
  low: number,
  high: number,
  timestampSec: number,
  frameIndex: number,
): RgbaFrameSample {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const v = (x + y) % 2 === 0 ? high : low;
      const off = (y * width + x) * 4;
      rgba[off] = v;
      rgba[off + 1] = v;
      rgba[off + 2] = v;
      rgba[off + 3] = 255;
    }
  }
  return { timestampSec, width, height, rgba, frameIndex };
}

function toDenseFrame(sample: RgbaFrameSample): DenseTemporalFrame {
  return {
    label: `Dense #${(sample.frameIndex ?? 0) + 1} @ ${sample.timestampSec.toFixed(2)}s`,
    dataUrl: VALID_JPEG,
    timestampSec: sample.timestampSec,
    frameIndex: sample.frameIndex ?? 0,
    width: sample.width,
    height: sample.height,
    rgba: sample.rgba,
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Section 15 — 5-Level Temporal Visual QC & CanvasAnomalyDetector', () => {
  describe('(a) CanvasAnomalyDetector: hard cuts, localized pop-in, motion-cycle peaks, frozen holds & sharpness', () => {
    it('detects a synthetic internal hard cut spike at frame 187 -> 188 (d_H > 0.42) and tags output as anomaly locator only', () => {
      const frames: RgbaFrameSample[] = [];
      for (let idx = 180; idx <= 195; idx += 1) {
        const ts = Number(((idx - 180) * 0.25).toFixed(2));
        // Frames 180..187: warm dark indoor kitchen; Frames 188..195: abrupt hard cut to bright cyan exterior
        const color: [number, number, number] = idx <= 187 ? [42, 28, 18] : [215, 240, 250];
        frames.push(makeSolidRgbaFrame(32, 32, color, ts, idx));
      }

      const report = analyzeFrameSequence(frames);
      expect(report.epistemicRole).toBe('anomaly_locator_only');
      expect(report.disclaimer).toBe(ANOMALY_LOCATOR_DISCLAIMER);

      const cutInterval = report.intervalMetrics.find(
        (iv) => iv.fromFrameIndex === 187 && iv.toFrameIndex === 188,
      );
      expect(cutInterval).toBeDefined();
      expect(cutInterval!.histogramDistance).toBeGreaterThan(0.42);
      expect(cutInterval!.isHardCut).toBe(true);

      const cutAnomaly = report.anomalies.find((a) => a.kind === 'unexpected_hard_cut');
      expect(cutAnomaly).toBeDefined();
      expect(cutAnomaly!.frameRange).toEqual([187, 188]);
      expect(cutAnomaly!.epistemicRole).toBe('anomaly_locator_only');
    });

    it('detects localized sudden object pop-in and disjoint-block teleportation while d_H stays <= 0.42', () => {
      // 12 frames at 0.25s: steady gray table; at frame 5 an object pops into block 5; at frame 9 it teleports from block 5 to non-adjacent block 15
      const frames: RgbaFrameSample[] = [];
      for (let i = 0; i < 12; i += 1) {
        let f = makeSolidRgbaFrame(32, 32, [110, 110, 110], i * 0.25, i);
        if (i >= 5 && i < 9) {
          f = paintBlock4x4(f, 5, [245, 35, 35]);
        } else if (i >= 9) {
          f = paintBlock4x4(f, 15, [245, 35, 35]);
        }
        frames.push(f);
      }

      const report = analyzeFrameSequence(frames);
      // Global histogram stays below hard-cut threshold because only 1/16 of pixels changed
      expect(report.hardCutTimestampsSec).toHaveLength(0);
      expect(report.intervalMetrics.every((iv) => iv.histogramDistance <= 0.42)).toBe(true);

      const popIn = report.intervalMetrics.find((iv) => iv.fromFrameIndex === 4 && iv.toFrameIndex === 5);
      expect(popIn?.isLocalizedSpike).toBe(true);

      const teleport = report.intervalMetrics.find((iv) => iv.fromFrameIndex === 8 && iv.toFrameIndex === 9);
      expect(teleport?.isDisjointBlockJump).toBe(true);
      expect(teleport?.isLocalizedSpike).toBe(true);

      const popAnomalies = report.anomalies.filter(
        (a) => a.kind === 'localized_pop_in_or_teleportation',
      );
      expect(popAnomalies.length).toBeGreaterThanOrEqual(2);

      // Burst ranker picks at most 2 localized 4-frame windows around the spikes
      const bursts = selectCriticalBurstWindows(report, {
        actionBeatTimestamps: [1.25, 2.25],
        clipDurationSec: 3.0,
      });
      expect(bursts.length).toBeLessThanOrEqual(2);
      expect(bursts[0].sampleTimestampsSec).toHaveLength(4);
      expect(bursts[0].corroboratedByActionBeat).toBe(true);
    });

    it('counts 4 distinct motion-cycle peaks on a 4-stroke sequence vs 1 peak + frozen hold on a stalled sequence', () => {
      // Sequence A: 17 frames (4.0s @ 0.25s) with 4 distinct cutting motion strokes across cutting-board blocks
      const fourStrokeFrames: RgbaFrameSample[] = [];
      const activeIndices = new Set([2, 6, 10, 14]);
      for (let i = 0; i <= 16; i += 1) {
        let f = makeSolidRgbaFrame(32, 32, [90, 85, 80], i * 0.25, i);
        if (activeIndices.has(i)) {
          // Knife/paw enters blocks 5, 6, 9, 10 during stroke down, then retracts on next frame
          for (const b of [5, 6, 9, 10]) {
            f = paintBlock4x4(f, b, [210, 210, 220]);
          }
        }
        fourStrokeFrames.push(f);
      }
      // Compare frame i-1 -> i: stroke at i=2 creates motion at 1->2 and 2->3 (1 contiguous peak per stroke!)
      // Let's verify peak count: 4 strokes separated by rest intervals!
      const fourStrokeReport = analyzeFrameSequence(fourStrokeFrames, { expectedRepetitions: 4 });
      expect(fourStrokeReport.motionPeakCount).toBe(4);
      expect(fourStrokeReport.frozenHolds).toHaveLength(0);
      expect(
        fourStrokeReport.anomalies.some((a) => a.kind === 'repetition_deficit_locator'),
      ).toBe(false);

      // Sequence B: 1 stroke at t=0.5s followed by 3.0s frozen static hold
      const stalledFrames: RgbaFrameSample[] = [];
      for (let i = 0; i <= 16; i += 1) {
        let f = makeSolidRgbaFrame(32, 32, [90, 85, 80], i * 0.25, i);
        if (i === 2) {
          for (const b of [5, 6, 9, 10]) {
            f = paintBlock4x4(f, b, [210, 210, 220]);
          }
        }
        stalledFrames.push(f);
      }
      const stalledReport = analyzeFrameSequence(stalledFrames, { expectedRepetitions: 4 });
      expect(stalledReport.motionPeakCount).toBe(1);
      expect(stalledReport.frozenHolds.length).toBeGreaterThanOrEqual(1);
      expect(stalledReport.anomalies.some((a) => a.kind === 'frozen_or_static_hold')).toBe(true);
      expect(stalledReport.anomalies.some((a) => a.kind === 'repetition_deficit_locator')).toBe(true);
    });

    it('flags black frames and severe morph-melt Laplacian sharpness collapse', () => {
      const frames: RgbaFrameSample[] = [
        makeCheckerboardRgbaFrame(24, 24, 40, 200, 0.0, 0),
        makeCheckerboardRgbaFrame(24, 24, 40, 200, 0.25, 1),
        // Frame 2: severe morph melt (uniform blurry mid-gray vs crisp checkerboard median)
        makeSolidRgbaFrame(24, 24, [120, 120, 120], 0.5, 2),
        makeCheckerboardRgbaFrame(24, 24, 40, 200, 0.75, 3),
        // Frame 4: pure black frame
        makeSolidRgbaFrame(24, 24, [2, 2, 2], 1.0, 4),
      ];
      const report = analyzeFrameSequence(frames);
      expect(report.blurMeltFrameIndices).toContain(2);
      expect(report.blackFrameIndices).toContain(4);
    });
  });

  describe('(b) Batched Vision gateway limits (<= 4 JPEGs/call, <= 3 calls/clip) & missing-token REVIEW_REQUIRED', () => {
    it('never sends more than 4 JPEGs per AgentClient.analyzeImages call and caps at 3 batches per clip', async () => {
      interface CapturedVisionRequest {
        messages: Array<{ role: string; content: string | Array<{ type: string }> }>;
      }
      const fetchBodies: CapturedVisionRequest[] = [];
      vi.stubGlobal('chrome', undefined);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init: RequestInit) => {
          const parsed = JSON.parse(String(init.body)) as CapturedVisionRequest;
          fetchBodies.push(parsed);
          return {
            ok: true,
            text: async () =>
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        verdict: 'needs_regeneration',
                        summary: 'Detected sudden state teleportation and internal cut.',
                        findings: [
                          {
                            defectType: 'state_teleportation',
                            category: 'motion',
                            severity: 'high',
                            confidence: 0.91,
                            timestampRangeSec: [1.0, 1.5],
                            expectedState: 'Whole scallion being sliced progressively on wood board',
                            observedState: 'Whole scallion vanishes and diced heap appears instantly in bowl',
                            suggestion: 'Keep camera steady on wood board showing progressive knife slices.',
                          },
                        ],
                        limitations: ['0.25s temporal burst sample.'],
                      }),
                    },
                  },
                ],
              }),
          };
        }),
      );

      // 25 dense frames (6.0s @ 0.25s) with 3 separate anomalies + reference still
      const denseFrames: DenseTemporalFrame[] = [];
      for (let i = 0; i < 25; i += 1) {
        let sample = makeSolidRgbaFrame(32, 32, [70, 75, 80], i * 0.25, i);
        if (i === 5) sample = paintBlock4x4(sample, 5, [250, 30, 30]);
        if (i >= 12 && i < 18) sample = makeSolidRgbaFrame(32, 32, [230, 240, 50], i * 0.25, i);
        if (i === 21) sample = paintBlock4x4(sample, 14, [20, 240, 220]);
        denseFrames.push(toDenseFrame(sample));
      }

      const client = new AgentClient({
        baseUrl: 'https://gateway.example/v1',
        token: 'test-vision-token',
        model: 'vision-qc-pro',
      });

      const report = await runTemporalVisualQc({
        projectId: 'proj-batch',
        nodeId: 'shot-1',
        mediaId: 'provider-vid-1',
        mediaType: 'video',
        shotPrompt: 'Orange cat slices green scallions on a wooden board.',
        bible: blankFilmBible('proj-batch'),
        maxLevel: 3,
        denseFrames,
        referenceFrames: [{ label: 'Canon Cat Ref', dataUrl: VALID_JPEG }],
        actionBeatTimestamps: [1.25, 3.0, 5.25],
        client,
      });

      expect(fetchBodies.length).toBeGreaterThanOrEqual(2);
      expect(fetchBodies.length).toBeLessThanOrEqual(MAX_VISION_BATCHES_PER_CLIP);
      expect(report.visionBatchCount).toBe(fetchBodies.length);

      for (const reqBody of fetchBodies) {
        const parts = Array.isArray(reqBody.messages[1].content)
          ? reqBody.messages[1].content
          : [];
        const images = parts.filter((p) => p.type === 'image_url');
        expect(images.length).toBeGreaterThanOrEqual(1);
        expect(images.length).toBeLessThanOrEqual(MAX_FRAMES_PER_VISION_CALL);
      }

      // Corroboration check: overlapping canvas_anomaly + vision_burst becomes 'corroborated'
      expect(report.findings.some((f) => f.detectionSource === 'corroborated')).toBe(true);
      expect(report.temporalGate).toBe('NEEDS_REGENERATION');
    });

    it('returns REVIEW_REQUIRED while preserving Level 2 pixel anomaly locators when Vision token is missing', async () => {
      vi.stubGlobal('chrome', undefined);
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const tokenlessClient = new AgentClient({
        baseUrl: 'https://gateway.example/v1',
        token: '',
        model: 'vision-qc-pro',
      });

      const denseFrames = [
        toDenseFrame(makeSolidRgbaFrame(24, 24, [30, 30, 30], 0, 0)),
        toDenseFrame(makeSolidRgbaFrame(24, 24, [30, 30, 30], 0.25, 1)),
        toDenseFrame(makeSolidRgbaFrame(24, 24, [235, 240, 245], 0.5, 2)),
        toDenseFrame(makeSolidRgbaFrame(24, 24, [235, 240, 245], 0.75, 3)),
      ];

      const report = await runTemporalVisualQc({
        projectId: 'proj-notoken',
        nodeId: 'shot-notoken',
        mediaId: 'provider-vid-2',
        mediaType: 'video',
        shotPrompt: 'Single continuous take.',
        bible: blankFilmBible('proj-notoken'),
        maxLevel: 3,
        denseFrames,
        client: tokenlessClient,
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(report.visionStatus).toBe('REVIEW_REQUIRED');
      expect(report.temporalGate).toBe('REVIEW_REQUIRED');
      expect(report.verdict).toBe('needs_review');
      expect(report.findings.some((f) => f.defectType === 'unexpected_internal_cut')).toBe(true);
      expect(report.findings.every((f) => f.detectionSource === 'canvas_anomaly')).toBe(true);
    });
  });

  describe('(c) All 5 QC Levels, 16 canonical defects, provenance schema & dense timestamp sampling', () => {
    it('exports all 5 QC levels, all 16 Section-15 canonical defects, and valid 0.25s dense timestamp grids', () => {
      expect(TEMPORAL_QC_LEVELS).toEqual([
        'basic_sample',
        'dense_temporal',
        'critical_burst',
        'cross_shot_continuity',
        'final_film_review',
      ]);
      expect(TEMPORAL_DEFECT_TAXONOMY).toHaveLength(16);
      expect(new Set(TEMPORAL_DEFECT_TAXONOMY)).toEqual(
        new Set([
          'state_teleportation',
          'object_duplication',
          'object_disappearance',
          'premature_completion',
          'incomplete_action',
          'unexpected_internal_cut',
          'actor_duplication',
          'identity_drift',
          'wrong_tool_usage',
          'wrong_ingredient_location',
          'unobserved_required_transfer',
          'temporal_reversal',
          'missing_intermediate_states',
          'audio_mismatch',
          'unexpected_text',
          'camera_discontinuity',
        ]),
      );

      const grid = buildDenseSampleTimestamps(2.0, { intervalSec: 0.25 });
      expect(grid[0]).toBe(0);
      expect(grid[1]).toBe(0.25);
      expect(grid[2]).toBe(0.5);
      expect(grid.length).toBeGreaterThanOrEqual(8);

      return expect(captureDenseTemporalFrames('file:///C:/bad.mp4')).rejects.toBeInstanceOf(
        FrameCaptureError,
      );
    });

    it('executes Level 4 cross-shot continuity (catching temporal_reversal & identity_drift) and Level 5 final film review', async () => {
      const analyzeCalls: number[] = [];
      const mockClient = {
        getConfig: () => ({ baseUrl: 'https://gateway.example/v1', model: 'vision-test', hasToken: true }),
        analyzeImages: vi.fn(async (req: { imageDataUrls: string[]; userText: string }) => {
          analyzeCalls.push(req.imageDataUrls.length);
          if (req.userText.includes('Boundary type: continuous')) {
            return {
              model: 'vision-test',
              text: JSON.stringify({
                verdict: 'needs_regeneration',
                summary: 'Diced chicken reverted to whole raw breast across continuous cut.',
                findings: [
                  {
                    defectType: 'temporal_reversal',
                    category: 'action',
                    severity: 'high',
                    confidence: 0.94,
                    timestampRangeSec: [0, 0.25],
                    expectedState: 'Diced marinated chicken in clear glass bowl matching Shot 1 end',
                    observedState: 'Whole uncut raw chicken breast reappeared on cutting board in Shot 2 start',
                    suggestion: 'Anchor Shot 2 startImage to Shot 1 videoLastFrame and state diced chicken occupancy.',
                  },
                ],
                limitations: [],
              }),
            };
          }
          return {
            model: 'vision-test',
            text: JSON.stringify({
              verdict: 'acceptable',
              summary: 'Clean shot progression.',
              findings: [],
              limitations: [],
            }),
          };
        }),
      };

      const projectId = 'proj-5level';
      const bible = blankFilmBible(projectId);

      const shot1Frames = Array.from({ length: 8 }, (_, i) =>
        toDenseFrame(makeSolidRgbaFrame(24, 24, [120, 95, 75], i * 0.25, i)),
      );
      const shot2Frames = Array.from({ length: 8 }, (_, i) =>
        toDenseFrame(makeSolidRgbaFrame(24, 24, [40, 180, 210], i * 0.25, i)),
      );

      const clip1 = await runTemporalVisualQc({
        projectId,
        nodeId: 'v1',
        mediaId: 'media-v1',
        mediaType: 'video',
        shotPrompt: 'Slice chicken into small cubes and place in glass bowl.',
        bible,
        maxLevel: 3,
        denseFrames: shot1Frames,
        client: mockClient,
      });
      const clip2 = await runTemporalVisualQc({
        projectId,
        nodeId: 'v2',
        mediaId: 'media-v2',
        mediaType: 'video',
        shotPrompt: 'Stir diced chicken in wok.',
        bible,
        maxLevel: 3,
        denseFrames: shot2Frames,
        client: mockClient,
      });

      const level4 = await evaluateCrossShotContinuity({
        projectId,
        bible,
        shots: [
          {
            nodeId: 'v1',
            mediaId: 'media-v1',
            shotPrompt: 'Slice chicken into cubes.',
            boundaryToNext: 'continuous',
            startFrames: shot1Frames.slice(0, 2),
            endFrames: shot1Frames.slice(-2),
            expectedEndState: 'All chicken diced inside glass bowl',
            expectedNextStartState: 'Diced chicken ready to enter hot wok',
          },
          {
            nodeId: 'v2',
            mediaId: 'media-v2',
            shotPrompt: 'Stir diced chicken in wok.',
            boundaryToNext: 'scene_jump',
            startFrames: shot2Frames.slice(0, 2),
            endFrames: shot2Frames.slice(-2),
          },
        ],
        client: mockClient,
      });

      expect(analyzeCalls.every((n) => n >= 1 && n <= 4)).toBe(true);
      expect(level4.gate).toBe('NEEDS_REGENERATION');
      const reversal = level4.findings.find((f) => f.defectType === 'temporal_reversal');
      expect(reversal).toBeDefined();
      expect(reversal).toMatchObject({
        projectId,
        nodeId: 'v2',
        mediaId: 'media-v2',
        level: 'cross_shot_continuity',
        defectType: 'temporal_reversal',
        severity: 'high',
      });
      expect(reversal!.mediaFingerprint).toMatch(/^v1-/);
      expect(reversal!.promptFingerprint).toMatch(/^v1-/);

      const level5 = await evaluateFinalFilmReview({
        projectId,
        bible,
        clipReports: [clip1, clip2],
        continuityReport: level4,
        audioHygiene: {
          expectedAudio: 'foley',
          hasAudioTrack: true,
          mismatchObservations: ['Sizzling cooking wok oil foley played over silent paper-folding intro'],
        },
        delivery: {
          stitchNodeId: 'stitch-1',
          stitchMediaId: 'stitch-idb:final-1',
          stitchProjectId: projectId,
          actualDurationSec: 12,
          expectedTotalDurationSec: 12,
          watermarkStatus: 'cleaned',
          unexpectedOverlayDetected: true,
        },
        client: mockClient,
      });

      expect(level5.levelsCompleted).toEqual([
        'basic_sample',
        'dense_temporal',
        'critical_burst',
        'cross_shot_continuity',
        'final_film_review',
      ]);
      expect(level5.continuityStatus).toBe('FAILED');
      expect(level5.audioStatus).toBe('FAILED');
      expect(level5.finalGate).toBe('NEEDS_REGENERATION');
      expect(level5.coverageScope).toBe('dense_025s_plus_bursts');
      expect(level5.allFindings.some((f) => f.defectType === 'audio_mismatch')).toBe(true);
      expect(level5.allFindings.some((f) => f.defectType === 'unexpected_text')).toBe(true);
    });
  });

  describe('(d) AutonomousVisualQc image node inspection (t2i, videoLastFrame, imageSelect, imageUpscale)', () => {
    it('inspects t2i Start Keyframes and videoLastFrame image nodes instead of rejecting with QC_MEDIA_NOT_READY', async () => {
      expect(IMAGE_QC_KINDS).toEqual(new Set(['t2i', 'imageSelect', 'imageUpscale', 'videoLastFrame']));

      const projectId = 'proj-image-qc';
      const p1 = node('p1', 'prompt', 0, 0, {
        config: { prompt: 'Orange tabby cat wearing green apron beside empty cutting board' },
      });
      const kf1 = node('kf1', 't2i', 240, 0);
      const v1 = node('v1', 'i2v', 500, 0);
      const lf1 = node('lf1', 'videoLastFrame', 760, 0);
      const nodes: FlowNode[] = [p1, kf1, v1, lf1];
      const edges: FlowEdge[] = [
        { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'kf1', targetHandle: 'prompt' },
        { id: 'e2', source: 'p1', sourceHandle: 'prompt', target: 'v1', targetHandle: 'prompt' },
        { id: 'e3', source: 'kf1', sourceHandle: 'image', target: 'v1', targetHandle: 'image' },
        { id: 'e4', source: 'v1', sourceHandle: 'video', target: 'lf1', targetHandle: 'video' },
      ];

      const signatures = runNodeSignatures(nodes, edges, projectId);
      p1.data.status = 'success';
      p1.data.runReceipt = createRunReceipt(signatures.get('p1')!, {
        prompt: { type: 'text', value: p1.data.config.prompt },
      });

      kf1.data.status = 'success';
      kf1.data.result = {
        type: 'image',
        mediaId: 'provider-img-kf1',
        projectId,
        previewUrl: 'https://example.org/kf1.jpg',
      };
      kf1.data.runReceipt = createRunReceipt(signatures.get('kf1')!, {
        image: {
          type: 'image',
          value: { provider: 'GOOGLE_FLOW', mediaId: 'provider-img-kf1', projectId, type: 'IMAGE' },
        },
      });

      v1.data.status = 'success';
      v1.data.result = {
        type: 'video',
        mediaId: 'provider-vid-v1',
        projectId,
        previewUrl: 'https://example.org/v1.mp4',
      };
      v1.data.runReceipt = createRunReceipt(signatures.get('v1')!, {
        video: {
          type: 'video',
          value: { provider: 'GOOGLE_FLOW', mediaId: 'provider-vid-v1', projectId, type: 'VIDEO' },
        },
      });

      lf1.data.status = 'success';
      lf1.data.result = {
        type: 'image',
        mediaId: 'provider-img-lf1',
        projectId,
        previewUrl: 'https://example.org/lf1.jpg',
      };
      lf1.data.runReceipt = createRunReceipt(signatures.get('lf1')!, {
        image: {
          type: 'image',
          value: { provider: 'GOOGLE_FLOW', mediaId: 'provider-img-lf1', projectId, type: 'IMAGE' },
        },
      });

      const bible = blankFilmBible(projectId);
      const snapshot = { projectId, nodes, edges, bible };

      const singleFrame: VisualFrame = { label: 'Ảnh đầu ra', dataUrl: VALID_JPEG };
      const capture = vi.fn(async (_mediaId: string, _pid: string, type: 'image' | 'video') =>
        type === 'image' ? [singleFrame] : [singleFrame, singleFrame, singleFrame],
      );
      const review: QcDependencies['review'] = vi.fn(
        async (args): Promise<VisionReview> => ({
          status: 'reviewed',
          projectId: args.projectId,
          nodeId: args.nodeId,
          mediaId: args.mediaId,
          mediaType: args.mediaType,
          referenceFrameCount: args.referenceFrames?.length ?? 0,
          briefCoverage: args.shotPrompt.trim() ? 'complete_input' : 'absent',
          promptFingerprint: qcPromptFingerprint(args.shotPrompt),
          bibleRevision: args.bible.revision,
          model: 'vision-keyframe-qc',
          frameCount: args.frames.length,
          checkedAt: Date.now(),
          verdict: 'acceptable',
          summary: `Verified ${args.nodeId} (${args.mediaType}) placement and wardrobe.`,
          findings: [],
          limitations: [],
        }),
      );

      const res = await runAutonomousQc({
        snapshot: () => snapshot,
        nodeIds: ['kf1', 'lf1'],
        dependencies: {
          capture,
          review,
          read: readVisionReviews,
          save: saveVisionReview,
        },
      });

      expect(res.reviewedCount).toBe(2);
      expect(res.items.find((i) => i.nodeId === 'kf1')?.status).toBe('reviewed');
      expect(res.items.find((i) => i.nodeId === 'kf1')?.review?.mediaType).toBe('image');
      expect(res.items.find((i) => i.nodeId === 'lf1')?.status).toBe('reviewed');
      expect(res.items.find((i) => i.nodeId === 'lf1')?.review?.mediaType).toBe('image');
      // videoLastFrame inherited upstream shot prompt!
      expect(res.items.find((i) => i.nodeId === 'lf1')?.review?.briefCoverage).toBe('complete_input');

      // Second call reuses fresh persisted image reviews without re-capturing
      const reused = await runAutonomousQc({
        snapshot: () => snapshot,
        nodeIds: ['kf1', 'lf1'],
        dependencies: {
          capture,
          review,
          read: readVisionReviews,
          save: saveVisionReview,
        },
      });
      expect(reused.items.every((i) => i.status === 'reused')).toBe(true);
    });
  });

  describe('(e) Verification honesty (coverageScope) & (f) visionQcEvidence journal persistence round-trip', () => {
    it('never claims full_frame_verified on sampled stills or 0.25s sub-FPS sweeps', () => {
      // Even if someone passes everyNativeFrameVerified: true with 3 sampled stills, honesty guard refuses!
      expect(
        resolveHonestCoverageScope({
          mediaType: 'video',
          sampledStillsCount: 3,
          denseSampleCount: 3,
          burstWindowCount: 0,
          maxLevelExecuted: 1,
          totalNativeFrameCount: 3,
          inspectedNativeFrameCount: 3,
          everyNativeFrameVerified: true,
        }),
      ).toBe('sampled_stills');

      // 0.25s dense sweep (24 samples out of 144 native 24fps frames) -> dense_025s_plus_bursts, NOT full_frame_verified
      expect(
        resolveHonestCoverageScope({
          mediaType: 'video',
          sampledStillsCount: 3,
          denseSampleCount: 24,
          burstWindowCount: 2,
          maxLevelExecuted: 3,
          totalNativeFrameCount: 144,
          inspectedNativeFrameCount: 24,
          everyNativeFrameVerified: true,
        }),
      ).toBe('dense_025s_plus_bursts');

      // Only genuine 100% native frame decode passes full_frame_verified
      expect(
        resolveHonestCoverageScope({
          mediaType: 'video',
          sampledStillsCount: 3,
          denseSampleCount: 144,
          burstWindowCount: 2,
          maxLevelExecuted: 3,
          totalNativeFrameCount: 144,
          inspectedNativeFrameCount: 144,
          everyNativeFrameVerified: true,
        }),
      ).toBe('full_frame_verified');
    });

    it('persists and round-trips VisionReview with temporal summary in localStorage while rejecting spoofed full_frame_verified on 3 stills', () => {
      const projectId = 'proj-journal-temporal';
      const promptFp = qcPromptFingerprint('A chef folding origami crane cleanly.');
      const mediaFp = qcPromptFingerprint(`${projectId}::v1::media-1`);

      const temporal: TemporalQcSummary = {
        maxLevelExecuted: 3,
        levelsCompleted: ['basic_sample', 'dense_temporal', 'critical_burst'],
        coverageScope: 'dense_025s_plus_bursts',
        denseSampleCount: 17,
        burstWindowCount: 2,
        visionBatchCount: 3,
        hardCutCount: 0,
        teleportSpikeCount: 1,
        motionPeakCount: 4,
        expectedRepetitions: 4,
        frozenHoldCount: 0,
        blackFrameCount: 0,
        blurMeltFrameCount: 0,
        temporalGate: 'NEEDS_REGENERATION',
        visionStatus: 'VERIFIED',
        temporalFindings: [
          {
            findingId: 'v1-burst-1-1',
            projectId,
            nodeId: 'v1',
            mediaId: 'media-1',
            mediaFingerprint: mediaFp,
            promptFingerprint: promptFp,
            level: 'critical_burst',
            defectType: 'premature_completion',
            severity: 'high',
            confidence: 0.93,
            timestampRangeSec: [1.0, 1.75],
            frameRange: [4, 7],
            expectedState: 'Flat square paper undergoing second diagonal crease',
            observedState: 'Paper snaps directly into finished crane without intermediate wing folds',
            detectionSource: 'corroborated',
            suggestedRepair: 'Show single diagonal valley fold only; split final wing folds into Shot 2.',
          },
        ],
      };

      const review: VisionReview = {
        status: 'reviewed',
        projectId,
        nodeId: 'v1',
        mediaId: 'media-1',
        mediaType: 'video',
        referenceFrameCount: 1,
        briefCoverage: 'complete_input',
        promptFingerprint: promptFp,
        bibleRevision: 1,
        model: 'vision-temporal-test',
        frameCount: 3, // Primary anchor pass stays in 1..3 for v1 journal compatibility
        checkedAt: 1700000000000,
        verdict: 'needs_regeneration',
        summary: 'Premature origami completion detected in critical burst.',
        findings: [
          {
            category: 'action',
            severity: 'high',
            observation: 'Paper snaps directly into finished crane.',
            suggestion: 'Show single diagonal valley fold only.',
          },
        ],
        limitations: ['Inspected at 0.25s dense intervals plus localized bursts.'],
        temporal,
      };

      saveVisionReview(review);

      const rawJournal = localStorage.getItem(`flowgraph.visionQcReviews.v1.${projectId}`) ?? '';
      expect(rawJournal).not.toContain('data:image');

      const loaded = currentVisionReview(projectId, 'v1', 'media-1', 1);
      expect(loaded).toBeDefined();
      expect(loaded?.temporal).toEqual(temporal);
      expect(readVisionReviews(projectId)).toHaveLength(1);

      // Reject dishonest full_frame_verified when denseSampleCount <= 3
      const dishonest: VisionReview = {
        ...review,
        nodeId: 'v2',
        checkedAt: 1700000000100,
        temporal: {
          ...temporal,
          coverageScope: 'full_frame_verified',
          denseSampleCount: 3,
        },
      };
      expect(() => saveVisionReview(dishonest)).toThrow('INVALID_QC_REVIEW');
    });
  });
});
