# FlowGraph Studio — Professional Video Production

## One-command film handoff

From E:\Flow_veo\flowgraph-extension:

    python scripts/film_production.py --project-dir ../films/com_chien_trung_40s
    npm run film:production -- --project-dir ../films/com_chien_trung_40s

Local-first and **no new Generate or provider credits** once real source files are present.

The pipeline verifies or builds a real H.264/AAC MP4, validates all source SHA-256 hashes, makes Vietnamese edit subtitles and an FFmpeg-based 21-frame shot review board, prepares a timed narration brief, and writes a fail-closed publication decision. Existing reviewed decisions and source clips are preserved.

## Production outputs

- Film_Master_Production.mp4 — source-based technical master
- FILM_MASTER_PRODUCTION_QC.json — codec, duration, source/movie hashes
- Film_Master.srt / Film_Master.ass — timed Vietnamese captions
- editorial_qc/EDITORIAL_CONTACT_21FRAMES.jpg — 7 scenes × 3 source samples
- EDITORIAL_REVIEW.json — shot-by-shot creative review (never auto-approved)
- FILM_PUBLICATION_GATE.json — technical PASS distinct from creative blocked/approved
- FILM_NARRATION_PLAN.json — stage times, dialogue, voice-casting brief
- FILM_NARRATION_GUIDE.srt — timed script for voice generation
- FILM_PRODUCTION_HANDOFF.json — AI Director / delivery handoff
- EDITORIAL_RETAKE_PLAN.json (when present) — only the failing shots with reference frames and safer generation prompts

The current cooking film has a verified 40s, 1080×1920 H.264/AAC master, but two genuine source takes are creatively defective: scene ingredients has provider-baked typography, while scene season changes the food state to an omelet-like disk before returning to rice. It is **NOT ready to publish**. The exact failed source hashes are tied to project-specific EDITORIAL_KNOWN_FINDINGS.json. They do not carry over to other movies or regenerated takes.

## Release requirement

    python scripts/film_editorial_qc.py --project-dir ../films/com_chien_trung_40s --verify

This returns exit code 3 while editorial quality is unapproved or has unresolved major/critical defects. Approval requires every shot identity/hash and all visual/audio checks. The 21-frame board is a review aid, not a substitute for watching the moving footage and listening to the mix.

    python scripts/film_production.py --project-dir ../films/com_chien_trung_40s --require-release

An unreviewed technically playable MP4 can be a draft but is never an approved publication.

## Model voice, background music and dialogue

Narration is timed for every shot. The script deliberately produces NO fake voice or music. When a suitable model/provider returns actual assets, the film manifest may specify:

    "audio": {
      "voiceFile": "audio/voiceover.wav",
      "musicFile": "audio/background_music.mp3"
    }

The FFmpeg film master uses voice-sidechain compression to duck kitchen sounds and music under speech. It preserves genuine native source sounds and targets -16 LUFS / -1.5 dBTP. It supports portrait and landscape, depending on the manifest. A 3-second synthesized audio fixture verified the audio signal processing using FFmpeg only; that fixture is NOT part of the finished film.

## Stability and resource use

The Chrome Native Stitch compositor can fail on media playback drift; it must fail closed and never mark malformed exports as PASS. For real MP4 delivery, use the already-verified original source clips with the local mastering path. Do not automatically re-submit ambiguous provider timeouts: Google Flow may have accepted a charged request.

## Commands to reproduce QA

    python -m unittest discover -s tests/python -v
    python scripts/verify_audio_mix.py
    node node_modules/typescript/bin/tsc -b --pretty false
    node node_modules/vitest/vitest.mjs run
    node node_modules/vite/bin/vite.js build
    node scripts/build-bridge.mjs

A passing build is never evidence that character consistency, culinary action, spoken narration and cinema quality were independently approved.
