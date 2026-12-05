# FlowGraph Extension

<p align="center">
  <strong>Visual node-based workflow studio &amp; AI Director for Google Flow (Manifest V3)</strong>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.1.4-2ea44f">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.7-3178c6">
  <img alt="Chrome Extension" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4">
  <img alt="React" src="https://img.shields.io/badge/React-18.3.1-61DAFB">
  <img alt="Graph Engine" src="https://img.shields.io/badge/Nodes-16%20sidebar%20%2F%2021%20executors-0ea5e9">
  <img alt="Unit Tests" src="https://img.shields.io/badge/Vitest-300%20test%20files-2ea44f">
</p>

> **Status (`2026-12-05`, commit `63071b85`):** Active production Chrome Manifest V3 extension (`v0.1.4`), published at [`Thangterter-Pipo/flowgraph-studio`](https://github.com/Thangterter-Pipo/flowgraph-studio). Live provider generation remains bounded by the user's authorized Google Flow browser session, account entitlements (for example, 4K image/video upscale availability), and fail-closed project/media provenance rules.

## Overview

**FlowGraph Extension** turns multi-step Google Flow media creation into a typed, reusable visual workflow system inside Chrome.

Instead of manually entering prompts, switching generation modes, extracting final frames, tracking clip provenance, or stitching scenes by hand, creators connect typed nodes on a React Flow canvas (or collaborate with the built-in **AI Director**). FlowGraph validates graph connections and media provenance, plans execution across all active branches, passes verified project-scoped media references (`MediaRef`) between nodes, runs supported operations against Google Flow or local browser codecs, and saves sanitized workflow state safely across reloads.

FlowGraph does **not** replace Google Flow and does **not** bypass Google login, reCAPTCHA, or quota controls. Google Flow (`flow.google.com`) remains the upstream media generation provider; FlowGraph provides the Studio UI, Side Panel launcher, AI Director OS, runtime/cache/retry engine, realtime UI sync, and local zero-credit post-processing layer around it.

---

## Core Architecture & Current Features

### 1. Visual Workflow Studio ([`src/ui/studio/`](src/ui/studio/README.md))
- **Minimal 5-item left navigation dock**: **Node**, **Media**, **Mẫu** (Templates & AI Skills), **Nhật ký** (Logs), and **Cài đặt** (Settings). Legacy `preview`, `sceneGroup`, `Hồ sơ` (`FilmBiblePanel`), and `QC` (`VisualQcPanel`) UI panels have been removed from the canvas/dock; Film Bible and Visual QC now run as internal AI Director capabilities.
- **21 Runtime Executors / 19 Palette Specs / 16 Sidebar Nodes**:
  - **Unified I2V / Reference Node (`i2v`)**: Combines Start frame (`image`, 1 image) XOR Reference images (`references`, 1–3 images) on one node and drops the legacy `reference` `Char` port. Standalone `reference`, `imageWatermarkRemove`, and `videoWatermarkRemove` remain supported runtime executors for existing or tool-built workflows while omitted from default sidebar categories; `uploadImage` and `mediaInput` stay hidden from the new-node palette.
  - **Storyboard 9-Grid (`storyboardSplit`)**: Restored in the sidebar under `ẢNH`, enforces mandatory `Image Upscale (4K)` before splitting (`T2I → Image Upscale 4K → Storyboard Split` via `checkNodeConnectionSemantics`), renders an inline **3×3 / 2×2 shot thumbnail preview grid** directly inside the node, trims panel gutters (`cleanBorders`), and uploads sliced shots concurrently (`UPLOAD_CONCURRENCY = 3`).
- **11 Built-in Templates (8 Pro `tpl-pro-*` + 3 Film/Cooking Builders) + Custom Templates** ([`src/ui/studio/workflowTemplates.ts`](src/ui/studio/workflowTemplates.ts), [`src/ui/studio/builtinTemplates/`](src/ui/studio/builtinTemplates/characterAndShortTemplates.ts)):
  - 5 Character & Short templates (`Character Bible Sheet 4K`, `Nhân vật đồng nhất qua 3 cảnh`, `Product Hero 8s`, `Cinematic Establishing Shot 8s`, `Before/After Morph 8s`) and 6 Multi-Stage Production Workflows (`Phim Storyboard 9 ô · 72s (Upscale 4K)`, `Hội thoại hai nhân vật · 16s (Ref + Extend)`, `Quảng cáo UGC dọc · 32s`, `Hổ Máy · 60s Character-Locked Film`, plus 2 vertical 9:16 `Cooking Shorts` templates).
  - Built-in templates ship without legacy stock preview art; custom templates auto-capture real canvas previews into IndexedDB (`idb:...`), sanitize runtime URLs/media IDs, and infer duration formulas.
- **Workflow Persistence (`WORKFLOW_SCHEMA_VERSION = 5`) & `localStorage` Guard** ([`src/ui/studio/workflowPersistence.ts`](src/ui/studio/workflowPersistence.ts)): Forward-migrates legacy v1–v4 graphs (`preview` splicing, stale `'skipped'` reset), parks corrupt payloads in `flowgraph.workflow.corrupted.v1`, strips transient signed URLs and `shotPreviews[].previewUrl`, and prevents quota exhaustion by never inlining IndexedDB-backed media (`local-*`, `dropped-*`, `local-vid-*`) or `data:` URLs above `120,000` chars (`MAX_INLINE_LOCAL_DATA_URL_CHARS`).
- **Bounded Credit Rerun Confirm Modal & Modular Styles**: Rerun confirmation summarizes total affected nodes with up to 20 pill chips (`+N bước khác`) in a height-bounded dialog ([`src/ui/studio/main.tsx`](src/ui/studio/main.tsx), [`src/ui/styles/03-canvas-nodes.css`](src/ui/styles/03-canvas-nodes.css)). Studio styling is split into explicit CSS `@layer` stylesheets under [`src/ui/styles/`](src/ui/styles/01-tokens.css) (`01-tokens.css` – `07-director-extensions.css`).

### 2. Side Panel Control Center ([`src/ui/sidepanel/`](src/ui/sidepanel/README.md))
- Compact Chrome Side Panel beside Google Flow for Google Account identity, Flow tab/connection health, credit balance & reset label, project listing/search/sorting, instant project creation, Ambient Cover Header, Cinematic Poster Fade welcome state, and Studio popup launcher (`1440×920`). Locks project switching while a Studio run is active.

### 3. DAG Runtime & Parallel Branch Planning (`src/runtime/`)
- **Active-branch `executionScope()`** ([`src/runtime/GraphPlanner.ts`](src/runtime/GraphPlanner.ts)): Uses `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`) so every active leaf branch executes rather than being skipped when another branch ends at `Download`.
- **Unified Media-Provenance & Semantic Connection Validation** ([`src/ui/studio/ports.ts`](src/ui/studio/ports.ts)): `checkNodeConnectionSemantics` blocks invalid provenance paths (local videos into `videoUpscale`/`extend`, non-Flow images into `imageUpscale`, direct `t2i`/`imageSelect` into `storyboardSplit` without 4K upscale) across canvas UI, menus, `GraphValidator`, and AI Director tools.
- **Calibrated Image & Video Upscale Verification**: `imageUpscale` (`2K` live verified; `4K` entitlement-gated) validates exact editor Blob capture plus calibrated 2K/4K raster dimensions and generative RGB delta (`verifyUpscaleRaster` in [`src/background/flowImageUpscaleUi.ts`](src/background/flowImageUpscaleUi.ts)); `videoUpscale` (`1080p` live verified; `4K` entitlement-gated) and `videoLastFrame` (inline node frame preview + fallback capture) follow fail-closed project isolation.
- **Execution Safety**: Topological scheduling, cycle rejection, bounded concurrency (`DRAFT` / `MASTER` quality modes), project-scoped `CacheStore`, `PollManager`, `RunReceipt` validation with local IDB verification (`verifyReceiptLocalArtifacts`), and `Continue` / `Restart` / `Keyframes` plan verification (`buildRunModePlan`).

