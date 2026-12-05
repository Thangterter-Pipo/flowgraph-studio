# FlowGraph Director OS — Implementation Reference

> **Status (`2026-12-05`, commit `63071b85`):** Active production AI Director subsystem inside `flowgraph-extension` (`v0.1.4`). Originally landed on `2026-11-14` as a modular prompt + deterministic video DAG planner and subsequently expanded with autonomous Visual QC, selective repair, production memory checkpoints, SSE idle-timeout streaming, Director/DOP self-review, template `@` mentions & CRUD, 9Router/Codex SSE reference image generation, 4-way chat image ingestion, and Full Autopilot controls.

No separate video rendering provider was added; Google Flow remains the upstream generator, with optional AI Gateway image generation (`generate_reference_image`) and local browser post-processing (`videoConcat`, `storyboardSplit`, watermark removal, normalized WebM master export).

---

## Core Architecture

### 1. System Prompt, Profiles & Skill Composition
- [`src/agent/core/SYSTEM.ts`](../src/agent/core/SYSTEM.ts): `CORE_SYSTEM` and `CORE_RULES` define immutable execution rules, Vietnamese communication guidelines, short confirmation authorization (`ok`, `ok chốt`, `chốt`, `duyệt`, `đồng ý`, `triển khai`, `áp dụng`, `làm đi`), declarative reconciliation (`reconcile` / `replace` / `append`), cross-episode Stitch & continuity chaining (`existing:<stitchNodeId>`, `existing:<anchorId>`, `videoLastFrame`), mandatory `Image Upscale (4K)` before `storyboardSplit`, surgical blurry-reference reconstruction (`uploadImage → t2i.references`), and the open-ended self-review loop.
- [`src/agent/skills/registry.ts`](../src/agent/skills/registry.ts): **18 versioned core skills** (`1.0.0`) organized across 5 departments:
  - `creative` (3): `intent-analysis`, `screenwriting`, `storytelling`
  - `pre-production` (2): `character-consistency`, `shot-planning`
  - `production` (4): `cinematography`, `motion-continuity`, `prompt-engineering`, `model-selection`
  - `post-production` (3): `transition-planning`, `audio-design`, `master-delivery`
  - `engineering` (6): `workflow-planning`, `graph-compilation`, `graph-validation`, `quality-control`, `error-diagnosis`, `self-healing`
- [`src/agent/context/ContextComposer.ts`](../src/agent/context/ContextComposer.ts): Composes `CORE_SYSTEM`, `CORE_RULES`, live Director Profile (`SOUL.md`, `IDENTITY.md`, `USER.md` via [`DirectorProfileStore.ts`](../src/agent/context/DirectorProfileStore.ts), up to `3,500` chars/doc, redacted and subordinate to immutable rules), slash-pinned skills ([`slashSkills.ts`](../src/agent/skills/slashSkills.ts)), route-selected core skills (cumulative budget `MAX_SKILL_CHARS = 21,000` characters per request), matching custom skills ([`CustomSkillStore.ts`](../src/agent/skills/CustomSkillStore.ts)), and Universal Story DNA summaries ([`UniversalStoryEngine.ts`](../src/agent/story/UniversalStoryEngine.ts)).
- [`src/agent/skills/GitHubSkillImporter.ts`](../src/agent/skills/GitHubSkillImporter.ts) & [`src/agent/youtube/YoutubeVideoAnalyzer.ts`](../src/agent/youtube/YoutubeVideoAnalyzer.ts) / [`YoutubeRemakeBridge.ts`](../src/agent/youtube/YoutubeRemakeBridge.ts): Inspects/imports video-making GitHub skills into `custom:*` and evaluates YouTube remake feasibility (`CAN_BUILD` / `PARTIAL_BUILD` / `CANNOT_BUILD`) with local shot breakdown or storyboard fallback.

