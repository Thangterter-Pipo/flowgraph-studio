# FlowGraph Studio — Project Structure

**Last verified:** 2026-12-02 (matches [`flowgraph-extension/src/`](../flowgraph-extension/src/))

```text
flowgraph-studio/
├─ .ai/                                  # Durable AI context, architectural decisions, quality gates & handoffs
├─ .github/                              # CI (ci.yml), Release (release.yml) & Issue templates
├─ docs/                                 # Repository-level architecture, matrix, changelog, goals & API docs
│  ├─ 01-overview.md .. 11-evidence.md   # Google Flow reverse-engineered API specification
│  ├─ CHANGELOG.md                       # Dated changelog (append-only milestones & current state)
│  ├─ FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md
│  ├─ FLOWGRAPH_EXTENSION_PROPOSAL.md
│  ├─ FLOWGRAPH_RUNTIME_CAPABILITY_MATRIX.md
│  ├─ GOOGLE_FLOW_API_REFERENCE.md
│  ├─ PROJECT_CONTEXT_MASTER.md
│  ├─ PROJECT_GOALS_AND_TIMELINE.md
│  ├─ PROJECT_STRUCTURE.md               # This file
│  └─ README.md                          # Documentation index
├─ AGENTS.md                             # Repository entry guide & safety rules for AI sessions
├─ CONTRIBUTING.md                       # Contributor guide & coding/security standards
├─ README.md                             # Public project overview & quick start (Vietnamese)
└─ flowgraph-extension/                  # Primary Chrome Extension (Manifest V3) package
   ├─ public/
   │  ├─ manifest.json                   # MV3 manifest (permissions, host_permissions, CSP, entrypoints)
   │  ├─ background/service-worker.js    # Tracked esbuild IIFE worker bundle (updated by npm run build:bridge)
   │  ├─ content/flow-content-script.js  # Google Flow page bridge, sync observers & onboarding watcher
   │  ├─ sidepanel-hero*.jpg / favicon*  # Static branding & visual assets
   │  └─ watermark-engine/               # Copied runtime assets for watermark removal
   ├─ scripts/                           # build-bridge, watermark asset copy, packaging, CDP/audit tools
   ├─ src/
   │  ├─ adapters/
   │  │  ├─ gemini/                      # GeminiAdapter, GatewayGeminiAdapter
   │  │  └─ google-flow/                 # GoogleFlowAdapter, FlowCapabilityRouter, batch RPC protocol/polling
   │  ├─ agent/                          # AI Director OS
   │  │  ├─ context/                     # ContextComposer (on-demand skill budget loader)
   │  │  ├─ core/                        # SYSTEM.ts (CORE_SYSTEM & CORE_RULES)
   │  │  ├─ evaluation/                  # AutonomousVisualQc, ProductionQualityGate, PromptCompressor, RepairLedger, SelectiveRepairPlanner, AIQualityHarness
   │  │  ├─ memory/                      # ProductionStateStore
   │  │  ├─ planner/                     # WorkflowPlanner, CapabilityResolver, PromptCompiler, videoIntentSchema
   │  │  ├─ policies/                    # RecoveryPolicy
   │  │  ├─ router/                      # IntentRouter, toolScoping
   │  │  ├─ skills/                      # 18 built-in skill modules, registry, slashSkills, CustomSkillStore, GitHubSkillImporter
   │  │  ├─ story/                       # UniversalStoryEngine (20-component Story DNA)
   │  │  ├─ tools/                       # bibleTools, graphTools, masterTools, qcRepairTools, renderTools
   │  │  ├─ youtube/                     # YoutubeVideoAnalyzer
   │  │  └─ *.ts                         # FlowGraphAgent, FlowGraphAgentTools (37 tools), AgentClient, loop, filmBible, visualQc, etc.
   │  ├─ background/                     # Chrome Extension MV3 background modules
   │  │  ├─ handlers/                    # accountAndProjects, cdpDebugger, mediaDownload
   │  │  ├─ flowOnboardingDismiss.ts     # First-login changelog/onboarding auto-dismissal (main + gstatic iframe)
   │  │  └─ service-worker.ts / sw*.ts   # Message routing, batch dispatch, credits RPC, UI lease, session expiry, watchdog
   │  ├─ engine/                         # NodeExecutor contract, WorkflowPreflightEngine, WorkflowReconciler
   │  ├─ qa/                             # AIQualityHarness runtime QA specs
   │  ├─ runtime/                        # Execution runtime core
   │  │  ├─ assets/                      # AssetIndexedDb, ProviderMediaCache
   │  │  ├─ executors/                   # 21 registered NodeExecutors (executors/index.ts)
   │  │  ├─ image/                       # ImageArtifactStore (IndexedDB image-idb:)
   │  │  ├─ post/                        # BrowserStitchEngine, OfflineStitchEngine, MasterAudioMixer, MasterLoudness, MasterDelivery
   │  │  ├─ stitch/                      # StitchArtifactStore (IndexedDB stitch-idb:)
   │  │  └─ GraphPlanner.ts / GraphValidator.ts / CacheStore.ts / PollManager.ts / WorkflowRuntime.ts / ...
   │  ├─ shared/                         # Browser-free contracts, bridge types, graph-rules, security, secretStore, sync/
   │  ├─ types/                          # Shared TypeScript domain definitions
   │  └─ ui/
   │     ├─ components/                  # DeveloperModeToggle
   │     ├─ sidepanel/                   # Chrome Side Panel UI & controller
   │     ├─ studio/                      # Full-page React Flow Studio, FloatingCopilotDock, NodeLibrary, MediaLibrary, TemplatesModal, SettingsModal*, persistence/run mode
   │     ├─ styles/                      # Layered CSS design system (01-tokens .. 07-director-extensions)
   │     └─ watermark/                   # Standalone local image/video watermark remover page
   ├─ tests/
   │  ├─ unit/                           # Vitest unit & component tests (node + happy-dom)
   │  ├─ browser/                        # Opt-in live browser verification scripts
   │  └─ ...                             # Integration, fixtures, mocks, UI audit & Python tooling
   ├─ docs/                              # Package docs, live QA reports & API notes
   ├─ package.json
   ├─ tsconfig*.json
   ├─ vite.config.ts
   └─ vitest.config.ts
```

