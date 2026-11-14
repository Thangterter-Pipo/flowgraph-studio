# Director OS — Quality Gate and bounded repair history
Date: 2026-11-14

## Implemented
- `src/agent/evaluation/ProductionQualityGate.ts`: project-wide read-only action plan for rendered shot nodes and Stitch. Classifies unverified/stale/partial reviews, inconsistent verdict/findings, reference gaps, compact-prompt requirements, safe selective repair candidates, and sampled visual acceptance. Prioritizes evidence gaps before edits. Does not claim full motion, cross-shot continuity, audio, or delivery acceptance.
- `src/agent/evaluation/RepairLedger.ts`: local project-scoped bounded history (100 records, no silent eviction); at most two authorized repair edits per shot per Film Bible revision. Stores media ID, source/proposed prompt fingerprints, counts of earlier findings, time, and intent/applied status. No raw prompt, attachment, token or signed URL. A same-media or repeated-prompt edit is blocked; the next attempt needs new media and a newer source-bound review of the expected prompt. No payment or provider action here.
- `src/agent/FlowGraphAgentTools.ts`: new get_quality_action_plan tool, fresh option for run_autonomous_qc; apply_selective_repair verifies the current evidence, complete brief, attempt history, and approval; reserves the attempt before mutation (a conservative fail-closed reservation can consume an attempt even if the edit does not commit). Confirms history after an actual edit; failed confirmation does not falsely report the graph unchanged. Render requires its existing separate approval.
- `src/agent/visionQcReview.ts` / `visionQcEvidence.ts`: briefCoverage metadata (complete_input, truncated_input, absent). Legacy reviews without coverage can still be inspected; applying selective repair requires fresh complete-input evidence. Complete input means the brief was included in the model request, not proof that the model understood all instructions.
- Core and self-healing skill instruct the agent to inspect project-wide quality, resolve evidence gaps, propose one scoped repair, separately authorize render, and recheck new media before the next repair.

## Acceptance boundary
- Read-only action planning does not dispatch a generation. This is not automatic full production/paid render orchestration.
- Three sampled video frames are still used; no full-motion/audio/cross-shot quality certification. A sample-pass is not movie acceptance.
- The ledger governs apply_selective_repair, not all ordinary user-directed graph editing routes; the core prohibits bypassing the gate. localStorage is not a cross-tab transactional database.
- Per-shot limit is scoped to the current Film Bible revision; no automatic revision bump or journal reset. If the ledger reaches capacity or becomes corrupt, fail closed rather than discard history.
- MyPC source accessible; Chrome remote debugging port 9222 refused the connection during this turn. No live UI workflow, provider generation or fresh review performed. No planned graph changes, no commit/push/reset.

## Validation
- npx tsc --noEmit and npm run typecheck: PASS.
- Focused six test files / 54 tests: PASS, including 5 additional cases in DirectorAutonomousQc.test.ts.
- git diff --check: exit 0; existing generated SW LF/CRLF warning.
- Full regression log: evidence/DIRECTOR_QUALITY_GATE_FULL_REGRESSION_20261114.log.
- Build log: evidence/DIRECTOR_QUALITY_GATE_BUILD_20261114.log.
- Initial integration backup: evidence/director_quality_gate_backup_20261114_155321.

## Next implementation
P0: exact source capture with bounded worker-side cancellation, unique provider operation ownership and no stale media attribution; live full-brief rescan and approved one-shot repair -> render -> fresh re-evaluation.
P1: pairwise end/start frame continuity, sampled temporal action analysis, general guarded prompt compression, and measured audio/content QA. Separate verified capability from proposed feature.
