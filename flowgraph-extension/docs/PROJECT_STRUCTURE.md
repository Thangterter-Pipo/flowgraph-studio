# FlowGraph Extension — Package Project Structure

**Last verified:** 2026-12-02 (matches [`src/`](../src/) and repository root [`../../docs/PROJECT_STRUCTURE.md`](../../docs/PROJECT_STRUCTURE.md))

```text
flowgraph-extension/
├─ README.md                             # English technical overview, capability matrix & commands
├─ package.json                          # Dependencies & npm scripts (lint, typecheck, test, build, package)
├─ tsconfig.json / tsconfig.app.json / tsconfig.node.json
├─ vite.config.ts                        # Multi-entry production build (studio, sidepanel, watermark)
├─ vitest.config.ts                      # Vitest test discovery config
├─ studio.html / sidepanel.html / watermark.html
├─ public/
│  ├─ manifest.json                      # MV3 manifest (permissions, host_permissions incl. www.gstatic.com, CSP)
│  ├─ background/service-worker.js       # Generated esbuild IIFE bundle (do not hand-edit)
│  ├─ content/flow-content-script.js     # Injected Flow bridge, sync observers & onboarding watcher
│  └─ watermark-engine/                  # Local watermark processing runtime assets
├─ scripts/                              # build-bridge.mjs, copy-watermark-assets.mjs, package-extension.mjs, audits
├─ src/
│  ├─ adapters/                          # GoogleFlowAdapter, FlowCapabilityRouter, batch RPC, Gemini adapters
│  ├─ agent/                             # AI Director OS (37 tools, 18 core skills, planner, story DNA, QC, master)
│  ├─ background/                        # MV3 service worker, CDP automation, batch RPC, flowOnboardingDismiss, downloads
│  ├─ engine/                            # NodeExecutor interface, WorkflowPreflightEngine, WorkflowReconciler
│  ├─ qa/                                # AIQualityHarness
│  ├─ runtime/                           # GraphPlanner, GraphValidator, CacheStore, PollManager, 21 executors, IDB stores
│  ├─ shared/                            # Shared contracts, bridge protocol, graph rules, security & sync state machine
│  ├─ types/                             # Common TypeScript types
│  └─ ui/
│     ├─ components/                     # Shared React controls
│     ├─ sidepanel/                      # Chrome Side Panel UI + controller
│     ├─ studio/                         # React Flow Canvas, NodeLibrary, MediaLibrary, TemplatesModal, SettingsModalDialog, FloatingCopilotDock
│     ├─ styles/                         # Modular CSS layers (01-tokens .. 07-director-extensions)
│     └─ watermark/                      # Local image/video watermark post-processing page
├─ tests/
│  ├─ unit/                              # Automated unit & happy-dom UI tests
│  ├─ browser/                           # Opt-in Chrome/live test runners
│  └─ ...                                # Integration tests, mocks, fixtures, Python audit harnesses
└─ docs/                                 # Technical API docs, QA reports, and deliverables
```

## Core Architecture Summary

- **Layer flow**: `UI (src/ui/)` → `AI Director (src/agent/)` / `Workflow Runtime (src/runtime/, src/engine/)` → `Adapters (src/adapters/)` → `Bridge (src/shared/)` → `Service Worker (src/background/)` ↔ `Content Script (public/content/)` ↔ `Google Flow tab`.
- **Execution scope**: `GraphPlanner.executionScope()` excludes only unconnected passive leaves (`PASSIVE_LEAF_KINDS`), ensuring all active end branches (`videoUpscale`, `videoLastFrame`, `download`, etc.) execute together.
- **Studio surface**: Left dock displays **Node**, **Media**, **Mẫu**, **Nhật ký**, and **Cài đặt**; **FloatingCopilotDock** anchors at the bottom with resizable full-height history and explicit credit approval cards. Legacy `preview`, `sceneGroup`, `FilmBiblePanel`, and `VisualQcPanel` UI components have been removed.
- **Persistence schema**: `WORKFLOW_SCHEMA_VERSION = 5` auto-migrates legacy graphs by splicing out removed `preview` nodes, transferring cached media results upstream, and resetting stale `'skipped'` statuses to `'idle'`.
