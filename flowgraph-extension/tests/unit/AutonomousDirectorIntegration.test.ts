import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';
import { createRunReceipt, runNodeSignatures } from '../../src/ui/studio/workflowRunMode';
import {
  AGENT_TOOLS,
  FlowGraphAgentToolRunner,
  type ToolExecutionContext,
} from '../../src/agent/FlowGraphAgentTools';
import {
  extractCreativeBriefLock,
  persistCreativeBriefLock,
} from '../../src/agent/brief/CreativeBriefLock';
import { detectPromptContradictions } from '../../src/agent/planner/PromptContradictionDetector';
import {
  clearQualityGateReceipts,
  createDefaultCheckedItems,
  saveQualityGateReceipt,
  type QualityGateReceipt,
} from '../../src/agent/evaluation/GateVerdictTypes';
import {
  clearExperienceMemory,
  readBenchmarkExperiences,
  recordBenchmarkExperience,
} from '../../src/agent/memory/ExperienceMemoryStore';
import {
  getCatalogToolMetadata,
  getStudioToolNames,
  validateMcpToolInput,
} from '../../mcp-server/dist/testExports.js';

function createMockLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function createHarness(projectId = 'proj-autonomous-director-e2e') {
  let nodes: FlowNode[] = [];
  let edges: FlowEdge[] = [];
  const onRunWorkflow = vi.fn();
  const onRequestApproval = vi.fn(async () => true);

  const ctx: ToolExecutionContext = {
    getNodes: () => nodes,
    setNodes: (updater) => {
      nodes = updater(nodes);
    },
    getEdges: () => edges,
    setEdges: (updater) => {
      edges = updater(edges);
    },
    commitGraph: (nextNodes, nextEdges) => {
      nodes = nextNodes;
      edges = nextEdges;
      return true;
    },
    getActiveProject: () => ({ projectId }),
    fullAccess: () => true,
    onRequestApproval,
    onRunWorkflow,
    getRunStatus: () => 'idle',
  };

  const runner = new FlowGraphAgentToolRunner(ctx);
  return {
    projectId,
    getNodes: () => nodes,
    setNodesDirect: (next: FlowNode[]) => {
      nodes = next;
    },
    getEdges: () => edges,
    onRunWorkflow,
    onRequestApproval,
    runner,
  };
}

