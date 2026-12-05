# FlowGraph — Gemini Watermark Integration

**Last reconciled:** `2026-12-05` (commit `63071b85`, `v0.1.4`) against [`ImageWatermarkRemoveExecutor.ts`](../src/runtime/executors/ImageWatermarkRemoveExecutor.ts), [`VideoWatermarkRemoveExecutor.ts`](../src/runtime/executors/VideoWatermarkRemoveExecutor.ts), [`src/ui/watermark/main.ts`](../src/ui/watermark/main.ts), [`watermark.html`](../watermark.html), [`copy-watermark-assets.mjs`](../scripts/copy-watermark-assets.mjs), [`watermark-postprocess.mjs`](../scripts/watermark-postprocess.mjs), [`ports.ts`](../src/ui/studio/ports.ts), and [`WorkflowNode.tsx`](../src/ui/studio/WorkflowNode.tsx).

This optional, local-only feature integrates **`@pilio/gemini-watermark-remover`** (`^1.0.46`, MIT), sourced from `https://github.com/GargantuaX/gemini-watermark-remover`. All processing runs on-device with **0 Flow credits** and zero external API calls.

---

## 1. Local Engine Packaging (`public/watermark-engine/`)

During `npm run build`, [`scripts/copy-watermark-assets.mjs`](../scripts/copy-watermark-assets.mjs) populates the gitignored `public/watermark-engine/` directory from `node_modules/@pilio/gemini-watermark-remover/dist/` and localizes presentation copy in `video-preview.html` into Vietnamese without altering the underlying algorithm or controls:

- `public/watermark-engine/video-preview.html` — localized WebCodecs/Mediabunny video processing document (used both standalone and inside the disposable iframe)
- `public/watermark-engine/video-app.js` — bundled upstream video processor & ONNX Web runner
- `public/watermark-engine/LICENSE` — upstream MIT license
- `public/watermark-engine/models/allenk-fdncnn/` — FDnCNN FP32 ONNX models (`model_core_fp32_86x74.onnx`, `model_core_fp32_104.onnx`, `model_core_fp32_200.onnx`, `onnx-manifest.json`)
- `public/watermark-engine/onnxruntime/` — ONNX Runtime Web WASM SIMD-threaded binaries (`ort-wasm-simd-threaded.{js,wasm}`, `ort-wasm-simd-threaded.asyncify.{mjs,wasm}`) plus `LICENSE`, `README.md`, and `ThirdPartyNotices.txt`

The MV3 manifest (`public/manifest.json`) includes `'wasm-unsafe-eval'` in `content_security_policy.extension_pages` so local ONNX WASM inference runs offline inside extension pages.

---

## 2. Workflow Executors (Direct Canvas Execution)

