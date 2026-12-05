# CHANGELOG

## 2026-12-05 — Unified I2V/Ref, Mandatory 4K Storyboard 9-Grid, Pro Templates, AI Director OS Upgrades, Offline Stitch & Flow UI Hardening (`63071b85`)

### Added / Changed / Fixed
- **Unified I2V/Ref Node & Unified Media-Provenance Validation (`20c16e34`, `aea3f140`, `d8a81515`)**:
  - Unified `Image to Video` (`i2v`) to accept either a `Start` frame (`image`, 1 frame) **or** 1–3 `Ref` (`references`) images (strictly mutually exclusive / XOR, never both at once) with `Prompt`, consolidating I2V and Reference Video into one primary Studio node while retaining the `reference` runtime executor for backward compatibility; dropped the legacy `Char` port from `reference` (`src/ui/studio/ports.ts`).
  - Centralized `checkNodeConnectionSemantics()` across `GraphValidator`, Studio canvas connection guards, `CompatibleNodesMenu`, `spawnAndConnect`, and AI Director tools (`VIDEO_UPSCALE_REQUIRES_FLOW_CLIP`, `EXTEND_REQUIRES_FLOW_CLIP`, `IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE`, `STORYBOARD_REQUIRES_UPSCALE`).
- **Storyboard 9-Grid & Calibrated 2K/4K Upscale Verification (`1a6bee3a`, `65655b84`)**:
  - Restored `storyboardSplit` to the Studio palette with mandatory **4K `imageUpscale`** upstream enforcement (`T2I → Image Upscale 4K → Storyboard Split → I2V → Stitch`), inline **3×3 shot preview grid** (`shotPreviews`), automatic uniform gutter border trimming (`detectUniformGutterTrim`, scanning up to 8% / 48px inward per edge when `cleanBorders` is enabled), parallel shot upload (`UPLOAD_CONCURRENCY = 3`), and port CSS polish.
  - Calibrated `verifyUpscaleRaster()` (`src/background/flowImageUpscaleUi.ts`) for generative 2K/4K upsampling: 2K (`minLongEdge = 1920`, `minScale = 1.35`, `maxMeanDelta = 32`) and 4K (`minLongEdge = 3600`, `minScale = 2.4`, `maxMeanDelta = 45`, `aspectDelta <= 0.03`).
- **Pro Built-in Templates & Real Canvas Previews (`91785fec`, `e47e1124`)**:
  - Cleared legacy stock-art default templates and shipped **11 Built-in Templates** (`BUILTIN_TEMPLATES` in `src/ui/studio/builtinTemplates/`: `5` in `characterAndShortTemplates.ts` + `6` in `productionWorkflowTemplates.ts` = **8** new Pro `tpl-pro-*` workflows + **3** reused film/cooking builders: 60s film + 2 cooking shorts, all aligned with mandatory 4K upscale).
  - Added automatic real canvas preview capture (`captureAndPersistCanvasPreview` / `extractSafeCanvasPreview`), inferred `durationFormula`, and `sanitizeTemplateNodes()` stripping transient signed URLs and cross-project `mediaId`/`projectId` fields.
