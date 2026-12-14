<div align="center">
  <a href="https://github.com/Thangterter-Pipo/flowgraph-studio">
    <img src="docs/assets/hero-banner.png" alt="FlowGraph Studio — Open-Source Node-Based AI Video Studio & MCP Bridge for Google Flow" width="100%" />
  </a>

  <br />
  <br />

  <h1>FlowGraph Studio</h1>

  <p>
    <strong>Turn Google Flow into an open-source, node-based AI filmmaking studio — with an AI Director, MCP Server, 60 FPS offline stitcher, and 12× WebGPU watermark cleanup running 100% client-side in Chrome.</strong>
  </p>

  <p>
    <a href="README.md"><strong>🇬🇧 English</strong></a> ·
    <a href="README.vi.md">🇻🇳 Tiếng Việt</a>
  </p>

  <p>
    <a href="https://github.com/Thangterter-Pipo/flowgraph-studio/stargazers"><img src="https://img.shields.io/github/stars/Thangterter-Pipo/flowgraph-studio?style=for-the-badge&logo=github&color=2563EB" alt="GitHub Stars" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License" /></a>
    <a href="https://github.com/Thangterter-Pipo/flowgraph-studio/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thangterter-Pipo/flowgraph-studio/ci.yml?branch=main&style=for-the-badge&logo=githubactions&label=CI" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome MV3" />
    <img src="https://img.shields.io/badge/MCP-47%20Tools%20%7C%20stdio%20%2B%20HTTP-6366F1?style=for-the-badge&logo=modelcontextprotocol&logoColor=white" alt="MCP Server" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.7" />
    <img src="https://img.shields.io/badge/Vitest-335%20Suites-7C3AED?style=for-the-badge&logo=vitest&logoColor=white" alt="335 Vitest Suites" />
  </p>

  <p>
    <a href="#-live-visual-tour">Visual Tour</a> ·
    <a href="#-why-flowgraph-studio">Why FlowGraph</a> ·
    <a href="#-key-capabilities">Features</a> ·
    <a href="#-connect-ai-agents-via-mcp-server">MCP Server</a> ·
    <a href="#-community-filmmaking-skills">Custom Skills</a> ·
    <a href="#-interface-gallery">Gallery</a> ·
    <a href="#-architecture">Architecture</a> ·
    <a href="#-quick-start">Quick Start</a> ·
    <a href="#-security--trust-boundaries">Security</a>
  </p>
</div>

> [!TIP]
> **100% Free & Open-Source (MIT) — No subscription, no paywall, no middleman backend.**
> Bring your own Google Flow session and (optionally) your own OpenAI / Gemini API key. FlowGraph Studio automates the repetitive node wiring, continuity locking, and local post-production so you can focus on storytelling.

---

## 🎬 Live Visual Tour

> Compile ideas or `.docx` screenplays into reproducible multi-scene DAGs (`Prompt → Gemini Enhance → T2I → 4K Upscale → Storyboard 3×3 Split → I2V / Last-Frame Continuity → Default 60 FPS Offline Stitch & WebGPU Watermark Cleanup`) directly over your authorized Google Flow session — **zero external GPU, zero cloud upload, zero cookie harvesting**.

<div align="center">
  <img src="docs/assets/demo-tour.gif" alt="FlowGraph Studio Product Tour" width="92%" />
  <br />
  <sub><em>Side Panel Project Gate → Typed Light/Dark DAG Canvas → 4K Storyboard 3×3 Split → 16 Pro Templates → Credit Guard Modal</em></sub>
</div>

---

## ⚡ Why FlowGraph Studio?

Producing a cohesive 8–12 shot AI short film directly in the standard Google Flow web UI means dozens of fragile manual steps: copy-pasting prompts, tracking character references across scenes, wasting credits on full retries when one clip fails, and moving clips into external video editors for stitching and cleanup.

