<div align="center">
  <a href="https://github.com/Thangterter-Pipo/flowgraph-studio">
    <img src="docs/assets/hero-banner.png" alt="FlowGraph Studio — Studio quy trình đồ thị trực quan cho Google Flow" width="100%" />
  </a>

  <br />
  <br />

  <p>
    <strong>Biến Google Flow thành xưởng sản xuất video AI dạng đồ thị trực quan — chạy 100% cục bộ trong Chrome, không cần backend.</strong>
  </p>

  <p>
    <a href="README.md">English</a> ·
    <a href="README.vi.md"><strong>Tiếng Việt</strong></a>
  </p>

  <p>
    <a href="https://github.com/Thangterter-Pipo/flowgraph-studio/stargazers"><img src="https://img.shields.io/github/stars/Thangterter-Pipo/flowgraph-studio?style=for-the-badge&logo=github&color=2563EB" alt="GitHub Stars" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License" /></a>
    <a href="https://github.com/Thangterter-Pipo/flowgraph-studio/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thangterter-Pipo/flowgraph-studio/ci.yml?branch=main&style=for-the-badge&logo=githubactions&label=CI" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome MV3" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vitest-339%20Suites-7C3AED?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest Suites" />
  </p>
</div>

---

## 🎬 Trải nghiệm nhanh

<div align="center">
  <img src="docs/assets/demo-tour.gif" alt="Giới thiệu 5 tính năng cốt lõi của FlowGraph Studio" width="92%" />
  <br />
  <sub><em>Side Panel Project Gate → Canvas Sáng/Tối → Storyboard 4K 3×3 → Thư viện 16 Mẫu → Modal cảnh báo Credit</em></sub>
</div>

---

## ⚡ Vì sao chọn FlowGraph Studio?

Dựng một video AI nhiều phân cảnh trực tiếp trên giao diện web Google Flow đòi hỏi hàng chục thao tác lặp đi lặp lại: nhập prompt rời rạc, tự tìm ảnh gắn thủ công, tốn credit khi lỗi bước giữa và phải mở phần mềm ngoài để ghép clip & xóa watermark.

| Tiêu chí | Google Flow thủ công | ComfyUI cục bộ | SaaS video đóng | **FlowGraph Studio** |
| :--- | :---: | :---: | :---: | :---: |
| **Đồ thị DAG nhiều cảnh** | ❌ Tạo từng lượt đơn lẻ | ✅ Cần GPU rời | ⚠️ Khép kín | ✅ **21 Executors · 16 Mẫu · Schema v5** |
| **Gắn phiên Google Flow** | ✅ Phiên gốc | ❌ Không tích hợp | ❌ Tách tài khoản | ✅ **Project Gate & MediaRef gắn projectId** |
| **Hậu kỳ 0-Credit tại chỗ** | ❌ Cần NLE ngoài | ⚠️ Custom node Python | ❌ Tốn credit / hàng đợi | ✅ **WebCodecs Stitch + WebGPU Watermark 12×** |
| **AI Đạo diễn & Duyệt phí** | ❌ Không có | ❌ Không có | ⚠️ Chỉ gợi ý prompt | ✅ **44 Tools · 18 Skills · Modal 20 chip** |
| **Bảo mật & CAPTCHA** | ✅ Phiên Google gốc | — Cục bộ | ⚠️ Hay yêu cầu API key | ✅ **100% MV3 cục bộ · Không vượt CAPTCHA** |

---

## 🚀 Tính năng nổi bật

