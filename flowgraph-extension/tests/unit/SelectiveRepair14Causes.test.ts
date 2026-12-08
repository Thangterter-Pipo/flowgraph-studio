// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import {
  qcSourceFingerprint,
  type AutoReview,
  type QcSnapshot,
} from '../../src/agent/evaluation/AutonomousVisualQc';
import { inspectProductionQuality } from '../../src/agent/evaluation/ProductionQualityGate';
import {
  applyAffirmativeSurgicalReplacement,
  compressRepairPrompt,
} from '../../src/agent/evaluation/PromptCompressor';
import {
  assessRepairHistory,
  computeDefaultMaxRepairCredits,
  confirmRepairAttempt,
  estimateNodesCredits,
  readRepairLedger,
  reserveRepairAttempt,
} from '../../src/agent/evaluation/RepairLedger';
import {
  FAILURE_CAUSE_CODES,
  REPAIR_STRATEGY_KINDS,
  rewriteFindingAffirmatively,
  selectSelectiveRepairStrategy,
  type DiagnosableFinding,
  type FailureCauseCode,
} from '../../src/agent/evaluation/RepairStrategySelector';
import { planSelectiveRepair } from '../../src/agent/evaluation/SelectiveRepairPlanner';
import { blankFilmBible } from '../../src/agent/filmBible';
import { qcPromptFingerprint, qcShotPrompt } from '../../src/agent/qcPromptIdentity';
import { rejectQcStyleDrift } from '../../src/agent/qcStyleGuard';
import { saveVisionReview } from '../../src/agent/visionQcEvidence';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { createRunReceipt, runNodeSignatures } from '../../src/ui/studio/workflowRunMode';

const PROJECT_ID = 'section17-selective-repair';

function stampSuccessReceipts(projectId: string, nodes: FlowNode[], edges: FlowEdge[]) {
  const signatures = runNodeSignatures(nodes, edges, projectId);
  for (const n of nodes) {
    if (n.data.kind === 'download') continue;
    n.data.status = 'success';
    const mediaId = `provider-${n.id}`;
    if (n.data.kind === 'prompt') {
      n.data.runReceipt = createRunReceipt(signatures.get(n.id)!, {
        prompt: { type: 'text', value: n.data.config.prompt },
      });
    } else if (n.data.kind === 't2i' || n.data.kind === 'videoLastFrame') {
      n.data.result = {
        type: 'image',
        mediaId,
        projectId,
        previewUrl: `https://example.org/${n.id}.png`,
      };
      n.data.runReceipt = createRunReceipt(signatures.get(n.id)!, {
        image: {
          type: 'image',
          value: { provider: 'GOOGLE_FLOW', mediaId, projectId, type: 'IMAGE' },
        },
      });
    } else if (['t2v', 'i2v', 'reference', 'interpolation', 'extend', 'videoConcat'].includes(n.data.kind)) {
      const videoId = n.data.kind === 'videoConcat' ? `stitch-idb:${n.id}` : mediaId;
      n.data.result = {
        type: 'video',
        mediaId: videoId,
        projectId,
        previewUrl: `https://example.org/${n.id}.mp4`,
      };
      n.data.runReceipt = createRunReceipt(signatures.get(n.id)!, {
        video: {
          type: 'video',
          value: { provider: 'GOOGLE_FLOW', mediaId: videoId, projectId, type: 'VIDEO' },
        },
      });
    }
  }
}

function makeAutoReview(
  s: QcSnapshot,
  nodeId: string,
  findings: DiagnosableFinding[],
  overrides?: Partial<AutoReview>,
): AutoReview {
  const shot = s.nodes.find((n) => n.id === nodeId)!;
  return {
    status: 'reviewed',
    projectId: s.projectId,
    nodeId,
    mediaId: shot.data.result!.mediaId!,
    mediaType: shot.data.result!.type,
    referenceFrameCount: 0,
    referenceMediaIds: [],
    briefCoverage: 'complete_input',
    sourceFingerprint: qcSourceFingerprint(nodeId, s),
    promptFingerprint: qcPromptFingerprint(qcShotPrompt(shot, s.nodes, s.edges)),
    bibleRevision: s.bible.revision,
    model: 'vision-section17-test',
    frameCount: 3,
    checkedAt: 1_000,
    verdict: 'needs_regeneration',
    summary: 'Detected actionable high-severity visual defect.',
    findings,
    limitations: ['Sampled 3 frames'],
    ...overrides,
  };
}

