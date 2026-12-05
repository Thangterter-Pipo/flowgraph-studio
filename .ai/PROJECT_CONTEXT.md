# Flow_veo Project Context

**Last verified:** 2026-12-05 (ASIA/Ho_Chi_Minh, `HEAD 63071b85`, branch `studio-main` → `studio/main`)
**Repository:** `https://github.com/Thangterter-Pipo/flowgraph-studio` (`PUBLIC`, remote `studio/main` ← local branch `studio-main`)
**Context type:** source-backed snapshot; update whenever architecture, capabilities, UI surfaces, or quality baselines materially change. Preserves project facts and is **not** a task scheduler (`AGENTS.md`).

## Project identity

- **Name:** FlowGraph Studio / FlowGraph Extension (`v0.1.4`).
- **Purpose:** Chrome Manifest V3 extension that provides a typed node-based workflow Studio, local media post-processing, and AI Director OS around an authorized Google Flow project (`flow.google.com`). Google Flow remains the external generation platform; FlowGraph supplies Studio UI, graph validation/planning, runtime executors, browser integration, persistence, realtime sync, and AI orchestration.
- **Repository root:** `E:/Flow_veo`.
- **Product package:** `E:/Flow_veo/flowgraph-extension`.
- **Primary user:** content creator/developer operating an authorized Google Flow project through Chrome.
- **Core delivery:** extension build under `flowgraph-extension/dist/`; distributable ZIP packaging via `npm run package` / `npm run package:prod` (and tagged `.github/workflows/release.yml`).

## Architecture observed in source (`HEAD 63071b85`)

- **UI (`src/ui/`, modular styles under `src/ui/styles/`):** React 18.3.1, TypeScript 5.7+, React Flow (`@xyflow/react`), Sidepanel (`sidepanel.html`), full-page Studio (`studio.html`), and local watermark remover utility (`watermark.html`).
  - Left dock tabs (**5 items**): **Node** (`NodeLibrary`, `Utility`/`Tiện ích` filter pill disabled), **Media** (`MediaLibrary`), **Mẫu** (`TemplatesModal`, **11** built-in templates in `BUILTIN_TEMPLATES` — 5 in `characterAndShortTemplates.ts` + 6 in `productionWorkflowTemplates.ts` [8 new Pro `tpl-pro-*` + 3 film/cooking builders], aligned with 4K upscale and no stock preview art, plus custom templates with auto-captured real canvas preview & inferred duration formula), **Nhật ký** (`DebugLogDrawer`), **Cài đặt** (`SettingsModalDialog`). Legacy `preview` (`Xem trước`), `sceneGroup`, `Hồ sơ` (`FilmBiblePanel`), and `QC` (`VisualQcPanel`, `MasterDeliveryPanel`) UI panels remain removed.
  - Studio UX guards: bounded credit rerun confirm modal (`confirmRerun` in `main.tsx` + `03-canvas-nodes.css`, `max-height: min(640px, calc(100vh - 32px))`, up to 20 node title chips + `+{hiddenCount} bước khác` overflow) and `ProjectGateOverlay` project-match enforcement.
  - AI Director Copilot (`FloatingCopilotDock`): bottom-only resizable full-height workspace with approval gates (`request_render_approval`, `clear_canvas`, `apply_selective_repair`), Full Autopilot mode (auto-approving `render` unless explicit no-render prompt and `repair`, while destructive canvas wipes always require user confirmation), `/skill` autocomplete, `@` template mentions, inline chat image thumbnails, and 4-way image ingestion (clipboard paste, DOCX image extraction, file picker, drag-and-drop; 16-image cap; cross-turn `import_chat_image`).
- **AI Director OS (`src/agent/`):**
  - **44 tool-calling definitions** across 5 modules (`MASTER` 4, `QC_REPAIR` 6, `BIBLE` 15, `GRAPH` 15, `RENDER` 4 in `src/agent/tools/*` + `FlowGraphAgentTools.ts`) and **18 core skills** across 5 departments (`src/agent/skills/registry.ts`).
  - Capabilities: interleaved self-review loop (`FlowGraphAgent.ts`), template `@` mentions & CRUD (`templateMentions.ts`, `bibleTools.ts`), Character DNA look-dev & lip-sync voice bible (`filmBible.ts`, `WorkflowPlanner.ts`), Director profile (`DirectorProfileStore.ts`), DOCX text/image extraction (`docxText.ts`, `clipboardImages.ts`), YouTube remake bridge (`YoutubeRemakeBridge.ts`), 9Router & Codex SSE image reference generation (`gatewayImageClient.ts`), `UniversalStoryEngine` (`universal_story_v1`), `ProductionStateStore`, `AutonomousVisualQc`, `SelectiveRepairPlanner`, and browser `MasterDelivery`.
  - SSE streaming transport (`directorStreaming.ts`): sliding idle activity timeout (`DIRECTOR_STREAM_IDLE_TIMEOUT_MS = 180_000` ms) + total duration cap (`DIRECTOR_STREAM_MAX_TOTAL_MS = 600_000` ms), surfacing `AI_STREAM_TIMEOUT` separately from user aborts, enforced by `assertSafeGatewayEndpoint` and `redactSensitiveText`.
