import type { Intent } from '../planner/workflowIntentParser';
import type { Screenplay, ScriptReport } from './ScriptQualityGate';
import type { UniversalStoryDna } from '../story/UniversalStoryEngine';

export type DepartmentStatus = 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED' | 'UNVERIFIED';

export type DepartmentReceipt = {
  department: string;
  status: DepartmentStatus;
  output: Record<string, unknown>;
  issues: string[];
};

export type CreativeDepartmentReport = {
  version: 1;
  departments: DepartmentReceipt[];
  semanticReview: 'UNVERIFIED';
  auditMode: 'deterministic_rule_audit';
  multiAgentReviewClaimed: false;
  honestyDisclosure: string;
};

const CONTINUITY_AND_LEDGER_CODE_RE =
  /STATE|PRECONDITION|CONTINUOUS|SCENE_CHANGE|SEASONING_STILL_IN_SOURCE_CUP|UNOBSERVED_DESTINATION_GAIN|NEGATIVE_SOURCE_QUANTITY|SPONTANEOUS_OBJECT_DUPLICATION|PIECE_COUNT_CUT_MISMATCH|COEXISTENCE|MONOTONIC_STATE_REGRESSION|DISALLOWED_OBJECT_TRANSFORMATION|UNKNOWN_LEDGER_OBJECT|DUPLICATE_LEDGER_OBJECT|OBJECT_/;

const SCREENWRITING_AND_TIMING_CODE_RE =
  /SCREENPLAY|SHOT_SPEC|ACTION_BEATS|ATOMIC_ACTIONS|ACTION_BUDGET_EXCEEDED|SHOT_ACTION_OVERLOAD|INTRA_SHOT_SCENE_JUMP_RISK|MISSING_INTERMEDIATE_STATES|ATOMIC_ACTION_DEPENDENCY_VIOLATION|PROHIBITED_ACTION_TRANSFORMATION|SINGLE_CLIP_CEILING_EXCEEDED/;

const ART_AND_PROP_HONESTY_CODE_RE = /FABRICATED_EXACT_COUNT_BLOCKED|UNVERIFIED_COUNT_MARKED|INVALID_OBJECT_LEDGER/;

/**
 * Deterministic rule-audit department receipts.
 * Evaluates declared screenplay, atomic action timing, and object-ledger conservation contracts
 * with explicit epistemic honesty (never claiming independent multi-agent LLM review or visual render sign-off).
 */
