# FlowGraph — Kiểm toán toàn bộ node, model và Omni 1.2 Flash
Ngày: 13/11/2026 (Asia/Ho_Chi_Minh)

## Phạm vi
Kiểm toán source và runtime trên `E:\Flow_veo\flowgraph-extension`, FlowGraph Studio Chrome CDP và Google Flow UI hiện tại. KHÔNG thay đổi mã nguồn Google Flow, KHÔNG Generate media mới để thử cấu hình. Những lượt kiểm tra UI này chỉ đọc/chọn model/Length, không sử dụng credit.

## Kết quả kiểm tra toàn dự án
- **32** loại node được mô tả trong `allPaletteSpecs`; **23** loại có `NodeExecutor` trong runtime registry.
- **9 loại không có NodeExecutor**: `imageTransform`, `cancelGeneration`, `likenessCheck`, `likenessList`, `characterAssign`, `creationAgent`, `condition`, `delay`, `note`. Capability table đã ghi rõ nhóm UI_ONLY/RUNTIME_PARTIAL; không coi các loại này đã được nghiệm thu run thật.
- Node Library Coverage đảm bảo các node công khai xuất hiện đúng một lần.
- 12/12 template được mở, hiện đúng số node và có nút áp dụng trong Chrome Studio; kết quả `evidence/TEMPLATE_LIVE_STUDIO_UI_AUDIT.json`.
- Graph, edge, port, model, execution plan/cycle được kiểm thử cho các template.
- Toàn bộ unit/integration: **211 suite PASS / 2.342 test PASS**; `evidence/FLOWGRAPH_ALL_NODES_VERIFIED_20261113.log` (exit 0).
- TypeScript: PASS. ESLint `--quiet`: PASS. `git diff --check`: PASS.
- Production build PASS, extension được reload và Studio mở lại. Hai cảnh báo non-blocking còn lại: bundle Studio ~876 KB > 500 KB và `SettingsModal` import động đồng thời import tĩnh; cần tối ưu tách chunk sau.
- Trạng thái PASS ở trên là **logic/registry/UI template**, không chứng minh đã chạy Generate + Download trên từng loại node trong lượt kiểm tra này.

## Omni 1.2 Flash: phát hiện và sửa
Đối chiếu Google Flow thực tế cho Video > Ingredients:
- Model label: `Omni 1.2 Flash`.
- `Length`: mặc định 3 sec; slider `min=0, max=12, step=1` tương ứng **3–15 giây**.
- Mode hiện thấy: Video > Frames/Ingredients; ratio 16:9/9:16; 360p/720p; batch x1..x4 (các option khả dụng phụ thuộc chế độ).
- Thực thi `FLOWGRAPH_SYNC_SET_MODEL` từ chính FlowGraph: chọn Omni 1.2 Flash PASS.
- Thực thi `FLOWGRAPH_SYNC_SET_DURATION` từ chính FlowGraph: 15 sec PASS; đổi lại 3 sec PASS; xác nhận UI hiển thị 3 sec. Không có Generate.
- `src/background/service-worker.ts`: nhận nhãn `Length`, thay vì chỉ Duration/Độ dài.
- `src/ui/studio/flowModelRegistry.ts`: bổ sung dải 3–15 giây cho Omni T2V, I2V, Interpolation và Reference; loại snapshot registry Omni 4/6/8/10s lỗi thời khỏi lựa chọn; giữ provider model khác theo mapping riêng.
- Các variant overlay mới cho phép chọn dải thời lượng mà không dựng giá credit: `estimatedCredits: Unavailable` khi giá chưa được xác minh; không suy ra giá mỗi giây.
- `src/runtime/executors/modelKeyPolicy.ts`: không ép thời lượng Draft xuống 4 giây, không để Draft key Veo thay model Omni.
- `src/adapters/google-flow/FlowCapabilityRouter.ts`: Omni 1.2 ưu tiên thao tác Flow UI và xác nhận Length trước khi Generate, không mạo hiểm dùng batch ABI cũ chưa kiểm chứng.
- `src/ui/studio/model.ts` và `workflowTemplates.ts`: cập nhật Omni 1.2/3 sec mặc định cho node mới và 8 ví dụ Omni trong mẫu.
- Thêm `tests/unit/OmniDuration20261113.test.ts`; cập nhật test khóa model và Draft/Reference policy. Targeted tests PASS.

## Những phần cần nghiệm thu riêng, không được đánh dấu PASS giả
1. **Image Upscale** và **Video Upscale**: capability `RUNTIME_PARTIAL`, có executor nhưng chưa có bằng chứng Live UI Generate/Download mới trong lượt này.
2. Chín loại node chưa có executor; đây là mức capability chưa triển khai hoặc không được công bố để chạy thông thường, không phải test PASS.
3. **Omni**: đã chứng minh UI chọn 3/15s, nhưng chưa Generate media 15s và dùng FFprobe xác minh thời lượng file đầu ra ở mỗi mode và resolution.
4. Chưa chạy Chrome E2E Generate với credit cho toàn bộ 23 executor trong lượt audit này. Cần nghiệm thu chức năng thật theo nguồn media/khả năng provider trước khi tuyên bố toàn bộ node production-ready.
5. Build cảnh báo kích thước bundle nêu trên, là vấn đề tối ưu hiệu năng cần xử lý riêng.

## Kỷ luật thay đổi
- Chỉ sửa FlowGraph; không chạm mã nguồn Google Flow.
- Không tự động tạo lại video/ảnh cũ và không chi credit ở vòng đối chiếu cấu hình.
- Không commit/push, giữ nguyên các thay đổi dở dang trước đó.
