# FlowGraph Studio — Visual Node-Based Workflow Builder for Google Flow (Veo)

[![Chrome Extension](https://img.shields.io/badge/Chrome_Extension-Manifest_V3-blue?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![React Flow](https://img.shields.io/badge/Built_with-React_Flow_12-ff0072?logo=react&logoColor=white)](https://reactflow.dev/)
[![TypeScript](https://img.shields.io/badge/Language-TypeScript_5.7-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.3.1-61dafb?logo=react&logoColor=black)](https://react.dev/)

**FlowGraph Studio** là Chrome Extension (Manifest V3) mã nguồn mở cung cấp không gian làm việc **Node-based Visual Workflow Builder** và **AI Director** dành riêng cho **Google Flow & Veo AI** ([`flow.google.com`](https://flow.google.com/)).

Dự án cho phép nhà sáng tạo nội dung và nhà làm phim AI thiết kế, tự động hóa và kiểm soát chặt chẽ toàn bộ quy trình sản xuất ảnh & video nhiều phân cảnh: từ ý tưởng, mở rộng prompt qua Gemini, tạo ảnh phác thảo (T2I, hỗ trợ batch x2–x4), tạo video có tính liên tục khung hình (I2V, Start–End Interpolation, Reference Images, Extend/Edit, Video Last Frame), xử lý hậu kỳ cục bộ 0 credit (tách lưới Storyboard 9-Grid, xóa watermark ảnh/video, ghép timeline WebCodecs/Mediabunny) cho đến Video Upscale và tải xuống thành phẩm.

---

## 🌟 Tính Năng Nổi Bật (v0.1.4)

- 🎨 **Studio Canvas trực quan & tinh gọn**:
  - **19 loại Node khả dụng trong Palette** (**21 executor runtime** trong `src/runtime/executors/index.ts`), chia theo các nhóm rõ ràng: *Đầu vào*, *AI & Tăng cường*, *Ảnh*, *Video*, *Đầu ra*.
  - Thanh điều hướng trái tối giản 5 mục (**Node**, **Media**, **Mẫu**, **Nhật ký**, **Cài đặt**); hỗ trợ giao diện Tối/Sáng, Ctrl/Cmd+K tìm node nhanh, Undo/Redo, Auto Layout và **16 mẫu quy trình (Templates)** có sẵn kèm Custom Templates.
- 🤖 **AI Director Neo Đáy (Bottom-Only Full-Height Dock)**:
  - Khung chat AI Director neo đáy toàn chiều rộng, kéo giãn chiều cao linh hoạt tới tối đa và tự thu gọn khi thao tác canvas.
  - Trang bị **37 tool-calling** và **18 core skills** theo phòng ban (hỗ trợ gọi nhanh bằng `/skill`, tạo Custom Skills, tự kiểm tra & cài skill làm video từ GitHub repo, phân tích cấu trúc video/Shorts YouTube).
  - Tích hợp **Universal Story Engine** (mô hình hóa 20 thành phần Story DNA + sinh biến thể hàng loạt), **Film Bible**, **Autonomous Visual QC** & **Selective Repair** ở tầng agent nội bộ với cơ chế duyệt chi phí riêng biệt trước khi render.
- 🔗 **Liên Mạch Khung Hình & Thực Thi Song Song**:
  - **Video Last Frame**: Trích xuất frame cuối của video, hiển thị ảnh xem trước trực tiếp trên node và truyền chính xác sang cảnh nối tiếp.
  - **GraphPlanner (`PASSIVE_LEAF_KINDS`)**: Tự động nhận diện và chạy song song mọi nhánh xử lý đầu cuối (`videoUpscale`, `videoLastFrame`, `extend`, `t2v`, `i2v`, `download`, v.v.) mà không bỏ qua oan các nhánh chưa nối tới `Download`.
  - **Auto-migrate Schema `v5`**: Tự động nâng cấp workflow đã lưu từ các phiên bản trước (bao gồm loại bỏ node `preview`/`sceneGroup` cũ, bảo toàn kết quả media và đặt lại trạng thái `'skipped'` cũ).
- 🧩 **Xử Lý Hậu Kỳ Cục Bộ 0 Credit**:
  - **Stitch / Timeline (`videoConcat`)**: Ghép nhiều clip kèm hiệu ứng cut/crossfade và audio mixing cục bộ ngay trong trình duyệt bằng **WebCodecs + Mediabunny 1.65.0** (không cần server FFmpeg ngoài).
  - **Xóa Watermark Ảnh & Video**: Khôi phục ảnh Gemini (`@pilio/gemini-watermark-remover`) và xử lý video bằng FDnCNN/ONNX cục bộ trong IndexedDB.
  - **Storyboard 9-Grid (`storyboardSplit`)**: Tự động cắt lưới cửu cung thành các shot độc lập.
- 🛡️ **Bảo Mật & Cầu Nối Google Flow An Toàn (Fail-Closed)**:
  - **Project Gate**: Khóa canvas fail-closed nếu chưa kết nối đúng tài khoản, tab Google Flow hoặc đúng `projectId`.
  - **Auto-Dismiss Onboarding (`flowOnboardingDismiss.ts`)**: Tự động xử lý và đóng hộp thoại changelog `"Tính năng mới"` đa trang (`gstatic.com`) khi đăng nhập tài khoản Google Flow lần đầu để tránh che khuất composer.
  - **Không vượt CAPTCHA & không lưu secret**: Toàn bộ cookie, OAuth bearer token, reCAPTCHA token và signed CDN URL không bao giờ bị ghi vào `localStorage`, workflow JSON hay hiển thị ra React UI.

---

## 🛠️ Cấu Trúc Mã Nguồn

```text
flowgraph-studio/
├─ .ai/                        # Hồ sơ bối cảnh, quyết định kiến trúc & quality gates cho AI sessions
├─ .github/                    # GitHub Actions (ci.yml, release.yml) & Issue templates
├─ docs/                       # Tài liệu tổng quan, kiến trúc, capability matrix, API Google Flow & changelog
├─ AGENTS.md                   # Hướng dẫn vận hành & ranh giới an toàn dành cho AI agent
├─ CONTRIBUTING.md             # Quy trình đóng góp mã nguồn
├─ README.md                   # Tài liệu giới thiệu dự án
└─ flowgraph-extension/        # Gói Chrome Extension Manifest V3 chính
   ├─ public/                  # manifest.json, icons, background/service-worker.js, content/flow-content-script.js
   ├─ scripts/                 # Build bridge, watermark assets copy, packaging & UI audit scripts
   ├─ src/
   │  ├─ adapters/             # Adapter chuẩn hóa tới Google Flow & Gemini AI Gateway
   │  ├─ agent/                # AI Director OS: tools, 18 core skills, planner, Universal Story Engine, QC & Master
   │  ├─ background/           # MV3 Service Worker, CDP composer automation, onboarding dismiss & downloads
   │  ├─ engine/               # NodeExecutor contract, WorkflowPreflightEngine, WorkflowReconciler
   │  ├─ qa/                   # AI Quality Harness & kiểm định chất lượng
   │  ├─ runtime/              # GraphPlanner, GraphValidator, CacheStore, PollManager, 21 executors, IDB stores
   │  ├─ shared/               # Bridge types, flow payloads, graph rules, secretStore, security & sync protocol
   │  ├─ types/                # Khai báo type dùng chung
   │  └─ ui/                   # Sidepanel, Studio React Flow Canvas, shared components, styles & watermark page
   ├─ tests/
   │  ├─ unit/                 # Bộ test unit Vitest (Node & happy-dom)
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

- **Host permissions trong `public/manifest.json`**: Extension khai báo quyền tương tác trực tiếp với `https://flow.google.com/*`, `https://labs.google/*`, `https://aisandbox-pa.googleapis.com/*`, `https://lh3.googleusercontent.com/*`, `https://storage.googleapis.com/*`, `https://www.gstatic.com/*` (để xử lý changelog iframe chính chủ của Flow), cùng các AI/YouTube/GitHub/local gateway endpoints phục vụ Gemini Enhance, nhập skill và phân tích tham khảo khi người dùng chủ động sử dụng.
- **Tôn trọng ranh giới xác thực của Google Flow**: Đăng nhập Google, giải reCAPTCHA (khi Google yêu cầu) và mọi thao tác tiêu tốn credit đều gắn với phiên trình duyệt hợp lệ của người dùng; không tự động vượt CAPTCHA hoặc xuất bí mật phiên ra bên ngoài.
- **Miễn trừ trách nhiệm**: FlowGraph Studio là dự án độc lập, không phải sản phẩm chính thức của Google. Giao diện và endpoint nội bộ của Google Flow có thể thay đổi độc lập theo thời gian.

---

## 📄 Thông Tin Dự Án

- Phát triển & duy trì bởi **Thangterter-Pipo**.
- Tài liệu chi tiết xem tại [docs/README.md](docs/README.md), [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md) và [flowgraph-extension/README.md](flowgraph-extension/README.md).
