# Autonomous Visual QC & Selective Repair

Implemented 2026-11-14 on MyPC.

## Modules
- evaluation/AutonomousVisualQc.ts: exact provider video capture, sampled frame review, lineage fingerprint and project-scoped evidence cache, up to four new reviews per call; no generation.
- evaluation/SelectiveRepairPlanner.ts: preview only, high severity actionable findings, bounded prompt changes, conservative identity checks, downstream invalidation and simulated Continue safety.
- FlowGraphAgentTools.ts: run_autonomous_qc, plan_selective_repair, apply_selective_repair; separate approval, stale evidence rejection, no render dispatch on apply.
- VisualQcPanel.tsx: batch scan and draft-only repair handoff; repair approval button in FloatingCopilotDock.

## Verification
Typecheck PASS. Focused 48/48 tests PASS. Full regression 237 files / 2515 tests PASS. Production build PASS. git diff --check PASS (LF/CRLF warning). Chrome reloaded; Studio bundle studio-CQH-SFHM.js loaded in original project with 11 nodes, no running nodes. Panel and live Vision inference not verified in final browser session because MyPC connection failed after reload. No Generate, no canvas mutation in live browser, no commit or push. Vision tests use controlled fixtures. Sampling cannot verify full motion/audio, only one reference comparison; exact capture may fail; no automatic full-film render or QC-after-every-render trigger. Existing Studio bundle warning remains. Repair depends on fresh evidence and approval. Continued rendering needs separate approval and actual output QC.

Evidence: evidence/DIRECTOR_AUTONOMOUS_QC_REGRESSION_20261114.log
Backup: evidence/director_autonomous_qc_backup_20261114_113333