describe('Autonomous AI Director Wave 1B End-to-End Integration', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMockLocalStorage());
    clearQualityGateReceipts();
    clearExperienceMemory();
  });

  afterEach(() => {
    clearQualityGateReceipts();
    clearExperienceMemory();
    vi.unstubAllGlobals();
  });

  it('enforces CreativeBriefLock canon drift guards, compiles ObjectStateLedger start keyframes cleanly, blocks Stage-2 render on START_FRAME_QC_BLOCKED (0 video credits), and surfaces full production state', async () => {
    const h = createHarness('proj-cat-marinate-e2e');

    // 1. Persist CreativeBriefLock for "orange cat, green apron, clear glass bowl, no human hands"
    const lock = extractCreativeBriefLock(
      '3D anime cooking video: an orange cat chef wearing a green apron marinates diced chicken in a clear glass bowl, strictly no human hands',
      { projectId: h.projectId, genreHint: 'cooking' },
    );
    persistCreativeBriefLock(h.projectId, lock);

    expect(lock.lockedWardrobeColors.apron).toBe('green');
    expect(lock.lockedMaterials.bowl).toBe('clear glass');
    expect(lock.forbiddenElements).toContain('human hands');

    // 1a. save_story_dna with "blue apron" MUST be blocked with USER_INTENT_CANON_DRIFT
    const driftedStoryRes = await h.runner.executeTool('save_story_dna', {
      story: {
        theme: 'Cat chef marinating chicken',
        genre: 'cooking',
        setting: 'Cozy wooden kitchen',
        characters: [
          {
            id: 'muop',
            name: 'Chef Muop',
            role: 'protagonist',
            traits: 'orange cat chef wearing a blue apron',
          },
        ],
        initial_state: 'Raw diced chicken in a clear glass bowl',
        outcome: 'Glossy marinated chicken ready to stir-fry',
      },
      structure: {
        type: 'process_asmr',
        beats: [
          { id: 'b1', phase: 'initial', summary: 'Cat chef in blue apron pours sauce into bowl' },
          { id: 'b2', phase: 'outcome', summary: 'Chicken evenly coated inside clear glass bowl' },
        ],
      },
    });
    expect(driftedStoryRes.success).toBe(false);
    expect(driftedStoryRes.error).toBe('USER_INTENT_CANON_DRIFT');
    expect(driftedStoryRes.violations.length).toBeGreaterThan(0);

    // 1b. update_film_bible with "blue apron" MUST be blocked with USER_INTENT_CANON_DRIFT
    const driftedBibleRes = await h.runner.executeTool('update_film_bible', {
      section: 'characters',
      expectedRevision: 0,
      id: 'muop',
      fields: {
        name: 'Chef Muop',
        description: 'Orange cat chef wearing a blue apron',
      },
    });
    expect(driftedBibleRes.success).toBe(false);
    expect(driftedBibleRes.error).toBe('USER_INTENT_CANON_DRIFT');

    // 1c. plan_video_workflow with "blue apron" MUST be blocked with USER_INTENT_CANON_DRIFT
    const driftedPlanRes = await h.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: '3D anime cooking',
        genreId: 'cooking',
        durationSeconds: 12,
        aspectRatio: '9:16',
        style: 'Stylized 3D anime warm kitchen lighting, strictly non-photorealistic',
        entities: [
          {
            id: 'muop',
            description: 'Chubby orange cat chef wearing a blue apron, furry cat paws only',
            consistency: 'strict',
          },
        ],
        shots: [
          {
            id: 'S1',
            strategy: 'keyframe_i2v',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Orange cat chef in blue apron pours amber marinade into raw diced chicken inside clear glass bowl',
            camera: '45-degree close-up, locked-off camera',
            entityIds: ['muop'],
          },
          {
            id: 'S2',
            durationSeconds: 6,
            boundary: 'continuous',
            action: 'Orange cat chef folds marinade gently over the chicken inside clear glass bowl with a wooden spoon',
            camera: '45-degree close-up, locked-off camera',
            entityIds: ['muop'],
          },
        ],
      },
    });
    expect(driftedPlanRes.success).toBe(false);
    expect(driftedPlanRes.error).toBe('USER_INTENT_CANON_DRIFT');
    expect(driftedPlanRes.violations.length).toBeGreaterThan(0);

    // 2. Corrected plan ("green apron", "clear glass bowl", objectLedger with chicken inside bowl) compiles cleanly
    h.runner.prepareForMcpCall('plan_video_workflow');
    const cleanPlanRes = await h.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: '3D anime cooking',
        genreId: 'cooking',
        mediumLock: '3D anime',
        durationSeconds: 12,
        aspectRatio: '9:16',
        style: 'Stylized 3D anime warm kitchen lighting, strictly non-photorealistic',
        objectLedger: {
          initialObjects: [
            {
              id: 'chicken',
              label: 'raw diced chicken',
              identity: 'raw diced chicken pieces',
              location: 'inside clear glass bowl',
              container: 'clear glass bowl',
              processingState: 'diced',
              quantity: 'unverified',
            },
            {
              id: 'board',
              label: 'wooden cutting board',
              identity: 'wooden cutting board',
              location: 'left side of counter',
              processingState: 'empty',
              quantity: 0,
            },
          ],
        },
        entities: [
          {
            id: 'muop',
            description: 'Chubby orange cat chef wearing a green apron, furry cat paws only',
            consistency: 'strict',
            dna: {
              ageGender: 'Young adult cartoon cat chef',
              face: 'Round whiskered face, warm amber eyes',
              hair: 'Soft orange tabby fur',
              wardrobe: 'Crisp emerald green apron',
              proportions: 'Compact 3D anime cat chef proportions',
              accessories: 'Wooden spoon',
              personality: 'Focused culinary artisan',
              forbiddenDrift: 'never blue apron, never human hands, never photorealistic',
            },
          },
        ],
        shots: [
          {
            id: 'S1',
            strategy: 'keyframe_i2v',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Muop pours amber marinade from a small glass cup over the raw diced chicken inside the clear glass bowl',
            camera: '45-degree close-up, locked-off camera',
            audio: 'Gentle liquid pour foley into bowl, no background music',
            entityIds: ['muop'],
          },
          {
            id: 'S2',
            durationSeconds: 6,
            boundary: 'continuous',
            action: 'Muop folds the amber marinade evenly over the chicken inside the clear glass bowl with a wooden spoon',
            camera: '45-degree close-up, locked-off camera',
            audio: 'Soft wooden spoon stirring chicken in glass bowl, no background music',
            entityIds: ['muop'],
          },
        ],
      },
    });

    expect(cleanPlanRes.success, JSON.stringify(cleanPlanRes)).toBe(true);
    expect(cleanPlanRes.genreProfile).toMatchObject({
      id: 'cooking',
      actionComplexityPolicy: 'strict_atomic_physical',
    });
    expect(cleanPlanRes.optimizerSummary).toBeDefined();
    expect(cleanPlanRes.optimizerSummary.hardConstraintsPreserved).toBe(true);

    const keyframePromptNode = cleanPlanRes.graph.nodes.find(
      (n: { alias: string }) => n.alias === 'shot0keyp',
    );
    expect(keyframePromptNode).toBeDefined();
    const keyframePromptText = String(keyframePromptNode.config.prompt ?? '');
    expect(keyframePromptText.toLowerCase()).toContain('clear glass bowl');
    expect(keyframePromptText.toLowerCase()).toContain('green apron');
    expect(keyframePromptText.toLowerCase()).toContain('inside');

    const keyframeContradictions = detectPromptContradictions(keyframePromptText, {
      promptRole: 'start_frame',
      isStillKeyframe: true,
      hardConstraints: lock.hardConstraints,
      mediumLock: '3D anime',
    });
    expect(keyframeContradictions).toEqual([]);

    // Materialize the compiled plan onto the canvas
    const buildRes = await h.runner.executeTool('build_planned_video', {
      planId: cleanPlanRes.planId,
      mode: 'replace',
    });
    expect(buildRes.success, JSON.stringify(buildRes)).toBe(true);
    const aliases = buildRes.aliases as Record<string, string>;
    const keyframeT2iNodeId = aliases.shot0key;
    const shot0I2vNodeId = aliases.shot0;
    expect(keyframeT2iNodeId).toBeDefined();
    expect(shot0I2vNodeId).toBeDefined();

    // 3. Simulate Stage-1 rendering completing on upstream prompt/anchors + shot0key t2i keyframe,
    // while Stage-2 shot0 i2v remains pending ('idle' / 'skipped') — and attach START_FRAME_QC_BLOCKED receipt!
    const currentNodes = h.getNodes();
    const currentEdges = h.getEdges();
    const signatures = runNodeSignatures(currentNodes, currentEdges, h.projectId);

    const stage1Ids = new Set(
      Object.entries(aliases)
        .filter(([alias]) => alias.startsWith('anchor') || alias === 'shot0key' || alias === 'shot0keyp')
        .map(([, id]) => id),
    );
    // Also mark prompt nodes feeding stage1Ids as success with valid runReceipts so evaluateContinueSafety passes
    for (const edge of currentEdges) {
      if (stage1Ids.has(edge.target)) {
        stage1Ids.add(edge.source);
      }
    }

    const blockedKeyframeMediaId = 'flow-media-kf-bad-placement-01';
    h.setNodesDirect(
      currentNodes.map((n) => {
        if (!stage1Ids.has(n.id)) return n;
        const sig = signatures.get(n.id)!;
        if (n.data.kind === 'prompt') {
          return {
            ...n,
            data: {
              ...n.data,
              status: 'success',
              runReceipt: createRunReceipt(sig, {
                prompt: { type: 'text', value: n.data.config.prompt ?? '' },
              }),
            },
          };
        }
        const mediaId = n.id === keyframeT2iNodeId ? blockedKeyframeMediaId : `flow-media-anchor-${n.id}`;
        return {
          ...n,
          data: {
            ...n.data,
            status: 'success',
            result: {
              type: 'image',
              mediaId,
              projectId: h.projectId,
              previewUrl: '',
            },
            runReceipt: createRunReceipt(sig, {
              image: {
                type: 'image',
                value: {
                  provider: 'GOOGLE_FLOW',
                  mediaId,
                  projectId: h.projectId,
                  type: 'IMAGE',
                },
              },
            }),
          },
        };
      }),
    );

    const blockedReceipt: QualityGateReceipt = {
      gateType: 'start_frame',
      projectId: h.projectId,
      nodeId: keyframeT2iNodeId,
      mediaId: blockedKeyframeMediaId,
      verdict: 'BLOCKED',
      code: 'START_FRAME_QC_BLOCKED',
      tiers: {
        renderSuccess: 'PASS',
        technical: 'PASS',
        content: 'FAIL',
        stateTransition: 'PASS',
        continuity: 'PASS',
        productionAcceptance: 'NOT_CLEARED',
      },
      checkedItems: {
        ...createDefaultCheckedItems('PASS'),
        spatialPlacement: 'FAIL',
        container: 'FAIL',
      },
      findings: [
        {
          category: 'spatialPlacement',
          severity: 'high',
          expected: 'Every raw diced chicken piece inside clear glass bowl; cutting board empty',
          observed: 'Raw chicken pieces sit on the wooden cutting board outside the bowl',
          suggestion: 'Place every raw diced chicken piece strictly inside the clear glass bowl and keep the wooden cutting board completely empty.',
          blocking: true,
        },
      ],
      suggestedRepair:
        'Place every raw diced chicken piece strictly inside the clear glass bowl; wooden cutting board is completely empty.',
      checkedAt: Date.now(),
      evidenceSummary: 'Start frame keyframe failed spatial containment check.',
      downstreamNodeIds: [shot0I2vNodeId],
    };
    saveQualityGateReceipt(blockedReceipt);

    // Attempt trigger_render(mode: 'continue') -> MUST block in renderPreflight with START_FRAME_QC_GATE_BLOCKED!
    const renderRes = await h.runner.executeTool('trigger_render', { mode: 'continue' });
    expect(renderRes.success).toBe(false);
    expect(renderRes.error).toBe('START_FRAME_QC_GATE_BLOCKED');
    expect(renderRes.nodeIds).toContain(keyframeT2iNodeId);
    expect(h.onRunWorkflow).not.toHaveBeenCalled(); // 0 video credits spent!

    // 4. Record an offline experience hypothesis and verify get_production_state surfaces creativeBriefLock, qualityGateReceipts, and experiencePriors
    recordBenchmarkExperience({
      genre: 'cooking',
      taskCategory: 'marinate_containment',
      model: 'Omni 1.2 Flash',
      capabilityVersion: 'v1',
      promptVersion: 'v2-affirmative-ledger',
      workflowVersion: 'v1',
      shotDurationSec: 6,
      actionComplexity: 'strict_atomic_physical',
      referenceStrategy: 'keyframe_i2v',
      expectedResult: 'All chicken inside clear glass bowl before pouring marinade',
      observedResult: 'BLOCKED: start keyframe placed chicken on board',
      failureClassification: 'START_KEYFRAME_PLACEMENT_ERROR',
      repairStrategy: 'upstream_keyframe_redirect',
      repairOutcome: 'not_attempted',
      creditCost: 0,
      renderLatencyMs: 0,
      evidenceRefs: [`${h.projectId}:${keyframeT2iNodeId}:${blockedKeyframeMediaId}`],
      commitSha: 'wave-1b-test',
      verifiedLive: false,
    });

    const prodStateRes = await h.runner.executeTool('get_production_state', {});
    expect(prodStateRes.success).toBe(true);
    expect(prodStateRes.state.creativeBriefLock).toMatchObject({
      projectId: h.projectId,
      genreId: 'cooking',
      lockedWardrobeColors: { apron: 'green' },
      lockedMaterials: { bowl: 'clear glass' },
      forbiddenElements: expect.arrayContaining(['human hands']),
    });
    expect(prodStateRes.state.qualityGateReceipts).toHaveLength(1);
    expect(prodStateRes.state.qualityGateReceipts[0]).toMatchObject({
      nodeId: keyframeT2iNodeId,
      code: 'START_FRAME_QC_BLOCKED',
      verdict: 'BLOCKED',
    });
    expect(prodStateRes.state.experiencePriors).toMatchObject({
      learningMechanism: 'prompt_skill_engine_calibration',
      hypothesisCount: expect.any(Number),
    });
    expect(prodStateRes.state.experiencePriors.totalMatchingRecords).toBeGreaterThanOrEqual(1);
    expect(readBenchmarkExperiences()[0]?.verifiedLive).toBe(false);
  });

  it('blocks high-severity intra-shot future-cut leaks before building and preserves exact 44/50 MCP Zod strict tool schemas', async () => {
    const h = createHarness('proj-contradiction-and-mcp');

    const leakyPlan = await h.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'cooking',
        durationSeconds: 6,
        aspectRatio: '16:9',
        entities: [],
        shots: [
          {
            id: 'S1',
            strategy: 't2v',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Chef tosses chicken in marinade, then hard cut to sizzling wok after 20 minutes',
            entityIds: [],
          },
        ],
      },
    });
    expect(leakyPlan.success).toBe(true);
    expect(leakyPlan.buildable).toBe(false);
    expect(
      leakyPlan.promptContradictions.some(
        (c: { contradiction: { code: string } }) => c.contradiction.code === 'INTRA_SHOT_FUTURE_CUT_LEAK',
      ),
    ).toBe(true);

    const blockedBuild = await h.runner.executeTool('build_planned_video', {
      planId: leakyPlan.planId,
    });
    expect(blockedBuild.success).toBe(false);
    expect(blockedBuild.error).toBe('PROMPT_CONTRADICTION_BLOCKED');
    expect(h.getNodes()).toHaveLength(0);

    // Verify exact 45 AGENT_TOOLS / 51 allCatalog MCP tools and Zod .strict() acceptance of all Wave 1A/1B optional fields
    expect(AGENT_TOOLS).toHaveLength(45);
    expect(getStudioToolNames()).toHaveLength(45);
    expect(getCatalogToolMetadata()).toHaveLength(51);

    expect(
      validateMcpToolInput('plan_video_workflow', {
        overrideIntentLock: false,
        intent: {
          genre: 'cooking',
          genreId: 'cooking',
          mediumLock: '3D anime',
          hardConstraints: ['green apron', 'clear glass bowl'],
          durationSeconds: 6,
          aspectRatio: '9:16',
          atomicActions: [{ actionId: 'a1', shotId: 'S1', verbClass: 'pour_stream', actor: 'Chef', targetObject: 'amber sauce', initialState: 'Sauce in jug', intermediateStates: ['Visible stream into bowl'], finalState: 'Sauce in bowl', requiredRepetitions: 1, requiredVisibleEvidence: ['Continuous sauce stream'] }],
          objectLedger: { initialObjects: [{ id: 'chicken', container: 'clear glass bowl' }] },
          entities: [],
          shots: [
            {
              id: 'S1',
              action: 'Pour amber sauce into clear glass bowl',
              initialContainment: 'Every raw diced chicken piece is inside clear glass bowl',
              mediumLock: '3D anime',
              hardConstraints: ['no human hands'],
              atomicActions: [{ actionId: 'a1', shotId: 'S1', verbClass: 'pour_stream', actor: 'Chef', targetObject: 'amber sauce', initialState: 'Sauce in jug', intermediateStates: ['Visible stream into bowl'], finalState: 'Sauce in bowl', requiredRepetitions: 1, requiredVisibleEvidence: ['Continuous sauce stream'] }],
              objectLedger: [{ id: 'chicken', container: 'clear glass bowl' }],
              durationSeconds: 6,
              entityIds: [],
              boundary: 'initial',
              strategy: 'keyframe_i2v',
            },
          ],
        },
      }),
    ).toEqual({ success: true });

    expect(
      validateMcpToolInput('run_autonomous_qc', { qcLevel: 3, includeImages: true, limit: 2, fresh: true }),
    ).toEqual({ success: true });

    expect(
      validateMcpToolInput('save_story_dna', {
        genreId: 'cooking',
        hardConstraints: ['green apron'],
        overrideIntentLock: true,
        story: {
          theme: 'Cooking',
          genre: 'cooking',
          setting: 'Kitchen',
          characters: [],
          initial_state: 'Raw',
          outcome: 'Cooked',
        },
        structure: {
          type: 'process_asmr',
          beats: [
            { id: 'b1', phase: 'initial', summary: 'Prep' },
            { id: 'b2', phase: 'outcome', summary: 'Serve' },
          ],
        },
      }),
    ).toEqual({ success: true });

    expect(
      validateMcpToolInput('update_film_bible', {
        section: 'project',
        expectedRevision: 0,
        genreId: 'cooking',
        overrideIntentLock: true,
        fields: { title: 'Cat Kitchen' },
      }),
    ).toEqual({ success: true });
  });

  it('blocks END_STATE_GATE_BLOCKED on videoLastFrame -> i2v continuation and unblocks once repaired', async () => {
    const h = createHarness('proj-end-state-gate-e2e');

    const planRes = await h.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'cooking',
        genreId: 'cooking',
        durationSeconds: 12,
        aspectRatio: '16:9',
        entities: [],
        shots: [
          {
            id: 'S1',
            strategy: 't2v',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Chef pours amber honey glaze over diced chicken in a clear glass bowl',
            entityIds: [],
          },
          {
            id: 'S2',
            durationSeconds: 6,
            boundary: 'continuous',
            action: 'Chef folds the amber honey glaze evenly over the diced chicken inside the clear glass bowl',
            entityIds: [],
          },
        ],
      },
    });
    expect(planRes.success).toBe(true);

    const buildRes = await h.runner.executeTool('build_planned_video', {
      planId: planRes.planId,
      mode: 'replace',
    });
    expect(buildRes.success).toBe(true);
    const aliases = buildRes.aliases as Record<string, string>;
    const lastFrameNodeId = aliases.shot1frame;
    const shot0NodeId = aliases.shot0;
    const shot0PromptId = aliases.shot0p;
    expect(lastFrameNodeId).toBeDefined();

    const currentNodes = h.getNodes();
    const currentEdges = h.getEdges();
    const signatures = runNodeSignatures(currentNodes, currentEdges, h.projectId);
    const completedSet = new Set([shot0PromptId, shot0NodeId, lastFrameNodeId]);

    h.setNodesDirect(
      currentNodes.map((n) => {
        if (!completedSet.has(n.id)) return n;
        const sig = signatures.get(n.id)!;
        if (n.data.kind === 'prompt') {
          return {
            ...n,
            data: {
              ...n.data,
              status: 'success',
              runReceipt: createRunReceipt(sig, {
                prompt: { type: 'text', value: n.data.config.prompt ?? '' },
              }),
            },
          };
        }
        const isVideo = n.id === shot0NodeId;
        const mediaId = isVideo ? 'flow-shot0-vid-001' : 'flow-lastframe-img-001';
        return {
          ...n,
          data: {
            ...n.data,
            status: 'success',
            result: {
              type: isVideo ? 'video' : 'image',
              mediaId,
              projectId: h.projectId,
              previewUrl: '',
            },
            runReceipt: createRunReceipt(
              sig,
              isVideo
                ? {
                    video: {
                      type: 'video',
                      value: { provider: 'GOOGLE_FLOW', mediaId, projectId: h.projectId, type: 'VIDEO' },
                    },
                  }
                : {
                    image: {
                      type: 'image',
                      value: { provider: 'GOOGLE_FLOW', mediaId, projectId: h.projectId, type: 'IMAGE' },
                    },
                  },
            ),
          },
        };
      }),
    );

    saveQualityGateReceipt({
      gateType: 'end_state',
      projectId: h.projectId,
      nodeId: lastFrameNodeId,
      sourceShotNodeId: shot0NodeId,
      mediaId: 'flow-lastframe-img-001',
      verdict: 'BLOCKED',
      code: 'END_STATE_GATE_BLOCKED',
      tiers: {
        renderSuccess: 'PASS',
        technical: 'PASS',
        content: 'PASS',
        stateTransition: 'FAIL',
        continuity: 'FAIL',
        productionAcceptance: 'NOT_CLEARED',
      },
      checkedItems: createDefaultCheckedItems('PASS'),
      findings: [
        {
          category: 'state_transition',
          severity: 'high',
          expected: 'Pitcher empty and glaze inside bowl',
          observed: 'Pitcher still completely full at end of Shot 1',
          suggestion: 'Extend pour duration or focus Shot 1 solely on draining the pitcher into the bowl.',
          blocking: true,
        },
      ],
      suggestedRepair: 'Focus Shot 1 solely on draining the pitcher into the clear glass bowl.',
      checkedAt: Date.now(),
      evidenceSummary: 'Shot 1 end frame did not achieve required precondition for Shot 2.',
    });

    const blockedContinue = await h.runner.executeTool('trigger_render', { mode: 'continue' });
    expect(blockedContinue.success).toBe(false);
    expect(blockedContinue.error).toBe('END_STATE_GATE_BLOCKED');
    expect(blockedContinue.nodeIds).toContain(lastFrameNodeId);
    expect(h.onRunWorkflow).not.toHaveBeenCalled();

    // Once upstream shot0 prompt is repaired, shot0 & shot1frame reset to 'idle', unblocking continue!
    h.runner.prepareForMcpCall('update_node_config');
    const repairUpdate = await h.runner.executeTool('update_node_config', {
      nodeId: shot0PromptId,
      config: {
        prompt:
          '45-degree close-up. Chef tilts the small clear glass pitcher and drains all amber honey glaze smoothly into the clear glass bowl of diced chicken until the pitcher is empty.',
      },
    });
    expect(repairUpdate.success).toBe(true);

    const unblockedContinue = await h.runner.executeTool('trigger_render', { mode: 'continue' });
    expect(unblockedContinue.success).toBe(true);
    expect(h.onRunWorkflow).toHaveBeenCalledWith('continue');
  });
});
