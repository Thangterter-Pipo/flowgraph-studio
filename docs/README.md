# FlowGraph Documentation Index

Bộ tài liệu của **FlowGraph Studio** (`Thangterter-Pipo/flowgraph-studio`) gồm 2 nhóm rõ ràng: **tài liệu kiến trúc/trạng thái sống** và **đặc tả API nội bộ Google Flow / báo cáo mốc lịch sử**.

---

## 1. Tài liệu sống (cập nhật theo `v0.1.4`, `2026-12-05`, commit `63071b85`)

| Tài liệu | Nội dung |
|---|---|
| [README.md](../README.md) | Giới thiệu dự án, tính năng hiện hành, cài đặt & phát triển |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Quy trình đóng góp, chuẩn code, CI gates & bảo mật |
| [AGENTS.md](../AGENTS.md) | Hướng dẫn vận hành & ranh giới an toàn cho AI sessions |
| [flowgraph-extension/README.md](../flowgraph-extension/README.md) | Tài liệu kỹ thuật tiếng Anh của gói extension (`v0.1.4`) |
| [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) | Cấu trúc thư mục thực tế, luồng phụ thuộc & quy tắc kiến trúc |
| [FLOWGRAPH_RUNTIME_CAPABILITY_MATRIX.md](FLOWGRAPH_RUNTIME_CAPABILITY_MATRIX.md) | Ma trận 16 node hiển thị Palette / 19 spec / 21 executor runtime & trạng thái kiểm chứng |
| [CHANGELOG.md](CHANGELOG.md) | Lịch sử các mốc nâng cấp theo ngày (append-only) |
| [PROJECT_GOALS_AND_TIMELINE.md](PROJECT_GOALS_AND_TIMELINE.md) | Mục tiêu sản phẩm, hạng mục hoàn thành & giới hạn hiện tại |
| [PROJECT_CONTEXT_MASTER.md](PROJECT_CONTEXT_MASTER.md) | Bối cảnh tổng hợp liên phiên (kèm phụ lục cập nhật `2026-12-05`) |
| [.ai/PROJECT_CONTEXT.md](../.ai/PROJECT_CONTEXT.md) · [.ai/DECISIONS.md](../.ai/DECISIONS.md) · [.ai/QUALITY_GATES.md](../.ai/QUALITY_GATES.md) · [.ai/HANDOFF.md](../.ai/HANDOFF.md) | Context bootstrap, chuỗi quyết định kiến trúc (`DEC-0001+`), quality gates & handoff snapshot |

---

## 2. Đặc tả API Google Flow (Veo) — tham khảo kỹ thuật

Bộ tài liệu này mô tả bề mặt API nội bộ của Google Flow (`flow.google.com` / trước đây `labs.google/fx/tools/flow`) và backend `aisandbox-pa.googleapis.com`, tổng hợp từ lưu lượng thật (browser instrumentation) cộng với bundle JS công khai của frontend.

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
| [GOOGLE_FLOW_API_REFERENCE.md](GOOGLE_FLOW_API_REFERENCE.md) | Tài liệu đặc tả hợp nhất API Reference 2.0.0 |

### Quy ước nhãn bằng chứng & cảnh báo
- `[VERIFIED]` — đã bắt được request/response thật, có status code và shape.
- `[OBSERVED]` — đã thấy endpoint được gọi (có status) nhưng chưa có đầy đủ payload.
- `[BUNDLE]` — đường dẫn lấy từ bundle JS của frontend, chưa bắt được lưu lượng thật.
- API nội bộ Google có thể thay đổi bất kỳ lúc nào (ví dụ chuyển host giao diện từ `labs.google` sang `flow.google.com`). Tài liệu không lưu token, cookie hay dữ liệu tài khoản thật.

---

## 3. Báo cáo thiết kế & mốc lịch sử
- **Thiết kế & Kiến trúc nền:** [FLOWGRAPH_EXTENSION_PROPOSAL.md](FLOWGRAPH_EXTENSION_PROPOSAL.md), [FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md](FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md)
- **Specs & Plans:** [`docs/superpowers/`](superpowers/), [`docs/progress/`](progress/)
- **Kiểm định & QA chuyên sâu theo ngày:** xem thêm các báo cáo trong [`flowgraph-extension/docs/`](../flowgraph-extension/docs/README.md)
