# FlowGraph Extension

<p align="center">
  <strong>Visual node-based workflow studio & AI Director for Google Flow (Manifest V3)</strong>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.1.4-2ea44f">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.7-3178c6">
  <img alt="Chrome Extension" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4">
  <img alt="React" src="https://img.shields.io/badge/React-18.3.1-61DAFB">
  <img alt="Graph Engine" src="https://img.shields.io/badge/Nodes-19%20palette%20%2F%2021%20executors-0ea5e9">
  <img alt="Unit Tests" src="https://img.shields.io/badge/Vitest-2945%20passed%20(282%20files)-2ea44f">
</p>

> **Status (`2026-12-02`):** Active production extension (`v0.1.4`), published publicly at [`Thangterter-Pipo/flowgraph-studio`](https://github.com/Thangterter-Pipo/flowgraph-studio). Live provider generation remains bounded by the user's authorized Google Flow browser session, account entitlements, and fail-closed safety rules (for example, `imageUpscale` remains fail-closed pending verified download attribution).

## Overview

**FlowGraph Extension** turns multi-step Google Flow media creation into a typed, reusable visual workflow system inside Chrome.

Instead of manually entering prompts, switching generation modes, extracting final frames, tracking clip provenance, or stitching scenes by hand, creators connect typed nodes on a React Flow canvas (or collaborate with the built-in **AI Director**). FlowGraph validates graph connections, plans execution across all active branches, passes verified project-scoped media references (`MediaRef`) between nodes, runs supported operations against Google Flow or local browser codecs, and saves sanitized workflow state cleanly across reloads.

FlowGraph does **not** replace Google Flow and does **not** bypass Google login, reCAPTCHA, or quota controls. Google Flow (`flow.google.com`) remains the upstream media generation provider; FlowGraph provides the Studio UI, AI Director orchestration, runtime/cache/retry engine, realtime UI sync, and local post-processing layer around it.

## Core Architecture & Current Features

### 1. Visual Workflow Studio (`src/ui/studio/`)
- **Minimal 5-item left navigation dock**: **Node**, **Media**, **Mẫu** (Templates), **Nhật ký** (Logs), and **Cài đặt** (Settings). Legacy `preview`, `sceneGroup`, `Hồ sơ` (`FilmBiblePanel`), and `QC` (`VisualQcPanel`) UI panels have been removed from the canvas/dock to keep the workspace focused.
- **19 Palette Nodes / 21 Runtime Executors** across typed handles (`PROMPT`, `IMAGE`, `IMAGE_LIST`, `VIDEO`, `MEDIA`, `FILE`, etc.).
- **Workflow Persistence (`WORKFLOW_SCHEMA_VERSION = 5`)**: Auto-migrates legacy saved workflows (`preview` splicing with upstream result preservation, stale `'skipped'` reset, sanitized `MediaRef` storage without transient CDN URLs).
- **16 Built-in Templates + Custom Templates**: Single-shot T2V, Standard T2I → I2V, Character Sheet Studio, Start–End Keyframe Interpolation, Reference Images Video, Extend / Multi-Extend sequences, 3x3 Storyboard Grid, Gemini Enhance, Cooking Shorts, 60s Narrative Film, and 3-Act Story templates.

### 2. DAG Runtime & Parallel Branch Planning (`src/runtime/`)
- **Active-branch `executionScope()` (`src/runtime/GraphPlanner.ts`)**: Uses `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`) so every active leaf branch (`videoUpscale`, `videoLastFrame`, `extend`, `t2v`, `i2v`, `download`, etc.) executes rather than being skipped when another branch ends at `Download`.
- **Execution safety**: Topological scheduling, cycle rejection, bounded concurrency (`DRAFT` / `MASTER` quality modes), project-scoped `CacheStore`, `PollManager`, `RunReceipt` validation, scoped `retryFailedNodeRun`, and `Continue` vs `Restart` plan verification.
- **Inline Frame Preview on `videoLastFrame`**: Extracted last frames upload to the active Flow project and render their preview directly inside the `Video Last Frame` node (`isMediaHolder: true`).

### 3. Local Zero-Credit Post-Processing
- **Offline Video Concat / Stitch (`videoConcat`)**: Client-side WebCodecs + `mediabunny` 1.65.0 stitcher (`cut` / `crossfade`) and local IndexedDB artifact store (`stitch-idb:...`). No external FFmpeg server required.
- **Image & Video Watermark Removal (`imageWatermarkRemove`, `videoWatermarkRemove`)**: Local reverse-alpha image restoration (`@pilio/gemini-watermark-remover`) and local FDnCNN/ONNX video cleanup (`watermark.html` + `watermark-engine`).
- **Storyboard 9-Grid Splitter (`storyboardSplit`)**: Splits multi-panel grid images into individual shot outputs.

