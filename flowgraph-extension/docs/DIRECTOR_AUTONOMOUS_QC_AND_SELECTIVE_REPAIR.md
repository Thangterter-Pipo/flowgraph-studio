# Autonomous Visual QC & Selective Repair

> **Status (`2026-12-05`, commit `63071b85`):** Active internal AI Director OS subsystem (`v0.1.4`). Originally implemented on `2026-11-14` and integrated into modular `qcRepairTools.ts` + `ProductionQualityGate.ts` + `RepairLedger.ts`. The legacy standalone `VisualQcPanel.tsx` sidebar tab was removed from Studio's dock; Visual QC and selective repair are now driven entirely through AI Director tools and approved inside `FloatingCopilotDock.tsx`.

---

## Modules & Responsibilities

### 1. [`src/agent/evaluation/AutonomousVisualQc.ts`](../src/agent/evaluation/AutonomousVisualQc.ts)
- **Target scope**: Rendered shot nodes in `SHOT_KINDS` (`t2v`, `i2v`, `reference`, `interpolation`, `extend`) and `videoConcat` (Stitch). Never triggers media generation (`renderDispatched: false`).
- **Exact media capture (`captureExactQcFrames`)**:
  - For Google Flow videos: uses exact editor capture (`RealGoogleFlowAdapter.captureStitchVideo`, with one 800 ms retry on transient blob/menu errors), checks exact `mediaId` + `projectId`, `video/mp4` MIME, `<= 34,000,000`-char `data:video/mp4;base64,` bound, and valid MP4 `ftyp` header before sampling 3 visual frames.
  - For local Stitch artifacts (`stitch-idb:`): leases a temporary object URL via `acquireStitchArtifactUrl`.
  - For connected reference images: resolves the best connected upstream `IMAGE` node via `relevantReferences()` (preferring Film Bible character canon `referenceMediaId`) and captures at most 1 reference still per Vision review.
- **Lineage & cache binding (`qcSourceFingerprint`, `isCurrentAutoReview`)**:
  - Binds each stored `AutoReview` to `projectId`, `nodeId`, `mediaId`, `mediaType`, `bibleRevision`, `promptFingerprint`, ordered incoming edges/execution signatures of all ancestors (`qcSourceFingerprint`), and `referenceMediaIds`.
  - Reuses cached current evidence unless `fresh: true` is passed or a shot review lacks `briefCoverage === 'complete_input'`.
- **Bounds & concurrency**:
  - `MAX_QC_BATCH = 4` new Vision reviews per tool call.
  - Rejects concurrent runs (`QC_ALREADY_RUNNING`) via `activeQcRuns` and refuses to run while any node is `running` or `queued` (`QC_RUNTIME_BUSY`).
  - Re-checks `stillCurrent(node)` across capture, reference, vision, and persistence stages; aborts cleanly on graph drift (`QC_SOURCE_CHANGED`) and normalizes errors into safe static codes (`QC_NO_CAPTURE_BLOB`, `QC_BLOB_UNREADABLE`, `QC_STEP_TIMEOUT`, `QC_RATE_LIMIT`, `QC_AUTH_OR_TOKEN`, `VISION_INVALID_RESPONSE`).

### 2. [`src/agent/evaluation/SelectiveRepairPlanner.ts`](../src/agent/evaluation/SelectiveRepairPlanner.ts) & [`PromptCompressor.ts`](../src/agent/evaluation/PromptCompressor.ts)
- **Preview-only proposal (`planSelectiveRepair`)**: Never mutates the canvas or dispatches renders.
- **Strict evidence gating**:
  - Requires a current source-bound `AutoReview` (`REPAIR_CURRENT_AUTO_QC_REQUIRED`) and rejects `acceptable` verdicts (`REPAIR_REVIEW_NOT_CONFIRMED`).
  - Filters findings to `severity === 'high'` with non-empty suggestions in `composition | location | style | wardrobe | identity | action`.
  - Conservative identity/wardrobe guard: allows `identity` / `wardrobe` repairs only when `referenceFrameCount === 1`, the compared reference matches a Film Bible character `referenceMediaId`, and the shot has at most 1 `references` edge.
  - Rejects `needs_review` verdicts with incomplete briefs or hedged observations (`unclear`, `cannot confirm`, `cannot verify`, `possibly`, `may be`, `uncertain`).