| Capability | Manual Google Flow UI | Local ComfyUI | Closed Video SaaS | **FlowGraph Studio** |
| :--- | :---: | :---: | :---: | :---: |
| **Multi-Scene Visual DAG** | ❌ Single-shot only | ✅ Requires local GPU | ⚠️ Closed / subscription | ✅ **20 Executors · 16 Templates · Schema v5** |
| **Native Google Flow Session** | ✅ Built-in | ❌ Disconnected | ❌ Separate account | ✅ **Fail-Closed Project Gate & MediaRef** |
| **0-Credit Local Post-Production** | ❌ External NLE required | ⚠️ Python custom nodes | ❌ Paid render queue | ✅ **Default 60 FPS WebCodecs Stitch + 12× WebGPU Cleanup** |
| **Built-in AI Director + `.docx`** | ❌ None | ❌ None | ⚠️ Single-prompt chat | ✅ **Natural Prompt / Word `.docx` → Full DAG + Gemini Enhance** |
| **External AI Control (MCP)** | ❌ None | ⚠️ Third-party wrappers | ❌ Locked down | ✅ **47 MCP Tools · 6 Resources · `stdio` & Streamable HTTP** |
| **Extensible AI Skills (`/skill`)** | ❌ None | ❌ None | ❌ Proprietary prompts | ✅ **18 Built-in Skills + Community Custom Skills** |
| **Privacy & CAPTCHA Respect** | ✅ Native Google session | — Local only | ⚠️ Cloud key custody | ✅ **100% Client-Side MV3 · Zero CAPTCHA Bypass** |

---

## 🚀 Key Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Typed Visual Workflow Canvas</h3>
      <p>Powered by <strong>React 18 + XYFlow 12</strong> with <strong>20 verified runtime executors</strong>, strict typed ports, <strong>Light/Dark themes</strong>, and live <strong>English / Vietnamese (EN / VI)</strong> switching. Unified <code>Image to Video</code> enforces clean Start Frame <code>XOR</code> 1–3 Reference Images with zero ambiguity.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎬 AI Director OS + Word (<code>.docx</code>) Ingestion</h3>
      <p>Describe your film in plain text — or drop a <strong>Word (<code>.docx</code>) screenplay with embedded character images</strong> — and AI Director plans shots, locks character identity, optionally wires native <strong>Gemini Enhance</strong> nodes, and passes a strict <strong>Prompt Contradiction Guard</strong> before spending a single credit.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🔗 Open MCP Server (Claude · Cursor · ChatGPT)</h3>
      <p>Control the live Chrome Studio canvas from <strong>Claude Desktop, Cursor, Antigravity, Codex CLI, or ChatGPT Web Connectors</strong> via <strong>47 MCP tools, 6 live resources, and 3 director prompts</strong> over local <code>stdio</code> or Bearer-authenticated <strong>Streamable HTTP</strong>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Default 60 FPS Stitch &amp; 12× WebGPU Cleanup</h3>
      <p>Stitch up to <strong>32 clips (180s / 512 MiB)</strong> directly inside Chrome at <strong>60 FPS by default</strong> using <strong>WebCodecs + Mediabunny 1.65</strong> with ITU-R BS.1770-5 loudness mastering and VP9/Opus WebM recovery. Clean authorized image (<code>@pilio</code>) and video watermarks locally via a native <strong>FP16 WebGPU FDnCNN kernel (89.3s → 7.5s, 1.28 MB zero-WASM)</strong>.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎞️ 4K Storyboard 9-Grid &amp; 16 Pro Templates</h3>
      <p>Generate a 3×3 contact sheet, enforce mandatory <strong>4K Upscale</strong> verified by <code>verifyUpscaleRaster</code> (<code>≥3600px</code>), trim borders cleanly, and fan out into <strong>9 parallel I2V shots</strong>. Launch <strong>16 built-in templates</strong> in one click — from <em>12-Scene 9:16 Drama</em> and <em>Character Bible 4K</em> to <em>0-Credit Local Watermark Cleanup</em>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Fail-Closed Guards, Cache &amp; Audit Logs</h3>
      <p>6-layer provenance &amp; schema validation, <strong>24-hour project-scoped CacheStore</strong>, sequential execution safety, mandatory <strong>Human-in-the-Loop Credit Approval Modal</strong> before paid runs, single-node retry/resume, and <strong>50-run realtime execution logs</strong>.</p>
    </td>
  </tr>
</table>

---

## 🤖 Connect AI Agents via MCP Server

