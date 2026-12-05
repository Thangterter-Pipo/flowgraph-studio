# FlowGraph Studio — Offline Stitch, Master Delivery & Professional Film Production

**Last reconciled:** `2026-12-05` (commit `63071b85`, `v0.1.4`) against [`OfflineStitchEngine.ts`](../src/runtime/stitch/OfflineStitchEngine.ts), [`BrowserStitchEngine.ts`](../src/runtime/stitch/BrowserStitchEngine.ts), [`NativeStitchBridge.ts`](../src/runtime/stitch/NativeStitchBridge.ts), [`VideoConcatExecutor.ts`](../src/runtime/executors/VideoConcatExecutor.ts), [`MasterDelivery.ts`](../src/runtime/post/MasterDelivery.ts), [`MasterAudioMixer.ts`](../src/runtime/post/MasterAudioMixer.ts), [`MasterLoudness.ts`](../src/runtime/post/MasterLoudness.ts), [`film_production.py`](../scripts/film_production.py), and [`film_master.py`](../scripts/film_master.py).

FlowGraph ships two complementary, local-first video finishing pipelines — both spend **0 provider credits** once verified source clips exist:

1. **In-Extension Offline Stitch & Browser Master Delivery** (WebCodecs + `mediabunny 1.65.0` + optional FFmpeg Native Messaging fallback + ITU-R BS.1770-5 loudness mastering).
2. **Local Python/FFmpeg Film Production & Editorial QC Pipeline** (CLI mastering, SRT/ASS captions, 21-frame shot review board, and fail-closed publication gate).

---

## Part 1 — In-Extension Offline Stitch & Master Delivery Pipeline

### 1.1 Offline Stitch Engine (`src/runtime/stitch/OfflineStitchEngine.ts`)

`renderOfflineStitch()` is a deterministic sample-clock compositor built on WebCodecs (`VideoEncoder`, `AudioEncoder`, `VideoDecoder`, `AudioDecoder`), `OffscreenCanvas`, and `mediabunny 1.65.0`. No output escapes before container finalization and header validation (`ftyp` for MP4, EBML `0x1A 0x45 0xDF 0xA3` for WebM).

#### Hard Caps & Geometry Limits

| Constant / Guard | Exact Value | Purpose |
|---|---|---|
| `SINGLE_INPUT_CAP` | `128 MiB` (`128 * 1024 * 1024`) | Per-clip decoded byte ceiling |
| `TOTAL_INPUT_CAP` | `512 MiB` (`512 * 1024 * 1024`) | Cumulative multi-clip byte ceiling across a stitch job |
| `OUTPUT_CAP` | `256 MiB` (`256 * 1024 * 1024`) | Output byte ceiling (`OUTPUT_CAP - 16 MiB` early packet budget heuristic) |
| Clip count & duration | `1..32` clips, max `180 s` timeline | Bounded memory and encode runtime |
| Frame rates (`fps`) | `24`, `25`, `30`, `60` | Strict discrete frame-rate set |
| Frame dimensions | `w <= 4096`, `h <= 4096`, `w * h <= 4096 * 2304` | Supports up to DCI 4K (`4096×2304`) and UHD 4K (`3840×2160`) |
| Video / Audio encode bitrate | Video `8 Mbps` (`avc` / `vp9`), Audio `192 kbps` (`aac` / `opus`, `48 kHz` stereo) | MP4 preferred when `canEncodeVideo('avc') && canEncodeAudio('aac')`, else WebM (`vp9` + `opus`) |

#### Per-Stage Timeouts & Teardown Settlement

| Constant | Exact Value | Scope |
|---|---|---|
| `FETCH_WAIT_MS` | `45_000 ms` (`45 s`) | Per-clip HTTP fetch & stream read |
| `CODEC_STEP_WAIT_MS` | `30_000 ms` (`30 s`) | Container track probe, decoder check, duration probe, `output.start()`, per-frame decode/encode step |
| `AUDIO_ENCODE_WAIT_MS` | `60_000 ms` (`60 s`) | `audioSource.add(mixed)` full-timeline PCM encode |
| `FINALIZE_WAIT_MS` | `90_000 ms` (`90 s`) | `output.finalize()` container flush & mux |
| `CLEANUP_SETTLE_WAIT_MS` | `4_000 ms` (`4 s`) | Bounded `Promise.allSettled([...cleanup, ...pendingOperations])` teardown settlement |
| Default `wait()` fallback | `15_000 ms` (`15 s`) | Metadata/header/helper operations without a stage-specific override |

