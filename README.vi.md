<div align="center">
  <a href="https://github.com/Thangterter-Pipo/flowgraph-studio">
    <img src="docs/assets/hero-banner.png" alt="FlowGraph Studio — Studio quy trình video AI mã nguồn mở & MCP Server cho Google Flow" width="100%" />
  </a>

  <br />
  <br />

  <h1>FlowGraph Studio</h1>

  <p>
    <strong>Biến Google Flow thành xưởng sản xuất video AI mã nguồn mở dạng kéo-thả node — tích hợp AI Director, MCP Server, ghép video 60 FPS và xóa watermark WebGPU chạy 100% cục bộ trong Chrome.</strong>
  </p>

  <p>
    <a href="README.md">🇬🇧 English</a> ·
    <a href="README.vi.md"><strong>🇻🇳 Tiếng Việt</strong></a>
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
    <a href="#-trải-nghiệm-trực-quan">Xem nhanh</a> ·
    <a href="#-vì-sao-chọn-flowgraph-studio">So sánh</a> ·
    <a href="#-tính-năng-cốt-lõi">Tính năng</a> ·
    <a href="#-kết-nối-ai-agent-qua-mcp-server">MCP Server</a> ·
    <a href="#-cùng-cộng-đồng-xây-dựng-skill-làm-phim">Custom Skills</a> ·
    <a href="#-thư-viện-giao-diện-thực-tế">Giao diện</a> ·
    <a href="#-kiến-trúc-hệ-thống">Kiến trúc</a> ·
    <a href="#-cài-đặt-nhanh-trong-30-giây">Cài đặt</a> ·
    <a href="#-bảo-mật--ranh-giới-tin-cậy">Bảo mật</a>
  </p>
</div>

> [!TIP]
> **100% Miễn phí & Mã nguồn mở (MIT) — Không thu phí công cụ, không gói thành viên, không máy chủ trung gian.**
> Bạn chỉ cần phiên Google Flow của chính mình và (tùy chọn) API Key cá nhân của OpenAI / Gemini. Mục tiêu của FlowGraph Studio không phải thay thế sự sáng tạo của con người, mà giúp bạn tiết kiệm hàng giờ thao tác lặp lại để tập trung vào chất lượng câu chuyện.

---

## 🎬 Trải nghiệm trực quan

> Biến ý tưởng văn bản hoặc file kịch bản Word (`.docx`) thành đồ thị sản xuất nhiều phân cảnh (`Prompt → Gemini Enhance → T2I → Upscale 4K → Tách Storyboard 3×3 → I2V / Khóa khung cuối → Ghép 60 FPS & Xóa Watermark WebGPU 0-credit`) ngay trên phiên Google Flow hợp lệ của bạn — **không cần GPU rời, không upload lên server ngoài, không thu thập cookie**.

<div align="center">
  <img src="docs/assets/demo-tour.gif" alt="Giới thiệu nhanh FlowGraph Studio" width="92%" />
  <br />
  <sub><em>Side Panel Project Gate → Canvas Sáng/Tối → Storyboard 4K 3×3 → Thư viện 16 Mẫu → Modal duyệt Credit</em></sub>
</div>

---

## ⚡ Vì sao chọn FlowGraph Studio?

Tự làm một phim ngắn 8–12 cảnh trực tiếp trên giao diện web Google Flow đòi hỏi hàng chục thao tác thủ công dễ nhầm lẫn: copy-paste prompt rời rạc, chọn lại ảnh nhân vật từng cảnh, tốn credit chạy lại từ đầu khi hỏng 1 cảnh, và phải xuất clip sang phần mềm dựng phim ngoài để ghép & xử lý hậu kỳ.