- **AI Director OS Upgrades (`20c16e34`, `7d848b66`, `a86b55a9`, `73326a29`, `31377471`, `eb6530e2`)**:
  - **Self-Review Loop**: preserves interleaved director commentary across multi-turn tool executions (`mergeInterleavedText` in `FlowGraphAgent.ts`) and enforces self-review/validation before concluding.
  - **Template `@` Mentions & CRUD**: added `@templateId` autocomplete in the composer (`src/agent/templates/templateMentions.ts`) and full template CRUD tools (`list_workflow_templates`, `inspect_workflow_template`, `save_workflow_template`, `update_workflow_template`, `delete_workflow_template`), bringing `AGENT_TOOLS` to **44 tools** alongside **18 core skills**.
  - **9Router & Codex SSE Image Generation (`src/agent/gatewayImageClient.ts`)**: discovers image models via `/v1/models/image` (fallback `/v1/models`), supports Codex (`cx/*` / `codex/*`) SSE `text/event-stream` and OpenAI-compatible JSON `/v1/images/generations` payloads via `generate_reference_image`.
  - **4-Way Image Ingestion & Cross-Turn `import_chat_image`**: supports clipboard paste, Word `.docx` embedded image extraction, file picker, and drag-and-drop with clipboard/DOCX deduplication, inline sent thumbnails, immediate composer chip clearing on send, raised media cap to **16 images/files** (`DIRECTOR_MEDIA_LIMITS`: `maxImages = 16`, `maxFiles = 16`, `maxFrames = 20`), and cross-turn `import_chat_image`.
  - **Autopilot Auto-Approval & Continuity Rules**: auto-approves canvas destructive/repair edits in Autopilot mode (preserving explicit no-render guards), routes short Vietnamese confirmations (`ok`, `chốt`, `duyệt`, `triển khai`, etc.), and adds cross-episode Stitch/continuity rules.
  - **SSE Idle Activity Timeout (`src/agent/directorStreaming.ts`)**: resets idle timer on every stream chunk (**180s** `DIRECTOR_STREAM_IDLE_TIMEOUT_MS` / **600s** `DIRECTOR_STREAM_MAX_TOTAL_MS` hard cap) and surfaces `AI_STREAM_TIMEOUT` distinctly from user abort.
- **Offline Stitch Hardening (`ad4b9ce8`, `e73749b2`)**:
  - Widened per-stage timeouts in `OfflineStitchEngine.ts` (`FETCH_WAIT_MS = 45s`, `CODEC_STEP_WAIT_MS = 30s`, `AUDIO_ENCODE_WAIT_MS = 60s`, `FINALIZE_WAIT_MS = 90s`, `CLEANUP_SETTLE_WAIT_MS = 4s`) and settled teardown + `pendingOperations` via `Promise.allSettled` so errored/aborted codec teardowns do not falsely fail with `RENDER_CLEANUP_UNCONFIRMED`.
  - Enabled local WebCodecs software WebM recovery in `BrowserStitchEngine.ts` (retries once with `{ outputFormat: 'webm', preferSoftware: true }` on `RENDER_CONTEXT_OR_CODEC_LOST`).
  - Hardened `SOURCE_PROBE` tolerances (`SOURCE_END_TAIL_ALLOWANCE = 250ms` A/V end tail clamped to `Math.min(videoEnd, audioEnd)` without padding, `VIDEO_START_TOLERANCE = 1ms`, DCI 4K up to `4096×2304`), raised input caps (`SINGLE_INPUT_CAP = 128 MiB`, `TOTAL_INPUT_CAP = 512 MiB`, `OUTPUT_CAP = 256 MiB`), added chunked direct base64 `data:` URL decoding (`decodeBase64DataUrl`), and emitted safe static reason codes.
- **Flow UI, Studio UX & Persistence Hardening (`1a0a2f5e`, `c4ab9b32`, `245588d9`, `7c2f49e4`, `63071b85`)**:
  - Serialized consecutive T2I config switches under `generationUiMutex`, cleared lingering media bindings on pure T2I, dismissed CDK overlays/info panels via real CDP `Escape`, polled aspect-ratio/batch toggle commits, and hardened RPC/DOM image ID attribution (`service-worker.ts`, `flow-content-script.js`, `generationPreflight.ts`).
  - Hardened Reference Media picker with `/asb/` fingerprint refresh via `Zzl0ze` RPC, search reset, and virtualized scroll wrap.
  - Accepted both Image chips and collapsed Video duration/resolution chips in `clearRealtimeFrameBindings`.
  - Bounded credit rerun confirm modal height in `src/ui/studio/main.tsx` and summarized nodes as chips (first 20 visible + `+N bước khác`).
  - Guarded `workflowPersistence.ts` against inlining IndexedDB-backed media or oversized `data:` URLs (`MAX_INLINE_LOCAL_DATA_URL_CHARS = 120_000`) into `localStorage`.