In `finally`, `renderOfflineStitch()` aborts its internal controller, discards the output collector, cancels any open `reader` and unfinished `output`, disposes all `inputs`, returns all async `iterators`, and awaits `Promise.allSettled([...cleanup, ...pendingOperations])` within `CLEANUP_SETTLE_WAIT_MS` (`4 s`). Accepting already-errored/aborted settlement guarantees a failed WebCodecs session settles cleanly before recovery; only an unsettled cleanup escalates to `RENDER_CLEANUP_UNCONFIRMED`.

#### Source Probe Tolerances, Direct `data:` Decode & Safe Static Reason Codes

- **Tolerances:**
  - `SOURCE_TAIL_ALLOWANCE = 0.05` (`50 ms` fixed AAC/Opus negative preroll priming allowance; never scales with clip length).
  - `SOURCE_END_TAIL_ALLOWANCE = 0.25` (`250 ms` allowed difference between `videoEnd` and `audioEnd` — accommodates Veo 3.1 / upscaled / watermark-removed MP4s whose video track ends 2–5 frames before AAC audio; clip duration still clamps to `Math.min(videoEnd, audioEnd)` with **zero padding**).
  - `VIDEO_START_TOLERANCE = 0.001` (`1 ms` MP4 timescale / edit-list rounding tolerance on `videoStart`).
  - `SAMPLE_EPSILON = 1e-8` (floating-point arithmetic noise only; never permits missing samples).
  - **Nominal clip rounding clamp:** for clips with actual decoded duration `>= 3.5 s`, a requested integer duration overrun `<= 0.095 s` (e.g., `190/24 = 7.9167 s` for nominal `8 s`) clamps down to actual coverage with zero padding; larger overruns fail closed with `INVALID_INPUT`.
- **Direct `data:` base64 decoding (`decodeBase64DataUrl`):** `data:...;base64,` URIs bypass `fetch()` and are decoded directly into a pre-sized `Uint8Array` in `4 MiB` character chunks (`CHAR_CHUNK = 4 * 1024 * 1024`), enforcing `SINGLE_INPUT_CAP` and remaining `TOTAL_INPUT_CAP` before allocating output memory.
- **Safe static `SOURCE_PROBE` reason codes:** All probe/validation failures throw a fixed static reason code — never raw URLs, tokens, or provider payloads: `API_UNAVAILABLE`, `INVALID_DATA_URL`, `EMPTY_SOURCE`, `INPUT_SIZE_EXCEEDED`, `FETCH_HTTP_ERROR`, `INVALID_CONTENT_LENGTH`, `MISSING_VIDEO_TRACK`, `MISSING_AUDIO_TRACK`, `VIDEO_CANNOT_DECODE`, `AUDIO_CANNOT_DECODE`, `INVALID_DURATION`, `AV_DURATION_MISMATCH`, `UNSUPPORTED_AUDIO_FORMAT`, `VIDEO_START_OFFSET`, `AUDIO_START_OFFSET`, `DIMENSIONS_UNSUPPORTED` (plus static probe steps `DECODE_DATA_URL`, `READ_STREAM`, `PARSE_CONTAINER`, `DECODER_CHECK`, `DURATION_PROBE`, `AUDIO_META`, `TIMESTAMP_PROBE`, `DIMENSIONS_PROBE`, and runtime codes `RENDER_CONTEXT_OR_CODEC_LOST`, `RENDER_CLEANUP_UNCONFIRMED`, `OUT_OF_MEMORY`, `TIMEOUT`, `MUXER_ERROR`, `DECODE_ERROR`).

### 1.2 Software WebM Codec Recovery & Output Verification (`BrowserStitchEngine.ts`)

[`stitchInBrowser()`](../src/runtime/stitch/BrowserStitchEngine.ts) wraps `renderOfflineStitch()` as the final browser acceptance boundary:

1. **Automatic software WebM recovery:** If the first render throws `RENDER_CONTEXT_OR_CODEC_LOST` (OffscreenCanvas `contextlost` or WebCodecs DOM errors `EncodingError`, `OperationError`, `NotSupportedError`, `InvalidStateError`, `QuotaExceededError` during `codecPhase`) **and** cleanup settled cleanly, `stitchInBrowser()` retries **once** with `{ ...config, outputFormat: 'webm', preferSoftware: true }` (VP9 + Opus software encoding). It never retries `RENDER_CLEANUP_UNCONFIRMED`, input/validation errors, or user aborts; a failed recovery throws `RENDER_RECOVERY_FAILED`.
2. **Strict post-render container coverage check:** Before returning any artifact for storage, `stitchInBrowser()` validates exact encoded bytes via [`assertMp4Coverage()`](../src/runtime/post/Mp4Coverage.ts) (`video/mp4`) or [`assertWebmCoverage()`](../src/runtime/stitch/WebmCoverage.ts) (`video/webm`).

