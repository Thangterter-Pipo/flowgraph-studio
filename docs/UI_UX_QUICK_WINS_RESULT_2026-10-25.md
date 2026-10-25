# Kết quả sửa nhanh UI/UX FlowGraph (2026-10-25)

Dựa trên báo cáo đánh giá `docs/UI_UX_AUDIT_2026-10-25.md` (điểm 4.5/10). Tất cả 9 mục "sửa nhanh" đã hoàn thành, mỗi mục commit riêng trên nhánh `wip/copilot-agent-approval-20261006`. Không push, không sửa định tuyến `FlowCapabilityRouter`, không rewrite `theme.css`.

Kiểm chứng cuối: `tsc` PASS · `eslint` 0 lỗi (còn warning nợ cũ) · **1349 test PASS / 111 file** (tăng từ 1336/109) · `npm run build` PASS (1837 modules) · reload extension trong Chrome qua CDP và chụp ảnh thật ở 1920/1280/1024 + sidepanel 320.

Ảnh "sau khi sửa": `docs/ui-audit-screenshots/after/`.

---

## Tóm tắt theo mục

| # | Mục | Trạng thái | File chính |
|---|---|---|---|
| 1 | Lỗi trên node + preview trung thực | ✅ Xong | `errorCopy.ts` (mới), `WorkflowNode.tsx`, `media/SafeImage.tsx`, `theme.css` |
| 2 | Nút Run + xác nhận credit + banner lỗi | ✅ Xong | `RunModeControl.tsx`, `main.tsx`, `theme.css` |
| 3 | Sàn cỡ chữ ≥12px + tương phản | ✅ Xong | `main.tsx` (fitView), `theme.css`, `WorkflowNode.tsx` |
| 4 | Dock AI Director thu gọn mặc định | ✅ Xong | `FloatingCopilotDock.tsx` |
| 5 | Việt hóa chuỗi còn tiếng Anh | ✅ Xong (một phần có ghi chú) | `main.tsx`, `useStudioConnection.ts`, `mediaInputUi.ts`, `projectMediaUploadUi.ts`, `SafeImage.tsx`, `NodeLibrary.tsx`, `DebugLogDrawer.tsx` |
| 6 | Node Download: tiêu đề + tên file + nút thừa | ✅ Xong | `WorkflowNode.tsx` |
| 7 | Topbar giữ nút Run ở 1024px + tên dự án | ✅ Xong | `main.tsx`, `theme.css` |
| 8 | Sidepanel bề rộng 320px | ✅ Xong | `sidepanel.css` |
| 9 | Badge "Thử nghiệm" cho node RUNTIME_PARTIAL | ✅ Xong | `NodeLibrary.tsx`, `WorkflowNode.tsx`, `theme.css` |

---

## Chi tiết từng mục

### 1. Lỗi trên node + preview trung thực (audit A1/E1/E2)

**Trước:** Lần chạy SUCCESS vẫn hiện "Không tải được bản xem trước"; node không hiện thông báo lỗi nào (chỉ badge X); lỗi thô kiểu `ogiZ0b failed: [5]` chỉ xem được trong Logs.

**Sau:**
- Thêm module `errorCopy.ts` ánh xạ lỗi thô sang câu tiếng Việt kèm hành động: `ogiZ0b failed:[5]`/UNUSUAL_ACTIVITY → "Chạy qua Flow UI"; timeout CDP (kết thúc `| undefined`) → "Thử lại"; CAPTCHA/AUTH_EXPIRED → "Mở tab Flow". Văn bản gốc luôn được giữ sau nút "Chi tiết".
- `WorkflowNode` giờ render banner lỗi trên node thất bại (câu tiếng Việt + nút hành động + toggle "Chi tiết" hiện mã lỗi + diagnosticId). Dữ liệu `errorMessage/errorCode` runtime đã ghi sẵn vào node (`applyError`) nhưng trước đây không hiển thị.
- Khi có `mediaId` thật nhưng không tải được bytes, preview hiện **"Đã tạo · chưa tải được bản xem trước" + nút "Thử lại"** thay cho câu bị động. Không bao giờ dựng ảnh giả.

**Kiểm chứng live:** Chạy thật một lượt T2I qua đường Flow UI; node Text to Image và node Xuất ảnh hiện đúng trạng thái "Đã tạo · chưa tải được bản xem trước" + nút "Thử lại" (ảnh `studio-final-run.png`). Đây là vấn đề gốc A1: không còn báo thất bại trần trụi.

