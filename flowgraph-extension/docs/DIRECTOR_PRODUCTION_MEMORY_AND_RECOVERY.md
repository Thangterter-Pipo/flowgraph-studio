# Director OS — Production Memory & Recovery Safety

> **Status (`2026-12-05`, commit `63071b85`):** Active production recovery and checkpoint layer in `flowgraph-extension` (`v0.1.4`). Provides project-scoped production checkpoints and shared `Continue` preflight safety so AI Director and Studio never blindly overwrite or re-spend credits on successful media.

---

## Modules & Contracts

### 1. [`src/agent/memory/ProductionStateStore.ts`](../src/agent/memory/ProductionStateStore.ts)
- **Project-scoped bounded journal**: Stored in `localStorage` under `flowgraph.productionState.v1.<projectId>` (strict ID validation via `/^[A-Za-z0-9_-]{1,128}$/`).
- **Hard bounds**:
  - `MAX_PLANS = 4` checkpoints per project (rolling window of the latest 4 committed planner graphs).
  - `MAX_BYTES = 600_000` bytes per project journal.
  - Up to `24` shots per `ProductionDescriptor`, `100` task bindings per checkpoint, and `5,000` chars per execution signature.
  - Optimistic revision check (`STALE_PRODUCTION_REVISION`) before write.
- **Live reconciliation (`inspectProductionState`)**:
  - Reconstructs actual task status from the live canvas (`missing`, `changed` when kind or `runNodeSignatures` differs, or live node `status`) rather than replaying stale checkpoint flags.
  - Computes plan phase (`BUILT`, `RUNNING`, `FAILED`, `GRAPH_CHANGED`, `OUTPUT_OBSERVED`, `DOWNLOAD_REPORTED`), counts (`total`, `success`, `failed`, `running`, `changed`, `missing`, `reusable`), and failure downstream impact (`failedNodeIds`, `affectedNodeIds`, `protectedPaidNodeIds`, `successfulPaidAtRisk`, `mayRequestContinue`).
  - Explicitly reports `qc: 'UNVERIFIED'` and `delivery: 'UNVERIFIED'` on every checkpoint summary; never stores raw chat history, attachments, signed URLs, or receipt copies.
- **Compact advisory context (`productionContext`)**: Serializes the active plan summary plus up to 24 `failedNodeIds` / `successfulPaidAtRisk` as untrusted advisory context for AI Director turns.

### 2. [`src/agent/policies/RecoveryPolicy.ts`](../src/agent/policies/RecoveryPolicy.ts)
- **Single source of truth for `Continue` safety (`evaluateContinueSafety`)**: Delegates directly to [`buildRunModePlan('continue', ...)`](../src/ui/studio/workflowRunMode.ts) so AI Director advisory checks and runtime execution preflight agree 100%.
- **Protected paid node kinds (`PAID_MEDIA_KINDS`)**: `t2i`, `t2v`, `i2v`, `reference`, `interpolation`, `extend`, `imageUpscale`, `videoUpscale`.
- **Fail-closed risk detection**:
  - `RUN_ALREADY_ACTIVE`: any node is currently `running` or `queued`.
  - `SUCCESSFUL_MEDIA_REUSE_UNVERIFIED`: any successful paid node is not eligible for receipt reuse, belongs to a different `projectId`, or displays a visible `result.mediaId` that contradicts its saved `runReceipt.outputs`.
  - `CONTINUE_PLAN_BLOCKED`: runtime `Continue` planner blocked one or more nodes (for example, missing `runReceipt` on a `success` node or graph cycle).

### 3. Director & Planner Integration
- [`src/agent/planner/WorkflowPlanner.ts`](../src/agent/planner/WorkflowPlanner.ts): Emits `ProductionDescriptor` (`genre`, `targetDurationSeconds`, `aspectRatio`, `fps`, and per-shot `id`, `alias`, `method`, `durationSeconds`, `boundary`).
- [`src/agent/tools/bibleTools.ts`](../src/agent/tools/bibleTools.ts) & [`src/agent/FlowGraphAgentTools.ts`](../src/agent/FlowGraphAgentTools.ts):
  - `get_production_state` provides read-only access to the project's checkpoints, live canvas status, and recovery safety assessment.
  - `saveProductionCheckpoint()` runs after a successful `build_planned_video` graph commit; checkpoint storage errors are surfaced as metadata without falsely reporting that the graph edit failed.
  - Render approval (`request_render_approval` → `trigger_render`) is bound to the current graph and receipt/media identity (`planEvidenceIdentity`) and re-verified before dispatch.
- [`src/agent/FlowGraphAgent.ts`](../src/agent/FlowGraphAgent.ts) & [`src/agent/core/SYSTEM.ts`](../src/agent/core/SYSTEM.ts):
  - Injects `productionContext` on non-chat turns (and on chat turns explicitly asking to resume/continue or check progress).
  - Enforces cross-episode continuation rules (`existing:<stitchNodeId>` chaining, Film Bible backfill + `existing:<anchorId>` into `i2v.references`, and `videoLastFrame` chaining) without destroying completed media.

---

## Operational Limits

- **Advisory metadata, not a distributed state machine**: Checkpoints live in browser `localStorage` with best-effort revision checks; live canvas state and `RunReceipt` evidence remain authoritative.
- **Planner-built checkpoints only**: Only graphs committed via `build_planned_video` write a checkpoint. Manually authored or pre-existing canvases still expose full live node/receipt status and `RecoveryPolicy` safety checks without fabricating historical plans.
- **No automatic dispatch**: Reading `get_production_state` never retries failed nodes, mutates the canvas, or starts provider rendering.

## Historical Baseline Evidence

- Initial Production Memory milestone (`2026-11-14`) regression log preserved at [`evidence/DIRECTOR_PRODUCTION_MEMORY_REGRESSION_20261114.log`](../evidence/DIRECTOR_PRODUCTION_MEMORY_REGRESSION_20261114.log). Ongoing coverage lives in the Vitest suite (see [`tests/README.md`](../tests/README.md)).
