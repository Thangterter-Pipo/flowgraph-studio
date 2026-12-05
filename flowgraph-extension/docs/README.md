# FlowGraph Extension — Tài Liệu Gói Extension (`flowgraph-extension/docs/`)

**Cập nhật lần cuối:** `2026-12-05` (commit `63071b85`, phiên bản `v0.1.4`)

Thư mục này chứa tài liệu kiến trúc runtime, AI Director OS, quy trình Offline Stitch / Master Delivery, xóa watermark cục bộ, đặc tả API Google Flow tham khảo, và các báo cáo kiểm định kỹ thuật (QA / live verification) theo từng mốc phát triển. Xem thêm bộ tài liệu tổng của toàn repository tại [`../../docs/README.md`](../../docs/README.md) và ma trận năng lực runtime tại [`../../docs/FLOWGRAPH_RUNTIME_CAPABILITY_MATRIX.md`](../../docs/FLOWGRAPH_RUNTIME_CAPABILITY_MATRIX.md).

---

## 1. Kiến trúc & tích hợp chính

| File | Nội dung |
|---|---|
| [`../README.md`](../README.md) | Tổng quan kỹ thuật gói extension (`v0.1.4`), 21 executor đăng ký / 19 spec `palette` / 16 node trên `NodeLibrary` và các lệnh build/test |
| [`PROJECT_STRUCTURE.md`](PROJECT_STRUCTURE.md) | Cấu trúc `flowgraph-extension/src/`, `public/`, `scripts/`, `tests/` (300 file Vitest) và 7 lớp CSS mô-đun (`src/ui/styles/`) |
| [`PROFESSIONAL_FILM_DELIVERY.md`](PROFESSIONAL_FILM_DELIVERY.md) | Pipeline Offline Stitch WebCodecs/Mediabunny (timeout, cap, tolerance, khôi phục WebM software, Native FFmpeg fallback), Master Delivery (`-14 LUFS / -1 dBTP`), và quy trình dựng phim cục bộ FFmpeg (`-16 LUFS / -1.5 dBTP`) + Editorial QC |
| [`GEMINI_WATERMARK_INTEGRATION.md`](GEMINI_WATERMARK_INTEGRATION.md) | Kiến trúc xóa watermark ảnh/video cục bộ (`@pilio/gemini-watermark-remover` ^1.0.46, FDnCNN/ONNX trong iframe cô lập realm, fallback giữ nguyên media gốc khi độ tin cậy thấp) |
| [`FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md`](FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md) | Kiến trúc AI Director OS (44 tools, 18 built-in skills, planner, `@` template mentions, SSE idle timeout) |
| [`DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md`](DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md) | Autonomous Visual QC & Selective Repair nội bộ của AI Director |
| [`DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md`](DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md) | Bộ nhớ sản xuất theo project (`ProductionStateStore`) và chính sách khôi phục |
| [`DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md`](DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md) | Cổng kiểm soát chất lượng sản xuất (`ProductionQualityGate`) & lịch sử sửa lỗi (`RepairLedger`) |
| [`FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md`](FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md) | Tài liệu định hướng kiến trúc extension (bối cảnh thiết kế) |
| [`FLOWGRAPH_EXTENSION_PROPOSAL.md`](FLOWGRAPH_EXTENSION_PROPOSAL.md) | Đề xuất thiết kế extension ban đầu |

---

## 2. Đặc tả API Google Flow (Veo) — tham khảo nội bộ

Bộ tài liệu mô tả bề mặt API của Google Flow (`flow.google.com` / `labs.google/fx/tools/flow`) và backend `aisandbox-pa.googleapis.com`.