FlowGraph Studio ships with a dedicated **Model Context Protocol (MCP) Server** (`flowgraph-extension/mcp-server`) so any external AI coding or reasoning agent can inspect the canvas, read your Film Bible, build complete multi-scene DAGs, run preflight validation, and request human-approved renders.

```text
External AI Client (Claude Desktop / Cursor / Antigravity / Codex / ChatGPT Web)
        │  JSON-RPC 2.0 (Local stdio  OR  Streamable HTTP + Bearer Token)
        ▼
FlowGraph MCP Server (Node.js · 127.0.0.1:3846 · 47 Tools · 6 Resources · 3 Prompts)
        │  Authenticated WebSocket Bridge (ws://127.0.0.1:3846/fge-mcp)
        ▼
Chrome Studio Extension (AI Director Dock → [MCP] mode · Mutual Exclusion · Self-Healing Guards)
```

### 1. Build the MCP Server & Configure `.env`

```bash
cd flowgraph-extension/mcp-server
npm ci
npm run build
```

Create `flowgraph-extension/mcp-server/.env` (gitignored):

```env
MCP_TRANSPORT=http
MCP_HTTP_HOST=127.0.0.1
MCP_HTTP_PORT=3846
MCP_AUTH_ENABLED=true
MCP_AUTH_TOKEN=fgmcp_replace_with_your_64_hex_secret
```

> [!IMPORTANT]
> **Single Source of Truth for Auth Token:** To rotate your token, edit `MCP_AUTH_TOKEN` manually in `mcp-server/.env`, restart the MCP server, then paste the exact same token into **Studio Settings → MCP Auth Token** (stored isolated in `chrome.storage.local`) and toggle the AI Director dock to **`[MCP]`**.

### 2. Choose Your Client Transport

<details open>
<summary><strong>Option A — Local <code>stdio</code> (Claude Desktop · Cursor · Antigravity · Codex CLI)</strong></summary>

```json
{
  "mcpServers": {
    "flowgraph-studio": {
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/flowgraph-extension/mcp-server/dist/index.js",
        "--transport",
        "stdio"
      ],
      "env": {
        "MCP_HTTP_HOST": "127.0.0.1",
        "MCP_HTTP_PORT": "3846",
        "MCP_AUTH_ENABLED": "true",
        "MCP_AUTH_TOKEN": "YOUR_TOKEN_FROM_ENV"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Option B — Streamable HTTP + Bearer Token (Remote Clients &amp; ChatGPT Web Connectors)</strong></summary>

Start the persistent HTTP MCP server:

```bash
cd flowgraph-extension/mcp-server
node dist/index.js --transport http
```

- **Local / Remote MCP clients:** connect to `http://127.0.0.1:3846/mcp` with HTTP header `Authorization: Bearer <MCP_AUTH_TOKEN>`.
- **ChatGPT Web (Apps &amp; Connectors → Developer Mode):** expose port `3846` over HTTPS while preserving the DNS-rebinding Host allowlist (`127.0.0.1:3846`):

```bash
cloudflared tunnel --url http://127.0.0.1:3846 --http-host-header 127.0.0.1:3846
```

Then register `https://<your-tunnel-domain>/mcp` in **ChatGPT → Settings → Apps &amp; Connectors → Developer Mode → Create Connector**.

</details>

> [!NOTE]
> **Built-in Self-Healing Guardrails:** When an external agent (such as ChatGPT or Claude) submits contradictory style directives (e.g., mixing `"3D animation"` with `"Photorealistic"`), FlowGraph Studio blocks the build with `PROMPT_CONTRADICTION_BLOCKED` at **0 credits**, prompting the agent to inspect `get_film_bible` / `get_production_handbook`, fix the conflict, and re-verify via `validate_graph`.

---

## 🧠 Community Filmmaking Skills

FlowGraph Studio isn't meant to replace human directors — it's designed to **encode real filmmaking craft into reusable AI Skills (`/skill`)**.