### 1.3 Executor Orchestration & Native FFmpeg Fallback (`VideoConcatExecutor.ts`, `NativeStitchBridge.ts`)

[`VideoConcatExecutor`](../src/runtime/executors/VideoConcatExecutor.ts) (`videoConcat`) orchestrates multi-clip stitching on the Studio canvas:

- **Lineage & provenance enforcement:** Expands `Extend Forward` `segments` lineage (dropping consecutive duplicate IDs), validates `expectedClipCount` if configured, enforces active `projectId` isolation across all clips, and rejects duplicate CDN object / byte reuse across distinct provider `mediaId`s.
- **Exact source acquisition:** Reads local `stitch-idb:` artifacts via leased object URLs, or captures exact provider MP4 bytes from each clip's Flow `/edit/<mediaId>` view via `adapter.captureStitchVideo()` (`330 s` timeout, up to 2 attempts with `800 ms` retry on transient Flow blob revocation — never regenerating clips).
- **Bounded browser deadline & Native Messaging fallback:** Runs `stitchInBrowser()` under a configurable deadline (`browserStitchTimeoutMs`, default `180_000 ms`, clamped `1_000..600_000 ms`). If a recoverable `TIMEOUT`/`MEDIA_FAILED` occurs (and NOT `RENDER_CLEANUP_UNCONFIRMED`), `nativeCompatible(config)` holds (`transition === 'cut'`, MP4/default output, `fps` in `24/25/30/60`), and every source is `data:video/mp4;base64,`, execution falls back to [`NativeStitchBridge`](../src/runtime/stitch/NativeStitchBridge.ts) (`com.flowgraph.stitch` / [`scripts/native_stitch_host.py`](../scripts/native_stitch_host.py)):
  - Streams base64 chunks (`192 KiB` per message, `128 MiB` input/output cap, `240 s` timeout) to local FFmpeg (`H.264`).
  - Verifies returned `sha256`, exact `file_size_bytes`, `duration`, `width`/`height` (`<= 4096`), `fps`, and `codec === 'h264'`.
- **Durable storage:** Saves the verified blob to IndexedDB (`stitch-idb:`) via `StitchArtifactStore` and emits safe stage/code diagnostics without leaking signed URLs.

### 1.4 In-Browser Master Audio Mix, Loudness & Delivery (`MasterDelivery.ts`, `MasterAudioMixer.ts`, `MasterLoudness.ts`)

[`prepareMaster()`](../src/runtime/post/MasterDelivery.ts) finishes a `stitch-idb:` video (`<= 180 s`, `fps` in `24/25/30/60`) into a verified MP4 or WebM delivery receipt:

- **Multi-stem audio mixing ([`MasterAudioMixer.ts`](../src/runtime/post/MasterAudioMixer.ts)):** Supports up to **4 distinct stems** (`voice`, `music`, `ambience`, `foley`; formats `.wav/.mp3/.m4a/.aac/.ogg/.flac/.webm`; total stem file cap `24 MiB`, decoded stem PCM cap `96 MiB`, mixer working PCM cap `128 MiB`, `48 kHz` stereo). Applies anti-click edge/loop fades and amplitude-envelope music ducking (`duckMusicDb` in `-30..0 dB`, `nativeGainDb` / stem `gainDb` in `-60..+12 dB`).
- **ITU-R BS.1770-5 loudness normalization ([`MasterLoudness.ts`](../src/runtime/post/MasterLoudness.ts)):** 48 kHz K-weighting + 4-phase true-peak oversampling targeting **`MASTER_TARGET_LUFS = -14 LUFS`** (`±0.5 LUFS` acceptance band) and **`MASTER_MAX_DBTP = -1 dBTP`**. Uses soft-knee limiting at `pcmCeiling = -1.7 dBTP`; if post-encode Opus/AAC verification still exceeds `-1 dBTP`, `prepareMaster()` automatically re-renders once with `pcmCeiling = -2.5 dBTP` and fails closed (`MASTER_ENCODED_TRUE_PEAK_UNVERIFIED`) if the ceiling still fails.
- **Verified delivery receipt & export (`downloadMaster`, `redownloadDelivery`):** Persists SHA-256, resolution, duration, audio profile, and `targetMet` flag into IndexedDB; `downloadMaster()` re-checks project match, loudness gate, metadata, container coverage, SHA-256, and final `chrome.downloads` file size (`90 s` download timeout).

