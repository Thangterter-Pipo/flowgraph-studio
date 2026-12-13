<div align="center">
  <a href="https://github.com/Thangterter-Pipo/flowgraph-studio">
    <img src="docs/assets/hero-banner.png" alt="FlowGraph Studio — Visual Node-Based AI Video Workflow Studio for Google Flow" width="100%" />
  </a>

  <br />
  <br />

  <p>
    <strong>Turn Google Flow into a reproducible, node-based AI filmmaking studio — 100% client-side inside Chrome.</strong>
  </p>

  <p>
    <a href="README.md"><strong>English</strong></a> ·
    <a href="README.vi.md">Tiếng Việt</a>
  </p>

  <p>
    <a href="https://github.com/Thangterter-Pipo/flowgraph-studio/stargazers"><img src="https://img.shields.io/github/stars/Thangterter-Pipo/flowgraph-studio?style=for-the-badge&logo=github&color=2563EB" alt="GitHub Stars" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License" /></a>
    <a href="https://github.com/Thangterter-Pipo/flowgraph-studio/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thangterter-Pipo/flowgraph-studio/ci.yml?branch=main&style=for-the-badge&logo=githubactions&label=CI" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome MV3" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/React-18%20%2B%20XYFlow%2012-0EA5E9?style=for-the-badge&logo=react&logoColor=white" alt="React + XYFlow" />
    <img src="https://img.shields.io/badge/Vitest-339%20Suites-7C3AED?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest Suites" />
  </p>

  <p>
    <a href="#-live-visual-tour">Visual Tour</a> ·
    <a href="#-why-flowgraph-studio">Why FlowGraph</a> ·
    <a href="#-key-capabilities">Features</a> ·
    <a href="#-interface-gallery">Gallery</a> ·
    <a href="#-architecture">Architecture</a> ·
    <a href="#-quick-start">Quick Start</a> ·
    <a href="#-security--trust-boundaries">Security</a>
  </p>
</div>

---

## 🎬 Live Visual Tour

> Build multi-scene AI films (`Prompt → T2I → 4K Upscale → Storyboard 3×3 Split → 9× I2V → 0-Credit Offline Stitch & WebGPU Watermark Cleanup`) directly on top of your authorized Google Flow browser session — **no external GPU, no backend server, no cookie harvesting**.

<div align="center">
  <img src="docs/assets/demo-tour.gif" alt="FlowGraph Studio 5-Step Product Tour" width="92%" />
  <br />
  <sub><em>Side Panel Project Gate → Typed Light/Dark DAG Canvas → 4K Storyboard 3×3 Split → 16 Pro Templates → Credit Guard Modal</em></sub>
</div>

---

## ⚡ Why FlowGraph Studio?

Producing a cohesive 9-shot AI video directly in the default Google Flow web UI requires dozens of repetitive manual steps: re-typing prompts, hunting through media galleries for reference frames, wasting credits on full retries when one shot fails, and exporting clips into external video editors.

| Capability | Manual Google Flow UI | Local ComfyUI | Closed Video SaaS | **FlowGraph Studio** |
| :--- | :---: | :---: | :---: | :---: |
| **Reusable Multi-Scene DAG** | ❌ Single-shot only | ✅ Requires local GPU | ⚠️ Closed / rigid | ✅ **21 Executors · 16 Templates · Schema v5** |
| **Native Google Flow Session** | ✅ Built-in | ❌ Not connected | ❌ Separate account | ✅ **Fail-closed Project Gate & MediaRef** |
| **Zero-Credit Local Post-Prod** | ❌ External NLE needed | ⚠️ Python custom nodes | ❌ Paid render queue | ✅ **WebCodecs Stitch + 12× WebGPU Watermark** |
| **AI Director & Credit Approval** | ❌ None | ❌ None | ⚠️ Single-prompt chat | ✅ **44 Tools · 18 Skills · 20-Chip Credit Guard** |
| **Privacy & CAPTCHA Respect** | ✅ Native Google session | — Local only | ⚠️ Often requires keys | ✅ **100% Client-Side MV3 · Zero CAPTCHA Bypass** |

---

