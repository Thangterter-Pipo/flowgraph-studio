# FlowGraph Studio — Project Goals, Current State & Roadmap

**Updated:** 2026-12-05
**HEAD Commit:** `63071b85` (`studio-main` → `studio/main`)
**Package Version:** `0.1.4`
**Public Repository:** [`https://github.com/Thangterter-Pipo/flowgraph-studio`](https://github.com/Thangterter-Pipo/flowgraph-studio) (`PUBLIC`)

---

## 1. Project Identity & Mission

**FlowGraph Studio** is an open-source **Manifest V3 Chrome Extension** providing a **typed Visual DAG Workflow Studio + AI Director OS** around the user's authorized **Google Flow & Veo AI** session ([`flow.google.com`](https://flow.google.com/)).

Core goals:
- Turn repetitive multi-step AI image/video prompting into reusable visual workflows with typed ports, unified media-provenance guards, and strict project isolation.
- Preserve cross-shot visual continuity (`Video Last Frame` → unified `Image to Video` (`Start` / `Ref`) / `Start - End Frame` / `Extend` / `Storyboard 9-Grid` 4K pipeline).
- Automate DAG planning, story structuring (`Universal Story Engine`), self-review validation, and post-run QC/repair inside the AI Director while keeping paid render approval gates explicit.
- Perform zero-credit client-side post-processing (`videoConcat` via WebCodecs + Mediabunny, watermark removal, storyboard splitting) directly in Chrome.

---

## 2. Delivered Milestones (`v0.1.4` as of 2026-12-05, `63071b85`)

### Completed Architecture & Features
- **Fail-Closed Browser Integration, Flow UI & Onboarding Resilience**:
  - Project Gate locks canvas mutations and runs until account status, Google Flow tab readiness, and active `projectId` match; broadened Flow account identity DOM probe with WIZ fallback (`accountAndProjects.ts`).
  - Self-contained `flowOnboardingDismiss.ts` + `www.gstatic.com/*` host permission automatically advances multi-slide first-login Google Flow changelog modals and clicks `"Bắt đầu"` without ever touching consent/delete/settings dialogs.
  - Flow UI automation hardening (`service-worker.ts`, `flow-content-script.js`): `generationUiMutex` serializes consecutive T2I config switches and enforces strict RPC/DOM image ID attribution; Reference Media picker resolves off-screen/uploaded assets via `Zzl0ze` (`PROJECT_MEDIA`) RPC with `/asb/` fingerprint refresh, search reset, and scroll wrap; `clearRealtimeFrameBindings` accepts both Image chips and collapsed Video chips; hardened Flow Extend SceneBuilder handoff and `VideoLastFrame` capture fallback.
- **21 Runtime Executors / 16 Visible Palette Nodes (`19` Exported Palette Specs)**:
  - Flow provider workflows: `t2i` (scalar & x2–x4 `IMAGE_LIST` + `imageSelect`), **`imageUpscale`** (`RUNTIME_VERIFIED` 2K via Flow editor exact Blob capture + calibrated 2K/4K `verifyUpscaleRaster`; 4K depends on account entitlement), `t2v`, unified **`i2v`** (accepting either `Start` frame **or** 1–3 `Ref` images, strictly mutually exclusive / XOR; legacy `Char` port dropped from `reference`, which remains a compatible runtime executor), `interpolation`, `extend`, `videoUpscale` (1080p live verified), `videoLastFrame` (inline node preview enabled), `uploadImage`, `download`.
  - AI & local utilities: `gemini`, `storyboardSplit` (restored in palette with mandatory **4K `imageUpscale`** prerequisite, inline 3×3 shot preview, automatic uniform gutter trim up to 8% / 48px), `videoConcat` (WebCodecs + `mediabunny` `1.65.0`), `prompt`, `imageInput`, `videoInput`, plus hidden-from-palette executors `imageWatermarkRemove`, `videoWatermarkRemove`, `reference`, `uploadImage`, and `mediaInput`.
  - Unified media-provenance compatibility (`checkNodeConnectionSemantics()` in `ports.ts`) shared across `GraphValidator`, Studio canvas, `CompatibleNodesMenu`, `spawnAndConnect`, and AI Director tools.
- **Offline Stitch Hardening (`OfflineStitchEngine.ts`, `BrowserStitchEngine.ts`)**:
  - Widened per-stage timeouts (`45s` fetch, `30s` codec step, `60s` audio encode, `90s` finalize, `4s` cleanup) and settled errored/aborted teardowns via `Promise.allSettled`.
  - Local WebCodecs software WebM recovery retry (`{ outputFormat: 'webm', preferSoftware: true }`) on `RENDER_CONTEXT_OR_CODEC_LOST`.
  - Hardened `SOURCE_PROBE` tolerances (`250ms` A/V end-tail allowance clamped without padding, `1ms` `videoStart`, DCI 4K `4096×2304`), input/output caps (`128 MiB/clip`, `512 MiB` multi-clip total input, `256 MiB` output), chunked direct base64 `data:` URL decode, and safe static reason codes.
- **Streamlined Studio UX, Pro Templates & Schema `v5` Persistence**:
  - Minimal 5-item left dock (**Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**); all active branch leaves run in parallel (`GraphPlanner` `PASSIVE_LEAF_KINDS`).
  - **11 Built-in Templates** (`BUILTIN_TEMPLATES`: **8** new Pro `tpl-pro-*` workflows + **3** reused film/cooking builders — 60s film + 2 cooking shorts — across `characterAndShortTemplates.ts` [5] & `productionWorkflowTemplates.ts` [6], aligned with mandatory 4K upscale) + Custom Templates with auto-captured real canvas preview, inferred duration formula, and transient URL/ID sanitization.
  - Bounded credit rerun confirm modal with summarized node chips (first 20 visible + `+N bước khác`).
  - Auto-migrates legacy workflows to `WORKFLOW_SCHEMA_VERSION = 5` and prevents inlining IndexedDB-backed or oversized (`>120_000` chars) `data:` URLs into `localStorage`.
  - Vitest test suite scope (`vitest.config.ts` as of `63071b85`): **300 test files** (`296` under `tests/unit/`, `1` under `src/qa/`, `3` under `src/engine/__tests__/`).
- **AI Director OS (`src/agent/`)**:
  - Bottom-only full-height resizable Copilot dock (`FloatingCopilotDock.tsx`) with **Self-Review Loop** preserving interleaved commentary across multi-turn tool calls.
  - **44 tool definitions** (`AGENT_TOOLS`), **18 core skills** across 5 production departments (`/skill`), **Template `@` mentions & CRUD**, Custom Skills, GitHub skill installer, **YouTube Remake Bridge** (`YoutubeRemakeBridge.ts` + `native_remake_host.py`), Director Profile (`DirectorProfileStore.ts`), Character DNA look-dev, Lip-Sync Voice Bible, `UniversalStoryEngine`, internal Film Bible / Autonomous Visual QC / Selective Repair / Master Delivery.
  - **9Router** & **Codex SSE** reference image generation (`gatewayImageClient.ts`); **4-way image ingestion** (clipboard, `.docx`, file picker, drag-and-drop) with dedupe, inline thumbnails, **16-image/file cap**, and cross-turn `import_chat_image`.
  - **Autopilot auto-approval** for canvas edits + short Vietnamese confirmation routing; **SSE idle activity timeout** (**180s** idle reset / **600s** total cap) surfacing `AI_STREAM_TIMEOUT` separately from user abort.
- **Public CI & Release Automation**:
  - GitHub Actions CI (`.github/workflows/ci.yml`: `lint`, `typecheck`, `vitest`, `build`, dist artifact upload) and tag-triggered release packaging (`.github/workflows/release.yml`).

---

## 3. Honest Current Boundaries & Known Limitations

| Area | Current State | Limitation / Next Step |
|---|---|---|
| **`imageUpscale` / `videoUpscale` 4K** | 2K image & 1080p video `RUNTIME_VERIFIED` | 4K upscaling depends on the active Google Flow account entitlement; legacy `selectUpscaleDownload` remains fail-closed while the verified Flow editor Blob-capture path handles `imageUpscale` |
| **Provider UI / Endpoint Drift** | Ongoing dependency | Google Flow UI (`flow.google.com`) and internal RPCs can change independently; requires live selector checks when Google deploys breaking changes |
| **`audioInput`, `condition`, `delay`, `note`, `creationAgent`, `imageTransform`, `cancelGeneration`, `likeness*`, `characterAssign`** | Schema/placeholder or `UI_ONLY` / `RUNTIME_PARTIAL` | Filtered from runnable palette or fail closed (`UNSUPPORTED_NODE`) if executed |
| **Bundle Size Advisory** | Informational warning | `FloatingCopilotDock` / Studio / Mediabunny / ONNX bundles produce Vite chunk-size advisory warnings; builds exit `0` |
| **Chrome Web Store Distribution** | Not published to CWS | Distributed via `npm run package` / `npm run package:prod` / GitHub Releases (`Load unpacked` in Chrome Developer Mode) |

---

## 4. Roadmap Forward

1. **4K Entitlement Coverage & Provider Selector Maintenance**: Keep CDP/UI bindings (`flow.google.com`, `Zzl0ze` RPC, Flow Components picker, editor upscale) resilient against future Flow frontend releases.
2. **Multi-Episode Film & Continuity Orchestration**: Deepen cross-episode Stitch chaining, character DNA look-dev, and autonomous selective repair workflows.
3. **Bundle Code-Splitting Optimization**: Further split heavy lazy chunks where practical without complicating MV3 packaging.
4. **Community Releases**: Publish tagged `v*.*.*` GitHub Releases via `.github/workflows/release.yml` for direct `.zip` onboarding.