- **Runtime & Node Inventory (`src/runtime/`, `src/engine/`):**
  - `GraphPlanner.executionScope()` uses `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`), so all active processing leaf branches execute in parallel rather than being skipped as `disconnected`.
  - **21 registered executors** (`RUNTIME_SUPPORTED_KINDS` in `src/runtime/executors/index.ts`), **19 exported `palette` specs** (`src/ui/studio/model.ts`; `uploadImage` and `mediaInput` hidden via `HIDDEN_NEW_WORKFLOW_KINDS`), and **16 visible `NodeLibrary.tsx` sidebar cards** (`prompt`, `imageInput`, `videoInput`; `gemini`; `t2i`, `imageSelect`, `imageUpscale`, `storyboardSplit`; `t2v`, `i2v`, `interpolation`, `extend`, `videoUpscale`, `videoLastFrame`, `videoConcat`; `download`).
  - **Unified I2V/Ref node (`i2v`):** `ImageToVideoExecutor.ts` accepts either a single `Start` frame (`image`) OR `1–3` `Ref` images (`references`, never both simultaneously); standalone `reference` is omitted from `NodeLibrary.tsx` (executor retained for legacy workflows), and legacy `Char` ports are dropped from video nodes.
  - **Unified media-provenance guards (`checkNodeConnectionSemantics()` in `ports.ts`):** shared across `GraphValidator`, Studio canvas connection guards, `CompatibleNodesMenu`, `spawnAndConnect`, and AI Director tools; blocks wiring local/post-processed outputs into Flow-only operations (`videoUpscale`, `extend`, `imageUpscale` 2K/4K).
  - **Storyboard 9-Grid (`storyboardSplit`) & 4K Upscale (`imageUpscale`):** `storyboardSplit` is restored in `NodeLibrary.tsx` with 3×3 inline preview (`shotPreviews`), automatic uniform gutter trim (`8%` / `48 px` max inward scan), concurrent shot upload (`UPLOAD_CONCURRENCY = 3`), and mandatory upstream 4K upscale (`STORYBOARD_REQUIRES_UPSCALE` blocks direct `t2i`/`imageSelect` → `storyboardSplit`). `imageUpscale` is `RUNTIME_VERIFIED` via editor-scoped Blob capture + calibrated `verifyUpscaleRaster()` (`2K`: `>=1920`, `>=1.35x`, mean RGB delta `<=32`; `4K`: `>=3600`, `>=2.4x`, delta `<=45`; aspect `<=0.03`), while `selectUpscaleDownload` stays fail-closed for unattributed Chrome downloads.
  - **Watermark Remove (`imageWatermarkRemove`, `videoWatermarkRemove`):** local Gemini watermark engine (`@pilio/gemini-watermark-remover` `^1.0.46`, `public/watermark-engine/`), hidden from primary `NodeLibrary` cards while retained in `RUNTIME_SUPPORTED_KINDS`, standalone `watermark.html`, and `npm run watermark:remove` (confidence fallback preserves original media).
  - **Offline Stitch (`videoConcat`, `OfflineStitchEngine.ts` + `BrowserStitchEngine.ts`):** offline WebCodecs + Mediabunny `1.65.0` compositor with pre-publication byte-coverage verification; caps `SINGLE_INPUT_CAP = 128 MiB`, `TOTAL_INPUT_CAP = 512 MiB`, `OUTPUT_CAP = 256 MiB`, `4096×2304` DCI 4K, max 32 clips / 180 s; timeouts `FETCH 45s`, `CODEC_STEP 30s`, `AUDIO_ENCODE 60s`, `FINALIZE 90s`, `CLEANUP 4s`; tolerances `50 ms` priming, `250 ms` A/V end tail (zero padding), `1 ms` `videoStart`; direct chunked base64 `data:` decode; settled teardown + bounded software WebM recovery on `RENDER_CONTEXT_OR_CODEC_LOST`; safe static `SOURCE_PROBE` reason codes.
  - **Continuity & Extend nodes:** `videoLastFrame` renders inline previews (`isMediaHolder: true`) with multi-path capture fallback; `extend` includes SceneBuilder handoff hardening.