- **Vitest Suite Scope**: Expanded to **300 Vitest test files** (`296` under `tests/unit/`, `1` under `src/qa/`, `3` under `src/engine/__tests__/`).

---

## 2026-12-03 .. 2026-12-04 — Verified `imageUpscale`, Unified I2V/Ref Foundation, Director Profile/DOCX/YouTube Bridge & Flow Worker Hardening (`71f2d676`..`85430b79`)

### Added / Changed / Fixed
- **Auth Identity & `imageUpscale` Verification (`71f2d676`, `f8e0efc0`)**:
  - Broadened Google Flow account identity DOM probe with WIZ fallback (`src/background/handlers/accountAndProjects.ts`).
  - Promoted `imageUpscale` to `RUNTIME_VERIFIED` (2K live verified via Flow editor exact Blob capture + `verifyUpscaleRaster`; 4K depends on account entitlement), hid watermark removal nodes from the default `NodeLibrary` palette while preserving executors, disabled the `Utility` palette filter pill, and fixed log drawer CSS.
- **AI Director Creative, Profile & Document Bridges (`9857280e`, `3031bfe8`, `ee009b1e`, `425dfd88`)**:
  - Added Character DNA look-dev, Lip-Sync Voice Bible, episodic workflow planning, persistent Director Profile (`DirectorProfileStore.ts`), `.docx` text & embedded image extraction with context budget (`docxText.ts`), YouTube Remake Bridge (`YoutubeRemakeBridge.ts` + `scripts/native_remake_host.py`), `import_chat_image` tool, QC budget deadlock fix, upgraded auto-layout, cooking shorts workflow, and settings/dock UI upgrades.
- **Runtime & Flow Worker Hardening (`b2dd4898`, `d2f3d1b2`, `5b7308f1`, `dcc2b2cb`, `85430b79`)**:
  - Hardened Flow Extend SceneBuilder handoff, `VideoLastFrame` capture fallback, and Veo Stitch nominal duration clamping; prevented duplicate media re-downloads; laid unified I2V/Ref node foundation and failed fast on Flow policy/pipelined errors.
  - Resolved off-screen/uploaded Reference Media via `Zzl0ze` (`PROJECT_MEDIA`) RPC with `existing:<id>` target alias, matched `flow-content.google` thumbnails, and anchored the Flow Components picker root with trusted click fallback.

---

## 2026-12-02 — Public Release (`Thangterter-Pipo/flowgraph-studio`), Onboarding Auto-Dismiss & Studio Dock Simplification

### Added / Changed
- **Public Repository Release**: Committed verified Studio/runtime improvements and switched `Thangterter-Pipo/flowgraph-studio` (`main`) visibility to **PUBLIC** (redacted legacy test account email in `AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md`).
- **Auto-Dismiss First-Login Google Flow Changelog Modal (`src/background/flowOnboardingDismiss.ts`)**:
  - Added `"https://www.gstatic.com/*"` to `public/manifest.json` `host_permissions`.
  - Automatically advances Google Flow's multi-slide `gstatic.com` changelog iframe (`"Tính năng mới"` / `"What's new"`), unlocks the disabled `"Bắt đầu"` / `"Get started"` button, and dismisses it across tab updates, project creation/selection, realtime sync binders, and `flow-content-script.js` DOM observation while strictly preserving consent/delete/composer settings dialogs.
- **Studio UI Simplification (`src/ui/studio/main.tsx`, `src/agent/core/SYSTEM.ts`)**:
  - Removed user-facing **Hồ sơ** (`FilmBiblePanel.tsx`) and **QC** (`VisualQcPanel.tsx`, `MasterDeliveryPanel.tsx`) tabs/drawers from the left navigation dock, keeping 5 streamlined items (**Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**). Film Bible, Autonomous Visual QC, and Master Delivery remain internal AI Director tools.
