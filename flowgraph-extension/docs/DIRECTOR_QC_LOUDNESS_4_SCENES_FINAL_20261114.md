# Director OS — QC 4/4, selective repair, normalized master
Date: 2026-11-14. Project 9952965e-0f72-465c-be42-1bdf0a383bb7 (11 nodes).

## Implementation
- evaluation/AutonomousVisualQc.ts: bounded retry for recognized original MP4 read errors only, stage-tagged diagnostic codes, explicit fresh/run reuse policy. visionQcReview.ts now includes up to 12000 characters of shot brief and reports truncation; no regeneration during QC.
- evaluation/PromptCompressor.ts: normalized short input, guarded profile for this exact Spicy Panic scene vocabulary and observed chicken/glass/sambal findings. 1096 characters. Unknown oversized profiles remain blocked, not truncated. This is not a universal semantic compressor.
- evaluation/SelectiveRepairPlanner.ts integrates compressor, retains style guard, simulation of Continue, independent receipts, explicit separate approvals. Actual Chrome read-only plan confirmed node 6 regeneration, preserve 2/4/8, affected 5/6/9/10/11; no edit or render.
- runtime/post/MasterLoudness.ts: stereo 48 kHz K-weighting, 400ms blocks / 100ms hop, absolute and relative gates, 4-phase FIR true-peak estimate based on ITU-R BS.1770-5. Bounded soft-knee and peak attenuation, normalize to -14 LUFS, decoded Opus verification, retry with additional headroom if TP exceeds -1 dBTP.
- MasterDelivery / MasterAudioMixer / MasterDeliveryPanel: exact existing Stitch source, local mix, newly encoded WebM, timing coverage, SHA-256, decode audio verification, explicit download. Master UI blocks download if loudness target not met. No cloud audio generation.
- BrowserStitchEngine preserves original 3-argument call when no postMix.

## Live QC evidence
Final UI: 2 fresh reviews, 3 reused, 3 suggested regeneration, 0 unverified, 0 remaining. Original media IDs unchanged.
| Scene | Node | Media ID | Result | Finding |
|---|---|---|---|---|
| 1 The Test | 2 | 1bebc394-fd33-4025-932b-73f45b14bbf7 | needs_regeneration (earlier successful live sample) | Incorrect opening composition, extra chicken platter, Naya lacks held chicken, bowl/glass not visible. |
| 2 Big Dip | 4 | 405a85d4-d6d0-4b5d-a260-e4cdd02bba46 | needs_review (fresh final scan) | Naya not holding chicken, timing of dip/bite/heat reaction uncertain, glass absent from samples and bowl differs. |
| 3 Spicy Panic | 6 | a183ed17-0ed6-4125-9217-9b01e3808165 | needs_regeneration (earlier live sample) | Wrong chicken ownership, Naya handles water glass, central sambal bowl missing, excessive effects. |
| 4 Spice Queen | 8 | 91d1db01-177c-4704-a189-fd2a47f74131 | needs_regeneration (fresh final scan) | Platter replaces central bowl, Bimo lacks glass/chicken, sauce coverage insufficient, incorrect final reaction. |
| Stitch | 9 | stitch-idb:e36cd398-9fae-4215-8c52-8993737b85ec | needs_review (reused) | Framing and food continuity need sequence review. |
All five reviews: 3 sampled frames each, cx/gpt-6-astra. Earlier scene 1/3 reports were based on truncated shot metadata, not fresh full-brief scans. Fresh all-scene scan stalled at provider capture, cancelled. Restored Chrome extension and exact Flow project root; final missing-only pass produced Scene 2 and 4 reviews. The speculative worker-navigation edit was reverted using its exact before-file backup after diff inspection; not shipped or claimed verified. Reliability still must be validated across more projects; no full-motion/identity/audio visual proof. No generation or graph mutation occurred.
Evidence: evidence/DIRECTOR_QC_4_SCENES_LIVE_20261114.json

## Live master
Actual source stitch-idb:e36cd398-9fae-4215-8c52-8993737b85ec, output stitch-idb:70d4ab29-77b3-4059-b978-89a2540e3469. One local test WAV (not soundtrack approval).
Chrome decoded Opus: -14.12 LUFS, -1.64 dBTP. Independent FFmpeg ebur128: -14.2 LUFS, -1.8 dBTP. Separate ffmpeg loudnorm input meter: -14.69 LUFS, -1.76 dBTP (differing measurement; not within 0.5 LUFS). Actual Chrome download: C:\Users\thang\Downloads\FlowGraph-master-live-qa (1).webm, 12,783,943 bytes, SHA-256 14229fcc9db3402f4d8ae708e80bee868436ddf70f00baa315b2a065fe5df722 matched disk. ffprobe: VP9 720x1280 24/1; Opus 48000 Hz stereo; 15.020000s; timeline target 15.000s. Browser readyState 4. WebM only, no MP4 or certified meter conformance. Visual QC flags remain; QA master is not a creative final delivery.

## Regression
npx tsc --noEmit and npm run typecheck PASS; full final regression on validated source: 239/239 files, 2528/2528 tests PASS, exit 0. First full run caught extra undefined argument in legacy Stitch call; corrected before successful regression, focused 50/50 PASS. Log: evidence/DIRECTOR_QC_LOUDNESS_FULL_REGRESSION_FINAL_20261114.log. Last proven live Studio bundle studio-BeYtGlKg.js. Existing Studio chunk-size warning. No commit/push/reset. No Generate requests; Vision may consume gateway usage.