- **Prompt budget & style preservation**:
  - Enforces `FLOW_PROMPT_SAFE_LIMIT = 1150` characters ([`src/shared/generationPreflight.ts`](../src/shared/generationPreflight.ts)) via `compressRepairPrompt()` (`unchanged`, `deduplicated`, or explicit domain profile) or an agent-supplied `revisedPrompt` (`maxLength: 1150`).
  - Blocks style drift via `rejectQcStyleDrift()` (`QC_STYLE_DRIFT`).
- **Exact invalidation & Continue simulation**:
  - Computes downstream affected nodes (`collectDownstreamNodeIds`), `regenerateNodeIds`, and independent `preserveNodeIds`.
  - Simulates the prompt edit + downstream reset against `evaluateContinueSafety()` and sets `canContinueSelectively = promptBudgetOk && safety.allowed && outsideGeneration.length === 0`.

### 3. [`src/agent/tools/qcRepairTools.ts`](../src/agent/tools/qcRepairTools.ts) & [`src/ui/studio/FloatingCopilotDock.tsx`](../src/ui/studio/FloatingCopilotDock.tsx)
- Exposes 6 Director tools: `get_quality_action_plan`, `run_autonomous_qc`, `plan_selective_repair`, `apply_selective_repair`, `get_qc_repair_plan`, and `get_visual_qc_report`.
- **Turn budget fairness**: `run_autonomous_qc` enforces `maxTurnBudget = 24` per agent run and charges **only** `result.reviewedCount` (newly reviewed shots); reused cached reviews or unverified skips do not burn the turn budget.
- **Guarded repair application (`apply_selective_repair`)**:
  - Requires the `planId` returned by `plan_selective_repair` in the same turn and unchanged `planEvidenceIdentity()`.
  - Re-verifies runtime idle state, identical recomputed repair plan, `canContinueSelectively`, `briefCoverage === 'complete_input'`, Repair Ledger eligibility (`assessRepairHistory`), and structural `validateGraph().valid`.
  - Requests explicit `kind: 'repair'` approval in `FloatingCopilotDock.tsx` (auto-confirmed only when Full Autopilot is enabled; never renders or spends credits in this step).
  - Conservatively reserves the attempt in `RepairLedger` before calling `updateNodeConfig` with `expectedPrompt`, confirms the ledger entry after success, and returns `renderDispatched: false`.

---

## Operational Boundaries & Limitations

- **Sampled stills only**: Reviews inspect 3 sampled frames per video clip and at most 1 connected reference still; they cannot verify full temporal motion, audio tracks, lip-sync timing, or cross-shot continuity.
- **No automatic full-film rerender**: Applying a selective repair only updates the target prompt and invalidates its downstream branch; rendering requires a separate `Continue` run and separate render approval (or Full Autopilot), followed by fresh Visual QC on the newly generated media.
- **Capture dependencies**: Exact video capture depends on an accessible Flow editor clip or valid local `stitch-idb:` artifact; capture failures fail closed as `unverified` rather than guessing from stale thumbnails.

## Historical Baseline Evidence

- Initial Autonomous Visual QC milestone (`2026-11-14`) regression log preserved at [`evidence/DIRECTOR_AUTONOMOUS_QC_REGRESSION_20261114.log`](../evidence/DIRECTOR_AUTONOMOUS_QC_REGRESSION_20261114.log). Ongoing regression coverage lives in [`tests/unit/DirectorAutonomousQc.test.ts`](../tests/unit/DirectorAutonomousQc.test.ts).
