# T2I Multi-Image Output Design

## Intent

Cho phép Text-to-Image x2–x4 xuất ra đầy đủ các ảnh theo đúng thứ tự provider trả về, không biến một kết quả một phần thành thành công đầy đủ và không làm hỏng workflow x1 hiện có.

## Current state

- `NodeExecutorOutput.outputs` hiện ánh xạ mỗi port tới một `RuntimeValue`.
- `RuntimeInputValue` và việc gom nhiều edge đã hỗ trợ `RuntimeValue[]` ở input.
- `swBatchGenerate` có thể gửi nhiều biến thể, nhưng output hiện chỉ chọn ảnh đầu tiên.
- Admission hiện chặn T2I `batchCount !== 1` trước khi tìm Flow tab/provider.
- Cache, run receipt và persistence đều lưu output theo port; signed preview URL không được phép trở thành dữ liệu bền vững.

## Approaches

### A — Một port `images` dạng danh sách (được chọn)

T2I x2–x4 trả `outputs.images` là `RuntimeValue[]` theo thứ tự ổn định; x1 tiếp tục trả `outputs.image` để giữ tương thích workflow hiện có. Chỉ cổng input khai báo nhận collection mới được nối trực tiếp; input đơn ảnh không được lấy ngầm phần tử đầu. Cần node chọn/tách ảnh để đi vào các node đơn ảnh, nhưng graph không bị ép có bốn cổng cố định.

### B — Các port `image1`–`image4`

Mỗi ảnh có một cổng riêng. Cách này dễ hiểu ở graph tĩnh nhưng làm topology phụ thuộc batch count, buộc UI/validator/edge persistence xử lý port động và khó mở rộng.

### C — Giữ một port `image` và chọn ảnh đầu tiên

Không được chọn vì làm mất kết quả provider và tạo false success cho x2–x4; đây chính là hành vi hardening hiện tại cần tránh.

## Goals

- Mở admission x2–x4 chỉ sau khi mọi ảnh thành công và được normalize thành các `RuntimeValue` có provenance đầy đủ.
- Bảo toàn thứ tự ảnh và cấm publish partial success.
- Giữ nguyên contract x1 (`outputs.image`) và cache/receipt/persistence không chứa signed URL lâu dài.
- Downstream collection nhận được danh sách có thứ tự; node đơn ảnh chỉ nhận ảnh sau một bước chọn/tách rõ ràng.
- Lỗi RPC, timeout, unknown outcome hoặc thiếu một sibling phải fail closed và không tự submit lại.

## Non-goals

- Không thực hiện provider/browser acceptance trong design này.
- Không đổi sang `image1`–`image4`.
- Không tự động chọn một ảnh đại diện khi batch >1.
- Không tuyên bố Image Upscale attribution hoặc same-build native acceptance.

## Constraints

- Không cài dependency mới.
- Không dùng raw provider response, token, cookie hoặc signed URL trong workflow/cache/diagnostic.
- Các thay đổi phải có TDD: test đỏ trước production code, rồi targeted green và full local gate.
- Chỉ mở batch runtime khi adapter/bridge trả đủ danh sách; thiếu hoặc sai provenance là lỗi không retryable.

## Proposed boundaries

1. Mở rộng `NodeExecutorOutput.outputs` để một port có thể chứa `RuntimeValue | RuntimeValue[]`, với helper chuẩn hóa output và giữ type tương thích cho các executor cũ.
2. Đổi T2I batch result từ một `NormalizedMediaRef` sang danh sách normalized refs ở boundary service-worker/executor; x1 vẫn map sang `image`, x2–x4 map sang `images`.
3. Cập nhật graph runtime, run receipt, cache sanitization và UI result handling để giữ thứ tự, provenance và không lưu preview URL bền vững.
4. Cập nhật port catalog: thêm `images` kiểu collection-compatible và giữ `image` cho x1; validator không cho nối collection trực tiếp vào port đơn ảnh. Bổ sung node chọn/tách theo chỉ số với lỗi rõ ràng khi out-of-range.
5. Bổ sung tests cho x1 compatibility, x2/x4 ordered success, partial success, duplicate/missing media identity, cache round-trip và downstream list consumption.

## Acceptance criteria

- `batchCount=1` không đổi hành vi và vẫn chỉ có `outputs.image`.
- `batchCount=2..4` chỉ hoàn thành khi đúng số ảnh có `mediaId`, `projectId`, type IMAGE và thứ tự xác định.
- Một sibling fail, thiếu response, duplicate identity hoặc project mismatch không gọi `completeGenerate` và không publish output.
- Không có retry/fallback sau RPC envelope hoặc outcome không xác định.
- Cache, receipt và persistence giữ đủ danh sách nhưng không giữ signed preview URL.
- Full local gate, build/package offline và review source đều PASS; native acceptance vẫn được báo riêng khi CDP/session có sẵn.
