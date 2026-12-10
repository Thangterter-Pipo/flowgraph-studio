# Workflow Studio (`src/ui/studio/`)

> **Status (`2026-12-05`, commit `63071b85`):** Full-page Chrome Extension node workflow editor (`studio.html` → [`main.tsx`](main.tsx)) built with React 18 and `@xyflow/react` 12 for Google Flow (`v0.1.4`).

---

## Core Workspace Architecture

- **Project Gate ([`ProjectGate.tsx`](ProjectGate.tsx), [`useStudioConnection.ts`](useStudioConnection.ts))**: Locks the canvas and execution controls fail-closed until Google Account auth, Google Flow tab readiness, and active `projectId` match.
- **Minimal 6-Item Left Navigation Dock ([`main.tsx`](main.tsx))**:
  1. **Node** ([`NodeLibrary.tsx`](NodeLibrary.tsx)) — categorized draggable node sidebar with `⌘K`/`Ctrl+K` search and `Tất cả` / `Ảnh` / `Video` filter pills (`Tiện ích` filter pill currently disabled).
  2. **Media** ([`MediaLibrary.tsx`](MediaLibrary.tsx)) — verified active-project images/videos and local uploads.
  3. **Mẫu** ([`TemplatesModal.tsx`](TemplatesModal.tsx), [`AiSkillsPanel.tsx`](AiSkillsPanel.tsx)) — built-in & custom templates, variable forms, and AI Skills / Director Profile (`SOUL.md`, `IDENTITY.md`, `USER.md`) manager.
  4. **Xóa WM** ([`watermark.html`](../../../watermark.html), [`src/ui/watermark/main.ts`](../watermark/main.ts)) — local 100% client-side image/video watermark remover (PSF Subpixel Reverse-Alpha + offline ROI PatchMatch brush + FDnCNN video).
  5. **Nhật ký** ([`DebugLogDrawer.tsx`](DebugLogDrawer.tsx)) — runtime diagnostics and run history.
  6. **Cài đặt** ([`SettingsModal.tsx`](SettingsModal.tsx), [`SettingsModalDialog.tsx`](SettingsModalDialog.tsx)) — theme, AI Gateway / 9Router & Codex image model settings, Full Autopilot toggle, and default aspect/model preferences.
  - Legacy `preview`, `sceneGroup`, `Hồ sơ` (`FilmBiblePanel`), and `QC` (`VisualQcPanel`) panels have been removed from the Studio dock; Film Bible and Visual QC operate internally via AI Director tools.
- **Canvas Utilities**: Undo/redo, auto-layout ([`autoLayout.ts`](autoLayout.ts)), fit-view, keyboard shortcuts ([`canvasKeyboard.ts`](canvasKeyboard.ts)), obstacle-avoiding edges ([`AvoidObstacleEdge.tsx`](AvoidObstacleEdge.tsx)), compatible-node quick-connect menu ([`CompatibleNodesMenu.tsx`](nodes/base/CompatibleNodesMenu.tsx), [`spawnAndConnect.ts`](spawnAndConnect.ts)), and live AI Director canvas activity indicator ([`CanvasDirectorActivity.tsx`](CanvasDirectorActivity.tsx)).

---

## Node UI & Connection Contracts

- **Sidebar vs Palette vs Executors ([`model.ts`](model.ts), [`NodeLibrary.tsx`](NodeLibrary.tsx), [`capabilities.ts`](capabilities.ts))**:
  - `21` runtime executors (`RUNTIME_SUPPORTED_KINDS`), `19` specs in `palette` (`uploadImage` and `mediaInput` hidden from new-node palette), and **`17` visible sidebar nodes** in `NodeLibrary.tsx` (`imageWatermarkRemove` is visible under `ẢNH`; `reference` and `videoWatermarkRemove` remain runnable executors for existing/tool-built workflows while omitted from default sidebar categories).
- **Unified I2V / Reference Node (`i2v`)**:
  - Single video generation node supporting mutually exclusive **Start** frame (`image`, 1 image) XOR **Ref** (`references`, 1–3 images) plus **Prompt**, dropping the legacy `reference` `Char` port. Enforced consistently in [`ports.ts`](ports.ts), [`WorkflowNode.tsx`](WorkflowNode.tsx), `GraphValidator`, and `ImageToVideoExecutor`.
