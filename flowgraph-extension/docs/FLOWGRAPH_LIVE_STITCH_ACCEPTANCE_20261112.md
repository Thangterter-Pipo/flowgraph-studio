# FlowGraph Studio — Stitch Live Acceptance, 2026-11-12

## Final result: PASS on the actual FlowGraph Studio UI

Workflow: **Two-Shot Continuity & Concat (Stitch Timeline)**

- Run ID: `047efdcf-b835-4faa-b557-648598b0091c`
- Shot 1: `7c99c4d6-c431-49da-9390-f815d1a16011` — reused existing provider VIDEO.
- Shot 2: `cf04823e-92d7-457b-adc4-5ffa5144f2de` — reused existing provider VIDEO.
- Stitch: success with `stitch-idb:fac2e615-1b52-4b43-89f8-d39432957317`.
- Download: success (same exact artifact ID).
- No new provider Generate during the successful Stitch retry.

## Actual output

`C:\Users\thang\Downloads\stitched-two-shots.webm`

- Download receipt: complete, 5,798,863 bytes.
- FFprobe: 5.520000 seconds, 1280×720, VP9 video + Opus audio.
- Node preview: video readyState 4, play() succeeded, currentTime advanced to 0.842132 sec.
- Frame at 0.7s MD5 `709441aecdde9db711ee0cfda277f3e8`.
- Frame at 4.5s MD5 `4e9387f0e49515366144c0cce85e92da`.

## Root cause and changes

Root symptom: `Stitch failed at exact-source-1 (Error/MEDIA_FAILED/MEDIA_FAILED/UNCLASSIFIED)`. Standalone exact-media capture succeeded but runtime Stitch failed intermittently.

Changes in FlowGraph:

1. Serialized `resolveVideoUrlViaDebugger` calls across media preview/download/Stitch, preventing concurrent navigation and debugger attach/detach against the shared Google Flow project tab.
2. For Stitch, read exact, verified MP4 bytes from a temporary `URL.createObjectURL` hook in the specific `/edit/<mediaId>` page rather than querying global Chrome Downloads receipts, which may arrive late or reference a revoked URL.
3. Preserved the media ID, project ID and content validation; reject ambiguous Blob count, oversized content and missing MP4 header; hook cleaned up in `finally`.
4. Continue-mode execution signature ignores UI-only `flowMode`, preserving generated upstream media and preventing unnecessary credit spending.
5. Refuse two distinct provider media IDs mapping to an identical CDN source.

## Verification

- `npm run typecheck` — PASS.
- `npm run build` — PASS.
- Targeted `VideoConcatExecutor`, `FilmMediaRecoveryRegression`, `FlowVideoDownloadControls`: 22/22 PASS.
- Final full regression after capture/serialization correction: **2,328/2,328 PASS**, exit code 0; evidence `evidence/FLOWGRAPH_REGRESSION_AFTER_LIVE_STITCH_PASS_20261112.log`.
- Live FlowGraph UI Stitch → Preview → Download: **PASS**.
- No commit or push; Google Flow source not modified.

## Separate remaining issue

Displayed duration on original T2V cards says 6s, while the generated original clips were around 3.03s each. This is a separate model/duration fidelity issue and is not part of the Stitch acceptance above.