| Tiêu chí | Google Flow thủ công | ComfyUI cục bộ | Công cụ SaaS đóng | **FlowGraph Studio** |
| :--- | :---: | :---: | :---: | :---: |
| **Đồ thị DAG nhiều phân cảnh** | ❌ Tạo từng lượt lẻ | ✅ Cần GPU rời | ⚠️ Khép kín / trả phí | ✅ **20 Executors · 16 Mẫu · Schema v5** |
| **Gắn phiên Google Flow gốc** | ✅ Sẵn có | ❌ Không kết nối | ❌ Tách tài khoản | ✅ **Project Gate Fail-Closed & MediaRef** |
| **Hậu kỳ 0-Credit trên máy** | ❌ Cần phần mềm NLE | ⚠️ Node Python | ❌ Tốn credit / chờ queue | ✅ **Stitch mặc định 60 FPS + Xóa Watermark WebGPU 12×** |
| **AI Director + đọc file `.docx`** | ❌ Không có | ❌ Không có | ⚠️ Chat từng prompt | ✅ **Ý tưởng / Word `.docx` → Full DAG + Gemini Enhance** |
| **Điều khiển bằng AI ngoài (MCP)** | ❌ Không có | ⚠️ Wrapper ngoài | ❌ Đóng hoàn toàn | ✅ **47 MCP Tools · 6 Resources · `stdio` & HTTP** |
| **Đào tạo Skill cho AI (`/skill`)** | ❌ Không có | ❌ Không có | ❌ Prompt cố định | ✅ **18 Skill lõi + Tự tạo / Chia sẻ Skill cộng đồng** |
| **Bảo mật & tôn trọng CAPTCHA** | ✅ Phiên gốc | — Cục bộ | ⚠️ Lưu key trên cloud | ✅ **100% Chrome MV3 cục bộ · Không vượt CAPTCHA** |

---

## 🚀 Tính năng cốt lõi

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Canvas đồ thị định kiểu chặt chẽ</h3>
      <p>Xây dựng trên <strong>React 18 + XYFlow 12</strong> với <strong>20 runtime executors</strong>, cổng nối định kiểu rõ ràng, giao diện <strong>Sáng / Tối</strong> và chuyển đổi song ngữ <strong>Tiếng Việt / Tiếng Anh</strong> tức thì. Node <code>Image to Video</code> hợp nhất hỗ trợ chuẩn <code>Khung đầu XOR 1–3 ảnh tham chiếu</code>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎬 AI Director OS + Nạp kịch bản Word (<code>.docx</code>)</h3>
      <p>Chỉ cần mô tả ý tưởng bằng tiếng Việt — hoặc thả thẳng file <strong>Word (<code>.docx</code>) kèm ảnh nhân vật nhúng sẵn</strong> — AI Director sẽ phân cảnh, khóa đồng nhất nhân vật, tự nối node <strong>Gemini Enhance</strong> khi cần và tự kiểm tra mâu thuẫn prompt trước khi tốn 1 credit nào.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🔗 Tích hợp MCP Server (Claude · Cursor · ChatGPT)</h3>
      <p>Cho phép các AI Coding Agent bên ngoài như <strong>Claude Desktop, Cursor, Antigravity, Codex CLI và ChatGPT Web Connectors</strong> trực tiếp đọc canvas, dựng workflow, kiểm tra đồ thị qua <strong>47 công cụ MCP, 6 tài nguyên live và 3 mẫu lệnh đạo diễn</strong>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Ghép 60 FPS mặc định &amp; Xóa Watermark WebGPU 12×</h3>
      <p>Ghép tới <strong>32 clip (180s / 512 MiB)</strong> trực tiếp trong Chrome ở mức <strong>60 FPS mặc định</strong> bằng <strong>WebCodecs + Mediabunny 1.65</strong> kèm chuẩn hóa âm lượng ITU-R BS.1770-5 (0 credit). Hỗ trợ xóa watermark ảnh (<code>@pilio</code>) và video cục bộ khi người dùng có quyền chỉnh sửa bằng <strong>WebGPU FP16 FDnCNN (89.3s → 7.5s, 1.28 MB không cần WASM)</strong>.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎞️ Storyboard 9-Grid 4K &amp; 16 Mẫu chuyên nghiệp</h3>
      <p>Tạo lưới 3×3 đồng nhất, bắt buộc nâng cấp <strong>4K Upscale</strong> kiểm chứng bằng <code>verifyUpscaleRaster</code> (<code>≥3600px</code>), cắt sạch viền rồi tách ra <strong>9 nhánh I2V song song</strong>. Sẵn <strong>16 mẫu dựng sẵn</strong> từ <em>Drama Việt 12 cảnh 9:16</em>, <em>Character Bible 4K</em> tới <em>Xóa Watermark 0-credit</em>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Bảo vệ Credit, Cache 24h &amp; Nhật ký chi tiết</h3>
      <p>Kiểm tra nguồn gốc 6 lớp, <strong>Cache 24 giờ theo từng dự án</strong>, chạy tuần tự an toàn, bắt buộc hiện <strong>Modal duyệt Credit (20 chip)</strong> trước mọi lượt chạy tốn phí, thử lại từng node lỗi và lưu <strong>nhật ký realtime 50 phiên</strong>.</p>
    </td>
  </tr>