## Dependency Direction

```text
Studio / Sidepanel UI (src/ui/)
        │
        ├──▶ AI Director OS (src/agent/) ──▶ Canvas Mutations + Approval Gates
        │
        ▼
Workflow Runtime & Engine (src/runtime/, src/engine/)
        │
        ├──▶ Local Processors (WebCodecs / Mediabunny / Watermark IDB)
        │
        ▼
Provider Adapters (src/adapters/)
        │
        ▼
chrome.runtime Bridge (src/shared/bridge.ts)
        │
        ▼
MV3 Service Worker (src/background/) ◀──▶ Content Script (public/content/) ◀──▶ Google Flow Tab
```

## Core Architectural Rules

1. **No raw provider calls or secrets in React UI**: UI components and workflow persistence must never read/store cookies, OAuth bearer tokens, reCAPTCHA payloads, or transient signed CDN URLs (`workflowPersistence.ts` schema `v5`).
2. **Project Gate fail-closed**: Canvas mutations and runtime execution stay locked until Google account connection, Flow tab readiness, and active `projectId` match.
3. **Every active leaf branch runs (`GraphPlanner.executionScope`)**: Only unconnected `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`) are treated as disconnected; active processing leaves (`videoUpscale`, `videoLastFrame`, `extend`, `t2v`, `i2v`, `download`, etc.) execute concurrently/topologically rather than being skipped (`skipped`).
4. **Removed legacy UI clutter**: `preview` (`Xem trước`) and `sceneGroup` nodes are removed (`videoLastFrame` renders its extracted preview directly via `isMediaHolder: true`), and `Hồ sơ` / `QC` left-dock panels are removed from Studio UI (`main.tsx` dock keeps **Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**). Film Bible, Visual QC, and Master Delivery remain internal AI Director tools.
5. **19 Visible Palette Nodes / 21 Runtime Executors**: `src/runtime/executors/index.ts` registers 21 executors (`RUNTIME_SUPPORTED_KINDS`), while `src/ui/studio/model.ts` filters out unimplemented experimental/legacy kinds and `HIDDEN_NEW_WORKFLOW_KINDS` (`uploadImage`, `mediaInput`), exposing 19 runnable node kinds in `NodeLibrary.tsx`.
6. **Self-contained script injection**: Functions passed to `chrome.scripting.executeScript({ func })` (such as `flowOnboardingDismiss.ts`) must remain 100% self-contained with zero outer-scope imports or variables.