- **🧩 Studio Canvas định kiểu (`React 18 + XYFlow 12`):** 21 runtime executors, 16 node thanh bên, cổng I2V hợp nhất (`Start XOR 1–3 Ref`), giao diện Sáng/Tối và chuyển đổi ngôn ngữ **Tiếng Việt / Tiếng Anh** trực tiếp.
- **🎞️ Storyboard 9-Grid chuẩn 4K:** Tự động bắt buộc nâng cấp 4K qua `verifyUpscaleRaster` (`≥3600px`), cắt viền sạch và tách thành **9 nhánh I2V song song** giữ đồng nhất nhân vật.
- **⚡ Hậu kỳ 0-Credit ngay trong Chrome:** Ghép tối đa **32 clip (180s / 512 MiB)** bằng **WebCodecs + Mediabunny 1.65** (tự fallback VP9/Opus WebM khi mất GPU); xóa watermark ảnh (`@pilio`) và video bằng **WebGPU FP16 FDnCNN tăng tốc 12× (`89.3s → 7.5s`)**.
- **🎬 AI Director OS & MCP Server:** Trợ lý đạo diễn tích hợp **44 công cụ mô-đun**, **18 kỹ năng lõi**, nạp tối đa 16 ảnh đa kênh, SSE chịu lỗi 180s/600s và **bắt buộc con người duyệt credit** trước khi chạy tốn phí.
- **📚 16 Mẫu quy trình dựng sẵn:** Character Bible 4K, Nhân vật đồng nhất 3 cảnh, Phim Storyboard 9 ô 72s, UGC Ad 32s, Cooking Shorts, Phim 60s khóa nhân vật — kèm thanh trượt so sánh Trước/Sau Upscale 2K.
- **🛡️ Bảo mật Fail-Closed & Cache 24h:** Khóa API cô lập trong `chrome.storage.local` (`SecretStore`), Cache 24h theo từng dự án, Modal cảnh báo credit 20 chip và nhật ký 50 phiên chạy realtime.

---

## 🖼️ Thư viện giao diện thực tế

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-dark-9grid.png" alt="Storyboard 9-Grid 4K" width="100%" />
      <br />
      <strong>Storyboard 9-Grid 4K (Chế độ tối)</strong>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-light-workflow.png" alt="Canvas chế độ sáng" width="100%" />
      <br />
      <strong>Canvas chế độ sáng đã chạy hoàn tất</strong>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-templates.png" alt="Thư viện 16 mẫu" width="100%" />
      <br />
      <strong>Thư viện 16 mẫu &amp; So sánh Upscale 2K</strong>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-sidepanel.png" alt="Side Panel Project Gate" width="100%" />
      <br />
      <strong>Side Panel &amp; Project Gate chạy cạnh Google Flow</strong>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-credit-guard.png" alt="Cảnh báo credit" width="100%" />
      <br />
      <strong>Modal cảnh báo credit 20 chip bảo vệ chi phí</strong>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/showcase-run-history.png" alt="Nhật ký chạy realtime" width="100%" />
      <br />
      <strong>Nhật ký chạy realtime &amp; Lịch sử 50 phiên</strong>
    </td>
  </tr>
</table>

---

## ⚙️ Cài đặt nhanh trong 30 giây

```bash
git clone https://github.com/Thangterter-Pipo/flowgraph-studio.git
cd flowgraph-studio/flowgraph-extension
npm ci
npm run build
```

1. Mở `chrome://extensions/` → bật **Chế độ dành cho nhà phát triển (Developer mode)**.
2. Bấm **Tải tiện ích đã giải nén (Load unpacked)** → chọn thư mục **`flowgraph-extension/dist/`**.
3. Mở [flow.google.com](https://flow.google.com), bấm biểu tượng **FlowGraph Studio** để mở Side Panel, chọn dự án và bấm **Mở Studio**.

---

## 🧪 Kiểm thử & Giấy phép

```bash
cd flowgraph-extension
npm run typecheck && npm run lint && npm test
```

- Phát hành theo giấy phép **MIT** ([`LICENSE`](LICENSE)). Xem thêm [`CONTRIBUTING.md`](CONTRIBUTING.md) và [`SECURITY.md`](SECURITY.md).
- Nếu dự án giúp ích cho quy trình làm video AI của bạn, hãy tặng repo một **⭐ Star** để ủng hộ nhóm phát triển nhé!