- **Adapters, Background & Flow UI Hardening (`src/adapters/`, `src/background/`, `public/content/`):**
  - `GoogleFlowAdapter`, `FlowCapabilityRouter`, Batch RPC (`ogiZ0b` / `Zzl0ze` / `as29s`), `GatewayGeminiAdapter`, `ProviderMediaCache` (prevents redundant downloads).
  - MV3 service worker (`service-worker.ts` compiled to gitignored `public/background/service-worker.js`), `flow-content-script.js`, `flowOnboardingDismiss.ts`, and `accountAndProjects.ts` (broadened DOM account probe + WIZ fallback).
  - Flow UI hardening: `generationUiMutex` serializing `forwardSyncWrite` against active generation turns, pure-T2I composer cleanup, CDP `Escape` overlay dismissal, pre-click Generate hit-test, exact prompt/ID attribution (`c4ab9b32`); `bindRealtimeReferenceMedia` `Zzl0ze` `/asb/` fingerprint refresh, sanitized search reset, and wrap-around virtual scroll (`245588d9`); collapsed Video & Image chip recognition in `clearRealtimeFrameBindings` (`7c2f49e4`).
- **Persistence:** `WORKFLOW_SCHEMA_VERSION = 5` (`src/ui/studio/workflowPersistence.ts`) forward-migrates v1–v4 workflows, strips transient signed URL keys and `shotPreviews[].previewUrl`, skips inlining IndexedDB-backed (`local-`/`dropped-`/`local-vid-`) or oversized (`> 120_000` chars) `data:` URLs into `localStorage`, and stores local binary artifacts (`image-idb:`, `stitch-idb:`) in browser IndexedDB without persisting signed CDN URLs, cookies, or tokens.

## Commands and test baseline

Run commands from `flowgraph-extension/` (or `npm --prefix flowgraph-extension ...` from repo root):

```text
npm run lint
npm run typecheck
npm test
npm run test:templates
npm run build        # mutates dist/ & public/background/service-worker.js (requires authorization)
npm run build:prod   # applies public/manifest.prod.json -> dist/manifest.json (requires authorization)
npm run package
npm run package:prod
```

`vitest.config.ts` selects 6 patterns (**300** matched test files at `HEAD 63071b85`: `296` under `tests/unit/`, `1` under `src/qa/`, `3` under `src/engine/__tests__/`, totaling **3,136** tests): `tests/unit/**/*.test.ts`, `tests/unit/**/*.test.tsx`, `tests/unit/**/*.spec.ts`, `src/qa/**/*.spec.ts`, `src/engine/__tests__/**/*.spec.ts`, and `src/engine/__tests__/**/*.test.ts`. Browser/live/eval scripts (`npm run test:templates:chrome`, `npm run test:ai-eval`, `tests/browser/`, `tests/ui-audit/`, `scripts/`) are separate and opt-in. Verified read-only baseline at `HEAD 63071b85` (`2026-12-05`): `npm run typecheck` **PASS** (exit `0`, 0 errors), `npm run lint` **PASS** (exit `0`, 0 errors / 454 warnings), `npm test` (`300` files / `3,136` tests) **PARTIAL** under concurrent load (`299/300` files, `3,135/3,136` tests passed; single `3,000 ms` `waitFor` timing flake in `GoldenPipelineMilestone1.test.tsx`, which passed **5/5** in `342 ms` on immediate isolated rerun); see `.ai/HANDOFF.md` for full run record.

## Scope and danger zones

- Live Google Flow generation/downloads spend credits and mutate browser/project state; require explicit task scope and approval.
- Chrome debugger, service worker, content script (`world: 'MAIN'` / `'ISOLATED'`), and signed media URL handling are side-effectful; functions passed to `chrome.scripting.executeScript({ func })` must remain 100% self-contained.
- Project identity and exact media provenance must remain attached; never substitute a nearby/latest media item for an exact match.
- Never persist or expose cookies, bearer tokens, reCAPTCHA tokens, personal emails, or transient signed CDN URLs in React UI, workflow JSON, docs, or evidence.
- `public/manifest.json` (dev) vs `public/manifest.prod.json` (prod): review permission/CSP changes carefully (`nativeMessaging`, dev gateway hosts, and localhost ports are stripped by `npm run build:prod`).

## Project records policy

Kanban remains the authority when a task is routed there. These `.ai/` files preserve durable context, decisions (`DEC-0001`..`DEC-0015`), quality gates, handoffs, and sanitized evidence; they do not act as a separate lock or task scheduler.
