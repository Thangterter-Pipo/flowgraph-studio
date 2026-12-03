# FlowGraph Real Runtime — Capability Matrix

> **Last reconciled:** `2026-12-02` against [`flowgraph-extension/src/ui/studio/capabilities.ts`](../flowgraph-extension/src/ui/studio/capabilities.ts), [`flowgraph-extension/src/runtime/executors/index.ts`](../flowgraph-extension/src/runtime/executors/index.ts), [`flowgraph-extension/src/ui/studio/model.ts`](../flowgraph-extension/src/ui/studio/model.ts), and [`flowgraph-extension/src/ui/studio/NodeLibrary.tsx`](../flowgraph-extension/src/ui/studio/NodeLibrary.tsx).
>
> **Historical baseline (2026-09-05 / FG-1603):** Initial live sync and core V1 pipeline verification used project `00000000-0000-4000-8000-000000000000` (sanitized) with evidence under `flowgraph-extension/evidence/`. Later November–December 2026 updates expanded runtime nodes to **21 registered executors** (**19 visible in Palette**), added local WebCodecs/watermark tools, removed `preview` and `sceneGroup`, and kept `imageUpscale` fail-closed.

## 1. Current Capability Matrix (v0.1.4)

| Kind | Category / Visibility | Maturity (`capabilities.ts`) | Executor | Adapter / Route | Notes |
|---|---|---|---|---|---|
| `prompt` | Palette · Đầu vào | `LOCAL_UTILITY` | ✅ | – | Local text prompt output |
| `imageInput` | Palette · Đầu vào | `RUNTIME_VERIFIED` | ✅ | – | Injects project image / uploaded local image ID into graph |
| `videoInput` | Palette · Đầu vào | `RUNTIME_VERIFIED` | ✅ | – | Injects project video / local `stitch-idb:` artifact into graph |
| `gemini` | Palette · AI & Tăng cường | `LOCAL_UTILITY` / `RUNTIME_VERIFIED` | ✅ | ✅ | Rewrites/enhances prompt via configured Gemini / AI Gateway (`GatewayGeminiAdapter`) |
| `t2i` | Palette · Ảnh | `RUNTIME_VERIFIED` | ✅ | ✅ | Real Google Flow image generation (batch RPC & Flow UI fallback); supports x1 and x2–x4 `IMAGE_LIST` with strict `as29s` membership validation |
| `imageSelect` | Palette · Ảnh | `RUNTIME_LOCAL` | ✅ | – | Zero-based image selector from T2I `IMAGE_LIST` batch output |
| `imageWatermarkRemove` | Palette · Ảnh | `RUNTIME_LOCAL` | ✅ | ✅ | Reverse-alpha Gemini watermark restoration → `image-idb:` PNG (0 credits) |
| `imageUpscale` | Palette · Ảnh (`Thử nghiệm`) | `RUNTIME_PARTIAL` (`BLOCKED`) | ✅ | ✅ | Intentionally fail-closed in `selectUpscaleDownload` pending exact action-to-download attribution |
| `storyboardSplit` | Palette · Ảnh | `RUNTIME_LOCAL` | ✅ | – | Splits 3x3 / 2x2 storyboard grid images into individual shot outputs |
| `t2v` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Google Flow Batch RPC & Flow UI VIDEO generation (`Veo 3.1` / `Omni 1.2 Flash`) |
| `i2v` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Exact upstream `IMAGE` `mediaId` binding (`startImage`) |
| `interpolation` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Exact Start + End image frame interpolation |
| `reference` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Ordered `referenceImages[].mediaId` conditioning |
| `extend` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Extend Forward / Edit Video via `videoInput.mediaId` |
| `videoWatermarkRemove` | Palette · Video | `RUNTIME_LOCAL` | ✅ | ✅ | Local FDnCNN/ONNX visible watermark removal → `stitch-idb:` MP4 (0 credits) |
| `videoUpscale` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Live 1080p upscale verified (`stitch-idb:` + playback); 4K gated by Flow account entitlement |
| `videoLastFrame` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | ✅ | Decodes last video frame, uploads JPEG to Flow project, and renders inline preview (`isMediaHolder: true`) |
| `videoConcat` | Palette · Video | `RUNTIME_VERIFIED` | ✅ | – | Client-side offline WebCodecs + `mediabunny` 1.65.0 stitcher (`cut` / `crossfade`) |
| `download` | Palette · Đầu ra | `RUNTIME_VERIFIED` | ✅ | ✅ | Exact media resolution & `chrome.downloads` delivery |
| `uploadImage` | Hidden (`HIDDEN_NEW_WORKFLOW_KINDS`) | `RUNTIME_VERIFIED` | ✅ | ✅ | Internal/legacy upload executor (hidden from new-node palette) |
| `mediaInput` | Hidden (`HIDDEN_NEW_WORKFLOW_KINDS`) | `RUNTIME_VERIFIED` | ✅ | – | Internal/legacy project media injector (hidden from new-node palette) |
| `imageTransform` | Schema-only (filtered from Palette) | `RUNTIME_PARTIAL` | – | – | Shape partially explored; no registered executor |
| `cancelGeneration` | Schema-only (filtered from Palette) | `RUNTIME_PARTIAL` | – | ✅ | Provider returns `FAILED_PRECONDITION` on terminal jobs |
| `creationAgent` | Schema-only (filtered from Palette) | `RUNTIME_PARTIAL` | – | – | Documented SSE surface; not part of Studio DAG runtime |
| `likenessCheck`, `likenessList`, `characterAssign` | Schema-only (filtered from Palette) | `RUNTIME_VERIFIED` / `UI_ONLY` | – | – | Adapter/doc definitions exist; no standalone Studio DAG executor |
| `condition`, `delay`, `note` | Schema-only (filtered from Palette) | `LOCAL_UTILITY` / `UI_ONLY` | – | – | Unregistered local logic/annotation types (blocked cleanly if submitted without executor) |
| `audioInput` | Ports-only placeholder | `COMING_SOON` | – | – | Disabled placeholder port; no Flow audio ingest executor |

