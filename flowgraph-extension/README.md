# FlowGraph Studio — Chrome Extension Package

> **Main Repository Documentation:** See the root [`README.md`](../README.md) ([Tiếng Việt](../README.vi.md)) for the full visual showcase, architecture diagram, feature tour, and security policy.

<p align="center">
  <img src="../docs/assets/hero-banner.png" alt="FlowGraph Studio" width="90%" />
</p>

## Commands

```bash
npm ci              # Install exact dependencies
npm run dev         # Start Vite dev server
npm run typecheck   # Strict TypeScript check (tsc -b)
npm run lint        # ESLint across src/ and tests/
npm test            # Run 339 Vitest automated suites
npm run build       # Build Chrome Manifest V3 bundle into dist/
npm run package     # Package dist/ into a Chrome extension .zip
```

## Load in Chrome

1. Run `npm ci && npm run build`.
2. Open `chrome://extensions/` and enable **Developer mode**.
3. Click **Load unpacked** and select **`dist/`**.
4. Open [flow.google.com](https://flow.google.com), open the **FlowGraph Studio** Side Panel, and click **Open Studio**.

## Deep Technical Docs

- [`docs/PROJECT_STRUCTURE.md`](docs/PROJECT_STRUCTURE.md) — Module map & architecture layout
- [`docs/FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md`](docs/FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md) — AI Director OS (44 tools, 18 skills)
- [`docs/PROFESSIONAL_FILM_DELIVERY.md`](docs/PROFESSIONAL_FILM_DELIVERY.md) — Offline WebCodecs stitch & mastering
- [`docs/GEMINI_WATERMARK_INTEGRATION.md`](docs/GEMINI_WATERMARK_INTEGRATION.md) — Local image & WebGPU video watermark engine
