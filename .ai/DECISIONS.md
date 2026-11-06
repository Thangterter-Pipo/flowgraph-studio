# Flow_veo Decisions

## DEC-0001 — Use UAI-POS Lite as a documentation/evidence layer

- **Date:** 2026-11-03
- **Status:** Accepted for this bootstrap
- **Decision:** Add only project context, decisions, quality gates, handoff, optional Kanban-linked templates and sanitized evidence guidance. Keep Hermes runtime, profiles, tools and Kanban unchanged.
- **Rationale:** Durable context reduces repeated discovery across AI sessions without introducing a second scheduler or an unimplemented multi-writer coordinator.
- **Authority:** Kanban owns task assignment/status/dependencies; Git owns code state; Pipo owns final acceptance.
- **Non-goals:** No global skill installation, no new coordinator, no `.ai/TASKS.md` backlog, no AI registry/heartbeat, no code refactor, no live provider test.

## DEC-0002 — Preserve the dirty working tree

- **Date:** 2026-11-03
- **Status:** Accepted for this bootstrap
- **Decision:** Treat the 66 modified and 123 untracked entries captured before this change as pre-existing. Do not clean, stage, reset, overwrite or reinterpret them.
- **Evidence:** `C:/Users/thang/AppData/Local/hermes/plans/flowveo-uai-lite/baseline.json`.

## DEC-0003 — Evidence must distinguish historical, structural and live claims

- **Date:** 2026-11-03
- **Status:** Accepted
- **Decision:** README badges, old test totals, registered executors and unit-test claims are not fresh live-provider evidence. Evidence records must state command, cwd, exit code, revision/dirty state, coverage and limits.
- **Rationale:** FlowGraph crosses React UI, service worker, Chrome debugger and a changing provider; a green unit test or visible node cannot prove real media generation.

## DEC-0004 — Live and paid operations require a separate task

- **Date:** 2026-11-03
- **Status:** Accepted
- **Decision:** Browser automation, Google Flow generation, downloads, credit-impacting operations, package/build rewrites and authentication/session inspection are outside this documentation bootstrap unless explicitly assigned with scope and budget.

## DEC-0005 — Concat stays fully inside the extension

- **Date recorded:**2026-11-03; owner design approval predates this record.
- **Status:** Accepted and integrated in R24.
- **Decision:** Bundle Mediabunny1.65.0 and use WebCodecs for offline decode/compose/encode/mux. No FFmpeg native/local server, FFmpeg WASM or realtime MediaRecorder fallback. Retain MPL notice/source attribution. Host FFmpeg is allowed only as independent verification, not runtime architecture.
- **Publication boundary:** validate exactly the final returned WebM bytes for encoded timing coverage with bounded/cancellable reading; recheck cancellation before store. Duration metadata/node success alone is not evidence of complete media.
- **Evidence:** `evidence/concat-r24/acceptance.json`; current facade and engine hashes bound there. Native real-media graph, persistence/export/reload, negative content control and cancellation verified; not whole-product acceptance.

