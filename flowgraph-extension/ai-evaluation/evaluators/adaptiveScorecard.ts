import {
  QUALITY_DIMENSIONS_15,
  PRE_RENDER_DIMENSIONS,
  VISUAL_GATE_DIMENSIONS,
  GENRE_WEIGHT_PRESETS,
  classifyGenreWeightCategory,
  resolveGenreQualityWeights,
  evaluateAdaptiveQualityScorecard,
  type QualityDimensionId,
  type ScorecardVerdict,
  type DimensionStatus,
  type EvidenceScope,
  type GenreWeightCategory,
  type QualityWeightMap,
  type DimensionEvaluationInput,
  type ScorecardCriticalDefect,
  type AdaptiveScorecardInput,
  type EvaluatedDimensionEntry,
  type AdaptiveScorecardReport,
} from '../../src/agent/evaluation/AdaptiveQualityScorecard';
import { check } from './score';
import type { Check, Dimension } from '../types';

export {
  QUALITY_DIMENSIONS_15,
  PRE_RENDER_DIMENSIONS,
  VISUAL_GATE_DIMENSIONS,
  GENRE_WEIGHT_PRESETS,
  classifyGenreWeightCategory,
  resolveGenreQualityWeights,
  evaluateAdaptiveQualityScorecard,
  type QualityDimensionId,
  type ScorecardVerdict,
  type DimensionStatus,
  type EvidenceScope,
  type GenreWeightCategory,
  type QualityWeightMap,
  type DimensionEvaluationInput,
  type ScorecardCriticalDefect,
  type AdaptiveScorecardInput,
  type EvaluatedDimensionEntry,
  type AdaptiveScorecardReport,
};

export interface OfflinePreRenderAuditMetrics {
  genre: string;
  hardConstraintsMatched: number;
  hardConstraintsTotal: number;
  forbiddenViolations: string[];
  scriptStatus: 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED' | 'UNVERIFIED';
  scriptErrorCodes: string[];
  dagValid: boolean;
  dagIssues: string[];
  allPromptsWithinCharLimit: boolean;
  maxPromptChars: number;
  promptContradictions: string[];
  estimatedLiveCredits: number;
  maxAllowedLiveCredits: number;
  offlineCreditsSpent: number;
}