### 2. Intent Routing, Tool Scoping & Agent Loop
- [`src/agent/router/IntentRouter.ts`](../src/agent/router/IntentRouter.ts): Advisory local router classifying prompts into 5 routes (`chat`, `production`, `inspect`, `execute`, `repair`). Includes Vietnamese-aware `isExplicitNoRenderPrompt()` (distinguishing `"đừng render"` from `"dùng render"` and status remarks like `"chưa render xong"`) and short confirmation routing (`ok chốt`, `duyệt`, `triển khai`, `áp dụng`, `làm đi`, `proceed`, `approved`, etc.) straight to `production`.
- [`src/agent/router/toolScoping.ts`](../src/agent/router/toolScoping.ts): Scopes active tools per route (`READ_ONLY_CORE`, `QC_READ_TOOLS`, `QC_INSPECT_TOOLS`, `QC_ACTIVE_TOOLS`, `MASTER_TOOLS`, `GRAPH_EDIT_TOOLS`, `BUILD_TOOLS`, `RENDER_TOOLS`), unlocking `import_chat_image` and QC read tools whenever media attachments are present (or retained in session). In Full Autopilot mode, all 44 tools are unlocked.
- [`src/agent/FlowGraphAgent.ts`](../src/agent/FlowGraphAgent.ts) & [`src/agent/CompletionGate.ts`](../src/agent/CompletionGate.ts): Multi-turn orchestration loop (`maxTurns` capped at 80; FloatingCopilotDock passes `28` in Autopilot vs `20` standard), deterministic explicit master sign-off bypass (`explicitMasterSignoff`), truncated-JSON refusal (`finishReason === 'length'`), post-mutation `validate_graph` enforcement, and `builtGraphIdentity` drift detection.

### 3. Modular Tool Surface (44 Tools)
Defined across [`src/agent/FlowGraphAgentTools.ts`](../src/agent/FlowGraphAgentTools.ts) and 5 modular definition modules under `src/agent/tools/`:

| Module | Count | Tools |
|---|:---:|---|
| [`src/agent/tools/graphTools.ts`](../src/agent/tools/graphTools.ts) | 15 | `plan_video_workflow`, `build_planned_video`, `get_available_nodes`, `get_current_graph`, `build_workflow`, `add_node`, `import_chat_image`, `generate_reference_image`, `update_node_config`, `connect_nodes`, `disconnect_edge`, `remove_node`, `clear_canvas`, `auto_layout`, `validate_graph` |
| [`src/agent/tools/bibleTools.ts`](../src/agent/tools/bibleTools.ts) | 15 | `get_production_state`, `load_director_skills`, `get_film_bible`, `update_film_bible`, `list_custom_skills`, `list_workflow_templates`, `inspect_workflow_template`, `save_workflow_template`, `update_workflow_template`, `delete_workflow_template`, `save_custom_skill`, `import_github_skill`, `analyze_youtube_video`, `save_story_dna`, `clone_story_variation` |
| [`src/agent/tools/qcRepairTools.ts`](../src/agent/tools/qcRepairTools.ts) | 6 | `get_quality_action_plan`, `run_autonomous_qc`, `plan_selective_repair`, `apply_selective_repair`, `get_qc_repair_plan`, `get_visual_qc_report` |
| [`src/agent/tools/masterTools.ts`](../src/agent/tools/masterTools.ts) | 4 | `get_master_sources`, `prepare_master`, `verify_master`, `download_master` |
| [`src/agent/tools/renderTools.ts`](../src/agent/tools/renderTools.ts) | 4 | `request_render_approval`, `trigger_render`, `get_run_status`, `cancel_render` |