### 4. Local Zero-Credit Post-Processing
- **Offline Video Concat / Stitch (`videoConcat`)**: Client-side WebCodecs + `mediabunny` `1.65.0` stitcher (`cut` / `crossfade`) with local IndexedDB artifact storage (`stitch-idb:...`), hardened per-stage codec/finalize timeouts, software WebM codec teardown recovery, multi-clip input caps (128 MiB/clip, 512 MiB total), direct `data:` base64 decoding, and safe static `SOURCE_PROBE` reason codes.
- **Image & Video Watermark Removal (`imageWatermarkRemove`, `videoWatermarkRemove`)**: Local reverse-alpha image restoration (`@pilio/gemini-watermark-remover` → `image-idb:`) and local FDnCNN/ONNX video cleanup (`watermark.html` + `public/watermark-engine/` → `stitch-idb:`).
- **Storyboard 9-Grid Splitter (`storyboardSplit`)**: Slices 3×3 or 2×2 upscaled storyboard grids with border/gutter cleanup and uploads each shot to the active Flow project.

### 5. AI Director OS ([`docs/FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md`](docs/FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md))
- **44 Agent Tools & 18 Core Skills**: Modularized across [`src/agent/FlowGraphAgentTools.ts`](src/agent/FlowGraphAgentTools.ts) and `src/agent/tools/{master,qcRepair,bible,graph,render}Tools.ts`, paired with 18 department-organized core skills (`21,000`-char skill budget), live Director Profile (`SOUL.md` / `IDENTITY.md` / `USER.md`), Custom Skills, GitHub Skill Importer, YouTube Video Analyzer/Remake Bridge, and Universal Story Engine (`universal_story_v1`).
- **Hardened SSE Streaming ([`src/agent/directorStreaming.ts`](src/agent/directorStreaming.ts))**: `180s` idle activity timeout (reset per chunk) and `600s` total cap, surfacing `AI_STREAM_TIMEOUT` separately from explicit user aborts (`EVAL_SSE_ABORTED`).
- **Self-Review, Templates, Image Ingestion & Autopilot**:
  - Bounded pre-commit Director/DOP self-review loop (0 credits, max 2 refinement passes) driven by `actionableWarnings`.
  - `@templateId` mentions in chat plus full custom template CRUD tools (`list_workflow_templates`, `inspect_workflow_template`, `save_workflow_template`, `update_workflow_template`, `delete_workflow_template`).
  - 9Router & Codex SSE (`cx/*`, `codex/*`) reference image generation (`generate_reference_image`).
  - 4-way chat image ingestion (DOCX embedded images, clipboard HTML/RTF/files with dedup, file picker, drag-and-drop), 16-image cap, inline chat thumbnails, immediate composer chip clearing on send, and cross-turn image retention for `import_chat_image`.
  - Full Autopilot mode auto-approving `render` (unless explicit no-render) and `repair` while keeping destructive `clear_canvas` user-gated, plus short confirmation routing (`ok chốt`, `duyệt`, `triển khai`).