### 4. AI Director OS (`src/agent/`)
- **Bottom-Only Full-Height Copilot Dock (`FloatingCopilotDock.tsx`)**: Bottom-anchored composer & expandable workspace with explicit credit/destructive approval gates (`request_render_approval`, `clear_canvas`, `apply_selective_repair`).
- **37 Agent Tools & 18 Core Skills**: Department-organized skill registry (`creative`, `pre-production`, `production`, `post-production`, `engineering`), `/skill` slash autocomplete, Custom Skills (`CustomSkillStore`), GitHub skill inspection/import (`GitHubSkillImporter`), YouTube reference analysis (`YoutubeVideoAnalyzer`), and **Universal Story Engine** (20-component `universal_story_v1` DNA + batch variations).
- **Internal Film Bible, Visual QC & Master Delivery**: Managed internally by AI Director tools (`get_film_bible`, `update_film_bible`, `run_autonomous_qc`, `plan_selective_repair`, `apply_selective_repair`, `prepare_master`, `verify_master`, `download_master`) without cluttering Studio's left dock.

### 5. Google Flow Browser Bridge (`src/background/`, `public/content/`)
- **Fail-Closed Project Gate**: Canvas and execution remain locked until account status, Google Flow tab readiness, and active `projectId` match.
- **First-Login Onboarding Auto-Dismissal (`src/background/flowOnboardingDismiss.ts`)**: Safely advances Google Flow's multi-slide `gstatic.com` changelog iframe (`"Tính năng mới"` / `"What's new"`) and clicks `"Bắt đầu"` / `"Get started"` when initially disabled, while strictly ignoring consent, delete, and composer settings dialogs.
- **Strict Security Boundaries**: Raw OAuth bearer tokens, cookies, reCAPTCHA payloads, and signed media redirect URLs never enter React UI state, workflow persistence JSON, or saved run receipts.

---

## Node & Capability Summary

Source of truth: [`src/ui/studio/capabilities.ts`](src/ui/studio/capabilities.ts), [`src/ui/studio/model.ts`](src/ui/studio/model.ts), and [`src/runtime/executors/index.ts`](src/runtime/executors/index.ts).

| Node Kind | Title | Palette | Executor | Status in `capabilities.ts` | Notes |
|---|---|:---:|:---:|---|---|
| `prompt` | Prompt | Yes | Yes | `LOCAL_UTILITY` | Local typed prompt source |
| `gemini` | Gemini Enhance | Yes | Yes | `LOCAL_UTILITY` / `RUNTIME_VERIFIED` | Prompt rewrite via configured AI Gateway / Gemini adapter |
| `t2i` | Text to Image | Yes | Yes | `RUNTIME_VERIFIED` | Batch RPC / Flow UI generation (x1 scalar & x2–x4 `IMAGE_LIST` with strict `as29s` project check) |
| `imageSelect` | Select Image | Yes | Yes | `RUNTIME_LOCAL` | Selects zero-based image from `IMAGE_LIST` |
| `imageWatermarkRemove` | Xóa watermark ảnh | Yes | Yes | `RUNTIME_LOCAL` | Local reverse-alpha restore → `image-idb:` PNG |
| `imageUpscale` | Image Upscale | Yes | Yes | `RUNTIME_PARTIAL` (`BLOCKED`) | Fail-closed pending exact action-to-download correlation |
| `storyboardSplit` | Storyboard 9-Grid | Yes | Yes | `RUNTIME_LOCAL` | Local 3x3 / 2x2 grid shot splitter |
| `t2v` | Text to Video | Yes | Yes | `RUNTIME_VERIFIED` | Flow Batch / UI `VIDEO` generation (`Veo 3.1` / `Omni 1.2 Flash`) |
| `i2v` | Image to Video | Yes | Yes | `RUNTIME_VERIFIED` | Exact upstream `IMAGE` `mediaId` binding (`startImage`) |
| `interpolation` | Start - End Frame | Yes | Yes | `RUNTIME_VERIFIED` | Exact start + end frame interpolation |
| `reference` | Reference Images Video | Yes | Yes | `RUNTIME_VERIFIED` | Ordered `referenceImages[].mediaId` conditioning |
| `extend` | Extend / Edit Video | Yes | Yes | `RUNTIME_VERIFIED` | Video extension & edit with `videoInput.mediaId` |
| `videoWatermarkRemove` | Xóa watermark video | Yes | Yes | `RUNTIME_LOCAL` | Local FDnCNN/ONNX MP4 processing → `stitch-idb:` |
| `videoUpscale` | Video Upscale | Yes | Yes | `RUNTIME_VERIFIED` | 1080p live verified (4K depends on Flow account entitlement) |
| `videoLastFrame` | Video Last Frame | Yes | Yes | `RUNTIME_VERIFIED` | Final-frame decode + Flow upload + inline node image preview |
| `videoConcat` | Stitch / Timeline | Yes | Yes | `RUNTIME_VERIFIED` | Client-side WebCodecs + `mediabunny` offline stitcher |
| `download` | Download | Yes | Yes | `RUNTIME_VERIFIED` | Exact media resolution & `chrome.downloads` export |
| `imageInput` | Image Input | Yes | Yes | `RUNTIME_VERIFIED` | Existing project or uploaded local image input |
| `videoInput` | Video Input | Yes | Yes | `RUNTIME_VERIFIED` | Existing project video / local stitch artifact input |
| `uploadImage` | Upload Image | Hidden | Yes | `RUNTIME_VERIFIED` | Internal/legacy upload executor (hidden from new-node palette) |
| `mediaInput` | Media Input | Hidden | Yes | `RUNTIME_VERIFIED` | Internal/legacy media injector (hidden from new-node palette) |
| `imageTransform`, `cancelGeneration`, `likenessCheck`, `likenessList`, `characterAssign`, `creationAgent`, `condition`, `delay`, `note`, `audioInput` | Various schema/experimental types | Hidden | No | `RUNTIME_PARTIAL` / `UI_ONLY` / `COMING_SOON` | Retained in schemas/ports; rejected cleanly before provider dispatch if without executor |

