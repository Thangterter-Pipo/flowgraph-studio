# Flow_veo Project Context

**Last verified:** 2026-12-02 (ASIA/Ho_Chi_Minh)
**Repository:** `https://github.com/Thangterter-Pipo/flowgraph-studio` (`PUBLIC`, remote `studio/main` ← local branch `studio-main`)
**Context type:** source-backed snapshot; update whenever architecture, capabilities, UI surfaces, or quality baselines materially change.

## Project identity

- **Name:** FlowGraph Studio / FlowGraph Extension (`v0.1.4`).
- **Purpose:** Chrome Manifest V3 extension that provides a typed node-based workflow Studio, local media post-processing, and AI Director OS around an authorized Google Flow project (`flow.google.com`). Google Flow remains the external generation platform; FlowGraph supplies Studio UI, graph validation/planning, runtime executors, browser integration, persistence, realtime sync, and AI orchestration.
- **Repository root:** `E:/Flow_veo`.
- **Product package:** `E:/Flow_veo/flowgraph-extension`.
- **Primary user:** content creator/developer operating an authorized Google Flow project through Chrome.
- **Core delivery:** extension build under `flowgraph-extension/dist/`; distributable ZIP packaging via `npm run package` (and tagged `.github/workflows/release.yml`).

## Architecture observed in source

- **UI (`src/ui/`):** React 18.3.1, TypeScript 5.7+, React Flow (`@xyflow/react`), Sidepanel (`sidepanel.html`), full-page Studio (`studio.html`), and local watermark remover utility (`watermark.html`).
  - Left dock tabs (**5 items**): **Node** (`NodeLibrary`), **Media** (`MediaLibrary`), **Mẫu** (`TemplatesModal`, 16 built-in templates + custom templates), **Nhật ký** (`DebugLogDrawer`), **Cài đặt** (`SettingsModalDialog`). Legacy `preview` (`Xem trước`), `sceneGroup`, `Hồ sơ` (`FilmBiblePanel`), and `QC` (`VisualQcPanel`, `MasterDeliveryPanel`) UI panels have been removed.
  - AI Director Copilot (`FloatingCopilotDock`): bottom-only resizable full-height workspace with approval gates (`request_render_approval`, `clear_canvas`, `apply_selective_repair`).
- **AI Director OS (`src/agent/`):** 37 tool-calling definitions (`FlowGraphAgentTools.ts` + `src/agent/tools/*`), 18 core skills across 5 departments (`src/agent/skills/registry.ts`) with `/skill` autocomplete, Custom Skills (`CustomSkillStore`), GitHub Skill Importer, YouTube reference analyzer, `UniversalStoryEngine` (20-component `universal_story_v1`), internal `filmBible`, `ProductionStateStore`, `AutonomousVisualQc`, `SelectiveRepairPlanner`, and WebM `MasterDelivery`.
- **Runtime (`src/runtime/`, `src/engine/`):**
  - `GraphPlanner.executionScope()` uses `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`), so all active processing leaf branches (`videoUpscale`, `videoLastFrame`, `extend`, `t2v`, `i2v`, `download`, etc.) execute instead of being skipped as `disconnected`.
  - **21 registered executors** (`RUNTIME_SUPPORTED_KINDS` in `src/runtime/executors/index.ts`) and **19 visible Palette node kinds** (`src/ui/studio/model.ts`); `uploadImage` and `mediaInput` are hidden from new-node palette (`HIDDEN_NEW_WORKFLOW_KINDS`).
  - **Inline preview on `videoLastFrame`:** `isMediaHolder: true` renders extracted last-frame images directly on the node.
  - **Fail-closed blocks:** `imageUpscale` remains blocked fail-closed in `selectUpscaleDownload` pending exact download attribution.
- **Adapters & Background (`src/adapters/`, `src/background/`, `public/content/`):**
  - `GoogleFlowAdapter`, `FlowCapabilityRouter`, Batch RPC (`ogiZ0b` / `Zzl0ze` / `as29s`), `GatewayGeminiAdapter`.
  - MV3 service worker (`service-worker.ts` compiled to `public/background/service-worker.js`), `flow-content-script.js`, and `flowOnboardingDismiss.ts` (auto-advances Google Flow's first-login `gstatic.com` changelog modal and clicks `"Bắt đầu"` while strictly avoiding consent, delete, and composer `<flow-toggles>` dialogs).
- **Persistence:** `WORKFLOW_SCHEMA_VERSION = 5` (`src/ui/studio/workflowPersistence.ts`) auto-migrates legacy workflows by splicing out removed `preview` nodes, transferring cached media results upstream, deduplicating edges, and resetting stale `'skipped'` statuses to `'idle'`. Local binary artifacts (`image-idb:`, `stitch-idb:`) live in browser IndexedDB without persisting signed CDN URLs, cookies, or tokens.

## Commands and test boundaries

Run commands from `flowgraph-extension/`:

```text
npm run lint
npm run typecheck
npm test -- --run
npm run build
npm run package
```

`vitest.config.ts` includes `tests/unit/**/*.test.ts`, `tests/unit/**/*.test.tsx`, `tests/unit/**/*.spec.ts`, `src/qa/**/*.spec.ts`, `src/engine/__tests__/**/*.spec.ts`, and `src/engine/__tests__/**/*.test.ts`. Browser/live scripts under `tests/browser/`, `tests/ui-audit/`, and `scripts/` are separate and opt-in. `npm run build` invokes `scripts/copy-watermark-assets.mjs` and `scripts/build-bridge.mjs` (rewriting `public/background/service-worker.js` and syncing `dist/`).

## Scope and danger zones

- Live Google Flow generation/downloads spend credits and mutate browser/project state; require explicit task scope and approval.
- Chrome debugger, service worker, content script (`world: 'MAIN'` / `ISOLATED'`), and signed media URL handling are side-effectful; functions passed to `chrome.scripting.executeScript({ func })` must remain 100% self-contained.
- Project identity and exact media provenance must remain attached; never substitute a nearby/latest media item for an exact match.
- Never persist or expose cookies, bearer tokens, reCAPTCHA tokens, personal emails, or transient signed CDN URLs in React UI, workflow JSON, docs, or evidence.
- `public/manifest.json` includes `https://www.gstatic.com/*` alongside Google Flow hosts for changelog iframe dismissal; review host permission changes carefully.

## Project records policy

Kanban remains the authority when a task is routed there. These `.ai/` files preserve durable context, decisions (`DEC-0001`..`DEC-0009`), quality gates, handoffs, and sanitized evidence; they do not act as a separate lock or task scheduler.