### 4. Deterministic Video Planner & Pre-Commit Self-Review Loop
- Planner pipeline under `src/agent/planner/`: [`videoIntentSchema.ts`](../src/agent/planner/videoIntentSchema.ts), [`workflowIntentParser.ts`](../src/agent/planner/workflowIntentParser.ts), [`CapabilityResolver.ts`](../src/agent/planner/CapabilityResolver.ts), [`PromptCompiler.ts`](../src/agent/planner/PromptCompiler.ts), and [`WorkflowPlanner.ts`](../src/agent/planner/WorkflowPlanner.ts), plus atomic graph validation helpers in [`DirectorWorkflowArchitect.ts`](../src/agent/DirectorWorkflowArchitect.ts).
- Supports Character DNA look-dev + Voice Bible + `anchorMode`, dialogue speaker lip-sync locks, spatial anchors, strategies (`t2v`, `keyframe_i2v`, `reference`, `extend`, continuous `videoLastFrame → i2v`, `interpolation`), and Google Flow quality warnings (`CONFLICTING_LIGHTING_WEATHER`, `MULTI_CAMERA_MOVE_IN_SHOT`, `ABSTRACT_BUZZWORD_OVERLOAD`, etc.).
- **Bounded Pre-Commit Self-Review Loop** (`FlowGraphAgentTools.ts`): `plan_video_workflow` tracks `planPassCount` (up to 3 total passes / max 2 refinement passes at 0 credits) and classifies actionable warnings via `classifyActionablePlanWarnings()`. When `selfReviewRequired` is true, the Director critiques and refines the draft across 5 cinema pillars (hook/emotional arc, Character DNA & continuity, shot-scale/camera variety & pacing, lip-sync/voice/diegetic audio hygiene, transition seams) before atomic application via `build_planned_video` + `validate_graph`.

### 5. SSE Streaming & Timeout Semantics
- [`src/agent/directorStreaming.ts`](../src/agent/directorStreaming.ts): Direct extension-page `fetchDirectorStream()` (allowing clean HTTP body cancellation on abort) + strict `parseChatSSE()` parser (`MAX_BYTES = 4 MiB`, up to 40 tool slots, `200,000`-char tool argument limit).
- **Idle Activity Timeout vs Total Cap**:
  - `DIRECTOR_STREAM_IDLE_TIMEOUT_MS = 180_000` (180 seconds): resets on HTTP headers and on every streamed byte chunk via `onActivity()`.
  - `DIRECTOR_STREAM_MAX_TOTAL_MS = 600_000` (600 seconds / 10 minutes): hard upper bound for a single streaming completion.
- **Distinct Error Codes**:
  - Timeout while user has not cancelled surfaces `AI_STREAM_TIMEOUT` (with distinct Vietnamese recovery messages for idle stall vs total cap).
  - User/signal cancellation surfaces `EVAL_SSE_ABORTED`.
  - Protocol/truncation anomalies fail closed with `EVAL_SSE_*` codes (`EVAL_SSE_INVALID_JSON`, `EVAL_SSE_INCOMPLETE`, `EVAL_SSE_FINISH_MISMATCH`, `EVAL_SSE_TOOL_ARGUMENTS`, `EVAL_SSE_BYTE_LIMIT`) rather than executing partial tool JSON.
  - Live stream snapshots use `previewFields()` to expose only safe structural metadata (`kind`, `mode`, `nodeCount`, `edgeCount`, etc.), redacting raw prompts, credentials, and URLs.

### 6. Template `@` Mentions & CRUD
- [`src/agent/templates/templateMentions.ts`](../src/agent/templates/templateMentions.ts): Provides `@templateId` query detection (`findActiveTemplateQuery`), accent-folded ranked filtering (`filterTemplateMentionOptions`, prioritizing custom templates on ties), selection insertion, and automatic expansion (`expandTemplateMentionsForDirector`) into `[TEMPLATE_MENTION — GOOGLE FLOW]` prompt context directing `inspect_workflow_template(templateId)`.
- Template CRUD tools in [`bibleTools.ts`](../src/agent/tools/bibleTools.ts) (`list_workflow_templates`, `inspect_workflow_template`, `save_workflow_template`, `update_workflow_template`, `delete_workflow_template`) inspect editable config vs content slots, sanitize runtime URLs/media IDs, infer default variable values from Film Bible/canvas, and protect built-in templates from modification or deletion (`BUILTIN_TEMPLATE_PROTECTED`).

