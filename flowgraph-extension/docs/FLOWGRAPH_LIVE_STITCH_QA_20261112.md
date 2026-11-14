# FlowGraph Studio — Live Stitch QA, 12/11/2026

## Scope
Project: `E:\Flow_veo\flowgraph-extension`. All UI executions were initiated in FlowGraph Studio. Provider Google Flow source was left unmodified. User has approved paid-credit testing.

## Live workflow / current state
**Two-Shot Continuity & Concat (Stitch Timeline)**

- Shot 1: `7c99c4d6-c431-49da-9390-f815d1a16011` — success, provider media ID.
- Shot 2: `cf04823e-92d7-457b-adc4-5ffa5144f2de` — success, provider media ID.
- Stitch: **FAILED**, most recent UI reason `exact-source-1 / MEDIA_FAILED / UNCLASSIFIED`.
- Export: skipped; no verified stitched artifact published from FlowGraph Studio.
- Both shot receipts were reused correctly after cache-signature fix. No new Generate in last three Stitch retries.

## Findings and remediations in FlowGraph source
1. **Wrong media mapping**: two distinct media IDs were shown with the same signed /video/ CDN object in the Studio previews. Downloading each exact Flow editor video demonstrated distinct original files. Updated `VideoConcatExecutor` to require exact MP4 capture for real adapter and refuse two provider IDs with identical source URLs.
2. **Exact MP4 capture**: older method fetched a page-owned blob URL after provider revocation. Added temporary URL.createObjectURL capture hook scoped to the exact /edit/mediaId editor and cleanup in finally; updated 720p Original size selector. Direct bridge capture test PASS for each provider clip individually.
3. **Flow UI race**: tightened download-button discovery to require the exact editor route; avoids reading controls from stale editors during navigation.
4. **Capture intermittent failures**: runtime Stitch may fail at first or second exact MP4 retrieval even when a standalone bridge capture succeeds. Added one bounded retry **only for the original-clip read**, not Generate. UI still fails intermittently; **OPEN P1**. Subsequent live attempts identified `exact-source-2/NO_CAPTURE_BLOB` and `exact-source-1/UNCLASSIFIED`; no Stitch result was published. The retry is limited to original-media read, never Generate.
5. **Credit waste on resume**: reverse-sync `flowMode` modified cache signatures for completed T2V nodes and triggered extra generation. Updated signature comparison to ignore this UI-only field, retaining checks for project, prompt, model, and input edges. Live test verified T2V shot IDs were reused.
6. **Diagnostic clarity**: Stitch now reports failing stage/source number and sanitized error category without leaking provider signed URLs or credentials.

## Original media and offline control run (not UI acceptance)
- Provider Shot 1 original: `C:\Users\thang\Downloads\Sports_car_accelerating_on_highway_f5e7caee.mp4` — 2,488,782 bytes; H.264/AAC 1280x720.
- Provider Shot 2 original: `C:\Users\thang\Downloads\Wheel_spinning_with_smoke_sparks_272c6f89 (1).mp4` — 3,003,697 bytes.
- Offline FFmpeg benchmark: `C:\Users\thang\Downloads\flowgraph-two-shot-stitch-validation.mp4`.
- Validated output: H.264/AAC MP4; 1280x720; 165 video frames; 5.558 s; 2,408,366 bytes.
- SHA-256 of benchmark: `510bf47902b204f3368791424f5e3d6f7169b94573b4412e0180b946ef9817ae`.
- This MP4 is a **diagnostic benchmark only**, not an output rendered or exported by FlowGraph UI.

## Live acceptance criteria still missing
- FlowGraph Studio Stitch completes successfully using original MP4 bytes from both distinct media IDs.
- Stitch output persists in IndexedDB as a verified WebM artifact.
- Export node succeeds and downloads playable stitched output.
- Repeated passes without a new media Generate, without stale source contamination and without indefinite wait.

## Tests and evidence
- `npm run typecheck` PASS.
- `npm run build` PASS.
- `npx eslint src tests --quiet` PASS (zero ESLint errors).
- `git diff --check` PASS.
- Targeted unit suites for workflow reuse, source mapping, reference-media and concat PASS.
- Full regression **2,328/2,328 PASS** after aligning metadata expectations and Download selector tests. Evidence: `evidence/FLOWGRAPH_FULL_REGRESSION_FINAL_20261112.log`.
- UI logs: `evidence/RETRY_UI_st-concat.json` plus generated live Studio evidence.
- No commit or push.

## Recommendation for the next code correction
Instrument `FLOWGRAPH_STITCH_CAPTURE` with safe structured diagnostics identifying exact editor navigation, download menu selection, Blob hook capture, and bridge reply handoff. Resolve the intermittent runtime-only exact-source race before spending any more credit or marking the template as PASS.
