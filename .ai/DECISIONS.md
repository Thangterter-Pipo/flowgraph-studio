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

## DEC-0006 — Streamline Studio UI by keeping Film Bible and Visual QC internal to AI Director

- **Date:** 2026-12-02 (plus earlier `1d07446b` / bottom-only dock updates)
- **Status:** Accepted and implemented on `studio-main` (`main` on `flowgraph-studio`)
- **Decision:** Remove user-facing `Hồ sơ` (`FilmBiblePanel.tsx`) and `QC` (`VisualQcPanel.tsx`, `MasterDeliveryPanel.tsx`) tabs/drawers from Studio's left navigation dock (leaving **Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**), keep **AI Director** in a bottom-only resizable full-height dock, and remove redundant `sceneGroup` nodes. Retain `filmBible.ts`, `visualQc.ts`, `AutonomousVisualQc.ts`, `SelectiveRepairPlanner.ts`, and `MasterDelivery.ts` strictly as internal AI Director tool capabilities, and update `CORE_RULES` (`src/agent/core/SYSTEM.ts`) so the agent never directs users to non-existent dock panels.
- **Rationale:** Left-dock manual Bible/QC forms cluttered the visual workflow workspace while overlapping tools the AI Director already executes autonomously with explicit cost/repair approvals.

## DEC-0007 — Remove redundant `preview` (`Xem trước`) node, render inline preview on `videoLastFrame`, and auto-migrate Schema v5

- **Date:** 2026-12-01 (committed in `404966c6`)
- **Status:** Accepted and verified
- **Decision:** Delete `PreviewExecutor.ts` and remove `'preview'` from ports, palette, templates, and AI Director planners. Enable `isMediaHolder: true` on `videoLastFrame` (`nodePresentationSpec.ts` + `nodeMediaReconciliation.ts`) so extracted final frames render directly on the node. Bump `WORKFLOW_SCHEMA_VERSION` to `5` (`workflowPersistence.ts`) to automatically splice legacy `preview` nodes, preserve upstream media results, deduplicate edges, and reset stale `'skipped'` statuses to `'idle'`.
- **Rationale:** Almost all media nodes now display inline previews directly; maintaining a standalone `preview` sink caused stale graph branches and extra manual wiring.

## DEC-0008 — Plan execution across all active leaf branches via `PASSIVE_LEAF_KINDS`

- **Date:** 2026-12-01 (committed in `404966c6`)
- **Status:** Accepted and verified
- **Decision:** Replace whitelist `OUTPUT_SINK_KINDS` in `GraphPlanner.executionScope()` with exclusion-based `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`).
- **Rationale:** Whitelisting only `download`/`preview` caused parallel active terminal nodes such as `videoUpscale` or `videoLastFrame` to be misclassified as `disconnected` and marked `'skipped'` (`Bỏ qua`) whenever another branch ended at `preview`/`download`. Exclusion ensures all active terminal nodes run in parallel while passive unconnected inputs/notes remain skipped.

## DEC-0009 — Auto-dismiss Google Flow first-login multi-slide `gstatic.com` changelog modals fail-safely

- **Date:** 2026-12-02 (committed in `404966c6`)
- **Status:** Accepted and live-verified on Chrome
- **Decision:** Add `"https://www.gstatic.com/*"` to `public/manifest.json` `host_permissions` and extract `src/background/flowOnboardingDismiss.ts` with 100% self-contained browser-injected functions (`inspectAndDismissOnboardingInMainFrame`, `advanceChangelogIframeToLastSlide`), invoked across tab updates, content-script `MutationObserver` (`FLOWGRAPH_CONTENT_ONBOARDING_DETECTED`), project selection/creation, and realtime mode/duration/model CDP binders.
- **Safety boundary:** Strictly require changelog/onboarding signals (e.g., `/flow/changelogs/` iframe or `"Tính năng mới"`/`"What's new"` headings) and explicitly reject consent (`rights to this image` / `quyền sử dụng hình ảnh này`), project deletion, composer `<flow-toggles>` popovers, and external `"Xem tất cả nhật ký thay đổi"` links.