## 🚀 Key Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Typed Visual Workflow Canvas</h3>
      <p>Built on <strong>React 18 + XYFlow 12</strong> with <strong>21 runtime executors</strong>, <strong>16 sidebar nodes</strong>, strict typed ports, <strong>Light/Dark themes</strong>, and live <strong>English / Vietnamese (EN / VI)</strong> switching. Unified <code>Image to Video</code> supports Start Frame <code>XOR</code> 1–3 Reference Images cleanly.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎞️ 4K Storyboard 9-Grid Pipeline</h3>
      <p>Generate a consistent 3×3 contact sheet, enforce mandatory <strong>4K Upscale</strong> verified by calibrated <code>verifyUpscaleRaster</code> (<code>≥3600px</code>), trim gutters cleanly, and fan out into <strong>9 parallel I2V shots</strong> with exact identity continuity.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ 0-Credit Offline Stitch &amp; 12× WebGPU Cleanup</h3>
      <p>Composite up to <strong>32 clips (180s / 512 MiB)</strong> locally via <strong>WebCodecs + Mediabunny 1.65</strong> with ITU-R BS.1770-5 loudness mastering and automatic VP9/Opus WebM fallback. Remove image (<code>@pilio</code>) and video watermarks locally using a native <strong>FP16 WebGPU FDnCNN kernel (89.3s → 7.5s, 1.28 MB zero-WASM weights)</strong>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎬 AI Director OS &amp; MCP Bridge</h3>
      <p>Built-in bottom-dock <strong>AI Director</strong> with <strong>44 modular tools</strong>, <strong>18 production skills</strong>, 4-way 16-image ingestion, 180s/600s SSE resilience, and optional local <strong>MCP Server</strong> integration — always gated by explicit human credit approval.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📚 16 Production-Ready Templates</h3>
      <p>Launch complete pipelines in one click: <em>Character Bible Sheet 4K</em>, <em>3-Scene Character Consistency</em>, <em>Storyboard 9-Grid Film</em>, <em>32s UGC Ad</em>, <em>Cooking Shorts</em>, and <em>60s Character-Lock Film</em> — complete with interactive Before/After 2K Upscale sliders.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Project-Scoped Cache, Guards &amp; Logs</h3>
      <p>6-layer connection &amp; provenance guards, <strong>24-hour project-scoped CacheStore</strong>, sequential execution safety, <strong>20-chip Credit Warning Modal</strong> before paid reruns, single-node retry, and <strong>50-run realtime audit logs</strong>.</p>
    </td>
  </tr>
</table>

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
      <sub>Per-node diagnostics across 50 stored runs (24/24 nodes verified)</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>📸 View Full Multi-Scene Canvas + 105-Item Project Media Library</strong></summary>
<br />
<p align="center">
  <img src="docs/assets/showcase-multiscene-media.png" alt="Multi-Scene Workflow with Media Library" width="95%" />
</p>
</details>

---

## 🏗️ Architecture

FlowGraph Studio runs **100% client-side inside Chrome Manifest V3** using a **Zero-Backend, Zero-DBMS 3-Tier Storage** model so your Google session cookies never leave your browser and API keys stay isolated from UI state and workflow JSON.

```mermaid
flowchart TB
    subgraph CHROME["Chrome Extension Manifest V3 (100% Client-Side Trust Boundary)"]
        direction TB
        SP["Side Panel UI<br/>Project Switcher · Project Gate"]
        UI["Studio UI (React 18 + XYFlow 12)<br/>16 Templates · AI Director Dock · WebCodecs Stitch"]
        GPU["Local Media Engine<br/>WebGPU FP16 FDnCNN · @pilio · Sandbox"]
        SW["MV3 Service Worker<br/>GraphValidator · 21 Executors · Mutex · Cache 24h"]
        CS["Flow Content Script<br/>DOM/RPC Bridge · 4K Raster Verify · 0 Bypass"]
        DB["3-Tier Zero-DBMS Storage<br/>localStorage (Schema v5) · SecretStore · 6 IndexedDB (SHA-256)"]

        SP <--> UI
        UI --> GPU
        UI <--> SW
        SW <--> CS
        SW <--> DB
    end

    FLOW["Google Flow Web Session<br/>Veo · Nano Banana · 2K/4K<br/>(Authorized Session + Native reCAPTCHA)"]
    AI["AI Gateway (Optional)<br/>OpenAI / Gemini / 9Router<br/>(SSE 180s Idle / 600s Cap)"]
    NAT["NativeStitchBridge (Optional)<br/>Local FFmpeg Cut-Only Fallback"]

    CS <-->|HTTPS Session| FLOW
    UI <-->|SSE + 44 Tools| AI
    DB -.->|Opt-in Disk Handoff| NAT
```

---

## ⚙️ Quick Start

### Prerequisites
- **Google Chrome** (Chromium 120+ with WebCodecs & WebGPU recommended)
- **Node.js 20+** and `npm`
- An authorized **Google Flow** (`flow.google.com`) account signed into Chrome

### 1. Clone & Build
```bash
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension
npm ci
npm run build
```