- **Autonomous Visual QC, Selective Repair, Production Memory & Master Delivery**: See [`DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md`](docs/DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md), [`DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md`](docs/DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md), and [`DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md`](docs/DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md).

### 6. Google Flow Browser Bridge (`src/background/`, `public/content/`)
- **Fail-Closed Project Gate**: Canvas and execution remain locked until account status, Google Flow tab readiness, and active `projectId` match.
- **UI Automation Hardening**: Consecutive T2I config-switching mutex & image ID attribution, Reference Media picker fingerprint refresh/search reset/scroll wrap, collapsed image/video chip support in `clearRealtimeFrameBindings`, and first-login onboarding auto-dismissal ([`src/background/flowOnboardingDismiss.ts`](src/background/flowOnboardingDismiss.ts)).
- **Strict Security Boundaries**: Raw OAuth bearer tokens, cookies, reCAPTCHA payloads, and signed media redirect URLs never enter React UI state, workflow persistence JSON, or saved run receipts.

---

## Node & Capability Summary

Source of truth: [`src/ui/studio/capabilities.ts`](src/ui/studio/capabilities.ts), [`src/ui/studio/model.ts`](src/ui/studio/model.ts), [`src/ui/studio/NodeLibrary.tsx`](src/ui/studio/NodeLibrary.tsx), and [`src/runtime/executors/index.ts`](src/runtime/executors/index.ts).