Two `RUNTIME_LOCAL` executors are registered in `src/runtime/executors/index.ts` (`RUNTIME_SUPPORTED_KINDS`) and `src/ui/studio/model.ts` (`palette`), runnable directly inside Studio workflows, templates, and AI Director graphs (note: `NodeLibrary.tsx`'s current 16-card sidebar omits them in favor of primary generation/post nodes, while graphs containing them execute normally):

### 2.1 Image Watermark Removal (`imageWatermarkRemove` — [`ImageWatermarkRemoveExecutor.ts`](../src/runtime/executors/ImageWatermarkRemoveExecutor.ts))

- **Ports & budgets:** `IMAGE` input → `IMAGE` output; max source size **`45 MB`** (`45_000_000` bytes), max resolution **`36 MP`** (`36_000_000` pixels).
- **Source acquisition:** Reads local `image-idb:` artifacts directly from `ImageArtifactStore`, fetches verified `https://` / `blob:` / `data:image/` URLs, or falls back to Flow-tab `adapter.captureImageBytes()` when cross-origin `/asb/` or authenticated CDN headers block direct fetch.
- **Processing:** Draws decoded `ImageBitmap` to Canvas 2D and calls `removeWatermarkFromImageData(original, { adaptiveMode: 'auto' })` (reverse-alpha blending restoration).
- **Confidence / non-detection fallback (preserving unchanged media):** When `!cleaned.meta.applied` (no compatible Gemini watermark validated), the executor does **not** fail the graph and does **not** fabricate a cleaned copy. Instead, it passes through the **original `mediaId` unchanged** with `watermarkStatus: 'unchanged'`, `fileName: 'original-unchanged.<ext>'`, and `watermarkReason` (surfaced on the canvas card as badge `Giữ ảnh gốc` in [`WorkflowNode.tsx`](../src/ui/studio/WorkflowNode.tsx)).
- **Cleaned output:** When `cleaned.meta.applied === true`, encodes PNG, saves a **new `image-idb:`** artifact in the active project's IndexedDB (`saveImageArtifact`), and sets `watermarkStatus: 'cleaned'`; the original asset remains untouched.

### 2.2 Video Watermark Removal (`videoWatermarkRemove` — [`VideoWatermarkRemoveExecutor.ts`](../src/runtime/executors/VideoWatermarkRemoveExecutor.ts))

- **Ports & budgets:** `VIDEO` input → `VIDEO` output; max source size **`250 MB`** (`MAX_SOURCE_BYTES = 250_000_000`), overall processing timeout **`360 s`** (`TIMEOUT_MS = 360_000`), iframe load timeout **`20 s`**, post-process metadata probe timeout **`15 s`** (`mediabunny` `Input` with HTML `<video>` fallback).
- **Source acquisition:** Loads `stitch-idb:` directly from `StitchArtifactStore`, fetches a verified playback URL (via `previewUrl` or `waitForMedia({ playbackRecovery: true })`), or falls back to Flow-editor `adapter.captureStitchVideo()` when CORS blocks direct fetch.
- **Same-origin disposable iframe & realm isolation (`processVideoWatermarkLocally`):**
  1. Mounts a hidden `1×1` same-origin `<iframe>` (`opacity: 0`, `pointer-events: none`, `aria-hidden="true"`, always removed in `finally`) pointing to `chrome.runtime.getURL('watermark-engine/video-preview.html')`.
  2. Shims `frameWin.requestAnimationFrame` / `cancelAnimationFrame` via `16 ms` `setTimeout` / `clearTimeout` so background tabs or `1px` iframes never throttle `video-app.js` frame yields.
  3. **Realm isolation:** Constructs `Blob`, `File`, `DataTransfer`, and `Event('change')` **inside the iframe's own `contentWindow` realm** (`new frame.Blob`, `new frame.File`, `new frame.DataTransfer`, `new frame.Event`) before assigning `fileInput.files` and clicking `#processBtn`. This is required because upstream Mediabunny performs realm-sensitive `instanceof File` / `instanceof Blob` checks.
  4. Polls `#downloadBtn` (`aria-disabled="false"` + `blob:` href) or `#status[data-tone="error"]`, reads the processed MP4 bytes, validates `video/mp4` and metadata, and persists a **new `stitch-idb:`** MP4 via `saveStitchArtifact()`.
- **Confidence fallback (preserving unchanged media):** When the video engine rejects due to low detection confidence or absent watermark (`/检测置信度偏低|confidence.*low|no.*watermark/i`), the executor does **not** invent a cleaned MP4 or abort the workflow — it passes through the **original input video `mediaId` unchanged** (`fileName: input.fileName || 'original-unchanged.mp4'`).

---

## 3. Standalone Extension Page (`watermark.html` + `src/ui/watermark/main.ts`)

[`watermark.html`](../watermark.html) is built as a dedicated Vite entry point (`vite.config.ts`) powered by [`src/ui/watermark/main.ts`](../src/ui/watermark/main.ts):

- **Ảnh Gemini tab:** Accepts local `PNG / JPEG / WebP / AVIF` files up to **`40 MB`** and **`36 MP`**, runs `removeWatermarkFromImageData(input, { adaptiveMode: 'auto' })`, displays Before/After comparison, reports `decisionTier` or `skipReason` without modifying unvalidated images, and downloads `*-watermark-clean.png`.
- **Video Gemini / Veo tab:** Links to `./watermark-engine/video-preview.html` so users can drop downloaded MP4/WebM files for local FDnCNN/ONNX processing and export without uploading media to any external service.
- **Studio integration note:** The Download node toolbar in [`WorkflowNode.tsx`](../src/ui/studio/WorkflowNode.tsx) exposes **Tải xuống** and **Mở**; local post-export cleanup runs either via the standalone `watermark.html` extension page (Chrome extensions cannot automatically read arbitrary local download paths) or directly inside a workflow graph using `imageWatermarkRemove` / `videoWatermarkRemove`. Source files remain unchanged.

---

## 4. Source & Media-Provenance Boundaries

- **Expired Flow URLs:** Reading older Google Flow media by `mediaId` may fail if Flow's signed URL expired or the tile is no longer accessible. Import an authorized local copy or refresh playable media; failed provider re-fetches never claim success.
- **Local artifact vs. Flow provider media:** Outputs (`image-idb:` / `stitch-idb:`) are durable project-scoped Studio artifacts, **not** Google Flow provider media IDs.
- **Unified connection guards ([`ports.ts`](../src/ui/studio/ports.ts) → `checkNodeConnectionSemantics`):**
  - `imageWatermarkRemove` cannot feed into Flow `imageUpscale` (`2K`/`4K`) — upscale **before** removing the watermark (`IMAGE_UPSCALE_REQUIRES_FLOW_IMAGE`).
  - `videoWatermarkRemove` cannot feed into Flow `videoUpscale` or `extend` — run Flow upscale/extend **before** local watermark removal (`VIDEO_UPSCALE_REQUIRES_FLOW_CLIP`, `EXTEND_REQUIRES_FLOW_CLIP`).
  - Provider generation nodes such as `i2v` require a verified Flow image upload (handled explicitly via `resolveFlowUpscaleInput` when consuming an `image-idb:` artifact).

---

## 5. Command Line (Local Files Only)

Implemented in [`scripts/watermark-postprocess.mjs`](../scripts/watermark-postprocess.mjs):

```bash
npm run watermark:remove -- --input "C:\path\to\image.webp" --json
npm run watermark:remove -- --input "C:\path\to\video.mp4" --json
npm run watermark:remove -- --input "C:\path\to\video.mp4" --output "C:\path\to\clean.mp4"
```

- Supported inputs: images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`) and videos (`.mp4`, `.webm`, `.mov`, `.m4v`).
- Output defaults to `*-watermark-clean.png` or `*-watermark-clean.mp4`; existing files and the original input **cannot be overwritten** (`flag: 'wx'`).
- Images report `applied`, `decisionTier`, or `reason` (`skipReason`) and exit with code **`2`** when skipped (`applied: false`).
- Video CLI runs with `allowLowConfidence: false`, re-encodes video tracks (retaining compatible source audio), and requires Playwright headless Chromium (`npx playwright install chromium-headless-shell` if missing).
- No automatic provider download or watermark removal occurs during normal Flow generation.

---

## 6. Scope, Limitations & Local Acceptance Evidence

- **Scope:** Targets **visible Gemini/Veo-style corner overlays** on authorized media — not invisible provenance marks such as SynthID or arbitrary third-party watermarks. Detection is not guaranteed, and high-frequency detail or corner typography may shift. Only process media you own or have permission to modify, observe applicable provider terms, and retain provenance metadata separately.
- **Historical local acceptance evidence (2026-11-11):**
  - On-canvas `imageWatermarkRemove`: `image-idb:c9f9ad66-c845-436f-88cf-5b688d35c7dc` → `image-idb:27007cc5-0b5e-4dbb-a749-ae88175fd550` (`applied=true`, `decisionTier=validated-match`, PNG downloaded).
  - On-canvas `videoWatermarkRemove`: `stitch-idb:718b521a-5062-45c9-bff7-f3a873b32303` → `stitch-idb:c5944568-4ccc-4994-aea4-1f851332a148` (1280×720 H.264, 72 frames, 3.029333 s, 142 AAC packets preserved, 1,770,416 bytes downloaded).
- **License & notices:** Upstream `@pilio/gemini-watermark-remover` is MIT-licensed. Its `LICENSE` and ONNX Runtime notices (`LICENSE`, `ThirdPartyNotices.txt`) are copied into `public/watermark-engine/` by `scripts/copy-watermark-assets.mjs` during build. Do not strip upstream copyright notices.