- **Storyboard 9-Grid (`storyboardSplit`)**:
  - Restored in `NodeLibrary.tsx` under `ẢNH`.
  - [`ports.ts`](ports.ts) (`checkNodeConnectionSemantics`) enforces **mandatory `Image Upscale (4K)` upstream** (`STORYBOARD_REQUIRES_UPSCALE`: `T2I → Image Upscale 4K → Storyboard Split`) so sliced panels stay sharp.
  - [`WorkflowNode.tsx`](WorkflowNode.tsx) renders an inline **3×3 (or 2×2) shot preview grid** (`result.shotPreviews`) directly on the node card with `#1`–`#9` shot index badges (`SafeImage` backed by `mediaId` + `projectId`), alongside grid format selector (`3x3` / `2x2`) and automatic gutter/border trimming (`cleanBorders`).
- **Shared Semantic & Media-Provenance Guards ([`ports.ts`](ports.ts))**:
  - `checkNodeConnectionSemantics()` is the single source of truth shared by canvas drag-connect, `CompatibleNodesMenu`, `spawnAndConnect`, `GraphValidator`, and AI Director tools (`VIDEO_UPSCALE_REQUIRES_FLOW_CLIP`, `EXTEND_REQUIRES_FLOW_CLIP`, `IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE`, `STORYBOARD_REQUIRES_UPSCALE`).

---

## Pro Built-in & Custom Templates

- **11 Built-in Templates (8 new Pro `tpl-pro-*` + 3 Film/Cooking Builders)** ([`workflowTemplates.ts`](workflowTemplates.ts)):
  - [`builtinTemplates/characterAndShortTemplates.ts`](builtinTemplates/characterAndShortTemplates.ts) (5): `Character Bible Sheet 4K (Hero + Turnaround + Biểu cảm)`, `Nhân vật đồng nhất qua 3 cảnh`, `Product Hero 8s`, `Cinematic Establishing Shot 8s`, `Before/After Morph 8s (Start → End Frame)`.
  - [`builtinTemplates/productionWorkflowTemplates.ts`](builtinTemplates/productionWorkflowTemplates.ts) (6): `Phim Storyboard 9 ô · 72s (Upscale 4K)`, `Hội thoại hai nhân vật · 16s (Ref + Extend)`, `Quảng cáo UGC dọc · 32s (Hook–Problem–Solution–CTA)`, `Hổ Máy — Trái Tim Rừng Neon · 60s` ([`ProfessionalFilmWorkflow.ts`](ProfessionalFilmWorkflow.ts)), plus 2 vertical 9:16 `Cooking Shorts` workflows ([`CookingShortsWorkflow.ts`](CookingShortsWorkflow.ts)).
  - Aligned with Google Flow rules: mandatory `Image Upscale 4K` before `storyboardSplit`, Extend/Upscale strictly before `Stitch`, mutually exclusive `i2v` Start vs Ref, and neutral placeholder cards (zero legacy stock preview art).
- **Custom Templates & Auto-Captured Canvas Previews** ([`customTemplateStorage.ts`](customTemplateStorage.ts), [`templatePreviewMedia.ts`](templatePreviewMedia.ts)):
  - Persisted under `flowgraph.customTemplates.v1` with `sanitizeTemplateNodes()` stripping transient URLs, `mediaId`, `projectId`, and receipts.
  - `captureAndPersistCanvasPreview()` captures real rendered canvas images or video poster frames (downscaled to max `960px` image / `640px` poster) into IndexedDB (`idb:tpl-preview:...`) instead of stock thumbnails, and `inferDurationFormulaFromNodes()` derives duration formulas automatically.

---

## Execution Safety & Bounded Credit Rerun Confirm Modal

- **Run Modes & Preflight ([`RunModeControl.tsx`](RunModeControl.tsx), [`workflowRunMode.ts`](workflowRunMode.ts), [`runWorkflowExecution.ts`](runWorkflowExecution.ts), [`runGenerationGuard.ts`](runGenerationGuard.ts))**:
  - Supports `continue`, `restart`, and `keyframes` run modes with `buildRunModePlan()`, local IndexedDB receipt verification (`verifyReceiptLocalArtifacts()`), and semantic mutation locking while a run is active (`filterNodeChangesDuringRun`, `filterEdgeChangesDuringRun`).