| Node Kind | Title | Sidebar (`NodeLibrary`) | `palette` (`model.ts`) | Executor | Status in `capabilities.ts` | Notes |
|---|---|:---:|:---:|:---:|---|---|
| `prompt` | Prompt | Yes | Yes | Yes | `LOCAL_UTILITY` | Local typed prompt source |
| `gemini` | Gemini Enhance | Yes | Yes | Yes | `LOCAL_UTILITY` / `RUNTIME_VERIFIED` | Prompt rewrite via configured AI Gateway / Gemini adapter |
| `t2i` | Text to Image | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Flow UI / Batch RPC image generation (x1 scalar & x2–x4 `IMAGE_LIST`) |
| `imageSelect` | Select Image | Yes | Yes | Yes | `RUNTIME_LOCAL` | Selects zero-based image from `IMAGE_LIST` |
| `imageUpscale` | Image Upscale | Yes | Yes | Yes | `RUNTIME_VERIFIED` | 2K live verified (calibrated 2K/4K raster & delta verification; 4K entitlement-gated); Flow-generated images only |
| `storyboardSplit` | Storyboard 9-Grid | Yes | Yes | Yes | `RUNTIME_LOCAL` | Local 3×3 / 2×2 shot splitter with gutter trim, 3×3 inline preview & mandatory upstream 4K upscale |
| `t2v` | Text to Video | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Flow UI `VIDEO` generation (`Veo 3.1` / `Omni 1.2 Flash`) |
| `i2v` | Image to Video | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Unified node: Start frame (`image`, 1) XOR Reference images (`references`, 1–3) |
| `interpolation` | Start - End Frame | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Exact start + end frame interpolation |
| `extend` | Extend / Edit Video | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Video extension & edit with Flow-hosted `videoInput.mediaId` |
| `videoUpscale` | Video Upscale | Yes | Yes | Yes | `RUNTIME_VERIFIED` | 1080p live verified (4K depends on Flow account entitlement); Flow clips only |
| `videoLastFrame` | Video Last Frame | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Final-frame decode + Flow upload + inline node image preview |
| `videoConcat` | Stitch / Timeline | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Client-side WebCodecs + `mediabunny` offline stitcher (`cut` / `crossfade`) |
| `download` | Download | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Exact media resolution & `chrome.downloads` export |
| `imageInput` | Image Input | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Existing project or uploaded local image input |
| `videoInput` | Video Input | Yes | Yes | Yes | `RUNTIME_VERIFIED` | Existing project video / local stitch artifact input |
| `reference` | Reference Images Video | Hidden | Yes | Yes | `RUNTIME_VERIFIED` | Supported executor for legacy/tool-built graphs; unified into `i2v` in sidebar (no `Char` port) |
| `imageWatermarkRemove` | Xóa watermark ảnh | Hidden | Yes | Yes | `RUNTIME_LOCAL` | Local reverse-alpha restore → `image-idb:` PNG (runnable executor, omitted from default sidebar) |
| `videoWatermarkRemove` | Xóa watermark video | Hidden | Yes | Yes | `RUNTIME_LOCAL` | Local FDnCNN/ONNX MP4 processing → `stitch-idb:` (runnable executor, omitted from default sidebar) |
| `uploadImage` | Upload Image | Hidden | Hidden | Yes | `RUNTIME_VERIFIED` | Local image upload executor (`import_chat_image`, `generate_reference_image`, drag/drop) |
| `mediaInput` | Media Input | Hidden | Hidden | Yes | `RUNTIME_VERIFIED` | Internal/legacy media injector (hidden from new-node palette) |
| `imageTransform`, `cancelGeneration`, `likenessCheck`, `likenessList`, `characterAssign`, `creationAgent`, `condition`, `delay`, `note`, `audioInput` | Schema / experimental types | Hidden | Hidden | No | `RUNTIME_PARTIAL` / `UI_ONLY` / `COMING_SOON` | Retained in schemas/ports; rejected cleanly before provider dispatch if without executor |

---

## Technology Stack

| Layer | Implementation |
|---|---|
| UI Framework | React `18.3.1`, TypeScript `5.7.2`, `@xyflow/react` `^12.8.4`, `lucide-react` `^0.468.0` |
| Extension Platform | Chrome Manifest V3 (`sidepanel.html`, `studio.html`, `watermark.html`, Service Worker IIFE + Content Script) |
| Build & Bundling | Vite `6.0.7` + esbuild `0.25.12` (`scripts/build-bridge.mjs` + `scripts/copy-watermark-assets.mjs`) |
| Media & Codecs | WebCodecs, `mediabunny` `1.65.0`, `@pilio/gemini-watermark-remover` `^1.0.46` |
| Persistence | Browser `localStorage` + IndexedDB (`ImageArtifactStore`, `StitchArtifactStore`, `mediaStorage`), Schema `v5` |
| Quality & Testing | ESLint `9.39.5`, TypeScript `tsc -b`, Vitest `2.1.8` (`node` default + per-file `happy-dom`), Prettier `3.9.10` |

---

## Development Setup & Commands

Requirements: Node.js 20+ (or 18+), `npm`, and Chromium/Chrome for extension loading.

```bash
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension
npm ci
```

Run scripts from `flowgraph-extension/` (or via `npm --prefix flowgraph-extension <script>` from the repo root):

```bash
npm run dev              # Start Vite dev server at 127.0.0.1
npm run lint             # ESLint across src/ and tests/
npm run lint:fix         # ESLint with auto-fix
npm run typecheck        # TypeScript check (tsc -b --pretty false)
npm run format:check     # Prettier check on src/**/*.{ts,tsx} and tests/**/*.{ts,tsx}
npm test                 # Run offline Vitest suite (vitest run; 300 test files)
npm run test:watch       # Interactive Vitest watch mode
npm run test:templates   # Focused Vitest suite for template matrix, UI, combobox & storyboard
npm run build            # Copy watermark assets, typecheck, Vite build, and bundle SW/content bridge into dist/
npm run build:prod       # Production build + apply production manifest
npm run package          # Build + create distributable ZIP under packages/
npm run package:prod     # Production build + distributable ZIP
```

