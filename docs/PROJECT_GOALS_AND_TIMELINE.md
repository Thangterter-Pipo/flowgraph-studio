# FlowGraph Studio — Project Goals, Current State & Roadmap

**Updated:** 2026-12-02
**Package Version:** `0.1.4`
**Public Repository:** [`https://github.com/Thangterter-Pipo/flowgraph-studio`](https://github.com/Thangterter-Pipo/flowgraph-studio) (`PUBLIC`)

---

## 1. Project Identity & Mission

**FlowGraph Studio** is an open-source **Manifest V3 Chrome Extension** providing a **typed Visual DAG Workflow Studio + AI Director OS** around the user's authorized **Google Flow & Veo AI** session ([`flow.google.com`](https://flow.google.com/)).

Core goals:
- Turn repetitive multi-step AI image/video prompting into reusable visual workflows with typed ports and strict project isolation.
- Preserve cross-shot visual continuity (`Video Last Frame` → `Image to Video` / `Start - End Frame` / `Reference Images Video`).
- Automate DAG planning, story structuring (`Universal Story Engine`), and post-run QC/repair inside the AI Director while keeping user approval gates explicit before paid renders or destructive edits.
- Perform zero-credit client-side post-processing (`videoConcat` via WebCodecs + Mediabunny, watermark removal, storyboard splitting) directly in Chrome.

---

## 2. Delivered Milestones (`v0.1.4` as of 2026-12-02)

### Completed Architecture & Features
- **Fail-Closed Browser Integration & Onboarding Resilience**:
  - Project Gate locks canvas mutations and runs until account status, Google Flow tab readiness, and active `projectId` match.
  - Self-contained `flowOnboardingDismiss.ts` + `www.gstatic.com/*` host permission automatically advances multi-slide first-login Google Flow changelog modals and clicks `"Bắt đầu"` without ever touching consent/delete/settings dialogs.
- **21 Runtime Executors / 19 Palette Nodes**:
  - Flow provider workflows: `t2i` (scalar & x2–x4 `IMAGE_LIST` + `imageSelect`), `t2v`, `i2v`, `interpolation`, `reference`, `extend`, `videoUpscale` (1080p live verified), `videoLastFrame` (inline node preview enabled), `uploadImage`, `download`.
  - AI & local utilities: `gemini`, `imageWatermarkRemove`, `videoWatermarkRemove`, `storyboardSplit`, `videoConcat` (WebCodecs + `mediabunny` `1.65.0`), `prompt`, `imageInput`, `videoInput`, `mediaInput`.
- **Streamlined Studio UX & Schema `v5` Persistence**:
  - Minimal 5-item left dock (**Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**); removed redundant `preview`, `sceneGroup`, `Hồ sơ`, and `QC` UI panels.
  - Auto-migrates legacy workflows to `WORKFLOW_SCHEMA_VERSION = 5`.
  - All active branch leaves run in parallel (`GraphPlanner` `PASSIVE_LEAF_KINDS`).
  - **16 Built-in Workflow Templates** + user custom templates + Dark/Light themes.
  - Local verification baseline (`2026-12-02`): `npm test -- --run` passed **2,945 tests across 282 test files**, `npm run typecheck` exited `0`, and `npm run lint` exited `0` (0 errors, 450 warnings).
- **AI Director OS (`src/agent/`)**:
  - Bottom-only full-height resizable Copilot dock (`FloatingCopilotDock.tsx`).
  - 37 tool definitions, 18 core skills across 5 production departments (`/skill`), Custom Skills, GitHub skill installer, YouTube reference analyzer, `UniversalStoryEngine` (20-component DNA + batch variations), internal Film Bible, Autonomous Visual QC, Selective Repair planner, and WebM Master Delivery (`MasterDelivery`).
- **Public CI & Release Automation**:
  - GitHub Actions CI (`.github/workflows/ci.yml`: `lint`, `typecheck`, `vitest`, `build`, dist artifact upload) and tag-triggered release packaging (`.github/workflows/release.yml`).

---

## 3. Honest Current Boundaries & Known Limitations

| Area | Current State | Limitation / Next Step |
|---|---|---|
| **`imageUpscale`** | `RUNTIME_PARTIAL` (`BLOCKED`) | Intentionally blocked fail-closed in `selectUpscaleDownload` pending verified operation-to-download attribution |
| **Provider UI / Endpoint Drift** | Ongoing dependency | Google Flow UI (`flow.google.com`) and internal RPCs can change independently; requires live selector checks when Google deploys breaking changes |
| **`audioInput`, `condition`, `delay`, `note`, `creationAgent`, `imageTransform`** | Schema/placeholder only | Filtered from runnable palette or fail closed (`UNSUPPORTED_NODE`) if executed |
| **Bundle Size Advisory** | Informational warning | `FloatingCopilotDock` / Studio / Mediabunny / ONNX bundles produce Vite chunk-size advisory warnings; builds exit `0` |
| **Chrome Web Store Distribution** | Not published to CWS | Distributed via `npm run package` / GitHub Releases (`Load unpacked` in Chrome Developer Mode) |

---

## 4. Roadmap Forward

1. **Image Upscale Attribution**: Complete safe, fail-closed request-to-download byte verification for `imageUpscale` before lifting its block.
2. **Provider Resilience & Selector Maintenance**: Keep CDP/UI bindings (`flow.google.com`) resilient against future Flow frontend releases.
3. **Bundle Code-Splitting Optimization**: Further split heavy lazy chunks where practical without complicating MV3 packaging.
4. **Community Releases**: Publish tagged `v*.*.*` GitHub Releases via `.github/workflows/release.yml` for direct `.zip` onboarding.
