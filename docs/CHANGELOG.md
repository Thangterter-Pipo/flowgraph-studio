# CHANGELOG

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
