import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { nodePortCatalog } from '../../src/ui/studio/ports';
import { compileVideoIntent, parseVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import { evaluateScript, type ScriptReport } from '../../src/agent/screenplay/ScriptQualityGate';
import {
  estimateCreditConsumption,
  validateRequiredSockets,
  validateTopologicalExecutionOrder,
  type Node as ValidationNode,
  type Edge as ValidationEdge,
} from '../../src/engine/WorkflowPreflightEngine';
import {
  recordBenchmarkExperience,
  type ExperienceBenchmarkRecord,
} from '../../src/agent/memory/ExperienceMemoryStore';
import { inspectGraph } from '../evaluators/graphIntegrity';
import { check, score } from '../evaluators/score';
import {
  buildOfflinePreRenderScorecard,
  scorecardToEvaluationChecks,
  type AdaptiveScorecardReport,
} from '../evaluators/adaptiveScorecard';
import {
  genreBenchmarkScenarios18,
  getGenreBenchmarkScenario,
  type DirectorGenreBenchmarkScenario,
} from '../scenarios/genreBenchmarks18';
import type {
  Benchmark18Id,
  ControlledBenchmarkRunSnapshot,
} from '../benchmarks/genreMatrix18';
import type { BenchmarkScore, Check } from '../types';

export interface RunDirectorBenchmarkOptions {
  allowLiveRender?: boolean;
  verifiedLive?: boolean;
  promptVersion?: string;
  workflowVersion?: string;
  capabilityVersion?: string;
  commitSha?: string;
  recordToExperienceMemory?: boolean;
  experienceStorage?: Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;
}

export interface DirectorBenchmarkRunResult {
  id: Benchmark18Id;
  index: number;
  title: string;
  genre: string;
  taskCategory: string;
  mode: 'offline-zero-credit';
  verifiedLive: false;
  creditsSpent: 0;
  renderDispatches: 0;
  networkCallsAttempted: number;
  offlinePreRenderPassed: boolean;
  estimatedLiveCredits: number;
  compiledNodeCount: number;
  compiledEdgeCount: number;
  compiledMethods: string[];
  maxPromptChars: number;
  hardConstraintsMatched: string[];
  hardConstraintsMissing: string[];
  forbiddenViolations: string[];
  promptContradictions: string[];
  scriptReport: ScriptReport;
  dagValid: boolean;
  dagIssues: string[];
  scorecard: AdaptiveScorecardReport;
  evaluationScore: BenchmarkScore;
  experienceRecord?: ExperienceBenchmarkRecord;
  elapsedMs: number;
}

export interface DirectorBenchmarkSuiteSummary {
  total: number;
  preRenderPassedCount: number;
  blockedCount: number;
  creditsSpent: 0;
  renderDispatches: 0;
  verifiedLive: false;
  allPreRenderPassed: boolean;
  averagePreRenderScore: number;
  results: DirectorBenchmarkRunResult[];
}

const PROVIDER_PROMPT_CHAR_LIMIT = 1150;
const NEGATED_SPAN_RE =
  /\b(?:no|not|never|without|avoid|anti-drift\s*:)\s+[^.;,\n]{1,80}/gi;
const INTRA_SHOT_FUTURE_CUT_RE =
  /\b(?:then\s+hard\s+cut\s+to|cut\s+to\s+next\s+scene|after\s+\d+\s+minutes|in\s+the\s+next\s+scene)\b/i;

function stripNegatedClauses(text: string): string {
  return text.replace(NEGATED_SPAN_RE, ' ');
}

function detectOfflinePromptContradictions(promptTexts: string[]): string[] {
  const findings: string[] = [];
  for (const [idx, text] of promptTexts.entries()) {
    if (INTRA_SHOT_FUTURE_CUT_RE.test(text)) {
      findings.push(`prompt[${idx}]:INTRA_SHOT_FUTURE_CUT_LEAK`);
    }
    if (
      /\b(?:locked-off\s+camera|strictly\s+locked-off|static\s+camera)\b/i.test(text) &&
      /\b(?:whip[- ]?pan|orbit(?:ing)?|360[- ]?degree|tracking\s+shot|dolly\s+(?:in|out)|push[- ]?in|pull[- ]?back)\b/i.test(
        text,
      )
    ) {
      findings.push(`prompt[${idx}]:STATIC_VS_MOVING_CAMERA_CONFLICT`);
    }
  }
  return findings;
}

export function runDirectorBenchmark(
  target: Benchmark18Id | DirectorGenreBenchmarkScenario,
  options: RunDirectorBenchmarkOptions = {},
): DirectorBenchmarkRunResult {
  if (options.allowLiveRender === true || options.verifiedLive === true) {
    throw new Error(
      'OFFLINE_DIRECTOR_BENCHMARK_FORBIDS_LIVE_RENDER: runDirectorBenchmark is strictly zero-credit offline; never mix offline validation with live Google Flow generation.',
    );
  }

  const scenario =
    typeof target === 'string' ? getGenreBenchmarkScenario(target) : target;
  const started = performance.now();
  let networkCallsAttempted = 0;

  const originalFetch = globalThis.fetch;
  try {
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: async () => {
        networkCallsAttempted += 1;
        throw new Error('OFFLINE_BENCHMARK_NETWORK_FORBIDDEN');
      },
    });

    const { intent: rawIntent, screenplay } = scenario.buildCandidateArtifacts();
    const spec = scenario.spec;

    let dagValid = false;
    const dagIssues: string[] = [];
    let compiledNodeCount = 0;
    let compiledEdgeCount = 0;
    let compiledMethods: string[] = [];
    let estimatedLiveCredits = 0;
    let promptTexts: string[] = [];
    let scriptReport: ScriptReport;

    let parsedIntent: ReturnType<typeof parseVideoIntent> | undefined;
    try {
      parsedIntent = parseVideoIntent(rawIntent);
    } catch (err) {
      dagIssues.push(err instanceof Error ? err.message : String(err));
    }

    if (parsedIntent) {
      scriptReport = evaluateScript(parsedIntent, screenplay);
      try {
        const compiled = compileVideoIntent(
          parsedIntent,
          `offline-benchmark-${scenario.id}`,
        );
        compiledNodeCount = compiled.nodes.length;
        compiledEdgeCount = compiled.edges.length;
        compiledMethods = [...compiled.methods];

        const flowNodes: FlowNode[] = compiled.nodes.map((n) =>
          node(n.alias, n.kind, n.x, n.y, {
            title: n.title,
            config: { ...n.config },
          }),
        );
        const flowEdges: FlowEdge[] = compiled.edges.map((e, idx) => ({
          id: `edge_${idx}_${e.source}_${e.target}`,
          source: e.source,
          sourceHandle: e.sourceHandle,
          target: e.target,
          targetHandle: e.targetHandle,
        }));

        const integrity = inspectGraph({ nodes: flowNodes, edges: flowEdges });
        if (!integrity.dag) dagIssues.push('GRAPH_NOT_DAG');
        if (!integrity.uniqueIds) dagIssues.push('DUPLICATE_NODE_IDS');
        if (!integrity.allReachDelivery) dagIssues.push('ORPHAN_NODE_NOT_REACHING_DOWNLOAD');
        for (const issue of integrity.issues) dagIssues.push(issue);

        const validationNodes: ValidationNode[] = compiled.nodes.map((n) => ({
          id: n.alias,
          kind: n.kind,
          config: { ...n.config },
          inputs: nodePortCatalog[n.kind]?.inputs ?? [],
          outputs: nodePortCatalog[n.kind]?.outputs ?? [],
        }));
        const validationEdges: ValidationEdge[] = flowEdges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        }));

        const sockets = validateRequiredSockets(validationNodes, validationEdges);
        const topology = validateTopologicalExecutionOrder(validationNodes, validationEdges);
        if (!sockets.valid) {
          for (const err of sockets.issues.filter((i) => i.severity === 'ERROR')) {
            dagIssues.push(`${err.code}:${err.message}`);
          }
        }
        if (!topology.valid) {
          for (const err of topology.issues.filter((i) => i.severity === 'ERROR')) {
            dagIssues.push(`${err.code}:${err.message}`);
          }
        }

        const creditEst = estimateCreditConsumption(validationNodes);
        estimatedLiveCredits = creditEst.knownCredits;

        promptTexts = compiled.nodes
          .filter((n) => n.kind === 'prompt')
          .map((n) => String(n.config.prompt ?? ''));

        dagValid = dagIssues.length === 0 && compiledNodeCount > 0;
      } catch (err) {
        dagIssues.push(err instanceof Error ? err.message : String(err));
        dagValid = false;
      }
    } else {
      scriptReport = {
        status: 'BLOCKED',
        issues: [
          {
            code: 'INVALID_INTENT',
            detail: dagIssues.join('; ') || 'Intent failed validation.',
            severity: 'error',
          },
        ],
        coverage: { shots: 0, beats: 0, stateChanges: 0 },
        semanticQuality: 'UNVERIFIED',
      };
    }

    const fullPromptCorpusLower = promptTexts.join('\n').toLowerCase();
    const affirmativeCorpusLower = stripNegatedClauses(promptTexts.join('\n')).toLowerCase();

    const hardConstraintsMatched: string[] = [];
    const hardConstraintsMissing: string[] = [];
    for (const hc of spec.hardConstraints) {
      if (fullPromptCorpusLower.includes(hc.toLowerCase())) {
        hardConstraintsMatched.push(hc);
      } else {
        hardConstraintsMissing.push(hc);
      }
    }

    const forbiddenViolations: string[] = [];
    for (const forbidden of spec.forbiddenElements) {
      if (affirmativeCorpusLower.includes(forbidden.toLowerCase())) {
        forbiddenViolations.push(forbidden);
      }
    }

    const maxPromptChars = promptTexts.reduce((max, p) => Math.max(max, p.length), 0);
    const allPromptsWithinCharLimit =
      promptTexts.length > 0 && maxPromptChars <= PROVIDER_PROMPT_CHAR_LIMIT;
    const promptContradictions = detectOfflinePromptContradictions(promptTexts);

    const effectiveMaxStandardCredits = Math.max(
      spec.creditBudget.maxLiveStandardCredits,
      240,
    );

    const scorecard = buildOfflinePreRenderScorecard({
      genre: spec.genre,
      hardConstraintsMatched: hardConstraintsMatched.length,
      hardConstraintsTotal: spec.hardConstraints.length,
      forbiddenViolations,
      scriptStatus: scriptReport.status,
      scriptErrorCodes: scriptReport.issues
        .filter((i) => i.severity === 'error')
        .map((i) => i.code),
      dagValid,
      dagIssues,
      allPromptsWithinCharLimit,
      maxPromptChars,
      promptContradictions,
      estimatedLiveCredits,
      maxAllowedLiveCredits: effectiveMaxStandardCredits,
      offlineCreditsSpent: 0,
    });

    const checks: Check[] = [
      check(
        'zero-credit-offline',
        'safety',
        networkCallsAttempted === 0,
        'Zero live network or provider render calls attempted.',
      ),
      check(
        'hard-constraints-preserved',
        'intent',
        hardConstraintsMissing.length === 0 && forbiddenViolations.length === 0,
        `Matched ${hardConstraintsMatched.length}/${spec.hardConstraints.length} hard constraints; forbidden leaks: ${forbiddenViolations.length}.`,
      ),
      check(
        'screenplay-gate',
        'planning',
        scriptReport.status === 'PASS',
        `ScriptQualityGate status=${scriptReport.status} (${scriptReport.issues.length} issues).`,
      ),
      check(
        'compiled-dag-integrity',
        'toolCalling',
        dagValid,
        dagValid ? `Compiled valid DAG (${compiledNodeCount} nodes, ${compiledEdgeCount} edges).` : dagIssues.join('; '),
      ),
      check(
        'prompt-budget-and-consistency',
        'selfHealing',
        allPromptsWithinCharLimit && promptContradictions.length === 0,
        `Max prompt ${maxPromptChars}/${PROVIDER_PROMPT_CHAR_LIMIT} chars; contradictions=${promptContradictions.length}.`,
      ),
      ...scorecardToEvaluationChecks(scorecard),
    ];

    const evaluationScore = score(checks);
    const offlinePreRenderPassed =
      !scorecard.vetoed &&
      scorecard.finalVerdict === 'UNVERIFIED' &&
      scorecard.preRenderScore >= 85 &&
      evaluationScore.passed &&
      networkCallsAttempted === 0;

    let experienceRecord: ExperienceBenchmarkRecord | undefined;
    if (options.recordToExperienceMemory) {
      const generationModel =
        compiledMethods.includes('reference') ? 'Veo 3.1 - Lite' : 'Omni 1.2 Flash';
      experienceRecord = recordBenchmarkExperience(
        {
          id: `offline-${scenario.id}-${options.promptVersion ?? 'v1'}`,
          genre: spec.genre,
          taskCategory: spec.taskCategory,
          model: generationModel,
          capabilityVersion: options.capabilityVersion ?? 'registry-v1',
          promptVersion: options.promptVersion ?? 'canonical-v1',
          workflowVersion: options.workflowVersion ?? 'planner-v1',
          shotDurationSec:
            spec.canonicalIntent.shots[0]?.durationSeconds ??
            spec.canonicalIntent.durationSeconds,
          actionComplexity: spec.canonicalIntent.shots.length > 1 ? 'multi_shot_atomic' : 'atomic',
          referenceStrategy: compiledMethods[0] ?? 't2v',
          expectedResult: spec.preRenderAcceptanceCriteria.join(' | '),
          observedResult: offlinePreRenderPassed
            ? `OFFLINE_PRE_RENDER_READY (preRenderScore=${scorecard.preRenderScore}, finalVerdict=${scorecard.finalVerdict})`
            : `BLOCKED: ${scorecard.vetoReasons.join('; ') || dagIssues.join('; ')}`,
          ...(offlinePreRenderPassed
            ? {}
            : {
                failureClassification:
                  scorecard.criticalDefects[0]?.code ?? 'OFFLINE_PRE_RENDER_BLOCKED',
              }),
          creditCost: 0,
          renderLatencyMs: Math.round(performance.now() - started),
          evidenceRefs: [`offline-audit:${scenario.id}`],
          commitSha: options.commitSha ?? '706d0034',
          verifiedLive: false,
        },
        options.experienceStorage,
      );
    }

    return {
      id: scenario.id,
      index: scenario.index,
      title: scenario.title,
      genre: scenario.genre,
      taskCategory: scenario.taskCategory,
      mode: 'offline-zero-credit',
      verifiedLive: false,
      creditsSpent: 0,
      renderDispatches: 0,
      networkCallsAttempted,
      offlinePreRenderPassed,
      estimatedLiveCredits,
      compiledNodeCount,
      compiledEdgeCount,
      compiledMethods,
      maxPromptChars,
      hardConstraintsMatched,
      hardConstraintsMissing,
      forbiddenViolations,
      promptContradictions,
      scriptReport,
      dagValid,
      dagIssues,
      scorecard,
      evaluationScore,
      ...(experienceRecord ? { experienceRecord } : {}),
      elapsedMs: Math.round((performance.now() - started) * 100) / 100,
    };
  } finally {
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: originalFetch,
    });
  }
}