- **Documentation Sync & Verified Local Baseline**: Reconciled `README.md`, `CONTRIBUTING.md`, `flowgraph-extension/README.md`, `docs/`, and `.ai/` records with the actual `v0.1.4` architecture (`16` built-in templates, `19` palette nodes / `21` executors, `37` Director tools, `18` core skills; `npm test -- --run` passed **2,945/2,945 tests across 282 files**, `typecheck` 0 errors, `lint` 0 errors / 450 warnings).

---

## 2026-12-01 — Removal of `preview` Node, Inline `videoLastFrame` Preview & Active Leaf Execution Scope

### Changed / Fixed
- **Active Leaf Branch Scheduling (`src/runtime/GraphPlanner.ts`)**: Replaced whitelist `OUTPUT_SINK_KINDS` with `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`) so parallel active leaf branches (`videoUpscale`, `videoLastFrame`, `extend`, `t2v`, `i2v`, `download`, etc.) execute instead of being marked `'skipped'` (`Bỏ qua`).
- **Removed Redundant `preview` (`Xem trước`) Node**: Deleted `PreviewExecutor.ts` and removed `preview` from ports, palette, templates, and AI Director planners.
- **Inline Image Preview on `videoLastFrame`**: Enabled `isMediaHolder: true` in `nodePresentationSpec.ts` and generation media reconciliation so extracted last frames render directly on the node.
- **Workflow Persistence Migration (`WORKFLOW_SCHEMA_VERSION = 5`)**: Auto-splices legacy `preview` nodes, moves cached results upstream when absent, deduplicates edges, and resets stale `'skipped'` statuses to `'idle'`.

---

## 2026-11-27 .. 2026-11-30 — Bottom-Only Max-Height AI Director & Sidepanel/Studio Redesign

### Changed
- **Bottom-Only Full-Height Copilot Dock (`FloatingCopilotDock.tsx`)**: Replaced left/right/compact multi-anchor dock clutter with a full-width bottom composer & expandable full-height conversation workspace that auto-collapses safely on canvas interaction while staying open during runs or approvals (`ba288998` + follow-up dock polish).
- **Removed `sceneGroup` Node (`1d07446b`)**: Simplified storyboard workflows and node wiring by removing redundant `sceneGroup`.
- **Sidepanel & Brand Redesign (`a11d1bee`)**: Updated Sidepanel Poster Fade, Ambient Cover Card, soft theme borders, and custom `FlowGraphLogo` with dark/light hero assets.

---

## 2026-11-03 .. 2026-11-14 — Director OS, Local Watermark Removal, Offline Stitch & Fail-Closed Hardening

### Added
- **AI Director OS (`src/agent/`)**: Added modular prompt/routing/context composer (`SYSTEM.ts`, 18 core skill modules, Custom Skill store, GitHub Skill importer, YouTube analyzer), deterministic video planner (`plan_video_workflow` / `build_planned_video`), `UniversalStoryEngine` (20-component `universal_story_v1`), `ProductionStateStore`, `AutonomousVisualQc`, `SelectiveRepairPlanner`, and `MasterDelivery` WebM pipeline (`RELEASE_PHASE6_MANIFEST.json`).
- **Client-Side Local Post-Processing**: Added offline WebCodecs + `mediabunny` `1.65.0` video stitching (`videoConcat`), local reverse-alpha image watermark remover (`imageWatermarkRemove`), local FDnCNN video watermark remover (`videoWatermarkRemove`), and 3x3 storyboard grid splitting (`storyboardSplit`).
- **Fail-Closed Provenance & Batch Safety**: Hardened T2I x2–x4 collection outputs (`IMAGE_LIST` + `imageSelect`) with `as29s` provider membership verification, kept `imageUpscale` fail-closed pending exact download attribution, verified live 1080p `videoUpscale` and `videoLastFrame`, and sanitized persisted debug/run receipts.

---

## 2026-08-27 — Runtime Capture Phase 1 (4 MP4 Artifacts Verified)

### 🏆 Major: Full Video Pipeline Runtime Capture via UI/CDP

