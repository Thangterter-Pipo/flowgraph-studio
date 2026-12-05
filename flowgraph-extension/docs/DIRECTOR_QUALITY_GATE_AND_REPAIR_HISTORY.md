# Director OS — Quality Gate & Bounded Repair History

> **Status (`2026-12-05`, commit `63071b85`):** Active project-wide Visual QC gate, bounded repair ledger, and Master Delivery authorization boundary in `flowgraph-extension` (`v0.1.4`).

---

## Modules & Verified Contracts

### 1. [`src/agent/evaluation/ProductionQualityGate.ts`](../src/agent/evaluation/ProductionQualityGate.ts)
- **Read-only project-wide assessment (`inspectProductionQuality`)**: Evaluates all rendered shot nodes (`SHOT_KINDS`: `t2v`, `i2v`, `reference`, `interpolation`, `extend`) and final `videoConcat` (Stitch) nodes against saved Vision reviews, `RepairLedger` history, and `evaluateContinueSafety()`. Never dispatches renders (`renderDispatched: false`).
- **Action classification & priority order** (evidence gaps prioritized ahead of edits):
  1. `CHECK_RENDER` (priority `0`): shot/final has no current successful project-scoped video `mediaId`.
  2. `SCAN` / `RESCAN_FULL_BRIEF` (priority `1`): missing/stale source-bound Vision review, or shot review lacks `briefCoverage === 'complete_input'` / reports truncated brief limitations.
  3. `HUMAN_REVIEW` (priority `2`): contradictory `acceptable` verdict with high/medium findings, blocked repair history (attempt limit or recheck required), missing connected reference still comparison, or non-actionable defects.
  4. `PROPOSE_REPAIR` / `COMPACT_PROMPT` (priority `3`): safe selective repair candidate from `planSelectiveRepair()` (ordered by fewest `regenerateNodeIds`, then highest count of high-severity findings); classifies as `COMPACT_PROMPT` when the proposed prompt exceeds `FLOW_PROMPT_SAFE_LIMIT = 1150` chars.
  5. `SAMPLES_ACCEPTABLE` (priority `4`): current sampled frames acceptable with all connected references checked.
- **Film-level gate outputs**:
  - `sampleGate`: `'SAMPLED_ACCEPTABLE'` only when `shots.length > 0`, `finals.length > 0`, and every shot and final is `SAMPLES_ACCEPTABLE`; otherwise `'NOT_CLEARED'`.
  - `nextAction`: `'WAIT_RUNTIME'` while nodes are running/queued, the highest-priority actionable shot/final item, or `'MANUAL_FINAL_QC'` once sampled checks clear.
  - Explicit `UNVERIFIED` flags for `fullMotion`, `audio`, `crossShotContinuity`, and `delivery` — sampled visual acceptance is never presented as full-film acceptance.

### 2. [`src/agent/evaluation/RepairLedger.ts`](../src/agent/evaluation/RepairLedger.ts)
- **Project-scoped bounded ledger**: Stored in `localStorage` under `flowgraph.repairLedger.v1.<projectId>` (`MAX_RECORDS = 100`, `100,000`-char raw limit, fail-closed `REPAIR_LEDGER_INVALID` on corruption or capacity — no silent eviction).
- **Attempt cap**: `MAX_ATTEMPTS = 2` authorized repair edits per shot per Film Bible revision (`bibleRevision`).
- **Sanitized metadata only**: Each attempt records `{ nodeId, mediaId, bibleRevision, sourceFingerprint, proposedFingerprint, beforeHigh, beforeMedium, createdAt, state: 'authorized_edit' | 'applied' }`. Zero raw prompts, attachments, OAuth tokens, or signed URLs are stored.
- **Anti-loop state machine (`assessRepairHistory`)**:
  - Outcomes: `NOT_ATTEMPTED`, `WAIT_NEW_MEDIA`, `PROMPT_CHANGED`, `RECHECK_REQUIRED`, `SAMPLES_IMPROVED`, `REVIEW_STILL_REQUIRED`.
  - Blocks duplicate same-media or identical-prompt edits (`REPAIR_ATTEMPT_LIMIT_OR_DUPLICATE`). A second attempt requires newly rendered media (`mediaId !== last.mediaId`), a prompt matching `last.proposedFingerprint`, and a newer source-bound Vision review (`review.checkedAt > last.createdAt`).
- **Fail-closed reservation (`reserveRepairAttempt` → `confirmRepairAttempt`)**: `apply_selective_repair` in [`src/agent/tools/qcRepairTools.ts`](../src/agent/tools/qcRepairTools.ts) writes `'authorized_edit'` before calling `updateNodeConfig` and upgrades to `'applied'` after the edit succeeds. A failed/interrupted edit conservatively consumes the reserved attempt rather than allowing blind retries.

### 3. Brief Coverage & Master Delivery Signoff Gate
- [`src/agent/visionQcReview.ts`](../src/agent/visionQcReview.ts) & [`src/agent/visionQcEvidence.ts`](../src/agent/visionQcEvidence.ts): Track `briefCoverage` (`complete_input` | `truncated_input` | `absent`). Legacy reviews remain inspectable, while `apply_selective_repair` enforces `briefCoverage === 'complete_input'` (requiring `run_autonomous_qc({ fresh: true })` if a prior review had truncated input).
- [`src/agent/MasterSignoff.ts`](../src/agent/MasterSignoff.ts) & [`src/agent/tools/masterTools.ts`](../src/agent/tools/masterTools.ts): Connect the Quality Gate to Master Delivery (`prepare_master`, `verify_master`, `download_master`). Export requires `masterQualityAuthorized(quality, signed)`:
  - `hasCompleteReviewEvidence(quality)` must pass (every shot and the single final Stitch node have current, full-brief, complete-reference reviews and `renderSafety.allowed === true`).
  - Either `quality.sampleGate === 'SAMPLED_ACCEPTABLE'` OR an explicit deterministic user sign-off (`explicitMasterSignoff` → `SIGN_OFF_OVERRIDE` executed in [`FlowGraphAgent.ts`](../src/agent/FlowGraphAgent.ts)).
  - Re-verifies `currentMasterQuality().identity` after tool execution (`MASTER_QUALITY_EVIDENCE_CHANGED`).

---

## Acceptance Boundaries

- **Read-only planning vs paid execution**: `get_quality_action_plan` never dispatches renders or edits. Applying a repair and running `Continue` remain separate steps with explicit approval boundaries.
- **Sampled frame boundary**: Vision QC inspects 3 sampled frames per video clip and at most 1 connected reference still; full motion, audio sync, and cross-shot continuity remain unverified until human review.
- **Ledger scope & storage**: `RepairLedger` governs `apply_selective_repair` (`CORE_RULES` prohibits bypassing via generic `update_node_config`); `localStorage` is project-scoped but not a cross-tab transactional database. Per-shot attempt counts are scoped to the active `FilmBible.revision` with no automatic revision bump or silent reset.

## Historical Baseline Evidence

- Initial Quality Gate milestone (`2026-11-14`) regression log preserved at [`evidence/DIRECTOR_QUALITY_GATE_FULL_REGRESSION_20261114.log`](../evidence/DIRECTOR_QUALITY_GATE_FULL_REGRESSION_20261114.log). Ongoing automated regression tests live in [`tests/unit/DirectorAutonomousQc.test.ts`](../tests/unit/DirectorAutonomousQc.test.ts) and [`tests/unit/DirectorMasterSignoff.test.ts`](../tests/unit/DirectorMasterSignoff.test.ts) (see [`tests/README.md`](../tests/README.md)).