</table>

---

## 🤖 Kết nối AI Agent qua MCP Server

FlowGraph Studio đi kèm **MCP Server** độc lập (`flowgraph-extension/mcp-server`) giúp AI Agent bên ngoài điều khiển trực tiếp canvas đang mở trên Chrome một cách an toàn:

```text
AI Client bên ngoài (Claude Desktop / Cursor / Antigravity / Codex / ChatGPT Web)
        │  JSON-RPC 2.0 (Local stdio  HOẶC  Streamable HTTP + Bearer Token)
        ▼
FlowGraph MCP Server (Node.js · 127.0.0.1:3846 · 47 Tools · 6 Resources · 3 Prompts)
        │  WebSocket Bridge có xác thực Token (ws://127.0.0.1:3846/fge-mcp)
        ▼
Chrome Studio Extension (Thanh AI Director → Tab [MCP] · Khóa xung đột · Tự kiểm tra Guard)
```

### 1. Build MCP Server & tạo file `.env`

```bash
cd flowgraph-extension/mcp-server
npm ci
npm run build
```

Tạo file `flowgraph-extension/mcp-server/.env` (đã nằm trong `.gitignore`, không đẩy lên Git):

```env
MCP_TRANSPORT=http
MCP_HTTP_HOST=127.0.0.1
MCP_HTTP_PORT=3846
MCP_AUTH_ENABLED=true
MCP_AUTH_TOKEN=fgmcp_thay_bang_chuoi_bi_mat_cua_ban
```

> [!IMPORTANT]
> **Đồng bộ Token chuẩn xác:** Khi muốn đổi Token, hãy chỉnh sửa thủ công `MCP_AUTH_TOKEN` trong `mcp-server/.env`, khởi động lại MCP Server, sau đó dán đúng Token đó vào **Cài đặt → MCP Auth Token** trên Chrome Studio (lưu cô lập trong `chrome.storage.local`) rồi gạt công tắc sang tab **`[MCP]`**.

### 2. Chọn cách kết nối theo công cụ AI bạn dùng

<details open>
<summary><strong>Cách A — Local <code>stdio</code> (Claude Desktop · Cursor · Antigravity · Codex CLI)</strong></summary>

```json
{
  "mcpServers": {
    "flowgraph-studio": {
      "command": "node",
      "args": [
        "/DUONG/DAN/TUYET/DOI/TOI/flowgraph-extension/mcp-server/dist/index.js",
        "--transport",
        "stdio"
      ],
      "env": {
        "MCP_HTTP_HOST": "127.0.0.1",
        "MCP_HTTP_PORT": "3846",
        "MCP_AUTH_ENABLED": "true",
        "MCP_AUTH_TOKEN": "TOKEN_TRONG_FILE_ENV_CUA_BAN"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Cách B — Streamable HTTP + Bearer Token (Remote Client &amp; ChatGPT Web Connectors)</strong></summary>

Khởi chạy MCP Server ở chế độ HTTP:

```bash
cd flowgraph-extension/mcp-server
node dist/index.js --transport http
```

- **MCP client cục bộ / VPS:** trỏ tới `http://127.0.0.1:3846/mcp` kèm header `Authorization: Bearer <MCP_AUTH_TOKEN>`.
- **ChatGPT Web (Settings → Apps &amp; Connectors → Developer Mode):** mở đường hầm HTTPS công khai và giữ nguyên `Host` header về `127.0.0.1:3846` (để hợp lệ với lớp chống DNS Rebinding của server):

```bash
cloudflared tunnel --url http://127.0.0.1:3846 --http-host-header 127.0.0.1:3846
```

Sau đó tạo Connector trên ChatGPT Web với URL `https://<ten-mien-tunnel>/mcp`.

</details>

> [!NOTE]
> **Cơ chế tự sửa lỗi thông minh (Self-Healing Prompt Guard):** Nếu AI bên ngoài (như ChatGPT hoặc Claude) gửi kế hoạch bị mâu thuẫn phong cách (ví dụ vừa ghi `"3D animation"` vừa ghi `"Photorealistic"`), Studio sẽ lập tức chặn bằng mã `PROMPT_CONTRADICTION_BLOCKED` ở mức **0 credit**, giúp AI tự đọc lại `get_film_bible` / `get_production_handbook`, tự sửa sạch mâu thuẫn và kiểm tra lại qua `validate_graph`.