- **18 Built-in Production Skills** across 5 departments (Pre-Production, Visual &amp; Cinematography, Prompt Engineering, Continuity &amp; Editing, Post-Production &amp; QC).
- **Custom Skills Manager:** Author, import, export, or pull community `.md` skills directly from GitHub so AI Director learns your exact rules for framing, lighting ratios, pacing, character locking, or regional dialogue.
- **Call for Filmmakers &amp; Prompt Engineers:** Have battle-tested recipes for Veo / Nano Banana camera moves, lighting continuity, or genre pacing? Open a PR to share your Skill or Workflow Template with the community!

---

## 🖼️ Interface Gallery

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-dark-9grid.png" alt="4K Storyboard 9-Grid DAG" width="100%" />
      <br />
      <strong>4K Storyboard 9-Grid Pipeline (Dark Mode)</strong><br />
      <sub>Mandatory 4K Upscale → Storyboard Split 3×3 → 9 parallel I2V shots</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-light-workflow.png" alt="Light Mode Executed DAG" width="100%" />
      <br />
      <strong>Clean Light Mode Canvas</strong><br />
      <sub>Completed <code>Prompt → T2I → I2V → Export</code> workflow with inline previews</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-templates.png" alt="Built-in Templates Library" width="100%" />
      <br />
      <strong>16 Built-in Templates &amp; 2K Compare Slider</strong><br />
      <sub>Character Sheets, multi-scene consistency &amp; interactive Before/After preview</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-sidepanel.png" alt="Side Panel & Project Gate" width="100%" />
      <br />
      <strong>Side Panel &amp; Fail-Closed Project Gate</strong><br />
      <sub>Locks workflows strictly to the active Google Flow <code>projectId</code></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-credit-guard.png" alt="Bounded Credit Rerun Guard Modal" width="100%" />
      <br />
      <strong>Human-in-the-Loop Credit Guard</strong><br />
      <sub>Bounded 20-chip scope preview before any uncached credit-spending rerun</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-run-history.png" alt="Realtime Run Logs and History" width="100%" />
      <br />
      <strong>Realtime Execution Logs &amp; Audit History</strong><br />
      <sub>Per-node diagnostics across 50 stored runs</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>📸 View Full Multi-Scene Canvas + Project Media Library</strong></summary>
<br />
<p align="center">
  <img src="docs/assets/showcase-multiscene-media.png" alt="Multi-Scene Workflow with Media Library" width="95%" />
</p>
</details>

---

## 🏗️ Architecture

FlowGraph Studio runs **100% client-side inside Chrome Manifest V3** with a **Zero-Backend, Zero-DBMS 3-Tier Browser Storage** model — keeping your Google session cookies strictly inside Chrome and your API / MCP secrets isolated from UI state and exported workflows.

```mermaid
flowchart TB
    subgraph EXTERNAL_AI["External AI Ecosystem (Optional)"]
        MCP_CLI["External MCP Clients<br/>Claude Desktop · Cursor · Antigravity · ChatGPT Web"]
        MCP_SRV["Local MCP Server (Node.js :3846)<br/>47 Tools · 6 Resources · 3 Prompts<br/>stdio + Streamable HTTP (Bearer + Host Guard)"]
        AI_GW["User AI Gateway (BYOK)<br/>OpenAI / Gemini / Compatible SSE<br/>(180s Idle / 600s Cap)"]
        MCP_CLI <-->|JSON-RPC 2.0| MCP_SRV
    end

    subgraph CHROME["Chrome Extension Manifest V3 (100% Client-Side Trust Boundary)"]
        direction TB
        SP["Side Panel UI<br/>Project Switcher · Fail-Closed Project Gate"]
        UI["Studio UI (React 18 + XYFlow 12)<br/>16 Templates · AI Director OS · 18+ Skills · [Chat AI | MCP] Dock"]
        GPU["Zero-Credit Local Media Engine<br/>WebCodecs 60 FPS Stitch (Mediabunny 1.65)<br/>WebGPU FP16 FDnCNN (1.28 MB) · @pilio Sandbox"]
        SW["MV3 Service Worker<br/>GraphValidator · 20 Executors · Mutex · 24h CacheStore"]
        CS["Flow Content Script<br/>DOM/RPC Bridge · 4K Raster Verify · Zero Bypass"]
        DB["3-Tier Zero-DBMS Browser Storage<br/>localStorage (Schema v5) · chrome.storage.local (SecretStore) · 6 IndexedDB (SHA-256)"]

        SP <--> UI
        UI --> GPU
        UI <--> SW
        SW <--> CS
        SW <--> DB
    end

    FLOW["Google Flow Web Session<br/>Veo · Nano Banana · 2K/4K<br/>(Authorized Session + Native reCAPTCHA)"]
    NAT["NativeStitchBridge (Optional)<br/>Local FFmpeg Cut-Only Fallback"]

    MCP_SRV <-->|"ws://127.0.0.1:3846/fge-mcp<br/>(Bearer Auth)"| UI
    UI <-->|SSE + Tools| AI_GW
    CS <-->|Authorized HTTPS Session| FLOW
    DB -.->|Opt-in Disk Handoff| NAT
```

