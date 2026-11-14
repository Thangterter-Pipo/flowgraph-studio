# FlowGraph Studio — Kiểm thử tự động toàn bộ mẫu workflow
**Ngày:** 12/11/2026  
**Dự án:** `E:\Flow_veo\flowgraph-extension`  
**Phạm vi:** 12 mẫu tích hợp + 3 mẫu tùy chỉnh trong Chrome Extension FlowGraph.

## Tóm tắt có bằng chứng

| Lớp kiểm thử | Kết quả | Bằng chứng / lệnh |
|---|---:|---|
| Kiểm tra đồ thị 12 mẫu tích hợp (node, cổng, dây, model, kế hoạch) | 12/12 hợp lệ sau sửa | `npm run test:templates` |
| Kiểm tra đồ thị 3 mẫu tùy chỉnh đang lưu trong extension | 3/3 hợp lệ | `evidence/TEMPLATE_CUSTOM_GRAPH_AUDIT.json` |
| Giao diện React: chọn/nạp mẫu + thông tin card | 13/13 test đạt | `tests/unit/AllWorkflowTemplatesUi.test.tsx` |
| Chrome CDP trên tab FlowGraph Studio thật: danh mục/Inspector/có thể nạp | 15/15 đạt | `evidence/TEMPLATE_LIVE_STUDIO_UI_AUDIT.json` |
| Test chuyên biệt mẫu + Scene Group + combobox | 48/48 đạt | `npm run test:templates` |
| Toàn bộ unit/regression suite (sau tất cả các sửa đổi) | 2319/2319 đạt | `evidence/FLOWGRAPH_ALL_TESTS_FINAL_20261112.log` |
| TypeScript + production build | PASS | `npm run build` |
| Lint lỗi nghiêm trọng | 0 lỗi; cảnh báo code cũ vẫn còn | `npx eslint src tests --quiet` |

**Giới hạn:** Các kiểm thử nêu trên không tạo mới ảnh/video trên nhà cung cấp và không sử dụng credit. Vì vậy không được coi là kiểm thử E2E render 15/15 mẫu, xác nhận thời gian render, chất lượng ảnh/video hay việc tải file thật từ một lượt chạy mới. Chrome CDP được dùng để kiểm tra giao diện **FlowGraph Studio**, không thao tác trên UI Google Flow.

## Danh sách lỗi và kết quả sửa

| ID | Mức | Lỗi phát hiện | Cách sửa trong FlowGraph | Trạng thái |
|---|---|---|---|---|
| FG-TPL-01 | P1 | Multi-Reference Video bị `INVALID_MODEL` do thời lượng Omni `6s` bị chuẩn hóa sai thành tùy chọn chung `3 seconds` | Giới hạn `durationOptions` theo registry từng operation, giữ thời lượng tương đương theo số giây khi normalize | FIXED; graph validator PASS |
| FG-TPL-02 | P1 | Multi-Stage Extend có hai node `INVALID_MODEL` vì template dùng Omni nhưng Extend chỉ có Veo Lite trong registry | Đổi cấu hình template Extend về `Veo 3.1 - Lite`; lọc model family thực sự hỗ trợ từng operation | FIXED; graph validator PASS |
| FG-TPL-03 | P1 | Storyboard 9-Grid nối `Scene Group MEDIA → I2V IMAGE`, vi phạm kiểm tra kiểu | Bổ sung hai cổng `imageIn`/`imageOut` dạng IMAGE cho Scene Group và sửa dây nối template; không cho phép cast MEDIA → IMAGE toàn cục | FIXED; graph validator PASS |
| FG-TPL-04 | P2 | Scene Group tạo preview với `group-<nodeId>` giả và luôn gán kiểu IMAGE dù đầu vào là VIDEO | Trả media ID, loại và project ID của media đầu vào thật, không tạo media ID giả | FIXED; test regression PASS |
| FG-TPL-05 | P3 | Ghi chú cổng `sceneGroup.imageOut` vượt quy tắc 28 ký tự, làm test `PortNotes` lỗi | Rút gọn lời chú thích | FIXED; test PASS |
| FG-TOOL-01 | P3 | Lint 12 lỗi phát sinh từ 3 file JS browser-harness đã bundle/generate trong `tests/ui-audit` | Bỏ qua chính xác 3 bundle sinh ra trong config ESLint, không bỏ qua source | FIXED; `eslint --quiet` PASS |

## Các file mã nguồn đã thay đổi

- `src/ui/studio/flowModelRegistry.ts`
- `src/ui/studio/workflowTemplates.ts`
- `src/ui/studio/ports.ts`
- `src/runtime/executors/SceneGroupExecutor.ts`
- `tests/unit/NodeModelCombobox.test.ts`
- `tests/unit/StoryboardGridAndSceneGroup.test.ts`
- `tests/unit/AllWorkflowTemplatesMatrix.test.ts` (mới)
- `tests/unit/AllWorkflowTemplatesUi.test.tsx` (mới)
- `eslint.config.js`
- `package.json`
- `scripts/audit_all_templates_ui.mjs` (mới)
- `scripts/audit_custom_templates_graph.mjs` (mới)
- `scripts/template_graph_validation_entry.ts` (mới)

## Chạy lại tự động hóa

Tại `E:\Flow_veo\flowgraph-extension`:

```powershell
npm run test:templates
npm run test:templates:chrome
npm test
npm run typecheck
npm run build
npx eslint src tests --quiet
```

Lệnh `test:templates:chrome` yêu cầu Chrome đã bật DevTools Protocol tại `127.0.0.1:9222` và một tab FlowGraph Extension đang mở, tự nhận diện extension ID. Nó mở một tab Studio mới, chỉ xem/chọn template trong thư viện, không bấm Generate, rồi đóng tab kiểm thử.

## Rủi ro cần kiểm thử tiếp khi có lượt render thật

- Hoạt động Generate T2I/T2V/I2V/R2V/Extend/Interpolation với dịch vụ thật: **CHƯA KIỂM CHỨNG TRONG LƯỢT NÀY**.
- Đảm bảo cùng một yêu cầu không bị gửi hai lần khi RPC bị timeout hoặc giao diện đang chuyển chế độ.
- Media được gắn đúng node, đúng project, đúng type, ảnh/video phát được và download có file thật.
- Các mẫu đa cảnh/film dài đòi hỏi nhiều lượt sinh có credit; nên nghiệm thu theo ngân sách và kiểm chứng từng bước, không mặc định PASS từ unit test.

**Ghi chú bảo toàn:** Không sửa mã nguồn Google Flow, không tự gọi Generate có tính phí, không commit/push, không thay đổi dữ liệu 3 mẫu tùy chỉnh của bố.