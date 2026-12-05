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

## DEC-0010 — Unify I2V/Ref node, drop legacy `Char` ports, and enforce unified media-provenance guards

- **Date:** 2026-12-04 to 2026-12-05 (commits `d2f3d1b2`, `425dfd88`, `20c16e34`, `aea3f140`, `d8a81515`)
- **Status:** Accepted and implemented on `studio-main` (`HEAD 63071b85`)
- **Decision:**
  - Unify `i2v` (`ImageToVideoExecutor.ts` + `src/ui/studio/ports.ts`) to accept either a single `Start` frame (`image`) OR `1–3` `Ref` images (`references`, remapping `abra_i2v_*` → `abra_r2v_*` / `veo_3_1_reference`), rejecting simultaneous Start + Ref connections. Omit standalone `reference` from `NodeLibrary.tsx` while retaining `ReferenceVideoExecutor` in `RUNTIME_SUPPORTED_KINDS` for backward compatibility with existing graphs.
  - Drop redundant/legacy `Char` (`CHARACTER`) input ports from video nodes (`i2v`, `reference`) in `ports.ts`; character consistency is driven via `Ref` images and Character DNA prompt injection (`mergeCharacterDna` / `filmBible.ts`).
  - Centralize semantic and media-provenance checks in `checkNodeConnectionSemantics()` (`src/ui/studio/ports.ts`), shared across `GraphValidator`, Studio canvas connection guards, `CompatibleNodesMenu`, `spawnAndConnect`, and AI Director tools (`FlowGraphAgentTools.ts`). Fail closed when connecting local/post-processed outputs (`stitch-idb:`, `image-idb:`, `videoConcat`, `videoWatermarkRemove`, `videoUpscale`, `imageWatermarkRemove`, `uploadImage`, `videoLastFrame`, `storyboardSplit`) into Google Flow server-only operations (`videoUpscale`, `extend`, `imageUpscale` 2K/4K).
- **Rationale:** Removes duplicate video-node palette complexity, prevents wasted runs caused by feeding local IndexedDB artifacts into Flow-provenance-only operations, and enforces identical graph-integrity rules across manual editing and AI Director generation.

## DEC-0011 — Enforce mandatory 4K Storyboard upscale and calibrate 2K/4K raster/delta verification

- **Date:** 2026-12-05 (commits `1a6bee3a`, `65655b84`, `d8a81515`, `e47e1124`)
- **Status:** Accepted and implemented on `studio-main` (`HEAD 63071b85`)
- **Decision:**
  - Restore `storyboardSplit` (`Storyboard 9-Grid`) to `NodeLibrary.tsx` with 3×3 inline preview (`shotPreviews`), automatic uniform gutter-border trimming (`detectUniformGutterTrim`, scanning inward up to 8% / 48 px per edge), and bounded concurrent shot uploads (`UPLOAD_CONCURRENCY = 3`) with generated-image rights confirmation.
  - Enforce `STORYBOARD_REQUIRES_UPSCALE` in `checkNodeConnectionSemantics()` (`ports.ts`), blocking direct `t2i`/`imageSelect` → `storyboardSplit` edges so 9-grid sheets pass through `imageUpscale` (4K) first (`T2I → Image Upscale (4K) → Storyboard Split → I2V → Stitch`). Align all pro built-in storyboard/production templates (`BUILTIN_TEMPLATES`, `e47e1124`) to this chain.
  - Calibrate `verifyUpscaleRaster()` (`src/background/flowImageUpscaleUi.ts`) to require `minLongEdge` `3600` (4K) / `1920` (2K), `minScale` `2.4x` (4K) / `1.35x` (2K), `aspectDelta <= 0.03`, and calibrated 16×16 RGB mean-delta ceilings (`maxMeanDelta = 45` for 4K, `32` for 2K). Exact editor route verification and source-scoped Blob capture remain independently required; `selectUpscaleDownload` stays fail-closed for unattributed Chrome download matching.
- **Rationale:** Slicing a raw 1K T2I grid produces ~340 px blurred panels; a single upstream 4K upscale sharpens all 9 shots at once while calibrated raster thresholds tolerate generative sharpening on dense 3×3 grids without admitting unrelated images.

