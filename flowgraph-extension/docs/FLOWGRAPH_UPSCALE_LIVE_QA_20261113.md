# FlowGraph Studio — Image Upscale / Video Upscale Live QA

**Ngày:** 13/11/2026 (UTC+7)  
**Repository:** `E:\Flow_veo\flowgraph-extension`  
**Dự án provider:** `9952965e-0f72-465c-be42-1bdf0a383bb7`  
**Phương pháp:** Run thật bằng nút **Chạy** trong Chrome FlowGraph Studio trên workflow cô lập và khôi phục canvas gốc.

## Kết quả đã chứng minh

| Workflow trên canvas | Trạng thái | Đầu ra | Chứng cứ |
|---|---|---|---|
| Image Input → Image Upscale (2K) | **SUCCESS / 2 trên 2 node** | JPEG 2752 × 1536, 788.861 byte, `image-idb:42483693-3c57-4de9-b898-687ecfbd512e` | `evidence/LIVE_UI_IMAGE_UPSCALE_2K_20261113.json`; DOM có `img` tại node kết quả |
| Video Input → Video Upscale (1080p) | **SUCCESS / 2 trên 2 node** | MP4 1920 × 1080, 3 giây, 2.256.535 byte, `stitch-idb:7b6064b4-749d-4642-a1ee-5c489ea82bb7` | `evidence/LIVE_UI_VIDEO_UPSCALE_1080_20261113.json`; DOM có `video` tại node kết quả |
| Image Upscale (4K) | **ACCOUNT BLOCK** | `USER_ACTION_REQUIRED`, không có media thành công giả | Live Flow editor menu: tùy chọn 4K disabled |
| Video Upscale (4K) | **ACCOUNT BLOCK** | `USER_ACTION_REQUIRED`, không có media thành công giả | Live Flow editor menu: tùy chọn 4K disabled |

Ảnh và video đầu ra đều đã được đọc lại từ IndexedDB của **FlowGraph Studio**, xác nhận đúng project, MIME, byte length, chiều rộng, chiều cao; video có duration 3 giây.

Ảnh nguồn 1376 × 768 được nâng lên 2752 × 1536. Video đầu vào là media có sẵn, không tạo mới video để lấy đầu vào. Những lượt thử nghiệm upscale sử dụng tính năng Download/Upscaled của Google Flow, không gọi Generate lại ảnh/video nguồn.

## Các lỗi tìm thấy và sửa

1. **Image Upscale bị chặn vĩnh viễn bởi `selectUpscaleDownload`**: hệ thống từng từ chối mọi Chrome download vì không chứng minh được nguồn gốc toàn cục. **Fix:** gắn capture Blob chỉ cho `/edit/<sourceMediaId>`, kiểm tra MIME, kích thước và pixel trước khi chấp nhận; không lấy file không xác định từ download history.
2. **Image download menu không khớp DOM hiện tại**: Flow thay label thành tiếng Anh `Download media` và nút editor có thể tải sau ảnh nguồn. **Fix:** chọn đúng editor header, chờ nút sẵn sàng, tránh click nhầm gallery More menu.
3. **Flow điều hướng về project sau khi tải ảnh**: điều kiện quá chặt từ chối thành công thật. **Fix:** chấp nhận chính xác editor hoặc project route, nhưng vẫn yêu cầu capture state khớp sourceMediaId.
4. **Provider đòi xác nhận quyền với ảnh upload lại**: không tự ý chấp thuận. **Fix:** lưu ảnh upscale đã xác minh thành `image-idb:` của FlowGraph; Preview/Download local làm việc với artifact; không giả mạo ID provider.
5. **Video Upscale dùng labs.google REST cũ**: thực tế trả `AUTH_EXPIRED`; UI đã có mục `1080p Upscaled`. **Fix:** `captureUpscaledVideo` lấy đúng MP4 từ Flow editor, verify MP4 & dimensions, lưu `stitch-idb:`.
6. **Video Upscale click lặp trong lúc provider đang xử lý**: 5–6 giây chờ rồi thử lại, tạo nguy cơ nhiều download và sai attribution. **Fix:** một lần bấm, đợi tối đa ~88 giây cho Blob; fail closed trên Blob mơ hồ.
7. **Router và capability metadata báo đường lỗi thời/experimental**: cập nhật `FlowCapabilityRouter.ts`, `capabilities.ts` và `model.ts` phù hợp bằng chứng live.
8. **Nối local upscale image trực tiếp sang I2V** sẽ gửi `image-idb:` như provider ID và thất bại. **Fix:** `ImageToVideoExecutor` từ chối sớm với thông báo phải upload/xác nhận ảnh với Google Flow trước khi Generate. Không được báo chuỗi Image Upscale → I2V là E2E PASS.

## Giới hạn

- **4K** bị khóa theo quyền tài khoản hiện tại; không bypass hay đoán kết quả.
- **Upscale Image → I2V của Google Flow** cần media ID thuộc Google Flow, trong khi thành phẩm upscale hiện lưu local. Bước upload + quyền sử dụng phải được người dùng chấp thuận; chưa nghiệm thu chuỗi này.
- **Video** capture giới hạn tối đa 24 MiB cho một MP4. Video lớn hơn chưa được hỗ trợ an toàn qua bridge data URL; không đánh dấu PASS.
- Test này không chứng minh tất cả tổ hợp nguồn media, kích thước, codec, project và tài khoản hoạt động.
- Chưa kiểm tra thao tác **Download node** nối tiếp bằng nút tải riêng trong vòng này, nhưng node kết quả đã có `<img>`/`<video>` thật và media local durable.
- Không thay đổi mã nguồn Google Flow, không commit/push.

## Nguồn chứng cứ

- `evidence/LIVE_UI_IMAGE_UPSCALE_2K_20261113.json`
- `evidence/LIVE_UI_VIDEO_UPSCALE_1080_20261113.json`
- `evidence/UPSCALE_CANVAS_LIVE_QA_BACKUP_20261113.json`
- `evidence/FLOWGRAPH_UPSCALE_FULL_REGRESSION_FINAL_20261113.log` (kiểm tra trạng thái cuối trước nghiệm thu)
- `scripts/run_image_upscale_canvas_e2e.mjs`, `scripts/run_video_upscale_canvas_e2e.mjs`

**Canvas gốc:** được phục hồi đủ 5 node sau mỗi lần Live QA, không thay đổi topology của bố.

## Nghiệm thu cuối — 13/11/2026
- Full regression giảm tải đồng thời: **212/212 suites PASS; 2347/2347 tests PASS**. Log: evidence/FLOWGRAPH_UPSCALE_CONTROLLED_REGRESSION_20261113.log.
- TypeScript, ESLint --quiet, production build: PASS. Extension build mới nhất đã reload và Studio đã mở.
- Bài FlowSessionCaching từng thất bại do thời điểm khi chạy tải lớn, nhưng 7/7 PASS khi chạy riêng và toàn suite 2347/2347 PASS khi giới hạn concurrency.
- Sau nghiệm thu, xác nhận canvas chính còn 5 node gốc. T2I gốc vẫn giữ lỗi HTTP 400 từ lần chạy trước; vì vậy Image Upscale gốc có trạng thái skipped. Hai kết quả Image/Video Upscale PASS là workflow E2E cô lập qua đúng Studio.
- Lưu ý: local image-idb chưa phải Google Flow media ID; I2V từ artifact nội bộ được chặn sớm, cần thủ tục upload/consent riêng trong FlowGraph.