### Testing Layout & Vitest Selection

[`vitest.config.ts`](vitest.config.ts) runs offline logic tests under `node` by default and React UI tests under `happy-dom` via per-file docblocks (`// @vitest-environment happy-dom`), selecting **300 test files** matching:

- `tests/unit/**/*.test.ts` (256 files)
- `tests/unit/**/*.test.tsx` (38 files)
- `tests/unit/**/*.spec.ts` (2 files)
- `src/qa/**/*.spec.ts` (1 file)
- `src/engine/__tests__/**/*.spec.ts` (2 files)
- `src/engine/__tests__/**/*.test.ts` (1 file)

Browser/CDP harnesses under `tests/browser/` (15 files), Playwright UI audits under `tests/ui-audit/`, and `npm run test:templates:chrome` are intentionally excluded from `npm test` and require explicit invocation and authorization. See [`tests/README.md`](tests/README.md) for the full breakdown and safety rules.

### Loading in Chrome (Manifest V3)

1. Run `npm run build` in `flowgraph-extension/` to generate `dist/` (which includes `manifest.json`, `background/service-worker.js`, `content/flow-content-script.js`, `watermark-engine/`, `sidepanel.html`, `studio.html`, and `watermark.html`).
2. Open `chrome://extensions/` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select `flowgraph-extension/dist/`.
5. Open [`https://flow.google.com/`](https://flow.google.com/), sign in manually to your Google account, open the **FlowGraph** Side Panel, and select or create a project before opening Studio.

---

## Directory Layout

```text
flowgraph-extension/
├─ public/
│  ├─ manifest.json                     # Extension MV3 manifest (v0.1.4)
│  ├─ background/service-worker.js      # Generated esbuild IIFE bundle (gitignored, built by build:bridge)
│  ├─ content/flow-content-script.js    # Page bridge, sync observers & onboarding watcher
│  └─ watermark-engine/                 # Copied local watermark assets (built by copy-watermark-assets.mjs)
├─ src/
│  ├─ adapters/                         # GoogleFlowAdapter, Batch RPC protocol, Gemini adapters
│  ├─ agent/                            # AI Director OS (44 tools, 18 core skills, streaming, planner, story, QC, memory, master)
│  ├─ background/                       # Service worker modules (onboarding dismiss, upscale verification, CDP, batch, credits, download)
│  ├─ engine/                           # NodeExecutor, WorkflowPreflightEngine, WorkflowReconciler (+ __tests__/)
│  ├─ qa/                               # AIQualityHarness (+ spec)
│  ├─ runtime/                          # GraphPlanner, GraphValidator, CacheStore, PollManager, OfflineStitchEngine, 21 executors
│  ├─ shared/                           # Bridge contracts, security guards, preflight tolerances, sync protocol
│  ├─ types/                            # Core shared TypeScript definitions
│  └─ ui/                               # Studio, Sidepanel, Watermark utility, components, modular CSS (styles/01..07)
├─ tests/
│  ├─ unit/                             # 296 Vitest unit & React component regression test files
│  ├─ browser/                          # 15 explicit live/CDP browser E2E harnesses (excluded from npm test)
│  ├─ python/                           # 3 Python post-production unit test files
│  ├─ ui-audit/                         # Playwright/CDP visual inspection & gallery audit harnesses
│  └─ ...                               # setup.ts, helpers/, mocks/, fixtures/, root CDP utilities
├─ scripts/                             # build-bridge, packaging, manifest helpers, CDP/audit & film master utilities
├─ docs/                                # Architecture, Director OS, delivery, and watermark integration docs
├─ package.json
├─ vite.config.ts
└─ vitest.config.ts
```

---

## Security & Trust Boundaries

- **No CAPTCHA bypass or synthetic token generation.** Security prompts and account sign-in stay manual in the user's browser session.
- **No credential leakage.** OAuth bearer tokens, browser cookies, reCAPTCHA tokens, API keys, and transient signed media URLs are stripped before React state, workflow JSON, caches, receipts, or logs.
- **Fail-closed project/media provenance.** Missing project IDs, cross-project results, local-artifact mismatches, or unattributed provider outputs error explicitly rather than silently reusing nearby or stale media.

---

### Disclaimer

FlowGraph Studio / FlowGraph Extension is an independent project and is not affiliated with or endorsed by Google. Google Flow, Veo, Gemini, and Chrome are trademarks of their respective owners.
