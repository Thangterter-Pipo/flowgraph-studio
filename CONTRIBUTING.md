# Contributing to FlowGraph Studio 🚀

Cảm ơn bạn đã quan tâm và muốn đóng góp cho **FlowGraph Studio**!

Dự án là Chrome Extension (Manifest V3) mang lại Visual Node-based Workflow Builder & AI Director dành cho **Google Flow & Veo AI** ([`flow.google.com`](https://flow.google.com/)). Dưới đây là quy trình phát triển và tiêu chuẩn kỹ thuật hiện hành của repo.

---

## 🛠️ Quy Trình Đóng Góp (Contribution Workflow)

### Step 1: Fork & Clone Repository
1. Nhấn **Fork** ở góc trên bên phải của [`Thangterter-Pipo/flowgraph-studio`](https://github.com/Thangterter-Pipo/flowgraph-studio).
2. Clone repo cá nhân về máy:
   ```bash
   git clone https://github.com/YOUR_USERNAME/flowgraph-studio.git
   cd flowgraph-studio/flowgraph-extension
   ```

### Step 2: Cài Đặt & Build Môi Trường Phát Triển
Yêu cầu **Node.js 20+** (hoặc 18+) và **npm**:

```bash
# Cài đặt dependencies đúng lockfile
npm ci

# Khởi chạy Vite dev server (UI hot reload)
npm run dev

# Build bản phát triển Manifest V3 (copy watermark assets + tsc + vite build + build:bridge)
npm run build

# Build & đóng gói bản production (áp dụng prod manifest)
npm run build:prod
npm run package:prod
```

> Lưu ý: `npm run build` chạy tuần tự `scripts/copy-watermark-assets.mjs`, `tsc -b`, `vite build` và `scripts/build-bridge.mjs` (cập nhật `public/background/service-worker.js` và đồng bộ `dist/`). Trong các đợt kiểm tra chỉ đọc (`audit`), tránh chạy `npm run build` bừa bãi nếu đang có thay đổi chưa lưu.

### Step 3: Nạp Extension Vào Chrome Để Thử Nghiệm
1. Mở Chrome (hoặc trình duyệt Chromium) và vào `chrome://extensions/`.
2. Bật **Developer mode (Chế độ dành cho nhà phát triển)**.
3. Bấm **Load unpacked (Tải tiện ích đã giải nén)** và chọn thư mục `flowgraph-extension/dist/`.
4. Mở [`https://flow.google.com/`](https://flow.google.com/) và đăng nhập thủ công. Mỗi lần sửa `src/` hoặc `public/`, chạy `npm run build`, bấm nút **Tải lại (Reload)** extension trên `chrome://extensions/` rồi F5 lại tab Flow/Studio.

### Step 4: Tạo Branch Riêng Cho Từng Thay Đổi
```bash
git checkout -b feat/short-description
# hoặc
git checkout -b fix/short-description
```

### Step 5: Chạy Đầy Đủ Kiểm Định Trước Khi Commit
GitHub Actions CI (`.github/workflows/ci.yml`) kiểm tra toàn bộ các bước dưới đây từ thư mục `flowgraph-extension/`:

```bash
npm run lint
npm run typecheck
npm test -- --run
npm run build
```

> Bộ kiểm thử Vitest (`vitest.config.ts`) hiện chọn **300 file test** trong `tests/unit/`, `src/qa/` và `src/engine/__tests__/`. Khi sửa template hoặc Storyboard 9-Grid, bạn có thể chạy nhanh thêm `npm run test:templates`.

### Step 6: Commit & Mở Pull Request (PR)
Viết commit theo chuẩn Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`):

```bash
git add <files>
git commit -m "fix(runtime): preserve node execution scope for active branches"
git push origin fix/short-description
```

Khi mở PR vào `Thangterter-Pipo/flowgraph-studio` (`main`, tương ứng nhánh tích hợp `studio-main -> studio/main`), hãy mô tả rõ:
- Vấn đề hoặc tính năng được giải quyết.
- Các lệnh kiểm thử (`lint`, `typecheck`, `npm test`, `npm run build`) và phạm vi thực tế đã chạy.
- Ảnh chụp màn hình hoặc ghi chú giới hạn nếu thay đổi liên quan tới Studio/Sidepanel UI hoặc Google Flow bridge.

---

## 🎯 Tiêu Chuẩn Mã Nguồn & An Toàn (Coding & Security Rules)

1. **TypeScript & Code Quality**: Giữ `npm run typecheck` và `npm run lint` đạt `0` lỗi; không dùng `any` tùy tiện; không đẩy code hỏng lên `main`.
2. **Bảo Mật & Quyền Riêng Tư (Bắt Buộc)**:
   - Tuyệt đối **không commit** API key, OAuth access token, session cookie, reCAPTCHA token, signed media URL hay email/dữ liệu cá nhân vào code, tài liệu hoặc test fixture.
   - Dùng `<REDACTED_EMAIL>`, `<REDACTED_TOKEN>` hoặc giá trị giả lập rõ ràng (như `*.invalid`, `example.org`) trong tài liệu và unit test.
3. **Fail-Closed Provenance, Unified Graph Guards & Credit Safety**:
   - Không giả lập thành công cho capability chưa có executor thực; không thay thế media upstream thiếu định danh bằng media gần nhất.
   - Giữ đồng bộ một nguồn sự thật cho luật tương thích nguồn media trong `checkNodeConnectionSemantics` (`src/ui/studio/ports.ts`) giữa `GraphValidator`, Studio Canvas, menu nối nhanh và AI Director (bao gồm quy tắc bắt buộc `Image Upscale 4K` trước `storyboardSplit` và chặn nối media cục bộ vào `videoUpscale`/`extend`/`imageUpscale`).
   - Các kiểm thử live trên Google Flow tiêu tốn credit hoặc thao tác CDP thật chỉ chạy khi được giao phạm vi rõ ràng.
4. **Cầu Nối CDP, Google Flow DOM & Persistence**:
   - Không đưa token/cookie ra React UI hay `localStorage` workflow JSON; không inline dữ liệu đã lưu IndexedDB hoặc `data:` URL vượt ngưỡng (`120_000` ký tự) vào `localStorage` (`workflowPersistence.ts`).
   - Tuần tự hóa thao tác chuyển cấu hình/tạo media trên tab Google Flow qua `generationUiMutex` (`src/background/service-worker.ts`) để tránh xung đột giữa các node liên tiếp.
   - Mọi hàm truyền vào `chrome.scripting.executeScript({ func })` phải **100% self-contained** (không phụ thuộc biến hay import bên ngoài thân hàm).

---

## 💬 Hỗ Trợ & Thảo Luận
Nếu có câu hỏi hoặc phát hiện lỗi, vui lòng mở issue tại **[GitHub Issues](https://github.com/Thangterter-Pipo/flowgraph-studio/issues/new/choose)**.