## DEC-0012 — Use SSE idle activity timeout (`180s` / `600s` cap) and distinct `AI_STREAM_TIMEOUT` errors in AI Director

- **Date:** 2026-12-04 to 2026-12-05 (commits `3031bfe8`, `eb6530e2`)
- **Status:** Accepted and implemented on `studio-main` (`HEAD 63071b85`)
- **Decision:** Replace short fixed request cutoffs in `fetchDirectorStream()` (`src/agent/directorStreaming.ts`) with a sliding idle activity timer (`DIRECTOR_STREAM_IDLE_TIMEOUT_MS = 180_000` ms, reset on response headers and every `onActivity` chunk read in `parseChatSSE`) plus a hard total-duration ceiling (`DIRECTOR_STREAM_MAX_TOTAL_MS = 600_000` ms). Surface explicit `AI_STREAM_TIMEOUT` errors separately from user-initiated aborts (`EVAL_SSE_ABORTED`), while preserving `assertSafeGatewayEndpoint` validation and no auto-retry after response acceptance.
- **Rationale:** Long Director treatments, DOCX script analysis, and reasoning gateways legitimately stream beyond fixed short timeouts while actively emitting bytes; an activity-reset idle timer avoids false aborts while bounding stalled streams.

## DEC-0013 — Harden Offline Stitch timeouts, 512 MiB multi-clip cap, 250 ms A/V tail tolerance, direct `data:` decode, software WebM recovery, and safe static `SOURCE_PROBE` reasons

- **Date:** 2026-12-04 to 2026-12-05 (commits `b2dd4898`, `ad4b9ce8`, `e73749b2`; extends `DEC-0005`)
- **Status:** Accepted and implemented on `studio-main` (`HEAD 63071b85`)
- **Decision:**
  - Widen per-stage Offline Stitch timeouts in `src/runtime/stitch/OfflineStitchEngine.ts`: `FETCH_WAIT_MS = 45_000`, `CODEC_STEP_WAIT_MS = 30_000`, `AUDIO_ENCODE_WAIT_MS = 60_000`, `FINALIZE_WAIT_MS = 90_000`, `CLEANUP_SETTLE_WAIT_MS = 4_000`.
  - Increase aggregate multi-clip input cap to `TOTAL_INPUT_CAP = 512 MiB` while keeping `SINGLE_INPUT_CAP = 128 MiB`, `OUTPUT_CAP = 256 MiB`, max 32 clips, and 180 s timeline limit.
  - Calibrate `SOURCE_PROBE` tolerances for real Veo 3.1 / upscaled / watermark-removed MP4s: `SOURCE_END_TAIL_ALLOWANCE = 0.25s` (250 ms A/V end-tail allowance; duration still clamps to `Math.min(videoEnd, audioEnd)` with zero padding), `VIDEO_START_TOLERANCE = 0.001s` (1 ms timescale rounding), `SOURCE_TAIL_ALLOWANCE = 0.05s` (audio priming), DCI 4K bounds (`4096×2304`, width/height `<= 4096`), and nominal Veo rounding clamp (`<= 0.095s` for clips `>= 3.5s`).
  - Decode `data:;base64,...` inputs directly via chunked `decodeBase64DataUrl()` (4 MiB char chunks, enforcing caps before allocation) instead of `fetch()`.
  - Allow errored/aborted codec teardown calls to settle via `Promise.allSettled([...cleanup, ...pendingOperations])` within `CLEANUP_SETTLE_WAIT_MS`, enabling `BrowserStitchEngine.ts` to execute one bounded software WebM recovery (`outputFormat: 'webm', preferSoftware: true`) on `RENDER_CONTEXT_OR_CODEC_LOST` without retrying provider generation or validation failures.
  - Emit only safe static `SOURCE_PROBE` reason codes (`FETCH_HTTP_ERROR`, `INVALID_CONTENT_LENGTH`, `INPUT_SIZE_EXCEEDED`, `INVALID_DATA_URL`, `EMPTY_SOURCE`, `MISSING_VIDEO_TRACK`, `MISSING_AUDIO_TRACK`, `VIDEO_CANNOT_DECODE`, `AUDIO_CANNOT_DECODE`, `INVALID_DURATION`, `AV_DURATION_MISMATCH`, `UNSUPPORTED_AUDIO_FORMAT`, `VIDEO_START_OFFSET`, `AUDIO_START_OFFSET`, `DIMENSIONS_UNSUPPORTED`, `API_UNAVAILABLE`), never leaking raw URLs or arbitrary exception strings into UI errors.