### 2. Load Unpacked in Chrome
1. Open `chrome://extensions/` and enable **Developer mode** (top-right).
2. Click **Load unpacked** and select **`flowgraph-extension/dist/`**.
3. Open [flow.google.com](https://flow.google.com), click the **FlowGraph Studio** extension icon to open the Side Panel, pick a project, and click **Open Studio**.

### 3. Optional: Configure AI Director
Open **Settings (`Cài đặt`)** in Studio to connect any OpenAI- or Gemini-compatible endpoint (including local gateways). Your API key is stored strictly inside isolated `chrome.storage.local` (`SecretStore`) and is never written to workflow JSON, `localStorage`, or logs.

---

## 📦 Node Reference & Templates

<details>
<summary><strong>🔌 21 Registered Runtime Executors (16 Sidebar Nodes)</strong></summary>

| Category | Nodes | Notes |
| :--- | :--- | :--- |
| **Inputs** | `prompt`, `imageInput`, `videoInput` | Typed text/media entrypoints (`uploadImage` & `mediaInput` preserved for backward compatibility) |
| **AI & Enhance** | `gemini` | Cinematic prompt expansion with character-consistency constraints |
| **Image** | `t2i`, `imageSelect`, `imageUpscale`, `storyboardSplit`, `imageWatermarkRemove` | Batch x1–x4 T2I, calibrated 2K/4K raster verify, 3×3 4K storyboard split, 0-credit `@pilio` cleaner |
| **Video** | `t2v`, `i2v`, `extend`, `interpolation`, `videoUpscale`, `videoLastFrame`, `videoConcat`, `videoWatermarkRemove` | Unified `i2v` (Start XOR 1–3 Ref), Start-End interpolation, 1080p upscale, WebCodecs stitch, 12× WebGPU FDnCNN cleaner |
| **Output & Legacy** | `download`, `reference` | Exact project-scoped download + legacy `reference` executor compatibility |

</details>

<details>
<summary><strong>🎬 16 Built-in Workflow Templates</strong></summary>

- **Character & Consistency:** Character Bible Sheet 4K, 3-Scene Character Consistency, 60s Character-Lock Film, Reference Scene
- **Cinematography & Shorts:** Storyboard 9-Grid Film (72s), Cinematic Establishing 8s, Dialogue Two-Shot 16s, Last-Frame Continuity, Before/After Morph 8s
- **Commercial & Food:** Product Hero 8s, UGC Ad 32s, Cooking Shorts (40s & 10-Shot)
- **Image & Delivery:** Image Studio 2K, Image Batch Select, Video Delivery 1080p

</details>

---

## 🧪 Development & Quality Verification

Run from `flowgraph-extension/`:

```bash
npm run typecheck   # Strict TypeScript check (tsc -b)
npm run lint        # ESLint across src/ and tests/
npm test            # 339 Vitest unit, contract & engine suites
npm run build       # Production Vite + MV3 service-worker bundle
npm run package     # Zip packaged Chrome MV3 extension
```

- **Automated Verification:** 339 Vitest test suites (`tests/unit`, `src/qa`, `src/engine/__tests__`) + offline Python mastering suites.
- **Repository Structure:** See [`flowgraph-extension/docs/PROJECT_STRUCTURE.md`](flowgraph-extension/docs/PROJECT_STRUCTURE.md) for the complete architecture & module map.

---

## 🔒 Security & Trust Boundaries

FlowGraph Studio is engineered around strict **fail-closed** boundaries:
- **Zero Backend / Zero Telemetry:** Everything runs locally in Chrome; no Google session cookies or OAuth tokens are extracted or transmitted to third-party servers.
- **Credential Isolation (`SecretStore`):** Optional AI Gateway API keys reside exclusively in `chrome.storage.local` and are stripped from exported `.json` workflows and diagnostic logs.
- **Fail-Closed Project Gate:** Workflows refuse to dispatch or attach media when `projectId` or asset provenance cannot be verified.
- **Zero CAPTCHA / Quota Bypass:** FlowGraph **never** solves, spoofs, or bypasses Google reCAPTCHA, account tier limits (e.g., 4K Ultra entitlements), or quota controls.

See [`SECURITY.md`](SECURITY.md) for full details and vulnerability reporting.

---

## 🗺️ Roadmap

- [x] Chrome MV3 Studio Canvas (React Flow 12), 21 Executors & 16 Built-in Templates
- [x] 4K Storyboard 9-Grid with calibrated `verifyUpscaleRaster`
- [x] 0-Credit Offline WebCodecs Stitcher (with VP9/Opus WebM fallback)
- [x] Native WebGPU FP16 FDnCNN Video Watermark Removal (`89.3s → 7.5s`)
- [x] AI Director OS (44 tools, 18 skills), Bounded Credit Modal & EN/VI i18n
- [ ] Scheduled read-only DOM/RPC canary checks for upstream Google Flow UI drift
- [ ] Proactive account-tier capability badges (e.g., 4K Ultra availability) in node inspectors
- [ ] Chrome Web Store publication (`manifest.prod.json`)

---

## 🤝 Contributing & Support

Contributions, bug reports, workflow templates, and ideas are warmly welcome! Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a Pull Request.

If **FlowGraph Studio** saves you hours of manual prompting or helps you produce consistent AI films, please consider giving this repository a **⭐ Star** — it helps more creators discover the project!

<div align="center">
  <a href="https://star-history.com/#Thangterter-Pipo/flowgraph-studio&Date">
    <img src="https://api.star-history.com/svg?repos=Thangterter-Pipo/flowgraph-studio&type=Date" alt="Star History Chart" width="680" />
  </a>
</div>

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.

<sub><em>Disclaimer: FlowGraph Studio is an independent open-source Chrome extension built by Capstone Team C1SE.61 (Duy Tan University — International School). It is not affiliated with, endorsed by, or sponsored by Google LLC.</em></sub>
