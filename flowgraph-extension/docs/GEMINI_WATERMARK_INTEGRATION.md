# FlowGraph — Gemini watermark post-processing

This optional feature integrates **@pilio/gemini-watermark-remover** (MIT), sourced from
https://github.com/GargantuaX/gemini-watermark-remover.

## In Studio

1. Generate/download media using the normal FlowGraph workflow.
2. On the **Download** node select **Xóa watermark**. A separate local-processing page opens.
3. **Ảnh Gemini:** choose an image; select **Xử lý ảnh**; compare source and result; download PNG.
4. **Video Gemini / Veo:** choose **Mở trình xử lý video cục bộ**, select the downloaded
   MP4/WebM file, process and download the result. The video page uses locally packaged
   WebCodecs/Mediabunny/ONNX resources. No provider API calls or Flow credits are used.

The video page is a separate post-export step: Chrome extensions cannot automatically read
the local downloaded file path, and the UI does not pretend it can. Source files remain unchanged.

## Workflow nodes (direct canvas execution)

Two local post-processing executors are registered in the Studio palette:

- **Xóa watermark ảnh** (`imageWatermarkRemove`): IMAGE input → IMAGE output.
  Applies Gemini reverse-alpha restoration and saves a **new `image-idb:`** PNG in
  the active project's IndexedDB. The image passes to Output Preview and
  Download; original pixels/ID remain unchanged. When no supported watermark
  is detected, the node fails without inventing a cleaned result.
- **Xóa watermark video** (`videoWatermarkRemove`): VIDEO input → VIDEO output.
  Uses the bundled upstream video engine in a same-origin, temporary iframe,
  performing FDnCNN processing on actual video bytes; a **new `stitch-idb:`**
  MP4 is stored per project, passed downstream to Preview and Download.
  The original MP4 is preserved, including its separate artifact identity.

Both nodes are **LOCAL** after end-to-end on-canvas verification on 2026-11-11:
`image-idb:c9f9ad66-c845-436f-88cf-5b688d35c7dc` →
`image-idb:27007cc5-0b5e-4dbb-a749-ae88175fd550` (Downloaded PNG), and
`stitch-idb:718b521a-5062-45c9-bff7-f3a873b32303` →
`stitch-idb:c5944568-4ccc-4994-aea4-1f851332a148` (Downloaded MP4).
The sources were real local copies of Flow media or a Gemini-marked source image;
no synthetic provider-generated media IDs or paid generation calls were used.

**Source boundary:** Reading older Google Flow media by `mediaId` may fail when
Google Flow's signed media URL has expired or a tile is no longer accessible.
Import/attach an authorized local source, or use a fresh playable media URL;
do not claim that a failed provider re-fetch is successfully handled. The
processed `image-idb:` / `stitch-idb:` output is a local Studio artifact,
**not a newly uploaded Google Flow provider media ID**. Provider generation nodes
such as I2V require a separate verified Flow image upload and should not treat
local artifact IDs as provider-uploaded media.

## Command line (local files only)

```bash
npm run watermark:remove -- --input "C:\\path\\to\\image.webp" --json
npm run watermark:remove -- --input "C:\\path\\to\\video.mp4" --json
npm run watermark:remove -- --input "C:\\path\\to\\video.mp4" --output "C:\\path\\to\\clean.mp4"
```

- Output defaults to `*-watermark-clean.png` or `*-watermark-clean.mp4`.
- Existing files and the original input **cannot be overwritten**.
- Images report `applied`, `decisionTier` or a `skipReason`; if no compatible watermark
  is validated, they are not falsely reported as cleaned.
- Video tracks are re-encoded by the upstream tool; source audio is retained only when
  supported. Inspect output quality and metadata before use.
- Video CLI uses an optional Playwright headless Chromium runtime. Install it with
  `npx playwright install chromium-headless-shell` if the executable is missing.
- No automatic provider download or watermark removal occurs during normal generation.

## Scope & limitations

The algorithm targets **visible Gemini/Veo-style overlays** on authorized media, not invisible
provenance marks such as SynthID or arbitrary watermarks. Detection is not guaranteed;
high-frequency detail and typography may change in the affected corner. Only process
media that you own or have permission to modify and observe applicable provider terms.
Maintain provenance metadata separately; altering pixels does not change AI origin.

## Local acceptance evidence (2026-11-11)

- Gemini image fixture: `applied=true`, `decisionTier=validated-match`; local browser
  image UI displayed both versions.
- Flow-generated MP4: source and cleaned output both 1280×720 H.264, 72 frames,
  3.029333 seconds, with 142 AAC audio packets. The bundled browser video interface
  displayed completion at 100% and downloaded a separate file.
- Build: Vite + TypeScript + extension service worker compile.

## License and source

The upstream engine is licensed under **MIT**. Its `LICENSE` and ONNX runtime
notices are copied into `public/watermark-engine/` by `scripts/copy-watermark-assets.mjs`
during the build. Do not remove upstream copyright notices.