---

## ⚙️ Quick Start

### Prerequisites
- **Google Chrome** (Chromium 120+ with WebCodecs &amp; WebGPU recommended)
- **Node.js 20+** and `npm`
- An authorized **Google Flow** (`flow.google.com`) account signed into Chrome

### 1. Clone &amp; Build the Extension
```bash
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension
npm ci
npm run build
```

### 2. Load Unpacked in Chrome
1. Navigate to `chrome://extensions/` and toggle **Developer mode** (top-right).
2. Click **Load unpacked** and select **`flowgraph-extension/dist/`**.
3. Open [flow.google.com](https://flow.google.com), click the **FlowGraph Studio** extension icon to open the Side Panel, pick your active project, and click **Open Studio**.

### 3. Optional: Enable Built-in AI Director or External MCP
- **Built-in AI Director:** Open **Settings (`Cài đặt`)** in Studio and enter your personal OpenAI- or Gemini-compatible API endpoint &amp; key (saved strictly inside isolated `chrome.storage.local`).
- **External MCP Agents:** Follow [Connect AI Agents via MCP Server](#-connect-ai-agents-via-mcp-server) above.

---

## 📦 Node Reference &amp; Templates

<details>
<summary><strong>🔌 20 Verified Runtime Executors</strong></summary>

| Category | Node Kinds | Highlights |
| :--- | :--- | :--- |
| **Inputs** | `prompt`, `imageInput`, `videoInput`, `uploadImage`, `mediaInput` | Typed text/media entrypoints (with legacy `uploadImage` &amp; `mediaInput` backward compatibility) |
| **AI &amp; Enhance** | `gemini` | Cinematic prompt expansion with character-consistency constraints; natively wireable by `plan_video_workflow` |
| **Image** | `t2i`, `imageUpscale`, `storyboardSplit`, `imageWatermarkRemove` | Streamlined `x1` Nano Banana T2I, calibrated 2K/4K raster verify (`≥3600px`), 3×3 4K storyboard split, 0-credit `@pilio` cleanup |
| **Video** | `t2v`, `i2v`, `extend`, `interpolation`, `reference`, `videoUpscale`, `videoLastFrame`, `videoConcat`, `videoWatermarkRemove` | Unified `i2v` (Start XOR 1–3 Ref), Start-End interpolation, 1080p upscale, **default 60 FPS** WebCodecs stitch, 12× WebGPU FDnCNN cleanup |
| **Output** | `download` | Exact project-scoped media attribution &amp; local download |

</details>

<details>
<summary><strong>🎬 16 Built-in Production Templates</strong></summary>

- **Character &amp; Short Film (5):** Character Bible Sheet 4K, 3-Scene Character Consistency, Product Hero 8s, Cinematic Establishing 8s, Before/After Morph 8s
- **Multi-Scene Production (3):** Storyboard 9-Grid Film (72s), Dialogue Two-Shot 16s, UGC Ad 32s
- **Long-Form Series (1):** Vietnamese Reality Drama 9:16 — 12-Scene 3-Act Pipeline (96s–120s)
- **Practical &amp; 0-Credit Post-Prod (7):** Image Studio 2K, Reference Scene, Last-Frame Continuity, Video Delivery 1080p, Photo-to-Video 8s, Local Image Watermark Clean (0 cr), Local Video Watermark Clean (0 cr)

</details>

---

## 🧪 Development &amp; Quality Verification

Run from `flowgraph-extension/`:

```bash
npm run typecheck   # Strict TypeScript check (tsc -b)
npm run lint        # ESLint across src/ and tests/
npm test            # 335 Vitest unit, contract & engine suites
npm run build       # Production Vite + MV3 service-worker & bridge bundle
npm run package     # Zip packaged Chrome MV3 extension
```

For the MCP server (`flowgraph-extension/mcp-server/`):

```bash
npm run build       # Compile TypeScript MCP server to dist/
npm test            # Run MCP transport, auth, and bridge contract tests
```

- **Architecture &amp; Module Map:** See [`flowgraph-extension/docs/PROJECT_STRUCTURE.md`](flowgraph-extension/docs/PROJECT_STRUCTURE.md) and [`flowgraph-extension/README.md`](flowgraph-extension/README.md).

---

## 🔒 Security &amp; Trust Boundaries

FlowGraph Studio is engineered around strict **fail-closed** boundaries:
- **Zero Backend / Zero Telemetry:** Everything executes locally in Chrome; no Google session cookies or OAuth tokens ever leave your browser.
- **Credential Isolation (`SecretStore`):** Personal AI API keys and `MCP_AUTH_TOKEN` live exclusively in `chrome.storage.local` and are scrubbed from workflow `.json` exports, `localStorage`, and chat/audit logs.
- **MCP Transport Hardening:** Loopback-bound HTTP (`127.0.0.1:3846`), strict `Host` header allowlist (`FORBIDDEN_HOST` DNS-rebinding defense), origin policy, and Bearer Token authentication synced manually via `.env`.
- **Fail-Closed Project Gate &amp; Credit Guard:** Workflows refuse to execute if `projectId` or media provenance cannot be verified, and paid runs require explicit human confirmation.
- **Zero CAPTCHA / Quota Bypass:** FlowGraph **never** solves, spoofs, or bypasses Google reCAPTCHA, account entitlements, or quota controls.

See [`SECURITY.md`](SECURITY.md) for full details and vulnerability reporting.

---

## 🗺️ Roadmap

- [x] Chrome MV3 Studio Canvas (React Flow 12), 20 Runtime Executors &amp; 16 Built-in Templates
- [x] 4K Storyboard 9-Grid with calibrated `verifyUpscaleRaster` (`≥3600px`)
- [x] Default 60 FPS 0-Credit Offline WebCodecs Stitcher (with VP9/Opus WebM recovery)
- [x] Native WebGPU FP16 FDnCNN Video Watermark Cleanup (`89.3s → 7.5s`, 1.28 MB zero-WASM)
- [x] AI Director OS with Word (`.docx`) ingestion, native Gemini Enhance planning &amp; Prompt Contradiction Guard
- [x] Local MCP Server (47 Tools, 6 Resources, `stdio` + Streamable HTTP Bearer Auth) for Claude, Cursor &amp; ChatGPT
- [ ] Community Filmmaking Skills Hub (curated genre, cinematography &amp; lighting skill packs)
- [ ] Scheduled read-only DOM/RPC canary checks for upstream Google Flow UI drift
- [ ] Chrome Web Store publication (`manifest.prod.json`)

---

## 🤝 Contributing &amp; Community

Contributions, bug reports, workflow templates, and **custom filmmaking AI Skills** are warmly welcome! Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a Pull Request.

If **FlowGraph Studio** saves you hours of manual prompting or helps you craft consistent AI films, please consider giving this repository a **⭐ Star** — it motivates continued open-source development and helps more creators find the project!

<div align="center">
  <a href="https://star-history.com/#Thangterter-Pipo/flowgraph-studio&Date">
    <img src="https://api.star-history.com/svg?repos=Thangterter-Pipo/flowgraph-studio&type=Date" alt="Star History Chart" width="680" />
  </a>
</div>

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.

<sub><em>Disclaimer: FlowGraph Studio is an independent open-source Chrome extension created by Capstone Team C1SE.61 (Duy Tan University — International School). It is not affiliated with, endorsed by, or sponsored by Google LLC. Users are responsible for complying with Google Flow's Terms of Service and content rights when processing media.</em></sub>