---

## 🧠 Cùng cộng đồng xây dựng Skill làm phim

Điều dự án hướng tới không chỉ là kéo thả node, mà là **cùng cộng đồng xây dựng bộ Skill làm video dành riêng cho AI Agent (`/skill`)**:

- **18 Skill sản xuất tích hợp sẵn** chia theo 5 bộ phận (Tiền kỳ, Hình ảnh &amp; Góc máy, Kỹ thuật Prompt, Liên kết cảnh &amp; Dựng phim, Hậu kỳ &amp; QC).
- **Quản lý Custom Skills:** Người dùng có thể tự viết, nhập/xuất hoặc tải Skill `.md` từ GitHub để dạy AI quy chuẩn góc máy, ánh sáng, chuyển cảnh, thoại tiếng Việt hoặc giữ đồng nhất nhân vật theo gu riêng.
- **Lời mời đóng góp:** Nếu bạn có kinh nghiệm viết kịch bản, quay dựng, ánh sáng hay viết prompt Veo / Nano Banana hiệu quả, hãy gửi Pull Request đóng góp Skill hoặc Template để cả cộng đồng cùng sử dụng!

---

## 🖼️ Thư viện giao diện thực tế

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-dark-9grid.png" alt="Storyboard 9-Grid 4K" width="100%" />
      <br />
      <strong>Storyboard 9-Grid 4K (Chế độ tối)</strong><br />
      <sub>Bắt buộc 4K Upscale → Tách lưới 3×3 → 9 nhánh I2V song song</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-light-workflow.png" alt="Canvas chế độ sáng" width="100%" />
      <br />
      <strong>Canvas chế độ sáng chạy hoàn tất</strong><br />
      <sub>Luồng <code>Prompt → T2I → I2V → Xuất file</code> kèm xem trước ngay trên node</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-templates.png" alt="Thư viện 16 mẫu" width="100%" />
      <br />
      <strong>Thư viện 16 Mẫu &amp; Thanh trượt so sánh 2K</strong><br />
      <sub>Bảng nhân vật 4K, đồng nhất đa cảnh &amp; so sánh Trước/Sau trực tiếp</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-sidepanel.png" alt="Side Panel Project Gate" width="100%" />
      <br />
      <strong>Side Panel &amp; Cổng khóa dự án (Project Gate)</strong><br />
      <sub>Khóa chặt mọi workflow và media vào đúng <code>projectId</code> đang mở</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-credit-guard.png" alt="Modal cảnh báo credit" width="100%" />
      <br />
      <strong>Modal duyệt Credit (Human-in-the-Loop)</strong><br />
      <sub>Hiển thị rõ phạm vi tối đa 20 chip trước khi chạy các bước tốn credit</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-run-history.png" alt="Nhật ký chạy realtime" width="100%" />
      <br />
      <strong>Nhật ký thực thi realtime &amp; Lịch sử 50 phiên</strong><br />
      <sub>Theo dõi trạng thái, thời gian và mã chẩn đoán chi tiết từng node</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>📸 Xem toàn cảnh Canvas đa cảnh &amp; Thư viện Media theo dự án</strong></summary>
<br />
<p align="center">
  <img src="docs/assets/showcase-multiscene-media.png" alt="Canvas đa cảnh cùng thư viện Media" width="95%" />
</p>
</details>

---

## 🏗️ Kiến trúc hệ thống

FlowGraph Studio chạy **100% cục bộ trong Chrome Manifest V3** với kiến trúc **Zero-Backend, lưu trữ trình duyệt 3 tầng** — đảm bảo cookie phiên Google không bao giờ rời khỏi máy bạn và mọi khóa bí mật được tách khỏi dữ liệu giao diện.