function buildKeyframeI2vWorkflow(projectId = PROJECT_ID): QcSnapshot {
  const nodes: FlowNode[] = [
    node('anchor0_p', 'prompt', 0, 0, {
      config: { prompt: '3D anime orange tabby cat chef wearing a forest green apron.' },
    }),
    node('anchor0_t2i', 't2i', 260, 0),
    node('shot0_p', 'prompt', 0, 220, {
      config: { prompt: '3D anime orange cat chef in green apron washing herbs at sink.' },
    }),
    node('shot0_t2v', 't2v', 260, 220, {
      config: { model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9 (Landscape)' },
    }),
    node('shot1_keyp', 'prompt', 0, 440, {
      config: {
        prompt:
          '3D anime kitchen counter: full cup beside raw cut chicken; spoon inside clear glass mixing bowl; wooden cutting board on left.',
      },
    }),
    node('shot1_key', 't2i', 260, 440),
    node('shot1_p', 'prompt', 260, 620, {
      config: {
        prompt: '3D anime orange tabby cat in green apron pours marinade from clear cup into clear glass mixing bowl.',
      },
    }),
    node('shot1_i2v', 'i2v', 560, 440, {
      config: { model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9' },
    }),
    node('stitch', 'videoConcat', 880, 320),
    node('dl', 'download', 1160, 320),
  ];

  const edges: FlowEdge[] = [
    { id: 'e-a0', source: 'anchor0_p', sourceHandle: 'prompt', target: 'anchor0_t2i', targetHandle: 'prompt' },
    { id: 'e-s0', source: 'shot0_p', sourceHandle: 'prompt', target: 'shot0_t2v', targetHandle: 'prompt' },
    { id: 'e-k1p', source: 'shot1_keyp', sourceHandle: 'prompt', target: 'shot1_key', targetHandle: 'prompt' },
    { id: 'e-k1-i2v', source: 'shot1_key', sourceHandle: 'image', target: 'shot1_i2v', targetHandle: 'image' },
    { id: 'e-s1p', source: 'shot1_p', sourceHandle: 'prompt', target: 'shot1_i2v', targetHandle: 'prompt' },
    { id: 'e-st0', source: 'shot0_t2v', sourceHandle: 'video', target: 'stitch', targetHandle: 'videos' },
    { id: 'e-st1', source: 'shot1_i2v', sourceHandle: 'video', target: 'stitch', targetHandle: 'videos' },
    { id: 'e-dl', source: 'stitch', sourceHandle: 'video', target: 'dl', targetHandle: 'media' },
  ];

  stampSuccessReceipts(projectId, nodes, edges);
  const bible = blankFilmBible(projectId);
  bible.characters = [
    {
      id: 'cat-chef',
      name: 'Miu',
      description: '3D anime orange tabby cat chef wearing a forest green apron, feline paws only',
      referenceMediaId: 'provider-anchor0_t2i',
    },
  ];
  return { projectId, nodes, edges, bible };
}

beforeEach(() => {
  localStorage.clear();
});

describe('Section 17 — 14-Cause Selective Repair, Affirmative Rewrites & Bounded Retry Ledger', () => {
  it('defines all 14 canonical FailureCauseCodes and all 11 RepairStrategyKinds and classifies each cause cleanly', () => {
    expect(FAILURE_CAUSE_CODES).toEqual([
      'USER_INTENT_MISMATCH',
      'STORY_DNA_DRIFT',
      'CHARACTER_IDENTITY_DRIFT',
      'WARDROBE_PROP_COLOR_DRIFT',
      'START_KEYFRAME_PLACEMENT_ERROR',
      'PROMPT_AMBIGUITY_OR_CONFLICT',
      'ACTION_OVERLOAD_TRUNCATION',
      'DURATION_INSUFFICIENT',
      'MODEL_OR_CONFIG_MISMATCH',
      'PORT_OR_CONNECTION_ERROR',
      'MODEL_CAPABILITY_LIMITATION',
      'PROVIDER_OR_EXECUTOR_ERROR',
      'CONTINUITY_CHAIN_POISONED',
      'POSTPROCESS_OR_OVERLAY_ARTIFACT',
    ]);
    expect(REPAIR_STRATEGY_KINDS).toEqual([
      'affirmative_state_rewrite',
      'upstream_keyframe_redirect',
      'reduce_actions_or_split_shot',
      'increase_duration_within_capability',
      'switch_model_or_strategy',
      'add_or_lock_end_frame',
      'change_transition_boundary',
      'fix_graph_wiring',
      'zero_credit_postprocess',
      'record_model_limitation_and_stop',
      'escalate_human_review',
    ]);

    const s = buildKeyframeI2vWorkflow();
    const continuousNodes: FlowNode[] = [
      ...s.nodes,
      node('vlf1', 'videoLastFrame', 700, 520),
      node('shot2_p', 'prompt', 700, 680, { config: { prompt: 'Cat stirs marinated chicken in bowl.' } }),
      node('shot2_i2v', 'i2v', 920, 520, { config: { model: 'Omni 1.2 Flash', duration: '6 seconds' } }),
    ];
    const continuousEdges: FlowEdge[] = [
      ...s.edges,
      { id: 'e-vlf', source: 'shot1_i2v', sourceHandle: 'video', target: 'vlf1', targetHandle: 'video' },
      { id: 'e-vlf-s2', source: 'vlf1', sourceHandle: 'image', target: 'shot2_i2v', targetHandle: 'image' },
      { id: 'e-s2p', source: 'shot2_p', sourceHandle: 'prompt', target: 'shot2_i2v', targetHandle: 'prompt' },
    ];
    stampSuccessReceipts(PROJECT_ID, continuousNodes, continuousEdges);

    // Build a 4s Veo node (SERVICE_TIER_ADVANCED supports 4s/6s/8s) and a 6s Omni node to test duration bump vs ceiling split
    const veoShort = node('veo_4s', 't2v', 0, 800, {
      config: {
        model: 'Veo 3.1 - Lite',
        serviceTier: 'SERVICE_TIER_ADVANCED',
        duration: '4 seconds',
        prompt: 'Cat folds clay paper cleanly.',
      },
    });
    const omniMid = node('omni_6s', 't2v', 0, 900, {
      config: { model: 'Omni 1.2 Flash', duration: '6 seconds', prompt: 'Cat slices four carrots steadily.' },
    });
    const failedExec = node('failed_shot', 't2v', 0, 1000, {
      status: 'failed',
      errorCode: 'PROVIDER_TIMEOUT',
      config: { prompt: 'Rainy street.' },
    });
    const allNodes = [...continuousNodes, veoShort, omniMid, failedExec];

    const observedCauses = new Set<FailureCauseCode>();

    // 1. USER_INTENT_MISMATCH
    const d1 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      bible: s.bible,
      findings: [
        {
          category: 'action',
          severity: 'high',
          defectType: 'wrong_tool_usage',
          observation: 'A human hand enters top-right holding metal tongs instead of cat paws.',
          suggestion: "Do not show human hands; don't use offscreen helper hand.",
        },
      ],
    });
    expect(d1.failureCauses).toContain('USER_INTENT_MISMATCH');
    expect(d1.primaryStrategy).toBe('affirmative_state_rewrite');
    expect(d1.affirmativeClauses[0]).toMatch(/own furry paws/i);
    expect(d1.affirmativeClauses[0]).not.toMatch(/\b(?:do not|don't)\b/i);
    d1.failureCauses.forEach((c) => observedCauses.add(c));

    // 2. STORY_DNA_DRIFT
    const d2 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      bible: s.bible,
      findings: [
        {
          category: 'style',
          severity: 'high',
          observation: 'Medium drift from 3D anime to photoreal live-action cat.',
          suggestion: 'Maintain stylized 3D anime rendering matching Story DNA.',
        },
      ],
    });
    expect(d2.failureCauses).toContain('STORY_DNA_DRIFT');
    d2.failureCauses.forEach((c) => observedCauses.add(c));

    // 3. CHARACTER_IDENTITY_DRIFT
    const d3 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      bible: s.bible,
      findings: [
        {
          category: 'identity',
          severity: 'high',
          defectType: 'identity_drift',
          observation: 'Different grey British Shorthair breed appears instead of orange tabby Miu.',
          suggestion: 'Bind character reference image.',
        },
      ],
    });
    expect(d3.failureCauses).toContain('CHARACTER_IDENTITY_DRIFT');
    expect(d3.primaryStrategy).toBe('switch_model_or_strategy');
    d3.failureCauses.forEach((c) => observedCauses.add(c));

    // 4. WARDROBE_PROP_COLOR_DRIFT (on i2v -> redirects to upstream t2i keyframe!)
    const d4 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot1_i2v',
      nodes: allNodes,
      edges: continuousEdges,
      bible: s.bible,
      findings: [
        {
          category: 'wardrobe',
          severity: 'high',
          observation: 'Apron color drifted blue instead of green in start keyframe.',
          suggestion: "Don't use blue apron; no blue fabric.",
        },
      ],
    });
    expect(d4.failureCauses).toContain('WARDROBE_PROP_COLOR_DRIFT');
    expect(d4.primaryStrategy).toBe('upstream_keyframe_redirect');
    expect(d4.targetNodeId).toBe('shot1_keyp');
    d4.failureCauses.forEach((c) => observedCauses.add(c));

    // 5. START_KEYFRAME_PLACEMENT_ERROR
    const d5 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot1_i2v',
      nodes: allNodes,
      edges: continuousEdges,
      bible: s.bible,
      findings: [
        {
          category: 'composition',
          severity: 'high',
          defectType: 'wrong_ingredient_location',
          observation: 'Raw diced chicken pieces are on the wooden cutting board outside the clear glass mixing bowl.',
          suggestion: 'No chicken on the cutting board; do not place chicken outside the bowl.',
        },
      ],
    });
    expect(d5.failureCauses).toContain('START_KEYFRAME_PLACEMENT_ERROR');
    expect(d5.primaryStrategy).toBe('upstream_keyframe_redirect');
    expect(d5.repairScope).toBe('upstream_keyframe');
    expect(d5.targetNodeId).toBe('shot1_keyp');
    d5.failureCauses.forEach((c) => observedCauses.add(c));

    // 6. PROMPT_AMBIGUITY_OR_CONFLICT
    const d6 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'action',
          severity: 'high',
          defectType: 'unexpected_internal_cut',
          observation: 'Unexpected internal hard cut at 5.6s jumping prematurely to frying wok.',
          suggestion: "Don't hard cut to next cooking scene.",
        },
      ],
    });
    expect(d6.failureCauses).toContain('PROMPT_AMBIGUITY_OR_CONFLICT');
    expect(d6.primaryStrategy).toBe('affirmative_state_rewrite');
    d6.failureCauses.forEach((c) => observedCauses.add(c));

    // 7. ACTION_OVERLOAD_TRUNCATION (at Veo 8s ceiling -> split shot!)
    const d7 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'action',
          severity: 'high',
          defectType: 'state_teleportation',
          observation: 'Too many compound actions (wash, chop 4 aromatics, transfer, stir) truncated at 8s ceiling.',
          suggestion: 'Split into two shots with one atomic action per clip.',
        },
      ],
    });
    expect(d7.failureCauses).toContain('ACTION_OVERLOAD_TRUNCATION');
    expect(d7.primaryStrategy).toBe('reduce_actions_or_split_shot');
    expect(d7.recommendedSplit?.shouldSplitShot).toBe(true);
    expect(d7.recommendedSplit?.maxModelDurationSeconds).toBe(8);
    d7.failureCauses.forEach((c) => observedCauses.add(c));

    // 8. DURATION_INSUFFICIENT (Veo 4s -> 8s and Omni 6s -> 10s!)
    const d8Veo = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'veo_4s',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'motion',
          severity: 'high',
          defectType: 'incomplete_action',
          observation: 'Single paper fold action cut off right before crease settles; 4s duration insufficient.',
          suggestion: 'Increase duration so fold completes.',
        },
      ],
    });
    expect(d8Veo.failureCauses).toContain('DURATION_INSUFFICIENT');
    expect(d8Veo.primaryStrategy).toBe('increase_duration_within_capability');
    expect(d8Veo.recommendedDuration).toBe('8 seconds');
    d8Veo.failureCauses.forEach((c) => observedCauses.add(c));

    const d8Omni = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'omni_6s',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'motion',
          severity: 'high',
          defectType: 'incomplete_action',
          observation: 'Fourth carrot slice cut off before finishing; duration too short at 6s.',
          suggestion: 'Extend clip length within Omni capability.',
        },
      ],
    });
    expect(d8Omni.primaryStrategy).toBe('increase_duration_within_capability');
    expect(d8Omni.recommendedDuration).toBe('10 seconds');

    // 9. MODEL_OR_CONFIG_MISMATCH
    const d9 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'other',
          severity: 'high',
          defectType: 'audio_mismatch',
          observation: 'Config mismatch: nativeAudio disabled and wrong model variant configured for dialogue.',
          suggestion: 'Switch model config to audio-enabled variant.',
        },
      ],
    });
    expect(d9.failureCauses).toContain('MODEL_OR_CONFIG_MISMATCH');
    expect(d9.primaryStrategy).toBe('switch_model_or_strategy');
    d9.failureCauses.forEach((c) => observedCauses.add(c));

    // 10. PORT_OR_CONNECTION_ERROR
    const d10 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: [
        ...continuousEdges,
        { id: 'e-shared-conflict', source: 'shot0_p', sourceHandle: 'prompt', target: 'veo_4s', targetHandle: 'prompt' },
      ],
      findings: [
        {
          category: 'other',
          severity: 'high',
          observation: 'Shared prompt socket conflict between shot0_t2v and veo_4s.',
          suggestion: 'Disconnect shared prompt edge and wire a dedicated prompt node.',
        },
      ],
    });
    expect(d10.failureCauses).toContain('PORT_OR_CONNECTION_ERROR');
    expect(d10.primaryStrategy).toBe('fix_graph_wiring');
    d10.failureCauses.forEach((c) => observedCauses.add(c));

    // 11. MODEL_CAPABILITY_LIMITATION
    const d11 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      priorAttemptsOnNode: 2,
      findings: [
        {
          category: 'action',
          severity: 'high',
          observation: 'Model capability limitation: fine finger typography limit and persistent occlusion physics melt.',
          suggestion: 'Simplify staging or accept model ceiling.',
        },
      ],
    });
    expect(d11.failureCauses).toContain('MODEL_CAPABILITY_LIMITATION');
    expect(d11.primaryStrategy).toBe('record_model_limitation_and_stop');
    expect(d11.haltsRetries).toBe(true);
    expect(d11.requiresPaidRender).toBe(false);
    d11.failureCauses.forEach((c) => observedCauses.add(c));

    // 12. PROVIDER_OR_EXECUTOR_ERROR
    const d12 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'failed_shot',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [],
    });
    expect(d12.failureCauses).toContain('PROVIDER_OR_EXECUTOR_ERROR');
    expect(d12.primaryStrategy).toBe('escalate_human_review');
    expect(d12.requiresPaidRender).toBe(false);
    d12.failureCauses.forEach((c) => observedCauses.add(c));

    // 13. CONTINUITY_CHAIN_POISONED
    const d13 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot2_i2v',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'composition',
          severity: 'high',
          defectType: 'temporal_reversal',
          observation: 'Opening frame from videoLastFrame already has chicken outside bowl inherited from previous shot.',
          suggestion: 'Fix upstream source shot or switch to anchored keyframe_i2v.',
        },
      ],
    });
    expect(d13.failureCauses).toContain('CONTINUITY_CHAIN_POISONED');
    expect(d13.primaryStrategy).toBe('change_transition_boundary');
    expect(d13.continuityQuarantine?.upstreamSourceShotId).toBe('shot1_i2v');
    d13.failureCauses.forEach((c) => observedCauses.add(c));

    // 14. POSTPROCESS_OR_OVERLAY_ARTIFACT
    const d14 = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'shot0_t2v',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'artifact',
          severity: 'high',
          defectType: 'unexpected_text',
          observation: 'Fixed corner watermark sparkle overlay in bottom-right corner.',
          suggestion: 'Route through local watermark postprocess cleanup.',
        },
      ],
    });
    expect(d14.failureCauses).toContain('POSTPROCESS_OR_OVERLAY_ARTIFACT');
    expect(d14.primaryStrategy).toBe('zero_credit_postprocess');
    expect(d14.requiresPaidRender).toBe(false);
    d14.failureCauses.forEach((c) => observedCauses.add(c));

    // End-frame lock strategy coverage (`add_or_lock_end_frame`)
    const dEndLock = selectSelectiveRepairStrategy({
      projectId: PROJECT_ID,
      nodeId: 'veo_4s',
      nodes: allNodes,
      edges: continuousEdges,
      findings: [
        {
          category: 'composition',
          severity: 'high',
          observation: 'Final landing pose drifts away from target box placement.',
          suggestion: 'Add end frame anchor via start-end interpolation to lock final placement.',
        },
      ],
    });
    expect(dEndLock.primaryStrategy).toBe('add_or_lock_end_frame');

    // Verify all 14 canonical causes were exercised!
    expect([...observedCauses].sort()).toEqual([...FAILURE_CAUSE_CODES].sort());
  });

  it('redirects i2v placement & wardrobe bugs to unshared upstream t2i keyframe and preserves all unrelated paid clips', async () => {
    const s = buildKeyframeI2vWorkflow();
    const review = makeAutoReview(s, 'shot1_i2v', [
      {
        category: 'composition',
        severity: 'high',
        defectType: 'wrong_ingredient_location',
        observation:
          'Opening frame shows raw diced chicken pieces sitting on the wooden cutting board outside the clear glass mixing bowl.',
        suggestion: "Do not put chicken on the cutting board; no chicken outside the bowl; don't leave bowl empty.",
      },
    ]);
    saveVisionReview(review);

    const plan = planSelectiveRepair(s, 'shot1_i2v', [review]);
    expect(plan.repairScope).toBe('upstream_keyframe');
    expect(plan.strategy).toBe('upstream_keyframe_redirect');
    expect(plan.upstreamKeyframeNodeId).toBe('shot1_key');
    expect(plan.targetNodeId).toBe('shot1_keyp');
    expect(plan.affectedNodeIds).toEqual(expect.arrayContaining(['shot1_keyp', 'shot1_key', 'shot1_i2v', 'stitch', 'dl']));
    expect(plan.affectedNodeIds).not.toContain('anchor0_t2i');
    expect(plan.affectedNodeIds).not.toContain('shot0_t2v');
    expect(plan.regenerateNodeIds).toEqual(['shot1_key', 'shot1_i2v']);
    expect(plan.preserveNodeIds).toEqual(['anchor0_t2i', 'shot0_t2v']);
    expect(plan.canContinueSelectively).toBe(true);

    // Affirmative occupancy rewrite without negative-prompt bloat
    expect(plan.proposedPrompt).not.toContain('[QC REPAIR GUIDANCE');
    expect(plan.proposedPrompt).not.toMatch(/\b(?:do not|don't|no chicken)\b/i);
    expect(plan.proposedPrompt).toMatch(/inside the clear glass mixing bowl/i);
    expect(plan.proposedPrompt).toMatch(/cutting board is empty/i);

    // Execute end-to-end via tool runner and verify unaffected paid receipts remain intact
    let liveNodes = s.nodes;
    const anchorReceiptBefore = liveNodes.find((n) => n.id === 'anchor0_t2i')!.data.runReceipt;
    const shot0ReceiptBefore = liveNodes.find((n) => n.id === 'shot0_t2v')!.data.runReceipt;
    const launchRender = vi.fn();

    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => liveNodes,
      setNodes: (fn) => {
        liveNodes = fn(liveNodes);
      },
      getEdges: () => s.edges,
      setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: PROJECT_ID }),
      onRequestApproval: vi.fn().mockResolvedValue(true),
      onRunWorkflow: launchRender,
    });

    const planned = await runner.executeTool('plan_selective_repair', { nodeId: 'shot1_i2v' });
    expect(planned.success).toBe(true);
    expect(planned.plan.targetNodeId).toBe('shot1_keyp');

    const applied = await runner.executeTool('apply_selective_repair', { planId: planned.planId });
    expect(applied.success).toBe(true);
    expect(applied.ledgerConfirmed).toBe(true);
    expect(applied.renderDispatched).toBe(false);
    expect(launchRender).not.toHaveBeenCalled();

    // Upstream keyframe + dependent i2v + stitch invalidated for selective Continue
    expect(liveNodes.find((n) => n.id === 'shot1_keyp')!.data.config.prompt).toBe(plan.proposedPrompt);
    expect(liveNodes.find((n) => n.id === 'shot1_key')!.data.status).toBe('idle');
    expect(liveNodes.find((n) => n.id === 'shot1_i2v')!.data.status).toBe('idle');
    expect(liveNodes.find((n) => n.id === 'stitch')!.data.status).toBe('idle');

    // Unrelated paid clips 100% preserved!
    const anchorAfter = liveNodes.find((n) => n.id === 'anchor0_t2i')!;
    const shot0After = liveNodes.find((n) => n.id === 'shot0_t2v')!;
    expect(anchorAfter.data.status).toBe('success');
    expect(anchorAfter.data.result?.mediaId).toBe('provider-anchor0_t2i');
    expect(anchorAfter.data.runReceipt).toEqual(anchorReceiptBefore);
    expect(shot0After.data.status).toBe('success');
    expect(shot0After.data.result?.mediaId).toBe('provider-shot0_t2v');
    expect(shot0After.data.runReceipt).toEqual(shot0ReceiptBefore);
  });

  it('replaces negative-prompt suffix stacking with lock-preserving affirmative surgical compaction within 1150 chars', () => {
    const baseOriginal = [
      '3D anime culinary close-up, 24fps, 16:9.',
      '[CHARACTER_DNA] Miu: orange tabby cat chef, white muzzle, expressive amber eyes, feline paws only.',
      'Wardrobe: forest green apron tied neatly.',
      'Workspace: clear glass mixing bowl centered on warm oak counter beside empty wooden cutting board.',
      '[SOFT_ATMOSPHERE] Soft ambient atmospheric micro-particles drifting gently in the background, ultra-detailed 8k, octane render, award-winning masterpiece.',
      'Action: Miu pours golden marinade into the bowl, then hard cut to cooking after 20 minutes marinating.',
      'No watermark, no text, no logo, no subtitles, no background music, no voiceover.',
      '[HARD_CONSTRAINTS] forest green apron; clear glass mixing bowl; feline paws only; 3D anime medium.',
    ].join(' ');

    const findings: DiagnosableFinding[] = [
      {
        category: 'composition',
        severity: 'high',
        defectType: 'wrong_ingredient_location',
        observation: 'Raw diced chicken pieces are sitting on the wooden cutting board outside the clear glass mixing bowl.',
        suggestion:
          "Do not place chicken on the cutting board; no chicken outside the clear glass mixing bowl; don't make the bowl opaque.",
      },
      {
        category: 'action',
        severity: 'high',
        defectType: 'unexpected_internal_cut',
        observation: 'Clip hard-cuts at 5.6s to a frying wok instead of staying in marinating prep.',
        suggestion: "Don't cut to the wok; no premature cooked state; never jump scenes mid-clip.",
      },
    ];

    const bloatedNegativeSuffix =
      baseOriginal +
      '\n\n[QC REPAIR GUIDANCE — proposed, not rendered]\n' +
      findings.map((f, i) => `QC ${i + 1} [${f.category}]: ${f.suggestion} ${'Do not repeat error. '.repeat(14)}`).join('\n');

    expect(bloatedNegativeSuffix.length).toBeGreaterThan(1150);

    const compressed = compressRepairPrompt(baseOriginal, bloatedNegativeSuffix, findings);
    expect(compressed).toBeDefined();
    expect(compressed!.method).toBe('affirmative-surgical');
    expect(compressed!.prompt.length).toBeLessThanOrEqual(1150);
    expect(compressed!.prompt).not.toContain('[QC REPAIR GUIDANCE');
    expect(compressed!.prompt).not.toContain('then hard cut to cooking');
    expect(compressed!.prompt).not.toMatch(/\b(?:do not|don't)\b/i);

    // Protected locks preserved 100%
    expect(compressed!.prompt).toContain('[HARD_CONSTRAINTS]');
    expect(compressed!.prompt).toContain('[CHARACTER_DNA]');
    expect(compressed!.prompt).toContain('forest green apron');
    expect(compressed!.prompt).toContain('clear glass mixing bowl');
    expect(compressed!.prompt).toContain('3D anime');
    expect(rejectQcStyleDrift(baseOriginal, compressed!.prompt)).toBeUndefined();

    // Direct affirmative clause helper check
    const clause = rewriteFindingAffirmatively(findings[0], {
      cause: 'START_KEYFRAME_PLACEMENT_ERROR',
      originalPrompt: baseOriginal,
    });
    expect(clause).toMatch(/inside the clear glass mixing bowl/i);
    expect(clause).not.toMatch(/\b(?:no|don't|do not)\b/i);
    expect(applyAffirmativeSurgicalReplacement(baseOriginal, findings)).not.toContain('[QC REPAIR GUIDANCE');
  });

  it('quarantines poisoned videoLastFrame -> i2v continuity chains instead of re-rendering victim shot in a loop', () => {
    const s = buildKeyframeI2vWorkflow();
    const vlf = node('vlf_1_2', 'videoLastFrame', 700, 440);
    const shot2Prompt = node('shot2_p', 'prompt', 700, 620, {
      config: { prompt: '3D anime orange cat in green apron tosses coated chicken in clear glass mixing bowl.' },
    });
    const shot2 = node('shot2_i2v', 'i2v', 940, 440, {
      config: { model: 'Veo 3.1 - Lite', duration: '8 seconds', aspectRatio: '16:9' },
    });
    s.nodes.splice(8, 0, vlf, shot2Prompt, shot2);
    s.edges.push(
      { id: 'e-s1-vlf', source: 'shot1_i2v', sourceHandle: 'video', target: 'vlf_1_2', targetHandle: 'video' },
      { id: 'e-vlf-s2', source: 'vlf_1_2', sourceHandle: 'image', target: 'shot2_i2v', targetHandle: 'image' },
      { id: 'e-s2p', source: 'shot2_p', sourceHandle: 'prompt', target: 'shot2_i2v', targetHandle: 'prompt' },
      { id: 'e-s2-st', source: 'shot2_i2v', sourceHandle: 'video', target: 'stitch', targetHandle: 'videos' },
    );
    stampSuccessReceipts(s.projectId, s.nodes, s.edges);

    const poisonedReview = makeAutoReview(s, 'shot2_i2v', [
      {
        category: 'composition',
        severity: 'high',
        defectType: 'temporal_reversal',
        observation:
          'Opening frame from videoLastFrame already has chicken scattered on board inherited from previous shot shot1_i2v.',
        suggestion: 'Ensure chicken is inside bowl at end of previous shot before continuous handoff.',
      },
    ]);

    // Case A: Upstream source shot has an unshared prompt (`shot1_p`) -> redirects upstream to `shot1_p`, preserving `shot0_t2v` & `anchor0_t2i`!
    const redirectedPlan = planSelectiveRepair(s, 'shot2_i2v', [poisonedReview]);
    expect(redirectedPlan.failureCauses).toContain('CONTINUITY_CHAIN_POISONED');
    expect(redirectedPlan.repairScope).toBe('upstream_continuity_source');
    expect(redirectedPlan.targetNodeId).toBe('shot1_p');
    expect(redirectedPlan.regenerateNodeIds).toEqual(['shot1_i2v', 'shot2_i2v']);
    expect(redirectedPlan.preserveNodeIds).toEqual(expect.arrayContaining(['anchor0_t2i', 'shot0_t2v', 'shot1_key']));

    // Case B: Upstream source shot's prompt is shared (cannot edit upstream prompt safely) -> blocks victim loop & recommends anchored keyframe_i2v!
    s.edges.push({
      id: 'e-share-s1p',
      source: 'shot1_p',
      sourceHandle: 'prompt',
      target: 'shot0_t2v',
      targetHandle: 'prompt',
    });
    stampSuccessReceipts(s.projectId, s.nodes, s.edges);
    const poisonedReviewLocked = makeAutoReview(s, 'shot2_i2v', poisonedReview.findings);

    const strategy = selectSelectiveRepairStrategy({
      projectId: s.projectId,
      nodeId: 'shot2_i2v',
      nodes: s.nodes,
      edges: s.edges,
      bible: s.bible,
      review: poisonedReviewLocked,
    });
    expect(strategy.primaryStrategy).toBe('change_transition_boundary');
    expect(strategy.continuityQuarantine?.quarantineAction).toBe('switch_to_anchored_keyframe_i2v');
    expect(() => planSelectiveRepair(s, 'shot2_i2v', [poisonedReviewLocked])).toThrow(
      'CONTINUITY_CHAIN_POISONED_SWITCH_TO_KEYFRAME',
    );
  });

  it('blocks bible-revision reset loophole via cross-revision lineage attempt cap (>= 2)', () => {
    const s = buildKeyframeI2vWorkflow();

    // Attempt 1 under bible.revision = 0 (2 high findings initially)
    const r1 = makeAutoReview(
      s,
      'shot0_t2v',
      [
        {
          category: 'action',
          severity: 'high',
          failureCause: 'USER_INTENT_MISMATCH',
          observation: 'Human hand enters frame from right.',
          suggestion: 'Only Miu feline paws touch herbs.',
        },
        {
          category: 'wardrobe',
          severity: 'high',
          failureCause: 'WARDROBE_PROP_COLOR_DRIFT',
          observation: 'Apron shifted blue.',
          suggestion: 'Keep forest green apron locked.',
        },
      ],
      { checkedAt: 1_000 },
    );
    const plan1 = planSelectiveRepair(s, 'shot0_t2v', [r1]);
    const a1 = reserveRepairAttempt(s, plan1, r1, localStorage, { maxRepairCredits: 200 });
    confirmRepairAttempt(s.projectId, a1);

    // Apply edit + new media + bump bible.revision to 1; high findings improved from 2 -> 1
    s.nodes.find((n) => n.id === 'shot0_p')!.data.config.prompt = plan1.proposedPrompt;
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.result!.mediaId = 'provider-shot0-v2';
    s.bible.revision = 1;
    stampSuccessReceipts(s.projectId, s.nodes, s.edges);
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.result!.mediaId = 'provider-shot0-v2';
    const sigs1 = runNodeSignatures(s.nodes, s.edges, s.projectId);
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.runReceipt = createRunReceipt(sigs1.get('shot0_t2v')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', mediaId: 'provider-shot0-v2', projectId: s.projectId, type: 'VIDEO' } },
    });

    const r2 = makeAutoReview(
      s,
      'shot0_t2v',
      [
        {
          category: 'wardrobe',
          severity: 'high',
          failureCause: 'WARDROBE_PROP_COLOR_DRIFT',
          observation: 'Apron pocket trim still slightly teal.',
          suggestion: 'Maintain uniform forest green cotton apron throughout.',
        },
      ],
      { checkedAt: Date.now() + 5_000 },
    );

    const hAfter1 = assessRepairHistory(s, 'shot0_t2v', r2, readRepairLedger(s.projectId), {
      haltOnNonImprovement: true,
      maxRepairCredits: 200,
    });
    expect(hAfter1.attempts).toBe(1);
    expect(hAfter1.blocked).toBe(false);

    // Attempt 2 under bible.revision = 1
    const plan2 = planSelectiveRepair(s, 'shot0_t2v', [r2], undefined, { maxRepairCredits: 200 });
    const a2 = reserveRepairAttempt(s, plan2, r2, localStorage, { maxRepairCredits: 200 });
    confirmRepairAttempt(s.projectId, a2);

    // Apply edit + new media + bump bible.revision to 2 (trying to bypass cap via bible revision bump!)
    s.nodes.find((n) => n.id === 'shot0_p')!.data.config.prompt = plan2.proposedPrompt;
    s.bible.revision = 2;
    const sigs2 = runNodeSignatures(s.nodes, s.edges, s.projectId);
    s.nodes.find((n) => n.id === 'shot0_p')!.data.runReceipt = createRunReceipt(sigs2.get('shot0_p')!, {
      prompt: { type: 'text', value: plan2.proposedPrompt },
    });
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.result!.mediaId = 'provider-shot0-v3';
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.runReceipt = createRunReceipt(sigs2.get('shot0_t2v')!, {
      video: { type: 'video', value: { provider: 'GOOGLE_FLOW', mediaId: 'provider-shot0-v3', projectId: s.projectId, type: 'VIDEO' } },
    });

    const r3 = makeAutoReview(
      s,
      'shot0_t2v',
      [
        {
          category: 'action',
          severity: 'high',
          failureCause: 'PROMPT_AMBIGUITY_OR_CONFLICT',
          observation: 'Herb bundle duplicated on counter.',
          suggestion: 'Keep single herb bundle in sink.',
        },
      ],
      { checkedAt: Date.now() + 15_000 },
    );

    const hAfter2 = assessRepairHistory(s, 'shot0_t2v', r3, readRepairLedger(s.projectId), {
      maxRepairCredits: 200,
    });
    expect(hAfter2.attempts).toBe(2);
    expect(hAfter2.blocked).toBe(true);
    expect(hAfter2.stopReason).toBe('LINEAGE_ATTEMPT_CAP_REACHED');

    const plan3 = planSelectiveRepair(s, 'shot0_t2v', [r3], undefined, { maxRepairCredits: 200 });
    expect(() => reserveRepairAttempt(s, plan3, r3, localStorage, { maxRepairCredits: 200 })).toThrow(
      'REPAIR_ATTEMPT_LIMIT_OR_DUPLICATE',
    );

    const gate = inspectProductionQuality(s, [r3], localStorage, { maxRepairCredits: 200 });
    expect(gate.shots.find((sh) => sh.nodeId === 'shot0_t2v')?.action).toBe('HUMAN_REVIEW');
    expect(gate.sampleGate).toBe('NOT_CLEARED');
    expect(gate.renderSafety.allowed).toBe(true);
  });

  it('enforces credit-budget stop condition (spentRepairCredits + nextEstimatedCredits > maxRepairCredits) and workflow cap (6)', () => {
    const s = buildKeyframeI2vWorkflow();
    // Verify real registry credit estimation via estimateCreditConsumption
    const veoCredits = estimateNodesCredits([s.nodes.find((n) => n.id === 'shot0_t2v')!]);
    expect(veoCredits.knownCredits).toBeGreaterThan(0);
    const singleClipCost = veoCredits.knownCredits; // 20 credits for Veo 3.1 - Lite 8s

    const defaults = computeDefaultMaxRepairCredits(s.nodes);
    expect(defaults.maxRepairCredits).toBe(Math.max(40, Math.round(defaults.baseWorkflowCredits * 0.3)));

    // Set explicit tight repair budget allowing 1 repair (`singleClipCost`), blocking the 2nd (`2 * singleClipCost > budget`)
    const tightBudget = singleClipCost + 5;

    const rShot0 = makeAutoReview(s, 'shot0_t2v', [
      {
        category: 'action',
        severity: 'high',
        observation: 'Human hand appears.',
        suggestion: 'Show only cat paws washing herbs.',
      },
    ]);
    const pShot0 = planSelectiveRepair(s, 'shot0_t2v', [rShot0], undefined, { maxRepairCredits: tightBudget });
    expect(pShot0.estimatedCredits).toBe(singleClipCost);
    const a0 = reserveRepairAttempt(s, pShot0, rShot0, localStorage, { maxRepairCredits: tightBudget });
    confirmRepairAttempt(s.projectId, a0);

    // Now attempt to repair independent `shot1_i2v` whose regeneration costs >= singleClipCost -> exceeds `tightBudget`!
    const rShot1 = makeAutoReview(s, 'shot1_i2v', [
      {
        category: 'composition',
        severity: 'high',
        defectType: 'wrong_ingredient_location',
        observation: 'Chicken pieces outside bowl on board.',
        suggestion: 'Place all raw chicken pieces inside clear glass mixing bowl.',
      },
    ]);
    const pShot1 = planSelectiveRepair(s, 'shot1_i2v', [rShot1], undefined, { maxRepairCredits: tightBudget });
    expect(pShot1.estimatedCredits).toBeGreaterThanOrEqual(singleClipCost);

    const historyShot1 = assessRepairHistory(s, 'shot1_i2v', rShot1, readRepairLedger(s.projectId), {
      nextEstimatedCredits: pShot1.estimatedCredits,
      maxRepairCredits: tightBudget,
    });
    expect(historyShot1.blocked).toBe(true);
    expect(historyShot1.outcome).toBe('CREDIT_BUDGET_EXCEEDED');
    expect(historyShot1.spentRepairCredits).toBe(singleClipCost);

    expect(() =>
      reserveRepairAttempt(s, pShot1, rShot1, localStorage, { maxRepairCredits: tightBudget }),
    ).toThrow('REPAIR_CREDIT_BUDGET_EXCEEDED');

    const quality = inspectProductionQuality(s, [rShot0, rShot1], localStorage, { maxRepairCredits: tightBudget });
    expect(quality.shots.find((sh) => sh.nodeId === 'shot1_i2v')?.action).toBe('HUMAN_REVIEW');
    expect(quality.shots.find((sh) => sh.nodeId === 'shot1_i2v')?.reason).toContain('CREDIT_BUDGET_EXCEEDED');

    // Also verify Workflow Repair Cap (>= 6 total project attempts)
    const ledger = readRepairLedger(s.projectId);
    while (ledger.attempts.length < 6) {
      ledger.attempts.push({
        ...a0,
        nodeId: `other-shot-${ledger.attempts.length}`,
        mediaId: `provider-other-${ledger.attempts.length}`,
        estimatedCredits: 0,
      });
    }
    localStorage.setItem(`flowgraph.repairLedger.v1.${s.projectId}`, JSON.stringify(ledger));
    const cappedHistory = assessRepairHistory(s, 'shot1_i2v', rShot1, readRepairLedger(s.projectId), {
      maxRepairCredits: 1000,
    });
    expect(cappedHistory.workflowAttempts).toBe(6);
    expect(cappedHistory.blocked).toBe(true);
    expect(cappedHistory.outcome).toBe('WORKFLOW_ATTEMPT_CAP_REACHED');
  });

  it('halts with NO_IMPROVEMENT_ESCALATE when Attempt 1 fails to reduce high-severity findings on the same failureCause, and records MODEL_LIMITATION_RECORDED', () => {
    const s = buildKeyframeI2vWorkflow();

    const r1 = makeAutoReview(
      s,
      'shot0_t2v',
      [
        {
          category: 'action',
          severity: 'high',
          failureCause: 'ACTION_OVERLOAD_TRUNCATION',
          observation: 'Four cutting cycles truncated after second slice.',
          suggestion: 'Execute steady rhythmic cutting throughout clip.',
        },
      ],
      { checkedAt: 1_000 },
    );

    const plan1 = planSelectiveRepair(s, 'shot0_t2v', [r1], undefined, { maxRepairCredits: 500 });
    const attempt1 = reserveRepairAttempt(s, plan1, r1, localStorage, { maxRepairCredits: 500 });
    confirmRepairAttempt(s.projectId, attempt1);

    // Simulate fresh render with applied prompt
    s.nodes.find((n) => n.id === 'shot0_p')!.data.config.prompt = plan1.proposedPrompt;
    const sigs = runNodeSignatures(s.nodes, s.edges, s.projectId);
    s.nodes.find((n) => n.id === 'shot0_p')!.data.runReceipt = createRunReceipt(sigs.get('shot0_p')!, {
      prompt: { type: 'text', value: plan1.proposedPrompt },
    });
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.result!.mediaId = 'provider-shot0-after-attempt1';
    s.nodes.find((n) => n.id === 'shot0_t2v')!.data.runReceipt = createRunReceipt(sigs.get('shot0_t2v')!, {
      video: {
        type: 'video',
        value: { provider: 'GOOGLE_FLOW', mediaId: 'provider-shot0-after-attempt1', projectId: s.projectId, type: 'VIDEO' },
      },
    });

    // Fresh QC still has currentHigh = 1 (>= beforeHigh = 1) on ACTION_OVERLOAD_TRUNCATION!
    const r2SameCause = makeAutoReview(
      s,
      'shot0_t2v',
      [
        {
          category: 'action',
          severity: 'high',
          failureCause: 'ACTION_OVERLOAD_TRUNCATION',
          observation: 'Still truncates after second slice with no improvement.',
          suggestion: 'Reduce slice count.',
        },
      ],
      { checkedAt: Date.now() + 10_000 },
    );

    const history = assessRepairHistory(s, 'shot0_t2v', r2SameCause, readRepairLedger(s.projectId));
    expect(history.attempts).toBe(1);
    expect(history.blocked).toBe(true);
    expect(history.outcome).toBe('NO_IMPROVEMENT_ESCALATE');

    const plan2 = planSelectiveRepair(s, 'shot0_t2v', [r2SameCause], undefined, { maxRepairCredits: 500 });
    expect(() => reserveRepairAttempt(s, plan2, r2SameCause, localStorage, { maxRepairCredits: 500 })).toThrow(
      'NO_IMPROVEMENT_ESCALATE',
    );

    // Also verify MODEL_LIMITATION_RECORDED on shot1_i2v
    const rModelLimit = makeAutoReview(s, 'shot1_i2v', [
      {
        category: 'action',
        severity: 'high',
        failureCause: 'MODEL_CAPABILITY_LIMITATION',
        observation: 'Persistent model capability limitation on fine embossed text physics.',
        suggestion: 'Record model limitation and stop retries.',
      },
    ]);

    const gate = inspectProductionQuality(s, [r2SameCause, rModelLimit], localStorage, { maxRepairCredits: 500 });
    const shot0Gate = gate.shots.find((sh) => sh.nodeId === 'shot0_t2v')!;
    const shot1Gate = gate.shots.find((sh) => sh.nodeId === 'shot1_i2v')!;

    expect(shot0Gate.action).toBe('HUMAN_REVIEW');
    expect(shot0Gate.reason).toContain('NO_IMPROVEMENT_ESCALATE');
    expect(shot0Gate.evidence).toBe('CURRENT');

    expect(shot1Gate.action).toBe('MODEL_LIMITATION_RECORDED');
    expect(shot1Gate.evidence).toBe('CURRENT');

    // Must-preserve ProductionQualityGate contracts for CompletionGate & MasterSignoff
    expect(gate.sampleGate).toBe('NOT_CLEARED');
    expect(gate.renderSafety.allowed).toBe(true);
  });
});