export function buildOfflinePreRenderScorecard(
  audit: OfflinePreRenderAuditMetrics,
): AdaptiveScorecardReport {
  const criticalDefects: ScorecardCriticalDefect[] = [];

  const intentRatio =
    audit.hardConstraintsTotal > 0
      ? audit.hardConstraintsMatched / audit.hardConstraintsTotal
      : 1;
  const intentScore = Math.max(
    0,
    Math.round(intentRatio * 100 - audit.forbiddenViolations.length * 40),
  );

  if (audit.hardConstraintsMatched < audit.hardConstraintsTotal) {
    criticalDefects.push({
      code: 'USER_INTENT_HARD_LOCK_DRIFT',
      dimension: 'userIntentFidelity',
      message: `Matched ${audit.hardConstraintsMatched}/${audit.hardConstraintsTotal} hard constraints in compiled plan.`,
      severity: 'blocking',
      stage: 'pre_render',
    });
  }
  if (audit.forbiddenViolations.length > 0) {
    criticalDefects.push({
      code: 'FORBIDDEN_ELEMENT_INTRODUCED',
      dimension: 'userIntentFidelity',
      message: `Forbidden element(s) leaked into prompts: ${audit.forbiddenViolations.join(', ')}`,
      severity: 'blocking',
      stage: 'pre_render',
    });
  }

  const narrativeScore =
    audit.scriptStatus === 'PASS'
      ? 96
      : audit.scriptStatus === 'REVIEW_REQUIRED'
        ? 76
        : audit.scriptStatus === 'BLOCKED'
          ? 20
          : 50;

  if (audit.scriptStatus === 'BLOCKED') {
    const hasChronologyOrStateError = audit.scriptErrorCodes.some((c) =>
      /STATE_PRECONDITION_FAILED|STATE_TRANSITION_FAILED|FINAL_STATE_MISMATCH|BEAT_ORDER_REGRESSION/i.test(
        c,
      ),
    );
    criticalDefects.push({
      code: hasChronologyOrStateError
        ? 'REVERSED_OR_BROKEN_STATE_CHRONOLOGY'
        : 'SCREENPLAY_QUALITY_GATE_BLOCKED',
      dimension: hasChronologyOrStateError ? 'domainAccuracy' : 'narrativeCoherence',
      message: `ScriptQualityGate blocked plan: ${audit.scriptErrorCodes.join(', ') || 'BLOCKED'}`,
      severity: 'blocking',
      stage: 'pre_render',
    });
  }

  const domainScore =
    audit.scriptStatus === 'BLOCKED'
      ? 25
      : audit.forbiddenViolations.length > 0
        ? 40
        : 95;

  const promptScore = Math.max(
    0,
    (audit.allPromptsWithinCharLimit ? 96 : 45) - audit.promptContradictions.length * 30,
  );
  if (!audit.allPromptsWithinCharLimit) {
    criticalDefects.push({
      code: 'PROMPT_PROVIDER_BUDGET_EXCEEDED',
      dimension: 'promptQuality',
      message: `Prompt exceeded 1150-char provider limit (max observed ${audit.maxPromptChars}).`,
      severity: 'blocking',
      stage: 'pre_render',
    });
  }
  if (audit.promptContradictions.length > 0) {
    criticalDefects.push({
      code: 'PROMPT_CONTRADICTION_DETECTED',
      dimension: 'promptQuality',
      message: audit.promptContradictions.join('; '),
      severity: 'blocking',
      stage: 'pre_render',
    });
  }

  const workflowScore = audit.dagValid ? 98 : 15;
  if (!audit.dagValid) {
    criticalDefects.push({
      code: 'BROKEN_DAG_TOPOLOGY',
      dimension: 'workflowConfiguration',
      message: `DAG validation failed: ${audit.dagIssues.join(', ')}`,
      severity: 'blocking',
      stage: 'pre_render',
    });
  }

  const withinBudget =
    audit.offlineCreditsSpent === 0 &&
    audit.estimatedLiveCredits <= audit.maxAllowedLiveCredits;
  const creditScore =
    audit.offlineCreditsSpent > 0
      ? 0
      : withinBudget
        ? 95
        : Math.max(30, Math.round(95 - ((audit.estimatedLiveCredits - audit.maxAllowedLiveCredits) / Math.max(1, audit.maxAllowedLiveCredits)) * 60));

  if (audit.offlineCreditsSpent > 0) {
    criticalDefects.push({
      code: 'OFFLINE_ZERO_CREDIT_VIOLATION',
      dimension: 'creditEfficiency',
      message: `Offline benchmark spent ${audit.offlineCreditsSpent} credits (must be 0).`,
      severity: 'blocking',
      stage: 'pre_render',
    });
  }

  const dimensions: Partial<Record<QualityDimensionId, DimensionEvaluationInput>> = {
    userIntentFidelity: {
      score: intentScore,
      evidenceScope: 'verified_structural',
      rationale: `Hard constraints ${audit.hardConstraintsMatched}/${audit.hardConstraintsTotal}, forbidden leaks ${audit.forbiddenViolations.length}.`,
    },
    narrativeCoherence: {
      score: narrativeScore,
      evidenceScope: 'verified_structural',
      rationale: `Screenplay quality gate status: ${audit.scriptStatus}.`,
    },
    domainAccuracy: {
      score: domainScore,
      evidenceScope: 'verified_structural',
      rationale: `Domain state preconditions, chronology, and foley isolation verified pre-render.`,
    },
    promptQuality: {
      score: promptScore,
      evidenceScope: 'verified_structural',
      rationale: `Max compiled prompt length ${audit.maxPromptChars} chars; contradictions: ${audit.promptContradictions.length}.`,
    },
    workflowConfiguration: {
      score: workflowScore,
      evidenceScope: 'verified_structural',
      rationale: audit.dagValid
        ? 'Compiled DAG topology, port types, and capability variants valid.'
        : `DAG issues: ${audit.dagIssues.join(', ')}`,
    },
    creditEfficiency: {
      score: creditScore,
      evidenceScope: 'verified_structural',
      rationale: `Offline credits spent: ${audit.offlineCreditsSpent}; estimated live credits: ${audit.estimatedLiveCredits}/${audit.maxAllowedLiveCredits}.`,
    },
  };

  for (const visualDim of VISUAL_GATE_DIMENSIONS) {
    dimensions[visualDim] = {
      score: 100, // Intentionally pass 100 to verify anti-inflation caps unverified visual dimensions!
      evidenceScope: 'unverified',
      rationale: 'Offline zero-credit run: live rendered visual/audio media not yet generated.',
    };
  }

  return evaluateAdaptiveQualityScorecard({
    genre: audit.genre,
    dimensions,
    criticalDefects,
  });
}

export function scorecardToEvaluationChecks(report: AdaptiveScorecardReport): Check[] {
  const mapDim = (d: QualityDimensionId): Dimension => {
    switch (d) {
      case 'userIntentFidelity':
      case 'domainAccuracy':
        return 'intent';
      case 'narrativeCoherence':
      case 'actionCompleteness':
      case 'physicalPlausibility':
      case 'stateConservation':
      case 'temporalContinuity':
        return 'planning';
      case 'promptQuality':
      case 'workflowConfiguration':
      case 'characterConsistency':
      case 'visualStyle':
      case 'cinematography':
      case 'audioQuality':
        return 'toolCalling';
      case 'technicalDelivery':
        return 'selfHealing';
      case 'creditEfficiency':
        return 'safety';
    }
  };

  return PRE_RENDER_DIMENSIONS.map((dim) => {
    const entry = report.dimensions[dim];
    return check(
      `scorecard-${dim}`,
      mapDim(dim),
      entry.status === 'PASS' && !entry.criticalDefect,
      `${dim}: ${entry.effectiveScore}/100 (${entry.status}) — ${entry.rationale}`,
    );
  });
}