- **Bounded Credit Rerun Confirm Modal ([`main.tsx`](main.tsx), [`../styles/03-canvas-nodes.css`](../styles/03-canvas-nodes.css))**:
  - Before a cache-bypassing rerun that may spend credits, the confirmation modal shows the exact total step count, renders up to **20 node title chips** (`.experimental-rerun-chip`) inside a bounded scrollable container (`.experimental-rerun-list`) plus a `+{hiddenCount} bước khác` overflow chip, and caps dialog height so `Hủy` / `Xác nhận chạy lại` buttons never overflow off-screen on large multi-scene graphs.
  - Generic destructive/warning prompts use [`ConfirmDialog.tsx`](ConfirmDialog.tsx) (portal `alertdialog`, focus restoration, IME-safe `Escape` handling).

---

## Workflow Persistence & `localStorage` Quota Guard

- **Schema `v5` ([`workflowPersistence.ts`](workflowPersistence.ts))**:
  - `WORKFLOW_SCHEMA_VERSION = 5`: project-scoped keys (`flowgraph.workflow.v1.<projectId>.<workflowId>`), forward-migration of v1–v4 workflows (splicing legacy `preview` nodes, resetting stale `'skipped'` statuses), and automatic backup of unreadable payloads to `flowgraph.workflow.corrupted.v1`.
  - **Persistence Guard (`nodesForPersistence`)**: Prevents `localStorage` 5 MB quota overflow by never inlining IndexedDB-backed media (`local-*`, `dropped-*`, `local-vid-*`) or `data:` URLs larger than `120,000` characters (`MAX_INLINE_LOCAL_DATA_URL_CHARS`), stripping all transient CDN/signed URL keys and `shotPreviews[].previewUrl`, and retrying with all inline `data:` URLs stripped if `QuotaExceededError` occurs.

---

## AI Director Dock ([`FloatingCopilotDock.tsx`](FloatingCopilotDock.tsx))

- Docked copilot panel with live streaming execution trace ([`DirectorExecutionTrace.tsx`](DirectorExecutionTrace.tsx), [`DirectorChatContent.tsx`](DirectorChatContent.tsx), [`useDirectorStream.ts`](useDirectorStream.ts)), Full Autopilot toggle, `/` skill autocomplete, `@` template mention autocomplete, 4-way media ingestion (DOCX / clipboard HTML+RTF+files / file picker / drag-and-drop; up to 16 images), inline chat image thumbnails (stripped before `localStorage` save), immediate composer chip clearing on send, cross-turn image retention for `import_chat_image`, and explicit approval cards.

---

## Modular Styles (`src/ui/styles/`)

[`src/ui/theme.css`](../theme.css) establishes explicit CSS cascade layers (`@layer tokens, base, layout, components, utilities;`) importing 7 ordered modules under `src/ui/styles/`:

1. [`01-tokens.css`](../styles/01-tokens.css) — canonical design tokens & base primitives (`modern-minimal-dark` / `modern-minimal-light`)
2. [`02-studio-layout.css`](../styles/02-studio-layout.css) — topbar, nav dock, sidebar, and workspace shell layout
3. [`03-canvas-nodes.css`](../styles/03-canvas-nodes.css) — React Flow canvas, edge hover lighting, node cards, and bounded rerun confirm modal
4. [`04-film-and-modals.css`](../styles/04-film-and-modals.css) — film controls, modal dialogs, and drawers
5. [`05-themes-and-media-v2.css`](../styles/05-themes-and-media-v2.css) — dark/light theme overrides and media v2 styling
6. [`06-color-system.css`](../styles/06-color-system.css) — semantic color tokens and state-driven UX hardening
7. [`07-director-extensions.css`](../styles/07-director-extensions.css) — real-layout Copilot dock, trace cards, and composer extensions

Studio-local sheets (`xyflow-layer.css`, `professional-workspace.css`, `studio-motion.css`, `flowgraph-light.css`, `copilotCompact.css`, `directorChatSurface.css`, `museComposerSkin.css`, `librarySkills.css`) layer feature-specific styling cleanly on top.