| File | Nội dung |
|---|---|
| [`01-overview.md`](01-overview.md) | Kiến trúc, 2 host, 2 lớp API, quy ước chung |
| [`02-auth.md`](02-auth.md) | OAuth bearer, session tRPC, reCAPTCHA, CORS |
| [`03-endpoints-aisandbox.md`](03-endpoints-aisandbox.md) | Toàn bộ endpoint backend `aisandbox-pa` |
| [`04-endpoints-trpc.md`](04-endpoints-trpc.md) | Toàn bộ endpoint tRPC `labs.google/fx/api` |
| [`05-generation-flows.md`](05-generation-flows.md) | Luồng tạo ảnh / video / upsample / extend, poll trạng thái |
| [`06-models-pricing.md`](06-models-pricing.md) | 82 model usage key + giá credit theo service tier |
| [`07-enums.md`](07-enums.md) | Enum protobuf thật (aspect ratio, status, mode, tier...) |
| [`08-errors.md`](08-errors.md) | 59 mã lỗi public + mã lỗi HTTP |
| [`09-media-delivery.md`](09-media-delivery.md) | Tải media: redirect 307 sang CDN có signature |
| [`10-ui-automation.md`](10-ui-automation.md) | Đường CDP/Playwright khi không dùng API trực tiếp |
| [`11-evidence.md`](11-evidence.md) | Nguồn bằng chứng cho từng mục, mức độ tin cậy |
| [`GOOGLE_FLOW_API_REFERENCE.md`](GOOGLE_FLOW_API_REFERENCE.md) | Bản đặc tả hợp nhất API Reference 2.0.0 |

---

## 3. Báo cáo QA & Điều tra kỹ thuật theo mốc (Historical Logs)

- **Điều tra Video RPC `as29s` (`2026-10-26`, đã che email):** [`AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md`](AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md)
- **Live Stitch & Character QA (`2026-11-12`):** [`FLOWGRAPH_LIVE_STITCH_QA_20261112.md`](FLOWGRAPH_LIVE_STITCH_QA_20261112.md), [`FLOWGRAPH_LIVE_STITCH_ACCEPTANCE_20261112.md`](FLOWGRAPH_LIVE_STITCH_ACCEPTANCE_20261112.md), [`FLOWGRAPH_CHARACTER_CREATION_LIVE_QA_20261112.md`](FLOWGRAPH_CHARACTER_CREATION_LIVE_QA_20261112.md), [`FLOWGRAPH_TEMPLATE_AUTOMATION_REPORT_20261112.md`](FLOWGRAPH_TEMPLATE_AUTOMATION_REPORT_20261112.md)
- **Model Duration, Banana T2I & Video Upscale QA (`2026-11-13`):** [`FLOWGRAPH_CHARACTER_REFERENCE_T2I_HTTP400_FIX_20261112.md`](FLOWGRAPH_CHARACTER_REFERENCE_T2I_HTTP400_FIX_20261112.md), [`FLOWGRAPH_ALL_NODES_OMNI_DURATION_AUDIT_20261113.md`](FLOWGRAPH_ALL_NODES_OMNI_DURATION_AUDIT_20261113.md), [`FLOWGRAPH_UPSCALE_LIVE_QA_20261113.md`](FLOWGRAPH_UPSCALE_LIVE_QA_20261113.md), [`FLOWGRAPH_BANANA_T2I_HTTP400_LIVE_FIX_20261113.md`](FLOWGRAPH_BANANA_T2I_HTTP400_LIVE_FIX_20261113.md)
- **QC, Audio Master & Repair Gate (`2026-11-14`):** [`DIRECTOR_QC_AUDIO_MASTER_LIVE_20261114.md`](DIRECTOR_QC_AUDIO_MASTER_LIVE_20261114.md), [`DIRECTOR_QC_LOUDNESS_4_SCENES_FINAL_20261114.md`](DIRECTOR_QC_LOUDNESS_4_SCENES_FINAL_20261114.md), [`DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md`](DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md)

### Quy ước nhãn bằng chứng
- `[VERIFIED]` — đã bắt được request/response thật, có status code và shape.
- `[OBSERVED]` — đã thấy endpoint được gọi (có status) nhưng chưa có đầy đủ payload.
- `[BUNDLE]` — đường dẫn lấy từ bundle JS của frontend, chưa bắt được lưu lượng thật.
- Tài liệu chỉ mô tả giao thức và schema; tuyệt đối không lưu token, cookie, email cá nhân hoặc dữ liệu phiên người dùng.