- **Rationale:** Multi-clip 1080p/4K Veo stitches routinely exhibit 2–5 frame A/V end-tail offsets and GPU codec reclamation; these bounds preserve `DEC-0005`'s zero-padding, offline-only, and pre-publication byte-coverage contract while eliminating spurious stitch failures.

## DEC-0014 — Harden Flow UI consecutive T2I mutex, image ID attribution, reference picker, and collapsed chip cleanup

- **Date:** 2026-12-04 to 2026-12-05 (commits `5b7308f1`, `dcc2b2cb`, `85430b79`, `c4ab9b32`, `245588d9`, `7c2f49e4`)
- **Status:** Accepted and implemented on `studio-main` (`HEAD 63071b85`)
- **Decision:**
  - Acquire `generationUiMutex` around `forwardSyncWrite` (`src/background/service-worker.ts`) so background Studio config writes never interleave with active Flow UI generation turns. Clean stale composer/frame bindings for pure T2I (`pureT2i`) as well as T2V, re-confirm modality after reference reloads, dismiss CDK overlays and info panels via real CDP `Escape` (instead of toggle-clicking buttons), re-measure/hit-test Generate right before click, and enforce exact normalized prompt + unclaimed media ID attribution across DOM and `Zzl0ze` RPC baselines.
  - Harden `bindRealtimeReferenceMedia` with gallery DOM + `Zzl0ze` (`PROJECT_MEDIA`) RPC `/asb/` fingerprint refresh, root-anchored Components picker lookup, sanitized search queries with automatic filter clear on 0-row over-filtering, and wrap-around vertical scrolling for virtualized asset viewports.
  - Accept both Image chips (`Nano Banana`/`Imagen`/`settings-trigger-button`) and collapsed Video chips (duration/resolution-only labels such as `"8 giây"` or `"720p · 8s"`) in `clearRealtimeFrameBindings`.
- **Rationale:** Eliminates race conditions, stuck Angular CDK overlays, stale virtualized picker searches, and false `UI_NOT_READY` failures during consecutive multi-node Flow runs.

## DEC-0015 — Bound credit rerun confirmation modal and guard local persistence & Autopilot boundaries

- **Date:** 2026-12-05 (commits `1a0a2f5e`, `d8a81515`, `63071b85`)
- **Status:** Accepted and implemented on `studio-main` (`HEAD 63071b85`)
- **Decision:**
  - Constrain the Studio credit rerun confirmation modal (`confirmRerun` in `src/ui/studio/main.tsx` and `src/ui/styles/03-canvas-nodes.css`) to `max-height: min(640px, calc(100vh - 32px))` with a scrollable chip container (`max-height: 150px`) summarizing at most **20** node title chips plus a `+{hiddenCount} bước khác` overflow badge, keeping `Hủy` and `Xác nhận chạy lại` permanently accessible on large graphs.
  - Guard `localStorage` persistence (`workflowPersistence.ts`, `MAX_INLINE_LOCAL_DATA_URL_CHARS = 120_000`) to skip inlining IndexedDB-backed (`local-`/`dropped-`/`local-vid-`) or oversized `data:` URLs and strip `shotPreviews[].previewUrl`; strip in-memory chat image thumbnails in `boundedDirectorHistory` (`FloatingCopilotDock.tsx`) while preserving sanitized filename markers.
  - Keep destructive canvas actions (`clear_canvas` / canvas wipe) behind explicit user confirmation even when Full Autopilot is enabled (`d8a81515`), limiting Autopilot auto-approval to `render` (when not blocked by an explicit no-render prompt) and `repair`.
- **Rationale:** Large multi-scene workflows otherwise overflowed modal viewport height and the 5 MiB `localStorage` quota, while keeping destructive canvas wipes human-gated prevents accidental work loss under Autopilot.
