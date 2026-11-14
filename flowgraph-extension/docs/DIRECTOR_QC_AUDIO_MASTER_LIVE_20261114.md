# Director OS — QC, Selective Repair, Local Audio, Verified Master
Date: 2026-11-14

## Changes
- AutonomousVisualQc: stage-tagged, redacted diagnostic codes for capture/reference/vision/persistence.
- SelectiveRepairPlanner: over-budget proposals now preview read-only; optional reviewed compact replacement <=1150 characters; approval displays original and proposed prompts. Canvas repair blocked until safe.
- VisualQcPanel: direct deterministic scope preview and local MasterDeliveryPanel.
- MasterAudioMixer: native audio plus four imported roles, resampling, loop/offset, activity-based music attenuation, anti-click fades and conservative -1 dBFS sample-peak headroom; no speech separation or LUFS claim.
- MasterDelivery: loads a project-scoped Stitch WebM artifact, validates coverage, optionally renders a new independent local artifact, verifies SHA-256, explicit download with size/complete receipt. No provider generation.

## Live evidence
Project 9952965e-0f72-465c-be42-1bdf0a383bb7, 11 nodes. Previous live QC batch: 1 fresh review (node 6, media a183ed17-0ed6-4125-9217-9b01e3808165, cx/gpt-6-astra, three frames, needs_regeneration), nodes 2/4/8 unverified generic prior-build capture-or-vision failures; final stitch not scanned in that batch. Review reported three high-severity visible action/prop conflicts. New diagnostic classification not yet validated by a repeat capture batch.
Live chat repair attempt returned REPAIR_INVALID_COMPACT_PROMPT. No edit. Direct preview on final current Chrome bundle studio-l5WDA2zD.js: node 6 regenerate; 2/4/8 preserve; downstream 5/6/9/10/11 affected. 4127/1150 characters, blocked at budget. Existing source prompts 3129/3496/3546/3853 chars. Did not apply or regenerate; full repair E2E remains pending.
Original source: stitch-idb:e36cd398-9fae-4215-8c52-8993737b85ec, 12590062 bytes, SHA256 f1462011bceb50f51366c49ebc536ca524115cc202117eb5d67b0a1b55842864.
Live browser mixed one local generated test WAV, produced distinct stitch-idb:7351f75f-bf19-491e-9ba9-b5c3c3133033. PCM peak -1 dBFS. Browser video readyState=4, 720x1280, duration 15.02 seconds. Explicit download confirmed C:\\Users\\thang\\Downloads\\FlowGraph-master-live-qa.webm, 12783940 bytes, SHA256 3298ed3ece490caf5f6b0d46cff8fe1dccce14d9ea18ee4d2ffeb30631878ed9 matched disk. ffprobe VP9 24/1, Opus 48000 Hz stereo, duration 15.020000. This is a test-tone mix, not an approved soundtrack; no aesthetic audio QC. Full final graph remains unchanged.

## Verification and limits
Final targeted suite 28/28 across four files, typecheck/build PASS. Previous focused 35/35 earlier in this turn. Full 2515/2515 is historical before these patches, not a fresh full regression. Current UI bundle reload verified. Existing chunk warning persists. WebM only, no MP4/H.264 export, no LUFS or source isolation, no fresh all-scene visual QA or paid selective regeneration. No commit/push/reset.
