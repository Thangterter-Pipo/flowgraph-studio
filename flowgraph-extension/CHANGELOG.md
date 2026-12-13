# Changelog

All notable changes to **FlowGraph Studio** are documented in this file.

## [Unreleased]

### Added
- **Native WebGPU FP16 FDnCNN Video Watermark Removal:** Double-tiled `inShared + wShared` FP16 FMA WGSL compute shader + double-buffered GPU batching delivering **12× speedup (`89.3s → 7.5s`)** using zero-WASM `1.28 MB` weights.
- **Live Bilingual UI (`EN / VI`):** One-click English / Vietnamese language switching across Studio, Side Panel, and modals.
- **Sequential Node Execution & Gallery Reference Fast-Path:** Strict sequential execution mode, exact T2I image readiness verification (`confirmImageReady`), nested aspect-ratio commit guard, and direct gallery `more_vert → Add to prompt` attachment with virtual-grid scrolling.
- **Open-Source Community Suite:** Bilingual README (`EN` / `VI`) with visual gallery & tour GIF, MIT `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, GitHub Issue/PR templates, and GitHub Actions CI.

## [0.1.4] — 2026-12-05

### Added
- **Visual DAG Studio (`React 18 + XYFlow 12`):** 21 runtime executors, 16 sidebar nodes, unified `i2v` node (`Start XOR 1–3 Ref`), Schema v5 auto-migration, and streamlined 5-tab navigation dock.
- **4K Storyboard 9-Grid Pipeline:** Mandatory `Image Upscale (4K)` with calibrated `verifyUpscaleRaster` (`2K ≥1920px`, `4K ≥3600px`) and 3×3 gutter-trimmed grid splitting.
- **Zero-Credit Offline Post-Production:** WebCodecs + Mediabunny `1.65.0` stitcher (up to 32 clips / 180s / 512 MiB, ITU-R BS.1770-5 loudness mastering, VP9/Opus WebM recovery) + `@pilio` image watermark cleaner.
- **AI Director OS:** Bottom-anchored dock with 44 modular tools, 18 core skills, 4-way 16-image ingestion, 180s/600s SSE timeouts, and bounded 20-chip Credit Rerun Modal.
- **Fail-Closed Security & Storage:** 3-tier Zero-DBMS persistence (`localStorage` 120k-char guard, isolated `chrome.storage.local` `SecretStore`, 6 SHA-256 verified IndexedDB stores) and 24-hour project-scoped `CacheStore`.