Successfully captured **4 complete video/media generation pipelines** with real HTTP 200 OK responses and **4 MP4 artifacts downloaded to disk (~24.5 MB total)**:

| Pipeline | Endpoint | Credits | MP4 Artifact |
|---|---|---|---|
| Text-to-Video (Fox) | `POST /v1/video:batchAsyncGenerateVideoText` | 12 | `verified_fox_video.mp4` (7.7MB) |
| Image-to-Video (Lake) | `POST /v1/video:batchAsyncGenerateVideoStartImage` | 15 | `i2v_verified_*.mp4` (5.8MB) |
| Interpolation (Morph) | `POST /v1/video:batchAsyncGenerateVideoStartAndEndImage` | 20 | `interpolation_verified_*.mp4` (5.9MB) |
| Extend/Edit (Fox forest) | `POST /v1/video:batchAsyncGenerateVideoEditVideo` | 20 | `extend_verified_*.mp4` (5.1MB) |

### 🔑 Verified Payload Field Shapes (Disproving Old Hypotheses)
- `imageBytes` (Image Upload) — **disproves** `encodedImage` (was 400 Unknown field)
- `startImage: { "mediaId": "<uuid>" }` — **disproves** `startImage: { "name": "..." }`
- `endImage: { "mediaId": "<uuid>" }` — **disproves** `endImage: { "name": "..." }`
- `referenceImages: [ { "mediaId": "<uuid>" } ]` — **disproves** `referenceImages[].name`
- `videoInput: { "mediaId": "<uuid>" }` — **disproves** `videoInput.name`
- `cancelGeneration` → `{ "mediaId": "<uuid>" }` — **disproves** `name`/`projectId`

### 📈 Credit Deduction Sequence Verified
$1050 \to 1038 (-12) \to 1023 (-15) \to 1003 (-20) \to 983 (-20)$ — matching exact model pricing tables.

### ✅ Evidence Manifest Updated to 11 RUNTIME_VERIFIED Claims
- Added: `image_upload_bytes`, `text_to_video_t2v`, `image_to_video_i2v`, `start_end_interpolation`, `video_extend_edit`, `download_cdn_redirect`.
- All backed by semantic fixtures + validators.

### 🔒 Gate Status
- **Gate 1 (Ingestion):** Image Upload Verified.
- **Gate 3 (Video Advanced):** T2V, I2V, Interpolation, Extend/Edit 100% Verified.
- **Gate 5 (Lifecycle):** Polling state transition + 307 CDN download Verified.
- **Gate 7 (Automation):** 5/5 Guardrail Unit Tests PASSED.


## 2026-08-27 — Full Test Suite Expansion

- Expanded `tests/test_flow.py` to **76 offline evidence/regression/security/SDK tests**.
- Added `tests/test_live_paid.py` with **12 opt-in live paid E2E tests** covering Auth, Credits, Image Upload, T2V, I2V, Interpolation, Reference Images, Edit/Extend, Download 307/CDN, Cancel Active Generation, and invalid-reCAPTCHA negative control.
- Added MP4 `ftyp` magic-byte checks and exact artifact-size verification.
- Added exact credit-chain assertions: `1050 -> 1038 -> 1023 -> 1003 -> 983`, total spend `67`.
- Added cross-evidence consistency tests and regression checks for legacy `.name` payloads.
- Added PII/secret/signed-CDN sanitization tests; sanitized the remaining signed CDN `Signature` in `evidence/download/response.json`.
- Added `pytest.ini`, `tests/TEST_PLAN.md`, `tests/README.md`, and `tests/requirements-test.txt`.
- Live tests are explicitly opt-in with `FLOW_RUN_LIVE_PAID=1` and require fresh legitimate browser-generated reCAPTCHA tokens; no CAPTCHA bypass/synthesis logic is included.
- Note: suite files were created and statically inspected through the filesystem MCP. Test execution still requires a command-capable shell/runner on `E:\Flow_veo`.