```mermaid
flowchart TB
    subgraph EXTERNAL_AI["Hệ sinh thái AI bên ngoài (Tùy chọn)"]
        MCP_CLI["MCP Client bên ngoài<br/>Claude Desktop · Cursor · Antigravity · ChatGPT Web"]
        MCP_SRV["MCP Server cục bộ (Node.js :3846)<br/>47 Tools · 6 Resources · 3 Prompts<br/>stdio + Streamable HTTP (Bearer + Host Guard)"]
        AI_GW["AI Gateway cá nhân (BYOK)<br/>OpenAI / Gemini / Compatible SSE<br/>(Timeout 180s Idle / 600s Cap)"]
        MCP_CLI <-->|JSON-RPC 2.0| MCP_SRV
    end

    subgraph CHROME["Chrome Extension Manifest V3 (100% Cục bộ trên máy người dùng)"]
        direction TB
        SP["Side Panel UI<br/>Chọn dự án · Project Gate Fail-Closed"]
        UI["Studio UI (React 18 + XYFlow 12)<br/>16 Mẫu · AI Director OS · 18+ Skills · [Chat AI | MCP]"]
        GPU["Bộ xử lý Media cục bộ (0 Credit)<br/>WebCodecs Stitch 60 FPS (Mediabunny 1.65)<br/>WebGPU FP16 FDnCNN (1.28 MB) · @pilio Sandbox"]
        SW["MV3 Service Worker<br/>GraphValidator · 20 Executors · Mutex · Cache 24h"]
        CS["Flow Content Script<br/>Cầu nối DOM/RPC · Kiểm chứng 4K · Không vượt CAPTCHA"]
        DB["Lưu trữ 3 tầng Zero-DBMS<br/>localStorage (Schema v5) · chrome.storage.local (SecretStore) · 6 IndexedDB (SHA-256)"]

        SP <--> UI
        UI --> GPU
        UI <--> SW
        SW <--> CS
        SW <--> DB
    end

    FLOW["Phiên web Google Flow<br/>Veo · Nano Banana · 2K/4K<br/>(Phiên hợp lệ + reCAPTCHA gốc)"]
    NAT["NativeStitchBridge (Tùy chọn)<br/>Dự phòng ghép FFmpeg cục bộ"]

    MCP_SRV <-->|"ws://127.0.0.1:3846/fge-mcp<br/>(Xác thực Bearer)"| UI
    UI <-->|SSE + Tools| AI_GW
    CS <-->|Phiên HTTPS hợp lệ| FLOW
    DB -.->|Tùy chọn bàn giao ổ đĩa| NAT
```

---

## ⚙️ Cài đặt nhanh trong 30 giây

### Yêu cầu hệ thống
- **Google Chrome** (Chromium 120+ có hỗ trợ WebCodecs &amp; WebGPU)
- **Node.js 20+** và `npm`
- Tài khoản **Google Flow** (`flow.google.com`) đã đăng nhập sẵn trên Chrome

### 1. Tải mã nguồn &amp; Build Extension
```bash
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension
npm ci
npm run build
```