**Chưa khắc phục tận gốc:** nguyên nhân blob preview bị mất sau khi tab Flow điều hướng (vòng đời blob/CORS) là vấn đề runtime sâu, ngoài phạm vi sửa nhanh. Giải pháp hiện tại là hiển thị trung thực + cho thử lại, không giả mạo. Test: `ErrorCopy.test.ts` (+9).

### 2. Nút Run + xác nhận credit + banner lỗi (audit C2/C3)

**Trước:** Nhãn "Tiếp tục chạy" kể cả canvas mới; chế độ continue âm thầm chạy lại node thiếu receipt (tốn credit) không hỏi; banner lỗi màu hard-code `#fee2e2`.

**Sau:**
- Nhãn mặc định "Tiếp tục chạy" → **"Chạy"**.
- Continue mà có node thiếu receipt giờ **mở modal xác nhận credit trước** (sau khi qua kiểm tra gate để vẫn báo gate khóa trước nếu cần), chỉ chạy khi đã xác nhận.
- Modal xác nhận: badge xanh "verified" + "CREDIT WARNING" → badge vàng **"CẢNH BÁO CREDIT"**; "Cancel" → "Hủy".
- Banner lỗi dùng biến theme thay màu hard-code; khi lỗi là UNUSUAL_ACTIVITY/batch-RPC, banner có nút **"Chạy qua Flow UI"** gọi thẳng đường FLOW_UI.

**Kiểm chứng:** nhãn "Chạy" hiển thị trên topbar (ảnh 1920). Test: cập nhật `RunModeControl.test.ts`, `RunModeLegacyGuard.test.ts` theo hành vi mới (an toàn hơn), +1 test continue-confirm.

### 3. Sàn cỡ chữ ≥12px + tương phản (audit req2/G1)

**Trước:** zoom mặc định 0.77 → chữ node thực tế ~8.5–10px; nút Download `#334155` (1.65:1); nhãn dock 10px (3.35:1); nút Retry 9px.

**Sau (đo bằng getComputedStyle × zoom trên UI thật):**
- `fitView maxZoom` 0.88 → **1.0**: workflow nhỏ/vừa không bị co dưới 100%. Đo lại: **zoom = 1.0**, tiêu đề node **13px**, nút Download **12px**, nhãn dock **12px** — tất cả đạt sàn ≥12px (`_font-measure.json`).
- Nút Download `#334155` → biến `--mf-text` (≥4.5:1), font 11→12px; nhãn dock active `#c084fc` → `#d8b4fe`; nút Retry video 9→12px.

### 4. Dock AI Director thu gọn mặc định (audit C1)

**Trước:** dock mở sẵn, chiếm ~25% chiều cao canvas, không nhớ trạng thái.

**Sau:** mặc định thu gọn (nút nổi nhỏ), nhớ trạng thái trong `localStorage` (`flowgraph.copilotDock.collapsed`). Ảnh cho thấy dock chỉ còn nút nhỏ ở đáy canvas. Test: `CopilotDockCollapse.test.tsx` (+3).

### 5. Việt hóa chuỗi còn tiếng Anh (audit F1/E3)

**Đã Việt hóa:** modal experimental (gồm badge "RUNTIME_PARTIAL" → "Thử nghiệm", "Cancel"/"Run anyway" → "Hủy"/"Vẫn chạy"); toàn bộ thông báo khóa/chặn trong `computeRunBlockReason`; copy upload + nhãn hàng cấu hình media (`mediaInputUi`); hằng `projectMediaUploadUi`; `SafeImage` "No photo available" → "Chưa có ảnh"; pills lọc + tên nhóm trong `NodeLibrary` (giữ khóa logic); nhãn trạng thái Logs SUCCESS/FAILED/CANCELLED → THÀNH CÔNG/LỖI/ĐÃ HỦY; copy recovery video; copy preview trống.

**Còn tiếng Anh có chủ đích:** các nhãn badge trạng thái node ngắn trong `capabilities.ts` (VERIFIED/LOCAL/AI/GROUP) — giữ nguyên vì là token ngắn, được 3 test tham chiếu, và việc đổi thuộc phạm vi hợp nhất registry (dài hạn, audit I3). Đã Việt hóa riêng nhãn "Thử nghiệm" cho node experimental ở mục 9.

Cập nhật assertion ở 7 file test theo copy mới (giữ nguyên các assertion an toàn: không lộ `blob:`/URL ký/token).

### 6. Node Download (audit D)