### 7. 9Router & Codex SSE Reference Image Generation
- [`src/agent/gatewayImageClient.ts`](../src/agent/gatewayImageClient.ts): Supports both standard OpenAI-compatible `/v1/images/generations` JSON (`response_format: 'b64_json'`) and Codex image models (`cx/*`, `codex/*`; presets in `CODEX_IMAGE_MODEL_PRESETS`) requesting `Accept: text/event-stream` and parsing SSE `data:` frames via `parseSseOrJsonImagePayload()`.
- Model discovery (`fetchGatewayImageModels`) queries `GET /v1/models/image` (9Router primary) with fallback to filtered `GET /v1/models`. Requests route via `FLOWGRAPH_PROXY_FETCH` when running in Chrome or direct `fetch`.
- `generate_reference_image` (`FlowGraphAgentTools.ts`) requires Settings `aiRefImageSource === 'ai_gateway'` and granted host permission, saves the generated image into IndexedDB (`setMediaBlob`), creates a verified local `uploadImage` node on the canvas, and optionally wires it to `targetNodeId` / `targetHandle`.

### 8. 4-Way Chat Image Ingestion & Cross-Turn Retention
- Supported across [`FloatingCopilotDock.tsx`](../src/ui/studio/FloatingCopilotDock.tsx), [`clipboardImages.ts`](../src/agent/clipboardImages.ts), [`docxText.ts`](../src/agent/docxText.ts), and [`directorMedia.ts`](../src/agent/directorMedia.ts):
  1. **Word `.docx` upload**: `extractDocxContent()` parses `word/document.xml` text and embedded `word/media/*.{png,jpg,jpeg,webp,gif}` images in memory (up to `50 MiB` DOCX) with FNV byte-hash deduplication.
  2. **Clipboard paste**: `extractClipboardImages()` extracts direct clipboard files/items, inline HTML `<img src="data:image/...">`, and Microsoft Word Desktop RTF `{\pict ... \pngblip|\jpegblip ...}` hex payloads with byte-fingerprint deduplication, while reporting blocked `file://` image references.
  3. **File picker**: Standard file input supporting images, video, audio, and text/script documents (`TXT`/`MD`/`JSON`/`CSV`/`DOCX`).
  4. **Drag-and-drop**: Dropping media/documents directly onto the AI Director composer.
- **Limits (`DIRECTOR_MEDIA_LIMITS`)**: Up to **16 images** (`maxFiles: 16`, `maxImages: 16`, `maxFrames: 20`, `maxImageBytes: 15 MiB`), plus `maxVideos: 1` (100 MiB, sampled at 10/50/90% frames without audio) and `maxAudios: 1` (20 MiB raw / 8 MiB payload / 90s max).
- **Composer UX & Cross-Turn `import_chat_image`**: Attachment chips clear from the composer immediately on send; sent images display as inline thumbnails in the chat bubble (stripped before `localStorage` persistence while preserving sanitized filenames); `recentImageAttachmentsRef` retains up to 16 recent images across conversation turns so follow-up turns can call `import_chat_image` by `attachmentId` or 1-based `index`.

### 9. Autopilot Auto-Approval & Safety Boundaries
- Controlled by `directorFullAutopilot` in Settings / `FloatingCopilotDock.tsx`:
  - Enables all 44 tools (`maxTurns: 28`), auto-approves `render` (unless `isExplicitNoRenderPrompt(routingUserRequest)` is true) and `repair` approval prompts, and logs an audit step (`⚡ Autopilot tự động chấp thuận`).
  - Destructive `clear_canvas` **always** remains user-gated even in Full Autopilot.
- Existing references must match the current project, successful node, valid `RunReceipt`, and reusable execution signature. Stale plans are rejected (`STALE_OR_MISSING_DIRECTOR_PLAN`).

---

## Companion Director OS Specifications

- Autonomous Visual QC & selective repair: [`DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md`](DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md)
- Production memory checkpoints & Continue recovery safety: [`DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md`](DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md)
- Project-wide Quality Gate, bounded repair ledger & Master Signoff: [`DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md`](DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md)

## Historical Baseline Evidence

- Initial modular Director OS milestone (`2026-11-14`) regression log preserved at [`evidence/DIRECTOR_OS_FULL_REGRESSION_20261114.log`](../evidence/DIRECTOR_OS_FULL_REGRESSION_20261114.log). Current verification is covered by the offline Vitest regression suite (`300` test files; see [`tests/README.md`](../tests/README.md)).