### 2. Nạp tiện ích vào Chrome
1. Mở `chrome://extensions/` và bật **Chế độ dành cho nhà phát triển (Developer mode)** ở góc trên bên phải.
2. Bấm **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục **`flowgraph-extension/dist/`**.
3. Mở [flow.google.com](https://flow.google.com), bấm biểu tượng **FlowGraph Studio** để mở Side Panel, chọn dự án và bấm **Mở Studio**.

### 3. Tùy chọn: Bật AI Director hoặc kết nối MCP
- **AI Director tích hợp:** Mở **Cài đặt (`Settings`)** trong Studio để nhập endpoint &amp; API Key cá nhân (OpenAI / Gemini). Key được lưu riêng trong `chrome.storage.local`, không xuất hiện trong file workflow JSON hay log.
- **MCP Server:** Làm theo hướng dẫn ở mục [Kết nối AI Agent qua MCP Server](#-kết-nối-ai-agent-qua-mcp-server) phía trên.

---

## 📦 Danh mục Node &amp; 16 Mẫu dựng sẵn

<details>
<summary><strong>🔌 20 Runtime Executors đã kiểm chứng</strong></summary>

| Nhóm | Loại Node | Điểm nổi bật |
| :--- | :--- | :--- |
| **Đầu vào** | `prompt`, `imageInput`, `videoInput`, `uploadImage`, `mediaInput` | Cổng văn bản &amp; media định kiểu chặt (giữ tương thích ngược `uploadImage`, `mediaInput`) |
| **AI &amp; Tối ưu** | `gemini` | Phân tích và nâng cấp prompt điện ảnh; tích hợp trực tiếp vào `plan_video_workflow` |
| **Hình ảnh** | `t2i`, `imageUpscale`, `storyboardSplit`, `imageWatermarkRemove` | Tạo ảnh Nano Banana mặc định `x1`, kiểm chứng 2K/4K (`≥3600px`), tách lưới 3×3 4K, xóa watermark ảnh `@pilio` (0 credit) |
| **Video** | `t2v`, `i2v`, `extend`, `interpolation`, `reference`, `videoUpscale`, `videoLastFrame`, `videoConcat`, `videoWatermarkRemove` | `i2v` hợp nhất (Khung đầu XOR 1–3 Ref), chuyển cảnh Đầu–Cuối, nâng cấp 1080p, ghép **mặc định 60 FPS** WebCodecs, xóa watermark video WebGPU 12× |
| **Xuất file** | `download` | Tải xuất sản phẩm chính xác theo `projectId` |

</details>

<details>
<summary><strong>🎬 16 Mẫu quy trình tích hợp sẵn</strong></summary>

- **Nhân vật &amp; Phim ngắn (5):** Character Bible Sheet 4K, Đồng nhất nhân vật 3 cảnh, Product Hero 8s, Cinematic Establishing 8s, Before/After Morph 8s
- **Sản xuất đa cảnh (3):** Storyboard 9-Grid Film (72s), Đối thoại 2 góc máy 16s, Quảng cáo UGC 32s
- **Phim dài tập (1):** Drama Đời Thực Việt 9:16 — 12 Cảnh 3 Hồi (96s–120s)
- **Thực chiến &amp; Hậu kỳ 0-Credit (7):** Image Studio 2K, Reference Scene, Nối tiếp khung cuối, Video Delivery 1080p, Ảnh sang Video 8s, Xóa Watermark Ảnh cục bộ (0 cr), Xóa Watermark Video cục bộ (0 cr)

</details>

---

## 🧪 Kiểm thử &amp; Phát triển

Chạy trong thư mục `flowgraph-extension/`:

```bash
npm run typecheck   # Kiểm tra kiểu TypeScript chặt chẽ (tsc -b)
npm run lint        # Kiểm tra ESLint trên toàn bộ src/ và tests/
npm test            # Chạy 335 bộ test Vitest (unit, contract & engine)
npm run build       # Đóng gói Vite + MV3 service-worker & content-script
npm run package     # Nén file .zip phân phối tiện ích Chrome
```

---

## 🔒 Bảo mật &amp; Ranh giới tin cậy

- **Không máy chủ trung gian / Không telemetry ngầm:** Mọi thao tác diễn ra cục bộ trong Chrome; cookie Google Flow không bao giờ bị trích xuất ra ngoài.
- **Cô lập khóa bí mật (`SecretStore`):** API Key cá nhân và `MCP_AUTH_TOKEN` chỉ nằm trong `chrome.storage.local`, tự động lọc sạch khỏi file workflow `.json`, `localStorage` và nhật ký chat.
- **Chống tấn công cục bộ cho MCP:** HTTP bind `127.0.0.1:3846`, kiểm tra `Host` header chống DNS Rebinding (`FORBIDDEN_HOST`), chính sách Origin và xác thực Bearer Token đồng bộ qua `.env`.
- **Tôn trọng tuyệt đối CAPTCHA &amp; Hạn mức:** Không bao giờ vượt reCAPTCHA hay giới hạn gói tài khoản của Google.

Xem chi tiết tại [`SECURITY.md`](SECURITY.md).

---

## 🤝 Đóng góp &amp; Ủng hộ dự án

Mọi góp ý thẳng thắn, báo lỗi, ý tưởng tính năng, mẫu workflow và đặc biệt là **Skill làm phim cho AI** đều vô cùng trân quý! Xem hướng dẫn đóng góp tại [`CONTRIBUTING.md`](CONTRIBUTING.md).

Nếu **FlowGraph Studio** hữu ích với bạn, hãy tặng repo một **⭐ Star** trên GitHub để nhóm có thêm động lực phát triển tiếp nhé!

<div align="center">
  <a href="https://star-history.com/#Thangterter-Pipo/flowgraph-studio&Date">
    <img src="https://api.star-history.com/svg?repos=Thangterter-Pipo/flowgraph-studio&type=Date" alt="Biểu đồ lịch sử Star" width="680" />
  </a>
</div>

---

## 📄 Giấy phép

Phát hành theo giấy phép **MIT** — xem chi tiết tại [`LICENSE`](LICENSE).

<sub><em>Lưu ý: FlowGraph Studio là dự án mã nguồn mở độc lập do nhóm Capstone C1SE.61 (Đại học Duy Tân — Trường Quốc tế) phát triển, không trực thuộc hay được bảo trợ bởi Google LLC. Người dùng chịu trách nhiệm tuân thủ điều khoản sử dụng và bản quyền nội dung khi xử lý media.</em></sub>