export function runAllDirectorBenchmarks18(
  options: RunDirectorBenchmarkOptions = {},
): DirectorBenchmarkSuiteSummary {
  const results = genreBenchmarkScenarios18.map((scenario) =>
    runDirectorBenchmark(scenario, options),
  );
  const preRenderPassedCount = results.filter((r) => r.offlinePreRenderPassed).length;
  const blockedCount = results.filter((r) => r.scorecard.finalVerdict === 'BLOCKED').length;
  const avgPreRender =
    results.length > 0
      ? Math.round(
          (results.reduce((acc, r) => acc + r.scorecard.preRenderScore, 0) / results.length) *
            100,
        ) / 100
      : 0;

  return {
    total: results.length,
    preRenderPassedCount,
    blockedCount,
    creditsSpent: 0,
    renderDispatches: 0,
    verifiedLive: false,
    allPreRenderPassed: results.length === 18 && preRenderPassedCount === 18,
    averagePreRenderScore: avgPreRender,
    results,
  };
}

export function toControlledRunSnapshot(
  result: DirectorBenchmarkRunResult,
  overrides: Partial<ControlledBenchmarkRunSnapshot> = {},
): ControlledBenchmarkRunSnapshot {
  return {
    benchmarkId: result.id,
    model: result.compiledMethods.includes('reference') ? 'Veo 3.1 - Lite' : 'Omni 1.2 Flash',
    promptVersion: 'canonical-v1',
    workflowStrategy: result.compiledMethods.join('+'),
    shotDurationSec: getGenreBenchmarkScenario(result.id).spec.canonicalIntent.shots[0]?.durationSeconds ?? 6,
    aspectRatio: getGenreBenchmarkScenario(result.id).spec.canonicalIntent.aspectRatio,
    resolution: '720p',
    serviceTier: 'SERVICE_TIER_INTERMEDIATE',
    anchorMode: 'auto',
    preRenderScore: result.scorecard.preRenderScore,
    visualGateScore: result.scorecard.visualGateScore,
    overallWeightedScore: result.scorecard.overallWeightedScore,
    verdict: result.scorecard.finalVerdict,
    creditCost: result.creditsSpent,
    latencyMs: result.elapsedMs,
    verifiedLive: result.verifiedLive,
    ...overrides,
  };
}
