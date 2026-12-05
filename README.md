# FlowGraph Studio — Visual Node-Based Workflow Builder for Google Flow (Veo)

[![Chrome Extension](https://img.shields.io/badge/Chrome_Extension-Manifest_V3-blue?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![React Flow](https://img.shields.io/badge/Built_with-React_Flow_12-ff0072?logo=react&logoColor=white)](https://reactflow.dev/)
[![TypeScript](https://img.shields.io/badge/Language-TypeScript_5.7-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.3.1-61dafb?logo=react&logoColor=black)](https://react.dev/)

**FlowGraph Studio** là Chrome Extension (Manifest V3) mã nguồn mở cung cấp không gian làm việc **Node-based Visual Workflow Builder** và **AI Director** dành riêng cho **Google Flow & Veo AI** ([`flow.google.com`](https://flow.google.com/)).

Dự án cho phép nhà sáng tạo nội dung và nhà làm phim AI thiết kế, tự động hóa và kiểm soát chặt chẽ toàn bộ quy trình sản xuất ảnh & video nhiều phân cảnh: từ ý tưởng, mở rộng prompt qua Gemini, tạo ảnh phác thảo (T2I, hỗ trợ batch x2–x4), nâng độ phân giải ảnh 2K/4K (`Image Upscale`), tách lưới Storyboard 9-Grid (bắt buộc Upscale 4K), tạo video có tính liên tục khung hình (`Image to Video` hợp nhất Start Frame & 1–3 Reference Images, Start–End Interpolation, Extend/Edit, Video Last Frame), xử lý hậu kỳ cục bộ 0 credit (ghép timeline WebCodecs/Mediabunny, xóa watermark ảnh/video) cho đến Video Upscale và tải xuống thành phẩm.

---

## 🌟 Tính Năng Nổi Bật (`v0.1.4` · cập nhật `2026-12-05`, commit `63071b85`)

- 🎨 **Studio Canvas trực quan, Pro Templates & Bảo vệ Credit**:
  - **16 loại Node hiển thị trong Palette** (trên **19 spec palette khả dụng** và **21 executor runtime** trong `src/runtime/executors/index.ts`; `reference` đã hợp nhất vào `i2v`, còn các node xóa watermark và `uploadImage`/`mediaInput` ẩn khỏi bảng tạo mới nhưng vẫn thực thi đầy đủ cho workflow đã lưu hoặc do AI Director tạo), chia theo 5 nhóm: *Đầu vào*, *AI & Tăng cường*, *Ảnh*, *Video*, *Đầu ra*.
  - Thanh điều hướng trái tối giản 5 mục (**Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**); hỗ trợ giao diện Tối/Sáng, Ctrl/Cmd+K tìm node nhanh, Undo/Redo, Auto Layout và **11 mẫu quy trình có sẵn** (`BUILTIN_TEMPLATES`: **8 Pro Built-in Templates** `tpl-pro-*` + **3 mẫu dựng sẵn phim 60s / Cooking Shorts** đồng bộ chuẩn Upscale 4K) cùng Custom Templates tự chụp **real canvas preview** và tự suy diễn **công thức thời lượng**.
  - Hộp thoại xác nhận chạy lại tiêu tốn credit được giới hạn chiều cao an toàn, hiển thị tổng số bước và tóm tắt danh sách node dạng chip (tối đa 20 chip + `+N bước khác`).
- 🤖 **AI Director OS Neo Đáy (Bottom-Only Full-Height Dock)**:
  - Khung chat AI Director neo đáy toàn chiều rộng, kéo giãn linh hoạt tới tối đa và tự thu gọn khi thao tác canvas; giữ mạch phân tích liên tục giữa các lượt gọi tool kèm **Self-Review Loop** tự rà soát/kiểm định graph trước khi kết thúc.
  - Trang bị **44 tool-calling** và **18 core skills** theo 5 phòng ban (`/skill`), hỗ trợ **Template `@` mentions & CRUD** trực tiếp trong khung chat, Custom Skills, cài skill từ GitHub repo, **YouTube Remake Bridge**, Director Profile (`SOUL/IDENTITY/USER`), Character DNA Look-Dev, Lip-Sync Voice Bible, **Universal Story Engine** (20 thành phần Story DNA), Film Bible, Autonomous Visual QC & Selective Repair nội bộ.
  - **Nhập ảnh đa kênh (4-way) & sinh ảnh tham chiếu qua Gateway**: hỗ trợ dán clipboard, trích xuất ảnh nhúng & văn bản từ `.docx`, chọn tệp và kéo-thả (tự chống trùng lặp ảnh clipboard/DOCX, hiển thị thumbnail inline, xóa chip đính kèm ngay khi gửi, nâng giới hạn lên **16 ảnh/tệp**, mở khóa `import_chat_image` xuyên lượt); tích hợp sinh ảnh tham chiếu qua **9Router** (`/v1/models/image`) & **Codex SSE** (`/v1/images/generations`).
  - **Autopilot & SSE Idle Activity Timeout**: tự động duyệt các chỉnh sửa/sửa lỗi canvas trong chế độ Autopilot và nhận diện các câu chốt ngắn (`ok`, `chốt`, `duyệt`, `triển khai`...) trong khi vẫn giữ khóa render riêng khi người dùng cấm render; áp dụng timeout theo hoạt động SSE (**180s** idle / trần tổng **600s**) và tách riêng lỗi `AI_STREAM_TIMEOUT` khỏi thao tác hủy thủ công.
- 🔗 **Node I2V/Ref Hợp Nhất, Storyboard 9-Grid 4K & Luật Nguồn Media (Fail-Closed)**:
  - **Unified I2V/Ref (`i2v`)**: nhận khung đầu (`Start`) **hoặc** 1–3 ảnh tham chiếu (`Ref`) theo cơ chế loại trừ lẫn nhau (XOR, không dùng đồng thời cả hai) ngay trên một node video chính, bỏ cổng `Char` cũ trên `reference`.
  - **Storyboard 9-Grid (`storyboardSplit`) & Image Upscale (`RUNTIME_VERIFIED`)**: khôi phục node Storyboard 9-Grid trên Palette với quy tắc bắt buộc `Image Upscale (4K)` trước khi tách (`T2I → Image Upscale 4K → Storyboard Split → I2V → Stitch`), hiển thị xem trước lưới **3×3** ngay trên node, tự động cắt viền gutter đồng màu (`cleanBorders`, quét tối đa 8% / 48px mỗi cạnh), và hiệu chuẩn kiểm định raster 2K/4K (`verifyUpscaleRaster`: 2K `≥1920px`/`≥1.35×`/`delta≤32`, 4K `≥3600px`/`≥2.4×`/`delta≤45`).
  - **Unified Media-Provenance Validation (`checkNodeConnectionSemantics`)**: chia sẻ một nguồn sự thật duy nhất giữa `GraphValidator`, Studio Canvas, menu nối nhanh và AI Director để chặn nối media cục bộ vào `videoUpscale`/`extend`/`imageUpscale` và ép chuẩn 4K cho Storyboard.
  - **Video Last Frame & GraphPlanner (`PASSIVE_LEAF_KINDS`)**: trích xuất frame cuối kèm fallback hiển thị inline trực tiếp trên node; chạy song song mọi nhánh đầu cuối mà không bỏ qua oan các nhánh chưa nối `Download`.
  - **Schema `v5` & Persistence Guard**: tự động di trú workflow cũ (loại `preview`/`sceneGroup`, đặt lại `'skipped'`) và chặn inline dữ liệu đã lưu IndexedDB hoặc `data:` URL vượt quá `120_000` ký tự vào `localStorage`.
- 🧩 **Xử Lý Hậu Kỳ Cục Bộ 0 Credit (Offline Stitch & Watermark)**:
  - **Offline Stitch / Timeline (`videoConcat`)**: ghép tối đa 32 clip (tổng thời lượng tới 180s) kèm cut/crossfade và hòa âm/chuẩn hóa loudness cục bộ bằng **WebCodecs + Mediabunny 1.65.0** (xuất MP4 hoặc WebM, không cần server FFmpeg ngoài). Đã gia cố timeout từng chặng (Fetch **45s**, Codec step **30s**, Audio encode **60s**, Finalize **90s**, Cleanup **4s**), giới hạn **128 MiB/clip** · **512 MiB tổng đầu vào** · **256 MiB đầu ra**, dung sai `SOURCE_PROBE` (**250ms** lệch đuôi A/V, **1ms** `videoStart`, hỗ trợ tới **DCI 4K `4096×2304`**), giải mã trực tiếp base64 `data:` URL theo khối, mã lỗi tĩnh an toàn, và tự động phục hồi bằng **software WebM** khi codec/context bị lỗi.
  - **Xóa Watermark Ảnh & Video (cục bộ)**: khôi phục ảnh Gemini (`@pilio/gemini-watermark-remover`) và xử lý video FDnCNN/ONNX cục bộ trong IndexedDB (vẫn duy trì executor chạy thực cho workflow hiện có).
- 🛡️ **Bảo Mật & Cầu Nối Google Flow Gia Cố (Fail-Closed)**:
  - **Project Gate & Auth Probe**: khóa canvas fail-closed khi chưa khớp tài khoản/tab Flow/`projectId`; mở rộng nhận diện tài khoản Flow kèm WIZ fallback.
  - **Auto-Dismiss Onboarding (`flowOnboardingDismiss.ts`)**: tự động lướt và đóng hộp thoại changelog `"Tính năng mới"` đa trang (`gstatic.com`) khi đăng nhập lần đầu mà không bao giờ chạm hộp thoại xác nhận quyền/xóa dự án.
  - **Flow UI Hardening (`service-worker.ts`, `flow-content-script.js`)**: tuần tự hóa chuyển cấu hình T2I liên tiếp qua `generationUiMutex` và gán chính xác image ID; gia cố Reference Media picker (làm mới fingerprint `/asb/` qua RPC `Zzl0ze`, reset tìm kiếm, cuộn vòng ảo hóa); chấp nhận cả chip ảnh lẫn chip video thu gọn trong `clearRealtimeFrameBindings`.
  - **Không vượt CAPTCHA & không lưu secret**: toàn bộ cookie, OAuth bearer token, reCAPTCHA token và signed CDN URL không bao giờ bị ghi vào `localStorage`, workflow JSON hay hiển thị ra React UI.

---

## 🛠️ Cấu Trúc Mã Nguồn

```text
flowgraph-studio/
├─ .ai/                        # Hồ sơ bối cảnh, quyết định kiến trúc (ADR), handoff & quality gates cho AI sessions
├─ .github/                    # GitHub Actions (ci.yml, release.yml) & Issue templates
├─ docs/                       # Tài liệu tổng quan, kiến trúc, capability matrix, API Google Flow & changelog
├─ AGENTS.md                   # Hướng dẫn vận hành & ranh giới an toàn dành cho AI agent
├─ CONTRIBUTING.md             # Quy trình đóng góp mã nguồn
├─ README.md                   # Tài liệu giới thiệu dự án
└─ flowgraph-extension/        # Gói Chrome Extension Manifest V3 chính
   ├─ public/                  # manifest.json, icons, watermark-engine/, background/service-worker.js, content/flow-content-script.js
   ├─ scripts/                 # Build bridge, watermark assets copy, packaging, film/remake host & UI audit scripts
   ├─ src/
   │  ├─ adapters/             # Adapter chuẩn hóa tới Google Flow & Gemini AI Gateway
   │  ├─ agent/                # AI Director OS: 44 tools, 18 core skills, planner, template @ mentions, 9Router/Codex image client, Universal Story Engine, QC & Master
   │  ├─ background/           # MV3 Service Worker, CDP composer automation, FlowUiMutex, onboarding dismiss & downloads
   │  ├─ engine/               # NodeExecutor contract, WorkflowPreflightEngine, WorkflowReconciler
   │  ├─ qa/                   # AI Quality Harness & kiểm định chất lượng
   │  ├─ runtime/              # GraphPlanner, GraphValidator, CacheStore, PollManager, 21 executors, OfflineStitchEngine, IDB stores
   │  ├─ shared/               # Bridge types, flow payloads, graph rules, secretStore, security & sync protocol
   │  ├─ types/                # Khai báo type dùng chung
   │  └─ ui/                   # Sidepanel, Studio React Flow Canvas, 11 built-in templates (8 Pro + 3 film/cooking), modular styles & watermark page
   ├─ tests/
   │  ├─ unit/                 # Bộ test unit Vitest (Node & happy-dom; tổng 300 file kiểm thử Vitest toàn gói)
   │  ├─ browser/              # Kịch bản kiểm thử trình duyệt (opt-in)
   │  └─ ...                   # Integration, mocks, fixtures & UI audits
   ├─ package.json
   └─ vite.config.ts
```

---

## 🚀 Cài Đặt & Sử Dụng

### Cách 1: Tải Bản Đóng Gói Từ GitHub Releases (Khuyên Dùng)
1. Truy cập trang **[GitHub Releases](https://github.com/Thangterter-Pipo/flowgraph-studio/releases)** và tải file `flowgraph-extension-*.zip` mới nhất (hoặc artifact `flowgraph-extension-dist-*` từ GitHub Actions).
2. Giải nén vào một thư mục cố định trên máy tính.
3. Mở Chrome (hoặc trình duyệt nhân Chromium) và vào `chrome://extensions/`.
4. Bật **Developer mode (Chế độ dành cho nhà phát triển)**.
5. Chọn **Load unpacked (Tải tiện ích đã giải nén)** và trỏ tới thư mục vừa giải nén.
6. Mở [Google Flow](https://flow.google.com/), đăng nhập thủ công và chọn/tạo một dự án, sau đó bấm icon **FlowGraph** để mở Side Panel hoặc Studio.

### Cách 2: Tự Build Từ Mã Nguồn (Dành Cho Lập Trình Viên)
Yêu cầu **Node.js 20+** (hoặc 18+) và **npm**.

```bash
# 1. Clone repo và di chuyển vào thư mục extension
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension

# 2. Cài đặt dependencies
npm ci

# 3. Kiểm tra code & chạy kiểm thử tự động
npm run lint
npm run typecheck
npm test

# 4. Build bản sản xuất (xuất ra thư mục dist/)
npm run build

# Hoặc đóng gói thành file ZIP trong flowgraph-extension/packages/
npm run package
```

Sau khi build xong, chọn thư mục `flowgraph-extension/dist/` khi bấm **Load unpacked** trên `chrome://extensions/`.

---

## 💬 Báo Cáo Lỗi & Đề Xuất Tính Năng

Dự án tiếp nhận phản hồi và báo lỗi qua **[GitHub Issues](https://github.com/Thangterter-Pipo/flowgraph-studio/issues/new/choose)**:

- 🐛 **[Báo cáo lỗi (Bug Report)](https://github.com/Thangterter-Pipo/flowgraph-studio/issues/new?template=bug_report.md)**
- 💡 **[Đề xuất tính năng (Feature Request)](https://github.com/Thangterter-Pipo/flowgraph-studio/issues/new?template=feature_request.md)**

---

## 🔒 Bảo Mật & Quyền Hạn Extension

- **Host permissions trong `public/manifest.json`**: Extension khai báo quyền tương tác trực tiếp với `https://flow.google.com/*`, `https://labs.google/*`, `https://flow-content.google/*`, `https://aisandbox-pa.googleapis.com/*`, `https://lh3.googleusercontent.com/*`, `https://storage.googleapis.com/*`, `https://www.gstatic.com/*` (để xử lý changelog iframe chính chủ của Flow), cùng các AI Gateway/OpenAI/Gemini, YouTube, GitHub và local gateway endpoints phục vụ Gemini Enhance, sinh ảnh tham chiếu, nhập skill và phân tích tham khảo khi người dùng chủ động sử dụng.
- **Tôn trọng ranh giới xác thực của Google Flow**: Đăng nhập Google, giải reCAPTCHA (khi Google yêu cầu) và mọi thao tác tiêu tốn credit đều gắn với phiên trình duyệt hợp lệ của người dùng; không tự động vượt CAPTCHA hoặc xuất bí mật phiên ra bên ngoài.
- **Miễn trừ trách nhiệm**: FlowGraph Studio là dự án độc lập, không phải sản phẩm chính thức của Google. Giao diện và endpoint nội bộ của Google Flow có thể thay đổi độc lập theo thời gian.

---

## 📄 Thông Tin Dự Án

- Phát triển & duy trì bởi **Thangterter-Pipo**.
- Tài liệu chi tiết xem tại [docs/README.md](docs/README.md), [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md) và [flowgraph-extension/README.md](flowgraph-extension/README.md).
