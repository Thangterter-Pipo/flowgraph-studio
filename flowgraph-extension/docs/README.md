# FlowGraph Extension — Tài Liệu Gói Extension (`flowgraph-extension/docs/`)

Thư mục này chứa tài liệu API Google Flow tham khảo, cấu trúc gói extension, và các báo cáo kiểm định kỹ thuật (QA / live verification) theo từng mốc phát triển. Xem thêm bộ tài liệu tổng của toàn repository tại [`../../docs/README.md`](../../docs/README.md).

---

## 1. Kiến trúc & tích hợp chính

| File | Nội dung |
|---|---|
| [../README.md](../README.md) | Tổng quan kỹ thuật gói extension (`v0.1.4`), 19 node palette / 21 executor |
| [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) | Cấu trúc `flowgraph-extension/src/`, `public/`, `tests/`, `scripts/` |
| [GEMINI_WATERMARK_INTEGRATION.md](GEMINI_WATERMARK_INTEGRATION.md) | Tích hợp xóa watermark ảnh/video cục bộ (`@pilio/gemini-watermark-remover`, FDnCNN/ONNX) |
| [FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md](FLOWGRAPH_DIRECTOR_OS_IMPLEMENTATION.md) | Kiến trúc Director OS (planner, skill registry, intent routing) |
| [DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md](DIRECTOR_AUTONOMOUS_QC_AND_SELECTIVE_REPAIR.md) | Autonomous Visual QC & Selective Repair nội bộ của AI Director |
| [DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md](DIRECTOR_PRODUCTION_MEMORY_AND_RECOVERY.md) | Bộ nhớ sản xuất theo project (`ProductionStateStore`) |
| [PROFESSIONAL_FILM_DELIVERY.md](PROFESSIONAL_FILM_DELIVERY.md) | Chuỗi hoàn thiện WebCodecs + Audio Mixer + Loudness + Master Delivery |

---

## 2. Đặc tả API Google Flow (Veo) — tham khảo nội bộ

Bộ tài liệu mô tả bề mặt API của Google Flow (`flow.google.com` / `labs.google/fx/tools/flow`) và backend `aisandbox-pa.googleapis.com`.

| File | Nội dung |
|---|---|
| [01-overview.md](01-overview.md) | Kiến trúc, 2 host, 2 lớp API, quy ước chung |
| [02-auth.md](02-auth.md) | OAuth bearer, session tRPC, reCAPTCHA, CORS |
| [03-endpoints-aisandbox.md](03-endpoints-aisandbox.md) | Toàn bộ endpoint backend `aisandbox-pa` |
| [04-endpoints-trpc.md](04-endpoints-trpc.md) | Toàn bộ endpoint tRPC `labs.google/fx/api` |
| [05-generation-flows.md](05-generation-flows.md) | Luồng tạo ảnh / video / upsample / extend, poll trạng thái |
| [06-models-pricing.md](06-models-pricing.md) | 82 model usage key + giá credit theo service tier |
| [07-enums.md](07-enums.md) | Enum protobuf thật (aspect ratio, status, mode, tier...) |
| [08-errors.md](08-errors.md) | 59 mã lỗi public + mã lỗi HTTP |
| [09-media-delivery.md](09-media-delivery.md) | Tải media: redirect 307 sang CDN có signature |
| [10-ui-automation.md](10-ui-automation.md) | Đường CDP/Playwright khi không dùng API trực tiếp |
| [11-evidence.md](11-evidence.md) | Nguồn bằng chứng cho từng mục, mức độ tin cậy |
| [GOOGLE_FLOW_API_REFERENCE.md](GOOGLE_FLOW_API_REFERENCE.md) | Bản đặc tả hợp nhất API Reference 2.0.0 |

---

## 3. Báo cáo QA & Điều tra kỹ thuật theo mốc (Historical Logs)

- **Điều tra Video RPC `as29s` (`2026-10-26`, đã che email):** [AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md](AS29S_VIDEO_RPC_INVESTIGATION_2026-10-26.md)
- **Live Stitch & Character QA (`2026-11-12`):** [FLOWGRAPH_LIVE_STITCH_QA_20261112.md](FLOWGRAPH_LIVE_STITCH_QA_20261112.md), [FLOWGRAPH_LIVE_STITCH_ACCEPTANCE_20261112.md](FLOWGRAPH_LIVE_STITCH_ACCEPTANCE_20261112.md), [FLOWGRAPH_CHARACTER_CREATION_LIVE_QA_20261112.md](FLOWGRAPH_CHARACTER_CREATION_LIVE_QA_20261112.md), [FLOWGRAPH_TEMPLATE_AUTOMATION_REPORT_20261112.md](FLOWGRAPH_TEMPLATE_AUTOMATION_REPORT_20261112.md)
- **Model Duration, Banana T2I & Video Upscale QA (`2026-11-13`):** [FLOWGRAPH_CHARACTER_REFERENCE_T2I_HTTP400_FIX_20261112.md](FLOWGRAPH_CHARACTER_REFERENCE_T2I_HTTP400_FIX_20261112.md), [FLOWGRAPH_ALL_NODES_OMNI_DURATION_AUDIT_20261113.md](FLOWGRAPH_ALL_NODES_OMNI_DURATION_AUDIT_20261113.md), [FLOWGRAPH_UPSCALE_LIVE_QA_20261113.md](FLOWGRAPH_UPSCALE_LIVE_QA_20261113.md), [FLOWGRAPH_BANANA_T2I_HTTP400_LIVE_FIX_20261113.md](FLOWGRAPH_BANANA_T2I_HTTP400_LIVE_FIX_20261113.md)
- **QC, Audio Master & Repair Gate (`2026-11-14`):** [DIRECTOR_QC_AUDIO_MASTER_LIVE_20261114.md](DIRECTOR_QC_AUDIO_MASTER_LIVE_20261114.md), [DIRECTOR_QC_LOUDNESS_4_SCENES_FINAL_20261114.md](DIRECTOR_QC_LOUDNESS_4_SCENES_FINAL_20261114.md), [DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md](DIRECTOR_QUALITY_GATE_AND_REPAIR_HISTORY.md)

### Quy ước nhãn bằng chứng
- `[VERIFIED]` — đã bắt được request/response thật, có status code và shape.
- `[OBSERVED]` — đã thấy endpoint được gọi (có status) nhưng chưa có đầy đủ payload.
- `[BUNDLE]` — đường dẫn lấy từ bundle JS của frontend, chưa bắt được lưu lượng thật.
- Tài liệu chỉ mô tả giao thức và schema; tuyệt đối không lưu token, cookie, email cá nhân hoặc dữ liệu phiên người dùng.