### Removed Legacy Node Kinds
- **`preview` (`Xem trước`)**: Removed (`2026-12-01`). Extracted previews render directly inside `videoLastFrame` and generating nodes; `workflowPersistence.ts` (`WORKFLOW_SCHEMA_VERSION = 5`) automatically splices legacy `preview` nodes on load.
- **`sceneGroup`**: Removed (`2026-11-27`, commit `1d07446b`) to simplify storyboard templates and node wiring.

---

## 2. Classification Definitions & Invariants

- **`RUNTIME_VERIFIED`**: Executor + adapter/local engine implemented and backed by real observed execution artifacts (while remembering live Flow calls still depend on active account session, quota, and provider UI stability).
- **`RUNTIME_LOCAL`**: Implemented and verified locally inside Chrome/IndexedDB (`0` Flow credits used).
- **`LOCAL_UTILITY`**: Utility/prompt transform with no direct Google Flow media generation call.
- **`RUNTIME_PARTIAL`**: Endpoint or executor is partially wired, blocked fail-closed (like `imageUpscale`), or constrained by provider rules.
- **`UI_ONLY` / `COMING_SOON`**: Schema/port definition only without an enabled `NodeExecutor`. Run validation fails closed with `UNSUPPORTED_NODE` before any provider request is issued.

**Core runtime invariants:**
1. **Honest failure over fake success**: Every missing executor, cross-project mismatch, missing upstream `mediaId`, or unattributed download fails closed.
2. **All active leaf branches execute (`GraphPlanner.executionScope`)**: Only unconnected `PASSIVE_LEAF_KINDS` (`note`, `prompt`, `imageInput`, `videoInput`, `mediaInput`, `imageSelect`) are excluded as `disconnected`. Any active branch leaf (e.g., `videoUpscale`, `videoLastFrame`, `download`) runs automatically.
3. **Fail-closed Project Gate**: Canvas actions lock within ~1s whenever the Google Flow tab leaves the bound project, logs out, or switches project.