---

## Technology Stack

| Layer | Implementation |
|---|---|
| UI Framework | React 18.3.1, TypeScript 5.7+ (`^5.7.2`), `@xyflow/react` (`^12.8.4`), `lucide-react` |
| Extension Platform | Chrome Manifest V3 (`sidepanel.html`, `studio.html`, `watermark.html`, Service Worker IIFE + Content Script) |
| Build & Bundling | Vite 6 + esbuild (`scripts/build-bridge.mjs` + `scripts/copy-watermark-assets.mjs`) |
| Media & Codecs | WebCodecs, `mediabunny` `1.65.0`, `@pilio/gemini-watermark-remover` `^1.0.46` |
| Persistence | Browser `localStorage` + IndexedDB (`ImageArtifactStore`, `StitchArtifactStore`), Schema `v5` |
| Quality & Testing | ESLint 9, TypeScript `tsc -b`, Vitest (`happy-dom` + `node`), GitHub Actions CI |

---

## Development Setup & Commands

Requirements: Node.js 20+ (or 18+), `npm`, and Chromium/Chrome for extension loading.

```bash
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension
npm ci
```

Run scripts from `flowgraph-extension/`:

```bash
npm run dev          # Start Vite dev server at 127.0.0.1
npm run lint         # ESLint across src/ and tests/
npm run typecheck    # TypeScript check (tsc -b --pretty false)
npm test             # Run Vitest unit suite (once)
npm run build        # Copy watermark assets, typecheck, Vite build, and bundle SW/content bridge into dist/
npm run package      # Build + create distributable ZIP under packages/
```

### Loading in Chrome
1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `flowgraph-extension/dist/`.
4. Open [`https://flow.google.com/`](https://flow.google.com/), sign in manually, and select/create a project.

---

## Directory Layout

```text
flowgraph-extension/
├─ public/
│  ├─ manifest.json                     # Extension MV3 manifest
│  ├─ background/service-worker.js      # Generated esbuild IIFE bundle (built by npm run build:bridge)
│  ├─ content/flow-content-script.js    # Page bridge, sync observers & onboarding watcher
│  └─ watermark-engine/                 # Copied local watermark assets (built by copy-watermark-assets.mjs)
├─ src/
│  ├─ adapters/                         # GoogleFlowAdapter, Batch RPC protocol, Gemini adapters
│  ├─ agent/                            # AI Director (37 tools, 18 core skills, planner, story, QC, master)
│  ├─ background/                       # Service worker modules (onboarding dismiss, CDP, batch, credits, download)
│  ├─ engine/                           # NodeExecutor, WorkflowPreflightEngine, WorkflowReconciler
│  ├─ qa/                               # AIQualityHarness
│  ├─ runtime/                          # GraphPlanner, GraphValidator, CacheStore, PollManager, 21 executors
│  ├─ shared/                           # Bridge contracts, security guards, payloads, sync protocol
│  ├─ types/                            # Core shared TypeScript definitions
│  └─ ui/                               # Studio, Sidepanel, Watermark utility, components, CSS themes
├─ tests/
│  ├─ unit/                             # Automated unit & React component regression suite
│  ├─ browser/                          # Explicit browser/live test harnesses
│  └─ ...                               # Integration, mocks, fixtures, UI audit Python scripts
├─ scripts/                             # build-bridge, packaging, manifest helpers, CDP/audit utilities
├─ docs/                                # API reference notes, QA logs, deliverables & architecture docs
├─ package.json
└─ vite.config.ts
```

---

## Security & Trust Boundaries

- **No CAPTCHA bypass or synthetic token generation.** Security prompts and account sign-in stay manual in the user's browser session.
- **No credential leakage.** OAuth bearer tokens, browser cookies, reCAPTCHA tokens, and transient signed media URLs are stripped before React state, workflow JSON, caches, receipts, or logs.
- **Fail-closed project/media provenance.** Missing project IDs, cross-project results, or unattributed provider outputs error explicitly rather than silently reusing nearby/stale media.

---

### Disclaimer

FlowGraph Studio / FlowGraph Extension is an independent project and is not affiliated with or endorsed by Google. Google Flow, Veo, Gemini, and Chrome are trademarks of their respective owners.