---

## Part 2 — Local Python/FFmpeg Film Production & Editorial QC

### 2.1 One-command film handoff

From `E:\Flow_veo\flowgraph-extension`:

```bash
python scripts/film_production.py --project-dir ../films/com_chien_trung_40s
npm run film:production -- --project-dir ../films/com_chien_trung_40s
```

Local-first with **no new Generate calls or provider credits** once real source files exist under `<project-dir>/clips/`.

The pipeline verifies or builds a real H.264 (`libx264`, CRF `19`, `yuv420p`, `+faststart`) / AAC (`192 kbps`, `48 kHz`) MP4 via [`scripts/film_master.py`](../scripts/film_master.py), validates all source SHA-256 hashes, generates Vietnamese edit subtitles (`SRT` / `ASS`), builds an FFmpeg 21-frame shot review board via [`scripts/film_editorial_qc.py`](../scripts/film_editorial_qc.py), prepares a timed narration brief via [`scripts/film_narration_plan.py`](../scripts/film_narration_plan.py), and writes a fail-closed publication decision. Existing reviewed decisions and source clips are preserved (never silently overwritten).

### 2.2 Production outputs

- `Film_Master_Production.mp4` — source-based technical master (`1080×1920` for `9:16` or `1920×1080` for `16:9`, configurable even dimensions `<= 4096`)
- `FILM_MASTER_PRODUCTION_QC.json` — codec, duration, resolution, source and master SHA-256 hashes
- `Film_Master.srt` / `Film_Master.ass` — timed Vietnamese captions burned into video when `onScreenText` is present
- `editorial_qc/EDITORIAL_CONTACT_21FRAMES.jpg` — 7 scenes × 3 source samples review board
- `EDITORIAL_REVIEW.json` — shot-by-shot creative review (never auto-approved)
- `FILM_PUBLICATION_GATE.json` — technical PASS kept distinct from creative blocked/approved status
- `FILM_NARRATION_PLAN.json` & `FILM_NARRATION_GUIDE.srt` — stage times, dialogue, voice-casting brief
- `FILM_PRODUCTION_HANDOFF.json` — AI Director / delivery handoff manifest
- `EDITORIAL_RETAKE_PLAN.json` (when present) — failing shots only, with reference frames and safer prompts

### 2.3 Release requirement

```bash
python scripts/film_editorial_qc.py --project-dir ../films/com_chien_trung_40s --verify
python scripts/film_production.py --project-dir ../films/com_chien_trung_40s --require-release
```

Returns exit code `3` while editorial quality is unapproved or has unresolved major/critical defects. Approval requires every shot identity/hash and all visual/audio checks. An unreviewed technically playable MP4 can be a draft, never an approved publication.

### 2.4 Model voice, background music & FFmpeg audio mastering

Narration is timed for every shot; the scripts deliberately produce **no fabricated voice or music**. When real assets exist inside the project directory, `manifest.json` may declare:

```json
"audio": {
  "voiceFile": "audio/voiceover.wav",
  "musicFile": "audio/background_music.mp3"
}
```

[`scripts/film_master.py`](../scripts/film_master.py) preserves genuine native source audio, applies FFmpeg `sidechaincompress` ducking on native SFX (`threshold=0.035:ratio=3`) and background music (`threshold=0.025:ratio=8`) under voiceover, and normalizes with `loudnorm=I=-16:TP=-1.5:LRA=11` (`-16 LUFS / -1.5 dBTP`).

### 2.5 Stability & QA verification commands

Do not automatically re-submit ambiguous provider timeouts: Google Flow may have accepted a charged request. Every local mastering path fails closed and never marks malformed exports as `PASS`.

```bash
# Extension TypeScript, lint, Vitest (300 test files), build & bridge
npm run typecheck
npm run lint
npm test
npm run build

# Local Python/FFmpeg mastering & audio-mix tests
python -m unittest discover -s tests/python -v
python scripts/verify_audio_mix.py
```

A passing technical build is never evidence that character consistency, narrative action, spoken narration, and cinema quality were independently approved.
