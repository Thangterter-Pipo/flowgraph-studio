# FlowGraph Concat — R24 accepted integration

**Status: PASS for the R24 Concat scope; not whole-product acceptance.**

Verified on 2026-11-03 (+07:00). Coordinator/implementer: Pipo; independent source reviewer: Gigi. Exact final timestamp, branch/HEAD, commands, hashes and assertions: [`../../.ai/evidence/concat-r24/acceptance.json`](../../.ai/evidence/concat-r24/acceptance.json). This is a recovery/handoff record, not a second task scheduler or live lock.

## Authorization and boundaries

User explicitly authorized “tiếp tục đi con bố không có ở nhà nên con tự duyệt hết nhé”, then requested reviewing project context and continuing. This resolved the prior facade-approval blocker and authorized integration, tests, build/reload and live Concat checks with existing videos. No new generation, paid upscale, purchases/top-ups, profile/settings/secrets changes, native bridge, Git staging/commit/push/cleanup or package release was performed.

## Delivered

- `flowgraph-extension/src/runtime/stitch/BrowserStitchEngine.ts:13`: normal Concat now exclusively calls the verified offline WebCodecs + Mediabunny1.65.0 renderer. Compatibility exports retained; realtime MediaRecorder fallback removed.
- Final WebM bytes are checked for metadata/MIME, bounded/cancellable read and encoded coverage before returning the same artifact. No post-check metadata rewrite.
- `src/runtime/executors/VideoConcatExecutor.ts:95`: recheck cancellation immediately before saving.
- Tests exercise the imported facade, actual coverage reader/parser and pre-store executor boundary. Synthetic EBML fixtures are unit-only and not native decode proof.
- Exactly four source/test files changed from recovery snapshot; unrelated dirty work preserved. OfflineStitchEngine remains SHA256 `3364f8fc55e0ad0dd39718190f3f93dd7ffb2a34be23ff950179783828822fd9`.
- Final facade SHA256 `7f18aab0e94a84608fbd9c5669775e818adb2d7d695aef93eadad2f716353094`.

## Verification

| Check | Actual result |
|---|---|
| Initial facade/executor RED | 7 failures; then15/15 green |
| Metadata RED | 9 failures; then targeted47/47 green |
| Full Vitest, worker1 | 1931/1931, exit0 |
| Typecheck | noEmit and canonical project build check exit0 |
| ESLint | 0 errors,527 warnings; exit0 |
| Production build | exit0; MPL notice copied unchanged |
| Independent Gigi source review | PASS, no findings in assigned scope; reviewed hashes match |
| Executed Studio/chunks/service-worker | hashes match production build |
| Current source/build drift | none after gates/review/live checks |
| Scoped `git diff --check` | exit0 |

### Actual five-node Studio graph

Two existing authorized Flow VIDEO references → Concat → Preview → native Download. No mocked runtime output, no generation.

| Mode | Video duration | Decoded frames | Graph | Exact bytes / full content QC / reload |
|---|---:|---:|---|---|
| Cut | 8s | 192 | 5/5 success | PASS |
| Crossfade0.5s | 7.5s | 180 | 5/5 success | PASS |
| Crossfade1s | 7s | 168 | 5/5 success | PASS |
| Cut after cancellation | 8s | 192 | 5/5 success | native download + full content QC PASS; separate reload not required/repeated |

- IDB artifact, actual preview Blob and exact Chrome download file SHA256 match for each accepted run.
- Independent FFmpeg9 full video/audio decode exit0, no error output. All output frames compared with source/timeline reference; minimum frame PSNR above38dB and minimum sampled audio correlation above0.994. Intentionally reversed source-order reference fails QC while exact bytes/decode stay valid.
- Video ends exactly on each planned timeline; decoded Opus tail is about13ms and browser-reported container duration about20ms longer. This is documented codec tail, not missing video seconds.
- Reload preserves media/project identity, configurations, edges and replayable artifacts. Only the undeclared extra result.provider label is projected away by the existing persistence contract; savedAt is non-semantic.
- Cut,1s-fade and recovery sampled states were hidden throughout;0.5s export had mixed native visibility. No encoding run used focus emulation. HTMLVideoElement playback/seek verification used temporary focus emulation only after terminal render state, then disabled.

### Cancellation and cleanup

- Stop issued after21actual native encode calls. Encoder count stopped advancing; Concat/Preview/Download returned idle without outputs.
- IDB and Chrome download inventories unchanged before/after cancellation and after reload.
- Transparent native-call observer removed; post-cancel new graph and export passed.
- Papi's initial gateway turn stalled before any edit; parent interrupted exact session/generation, verified idle+empty pending+unchanged hashes, then implemented. Exit130 is expected interruption, not worker success.
- Gigi's read-only task exited0, ownership released. No source writer or owned media run left active.

## Durable evidence and browser restoration

Evidence is in [`../../.ai/evidence/concat-r24/`](../../.ai/evidence/concat-r24/), including acceptance, gates, review, source/build hashes, live receipts, byte/QC reports, exclusions, before-source backup and16reproduction scripts with checksum manifest. These local files are not dependent on scratch; they remain ignored/local unless a future authorized integrator chooses to include them. No broad `.gitignore` change.

Before QA the active Studio selection had changed from old R18 QA to another saved project; the immediate pre-QA backup is the restoration authority. That selection and all19saved workflows are restored and read back after reload, including the replaced historical QA graph. The last test graph is archived within extension-local storage; no raw browser state is exported to evidence. Native observer absent, no workflow running, focus emulation disabled.

The provider tab remains on the accessible QA project. The restored Studio project differs, so its **PROJECT KHÔNG KHỚP** gate is intentionally visible and Run is disabled until a matching authorized project is selected. Do not fake selection or bypass the gate.

## Recovery history and limits

- Old R23 scratch reports were pruned; previous1917tests/six isolated engine modes are historical only, not fresh R24 proof. Code hashes survived. New acceptance is backed by newly executed R24 evidence.
- Former QA project returned404 in the current browser account. R24 used two existing videos in accessible QA project `23e7d6d8-d0bc-441b-b720-e63b0ffa9d32`, attributed by trusted tile→exact edit route; old media IDs were not relabelled.
- Preliminary harness mistakes and corrections are retained in `verification-limitations.md`: wrong download config, removed FFmpeg flag, raw persistence-label comparison, fixed-duration playback wait, stale post-cancel event observer and sleeping MV3 worker.
- Historical `.ai/` documentation-bootstrap notes are preserved. Its unresolved protected AGENTS.md wording task is separate from this acceptance; R24 did not modify that entry guide.
- **Image Upscale remains fail-closed** pending exact operation-to-download attribution. No new paid operation is authorized merely by this Concat report. Same-build all-node acceptance remains separate.

## Next scoped work

Resume from this accepted Concat snapshot rather than repeating facade approval or treating exit130 as a failed implementation. The next product gap is Image Upscale attribution; investigate source/tests without credit side effects first, then define a bounded authorized live test if needed. Preserve this snapshot and obtain new exact-head gates/review if application code changes.