export function reviewCreativeDepartments(
  intent: Intent,
  script: Screenplay | undefined,
  report: ScriptReport,
  story?: UniversalStoryDna,
): CreativeDepartmentReport {
  const out: DepartmentReceipt[] = [];
  const receipt = (
    department: string,
    output: Record<string, unknown>,
    issues: string[] = [],
    status?: DepartmentStatus,
  ) => {
    out.push({
      department,
      status: status ?? (script ? (issues.length ? 'REVIEW_REQUIRED' : 'PASS') : 'UNVERIFIED'),
      output: {
        evaluationMethod: 'deterministic_rule_audit',
        multiAgentReviewClaimed: false,
        ...output,
      },
      issues,
    });
  };

  const timing = report.timingAnalysis;
  const ledger = report.ledgerReport;
  const keyframeClauses = report.keyframeInitialClauses ?? {};
  const perShotAtomicCount =
    (script?.atomicActions?.length ?? 0) +
    (script?.shots.reduce((sum, s) => sum + (s.atomicActions?.length ?? 0), 0) ?? 0);

  receipt('creative-brief', {
    brief: script?.brief,
    audience: script?.audience,
    message: script?.message,
    genre: intent.genre,
    durationSeconds: intent.durationSeconds,
    aspectRatio: intent.aspectRatio,
    genreAllowsEllipsis: timing?.genreAllowsEllipsis ?? script?.genrePolicy?.genreAllowsEllipsis ?? false,
  });

  const storyIssues = report.issues.filter((x) => /BEAT|STORY_/.test(x.code));
  receipt(
    'story-architecture',
    {
      storyDnaId: story?.id,
      beatCount: story?.structure.beats.length ?? 0,
      coveredBeats: report.coverage.beats,
    },
    storyIssues.map((x) => x.code),
    !script || !story ? 'UNVERIFIED' : storyIssues.some((x) => x.severity === 'error') ? 'BLOCKED' : storyIssues.length ? 'REVIEW_REQUIRED' : 'PASS',
  );

  const screenwritingIssues = report.issues.filter((x) => SCREENWRITING_AND_TIMING_CODE_RE.test(x.code));
  receipt(
    'screenwriting',
    {
      sceneIds: [...new Set(script?.shots.map((s) => s.sceneId) ?? [])],
      shotCount: intent.shots.length,
      criteriaCount: script?.shots.reduce((a, s) => a + s.acceptanceCriteria.length, 0) ?? 0,
      atomicActionCount: perShotAtomicCount,
      overloadedShots: timing?.shots.filter((s) => s.overloaded).map((s) => s.shotId) ?? [],
      intraShotJumpRisks: timing?.shots.filter((s) => s.intraShotJumpDetected).map((s) => s.shotId) ?? [],
      budgetExceededShots: timing?.shots.filter((s) => s.budgetExceeded).map((s) => s.shotId) ?? [],
      totalRequiredScreenSec: timing?.totalScreenDurationSec,
      totalUsableClipSec: timing?.totalUsableClipDurationSec,
    },
    screenwritingIssues.map((x) => (x.shotId ? `${x.code}:${x.shotId}` : x.code)),
    !script ? 'UNVERIFIED' : report.status,
  );

  const artIssues = report.issues.filter((x) => ART_AND_PROP_HONESTY_CODE_RE.test(x.code));
  const unverifiedQuantityObjects =
    ledger?.finalObjects.filter((o) => o.quantity === 'unverified').map((o) => o.id) ?? [];
  receipt(
    'art-direction',
    {
      entityIds: intent.entities.map((e) => e.id),
      strictIds: intent.entities.filter((e) => e.consistency === 'strict').map((e) => e.id),
      style: intent.style,
      visibleStates: script?.shots.filter((s) => s.visualStart && s.visualEnd).length ?? 0,
      ledgerObjectCount: ledger?.finalObjects.length ?? script?.objectLedger?.initialObjects.length ?? 0,
      unverifiedQuantityObjects,
      keyframeContainmentClausesCount: Object.keys(keyframeClauses).length,
    },
    artIssues.map((x) => (x.shotId ? `${x.code}:${x.shotId}` : x.code)),
    !script ? 'UNVERIFIED' : artIssues.some((x) => x.severity === 'error') ? 'BLOCKED' : 'UNVERIFIED',
  );

  receipt(
    'cinematography',
    {
      structuredShots: script?.shots.filter((s) => s.cinematography).length ?? 0,
      totalShots: intent.shots.length,
    },
    script?.shots.filter((s) => !s.cinematography).map((s) => 'UNSPECIFIED_CAMERA:' + s.shotId) ?? [],
  );

  const continuityIssues = report.issues.filter((x) => CONTINUITY_AND_LEDGER_CODE_RE.test(x.code));
  receipt(
    'continuity',
    {
      stateChanges: report.coverage.stateChanges,
      initialFacts: script?.initialState.length ?? 0,
      finalFacts: script?.finalState.length ?? 0,
      objectConservationStatus: ledger?.status ?? 'NOT_DECLARED',
      trackedLedgerObjects: ledger?.finalObjects.length ?? 0,
      vacatedContainers: ledger?.vacatedContainers ?? [],
      keyframeInitialClauses: Object.keys(keyframeClauses).length > 0 ? keyframeClauses : undefined,
    },
    continuityIssues.map((x) => (x.shotId ? `${x.code}:${x.shotId}` : x.code)),
    !script || report.status === 'UNVERIFIED'
      ? 'UNVERIFIED'
      : continuityIssues.some((x) => x.severity === 'error')
        ? 'BLOCKED'
        : continuityIssues.length > 0
          ? 'REVIEW_REQUIRED'
          : 'PASS',
  );

  const audioIssues = report.issues.filter((x) => /DIALOGUE|SPEAKER|AUDIO/.test(x.detail + ' ' + x.code));
  receipt(
    'audio-editorial',
    {
      dialogueShots: intent.shots.filter((s) => s.dialogue).length,
      audioSpecified: intent.shots.filter((s) => s.audio).length,
      cutTypes: intent.shots.map((s) => s.boundary),
      targetSeconds: intent.durationSeconds,
      totalStitchTrimLossSec: timing?.totalStitchTrimLossSec ?? 0,
      totalSupportedClipDurationSec: timing?.totalSupportedClipDurationSec,
    },
    audioIssues.map((x) => x.code),
    !script ? 'UNVERIFIED' : audioIssues.some((x) => x.severity === 'error') ? 'BLOCKED' : 'UNVERIFIED',
  );

  receipt(
    'script-supervisor',
    {
      coverage: report.coverage,
      semanticQuality: report.semanticQuality,
      atomicTimingAudited: Boolean(timing),
      objectConservationAudited: Boolean(ledger),
    },
    report.issues.map((x) => x.code),
    !script ? 'UNVERIFIED' : report.status,
  );

  return {
    version: 1,
    departments: out,
    semanticReview: 'UNVERIFIED',
    auditMode: 'deterministic_rule_audit',
    multiAgentReviewClaimed: false,
    honestyDisclosure:
      'Deterministic rule-audit over declared screenplay, atomic timing, and object-ledger conservation contracts; not an independent multi-agent LLM review or rendered pixel verification.',
  };
}
