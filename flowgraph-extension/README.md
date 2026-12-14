<div align="center">
  <a href="https://github.com/Thangterter-Pipo/flowgraph-studio">
    <img src="../docs/assets/hero-banner.png" alt="FlowGraph Studio Extension Package" width="100%" />
  </a>

  <h1>FlowGraph Studio — Extension &amp; MCP Workspace</h1>

  <p>
    Core Chrome Manifest V3 extension (<code>React 18 + XYFlow 12 + TypeScript 5.7</code>) and local <code>mcp-server</code> workspace for <strong>FlowGraph Studio</strong>.
  </p>

  <p>
    <a href="../README.md"><strong>📖 Main Project README (EN)</strong></a> ·
    <a href="../README.vi.md"><strong>🇻🇳 Tài liệu chính (VI)</strong></a> ·
    <a href="docs/PROJECT_STRUCTURE.md"><strong>🗂️ Module Map</strong></a>
  </p>
</div>

---

## 🚀 Developer Quick Start

Run all extension commands from `flowgraph-extension/`:

```bash
npm ci              # Install dependencies
npm run typecheck   # Strict TypeScript build check (tsc -b)
npm run lint        # ESLint across src/ and tests/
npm test            # Run 335 Vitest unit, contract & engine suites
npm run build       # Build dist/ + MV3 service-worker & flow-content-script
npm run package     # Create release Chrome MV3 zip archive
```

Load **`flowgraph-extension/dist/`** via `chrome://extensions/` → **Developer mode** → **Load unpacked**.

---

## 🔗 Local MCP Server (`mcp-server/`)

```bash
cd mcp-server
npm ci
npm run build
npm test
```

- **Local `stdio`:** `node dist/index.js --transport stdio`
- **Streamable HTTP:** `node dist/index.js --transport http` (`http://127.0.0.1:3846/mcp` + `ws://127.0.0.1:3846/fge-mcp`)
- Configure `MCP_AUTH_ENABLED=true` and `MCP_AUTH_TOKEN` inside `mcp-server/.env` (gitignored), then paste the exact same token into **Studio Settings → MCP Auth Token**.

See the full MCP &amp; ChatGPT Web Connector guide in [`../README.md`](../README.md#-connect-ai-agents-via-mcp-server).

---

## 🗂️ Package Layout

```text
flowgraph-extension/
├─ src/
│  ├─ ui/studio/          # React 18 + XYFlow 12 canvas, 16 templates, AI Director dock, Settings
│  ├─ ui/sidepanel/       # Chrome Side Panel & Fail-Closed Project Gate
│  ├─ agent/              # AI Director OS, WorkflowPlanner, Prompt Guards, 18 core skills, Visual QC
│  ├─ runtime/            # 20 Executors, Default 60 FPS WebCodecs Stitch, WebGPU FP16 FDnCNN cleanup
│  ├─ background/         # MV3 Service Worker, CDP handlers, flow image capture, cache & downloads
│  └─ shared/             # SecretStore (chrome.storage.local), sanitization, shared contracts
├─ mcp-server/            # Standalone Node.js MCP Server (47 tools, 6 resources, 3 prompts)
├─ public/                # manifest.json, flow-content-script.js, icons, FP16 FDnCNN weights
├─ tests/                 # 335 Vitest suites + browser E2E harnesses
└─ docs/                  # Architecture & module documentation
```

---

## 🔒 Safety Notes

- Never commit `mcp-server/.env`, API keys, cookies, or raw browser session data.
- `npm run build` refreshes `public/background/service-worker.js` (gitignored) and copies MV3 bridge files into `dist/`.
- See [`../SECURITY.md`](../SECURITY.md) for the complete trust boundary and reporting policy.