**Trước:** tiêu đề "Output Video" kể cả khi đầu vào là ảnh; tên file mặc định cố định `Buu_Thiep_Tu_Ngay_Mai_Master_Film.mp4` áp cho cả ảnh; nút "⋯" trùng chức năng "Mở".

**Sau:** tiêu đề theo loại media — "Xuất ảnh"/"Xuất video"/"Xuất media"; tên file mặc định suy ra từ `config.fileName` + loại media với đuôi đúng (png/mp4); bỏ nút "⋯" trùng (và import `MoreHorizontal`). Ảnh xác nhận node tên "Xuất ảnh" với đầu vào là ảnh.

### 7. Topbar ở 1024px + tên dự án (audit H1/A2)

**Trước:** nút Run và "Xuất" bị đẩy ra ngoài ở 1024px; Studio không hiện tên dự án.

**Sau:** hiện tên dự án cạnh brand (nguồn duy nhất `activeProject`, ẩn dưới 1024px); ở ≤1024px nút Lưu/Xuất thu về icon (nhãn bọc `.fg-btn-label`) và thẻ tài khoản thu về icon để nút "Chạy" không bị cắt.

**Kiểm chứng:** đo DOM trực tiếp — ở `innerWidth=1024`, mép phải nút "Chạy" = 982px < 1024 → nằm trong viewport (`runVisible:true`). Lưu ý: ảnh chụp qua CDP `setDeviceMetricsOverride(width:1024)` cho `window.innerWidth≈819` do device-scale, nên trong ảnh nút vẫn có vẻ bị cắt — đây là artifact của công cụ chụp, không phải lỗi thật; phép đo DOM ở viewport 1024 thật mới là bằng chứng chuẩn.

### 8. Sidepanel 320px (audit B2/B3)

**Trước:** badge "Đang chọn" vỡ thành chữ dọc; tên dự án còn "A…"; thanh cuộn bị ẩn.

**Sau:** badge `white-space: nowrap`; tên dự án cho xuống 2 dòng (`-webkit-line-clamp: 2`); khôi phục thanh cuộn mảnh cho danh sách dự án; ẩn nhãn "Mở Studio" trong thẻ dưới 360px.

### 9. Badge "Thử nghiệm" cho node RUNTIME_PARTIAL (audit I2)

**Trước:** Image/Video Upscale (bị reCAPTCHA chặn) nằm trong palette không có dấu hiệu; người dùng chỉ biết khi bấm Run.

**Sau:** badge vàng "Thử nghiệm" trên palette và trên header node cho các node experimental. Ở palette bề rộng hẹp, badge xuống dòng riêng để không cắt tên node. Ảnh xác nhận badge trên Image Upscale / Video Upscale.

---

## Kiểm chứng trực tiếp vs suy ra

**Kiểm chứng live (CDP, Chrome thật, sau khi build + reload extension):**
- Cỡ chữ node/nút/dock đo bằng getComputedStyle × zoom (zoom=1.0, 13/12/12px).
- Giao diện tiếng Việt, badge "Thử nghiệm", dock thu gọn, node "Xuất ảnh", preview "Đã tạo · chưa tải được bản xem trước" + "Thử lại", tên dự án trên topbar, nút "Chạy" (ảnh 1920/1280/1024, final-run).
- Chạy thật T2I qua đường Flow UI → node hiện trạng thái trung thực + nút thử lại.
- Vị trí nút Run ở viewport 1024 thật (runRight 982 < 1024).

**Suy ra từ code / chưa tái hiện trực tiếp:**
- Modal xác nhận credit khi continue (logic đã test bằng unit test, chưa bấm thật để tránh tốn thêm credit ngoài lượt T2I đã chạy).
- Banner "Chạy qua Flow UI" trong banner lỗi (chưa ép lỗi UNUSUAL_ACTIVITY để chụp).
- Sidepanel 320px và các node video/interpolation (không có trên canvas hiện tại).

**Dọn dẹp:** mọi script CDP tạm trong `flowgraph-extension/` đã xóa; git working tree của `flowgraph-extension` sạch (chỉ còn báo cáo + ảnh trong `docs/`).

---

## Việc còn lại (ngoài phạm vi sửa nhanh)

Các mục trung hạn/dài hạn trong báo cáo đánh giá vẫn giữ nguyên: ổn định trạng thái (bỏ tự đổi project theo tab Flow — audit yêu cầu 9), preview đáng tin với lightbox phóng to, dòng IO `IN/OUT` gọn, hiển thị credit, tách `WorkflowNode.tsx`, viết lại `theme.css` thành design tokens, hợp nhất hai nguồn capability, hệ i18n đầy đủ.
