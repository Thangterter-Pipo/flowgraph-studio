# FlowGraph Director OS — implementation handoff

## Status
Implemented on MyPC (2026-11-14). This release provides a modular prompt architecture, on-demand specialized skills, and a deterministic video intent-to-DAG planner integrated into the actual FlowGraphAgent. No new generation provider or separate execution engine was introduced.

## Runtime architecture
- `src/agent/core/SYSTEM.ts`: core system and immutable rules.
- `src/agent/skills/registry.ts`: 27 versioned instruction modules under creative, pre-production, production, post-production, and engineering.
- `src/agent/router/IntentRouter.ts`: advisory local routing for chat, production, inspection, execution, and repair.
- `src/agent/context/ContextComposer.ts`: selected-skill context and allowlisted on-demand loading; cumulative skill budget 7,500 characters per agent request (not measured tokens).
- `src/agent/planner/videoIntentSchema.ts`: structured tool input contract.
- `src/agent/planner/workflowIntentParser.ts`: bounded shape and semantic validation.
- `src/agent/planner/CapabilityResolver.ts`: model/duration/aspect selection from the installed registry.
- `src/agent/planner/PromptCompiler.ts`: canonical prompt assembly and limit checks.
- `src/agent/planner/WorkflowPlanner.ts`: deterministic DAG compilation for independent shots, shared reference conditioning, last-frame continuation, and start/end-frame interpolation.
- `src/agent/FlowGraphAgent.ts`: actual chat entrypoint uses modular context; existing Film Bible integration remains.
- `src/agent/FlowGraphAgentTools.ts`: load_director_skills, plan_video_workflow, build_planned_video. The compiler returns a read-only plan, then applies through the existing atomic build_workflow validator and approval gate. No render on plan/build.
- `src/agent/directorKnowledge.ts`: provider knowledge plus compatibility helper, no longer the live monolithic system prompt.

## Operational constraints
- Planning and applied graph validation are distinct from provider render and media QC.
- Existing references must match current project, successful node, receipt output and reusable runtime signature/dependencies.
- A stale plan cannot be applied after graph/media evidence changes. Append preserves existing nodes and offsets layout; replacement uses existing approval.
- No automatic strict identity downgrade to independent T2V. Generated reference assets still require visual review.
- Continuous shots use actual videoLastFrame extraction; reject continuation after planned trim or introduction of a new strict identity at that boundary.
- Crossfade must be consistent with the current global Stitch transition contract; mixed crossfade currently rejected. Long or unsupported shot duration and over-budget prompts fail closed.
- Model registry is local; live entitlements, pricing, quality and exact final duration remain to be verified.
- The 27 skills are specialized instructions, not 27 separately implemented render engines. Initial routing is heuristic/advisory with on-demand skill loading. No new audio mixer, per-pair effect engine, persistent production state machine, or autonomous visual repair runtime was added by this patch. Existing Film Bible, runtime and QC remain.

## Verification
- TypeScript typecheck: PASS.
- Focused tests: 38/38 PASS (DirectorOsPlanner, DirectorWorkflowArchitect, FlowGraphAgent). First command printed PASS but timed out while exiting; rerun with bounded workers exited 0.
- Full regression: 235/235 files, 2495/2495 tests PASS, exit 0.
- Production build: PASS; dist manifest and FloatingCopilotDock bundle containing plan_video_workflow verified.
- git diff --check: exit 0 (line ending warning in generated background service worker).
- Build warnings: SettingsModal static/dynamic import and Studio bundle exceeds 500 kB (~885 kB minified).
- Unit/integration verification uses actual local GraphValidator; no live LLM or provider rendering acceptance was performed in this release.

Evidence: evidence/DIRECTOR_OS_FULL_REGRESSION_20261114.log
Backup of initial edited agent integration: evidence/director_os_backup_20261114_110844
No commit/push/reset; no canvas edits or provider generation performed.
