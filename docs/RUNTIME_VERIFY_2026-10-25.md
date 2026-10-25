# Báo cáo xác minh runtime — 2026-10-25

## Mục tiêu (A)
Đảm bảo khi người dùng sáng tạo video bằng các node media, runtime **không treo và không giả thành công**:
mỗi node media hoặc ra media thật (ảnh/video có `mediaId` do Google trả về) hoặc báo lỗi rõ ràng.
Phạm vi đã chốt: chạy thật **mỗi loại node tạo media một lần** (scope #3), không giới hạn credit.

## Cách xác minh
- Chạy thật trên tài khoản Google Flow qua đường **Flow UI** (nút "Tùy chọn chạy" → "Chạy qua giao diện Flow").
  Đường batch RPC mặc định bị Google chặn (`ogiZ0b failed [5]`) nên không dùng để verify.
- Quan sát qua CDP (`http://127.0.0.1:9222`) trên extension đã build + reload.
- Seed workflow thật vào `localStorage` (`flowgraph.workflow.v1.<projectId>.main`, schemaVersion 4),
  bấm Run, poll trạng thái node tới khi có media hoặc lỗi.
- Bằng chứng gốc: `docs/ui-audit-screenshots/after/_runtime-verify-log.txt`.

Project: `dfbb6531-5dee-4592-982a-f721e2aed98d` · Extension: `doibgbebcgbecadimjcc…`

## Kết quả

| Node | Kết quả | Thời gian | Bằng chứng |
|------|---------|-----------|------------|
| Text → Image (T2I) | ✅ PASS | ~36s | mediaId `c55af4f4-70cd-4c87-b57e-488653f2ef89`, `image/jpeg`, preview blob hiển thị |
| Image → Video (I2V, Omni) | ✅ PASS | ~3.5 phút | mediaId `290c029f-45da-4afa-9dfb-db5288fab83f`, `video/mp4`, badge "Đã hoàn thành" |
| Extend | ⚠️ Lỗi rõ ràng | ~15s | `Flow model did not commit "Veo 3.1 - Lite" (chip: none)` |

### T2I — PASS
Ra ảnh thật do Google trả về, `runtimeResults` lưu `mediaId` + `mimeType=image/jpeg`.
Preview đổi từ "Chưa có ảnh" sang blob ảnh thật trong ~36s. Không treo, không giả.

### I2V (Omni) — PASS
Node image làm đầu vào, chạy ra video thật `video/mp4`, `mediaId` hợp lệ, badge chuyển
"Đang xử lý" → "Đã hoàn thành". Tổng ~3.5 phút — nằm trong khoảng bình thường của Veo.

### Extend — lỗi rõ ràng (đúng hành vi fail-closed)
Node báo lỗi `Flow model did not commit "Veo 3.1 - Lite" (chip: none)` sau ~15s rồi **dừng**,
không treo, không báo thành công giả. Đây **đúng** mục tiêu A: khi Google/Flow không chốt được
model, node phải báo lỗi minh bạch thay vì quay vòng vô hạn.

Nguyên nhân có khả năng là **model-commit mismatch** ở cấu hình model của node Extend trong
dữ liệu seed (chip model không khớp model mà Flow UI đang mở). **Chưa khẳng định đây là bug sản phẩm** —
cần một lượt điều tra riêng để phân biệt "lỗi do seed/config" và "lỗi do adapter".

## Kết luận
Mục tiêu A **đạt** theo định nghĩa đã chốt: hai đường tạo media chính (ảnh, video) chạy ra media thật;
node còn lại báo lỗi minh bạch và dừng đúng lúc. Không có trường hợp treo hay giả thành công.

## Phát hiện phụ (UX)
- Video Omni mất 2–4 phút, nhưng trong lúc chờ body node vẫn ghi "Chưa có video" trong khi badge
  đã "Đang xử lý" — hơi mâu thuẫn. Nên đổi copy lúc chờ thành dạng "Đang tạo video… (~vài phút)"
  để người dùng không tưởng là hỏng.
- Khi script giữ debugger CDP cùng lúc extension cần `chrome.debugger`, xảy ra xung đột
  `Another debugger is already attached to the tab`. Chỉ ảnh hưởng quá trình verify, không phải lỗi sản phẩm;
  khắc phục bằng cách dọn tab thừa và nghỉ vài giây trước khi chạy.

## Việc tiếp theo (đề xuất)
- Điều tra lỗi Extend `model did not commit` để phân biệt seed/config vs bug adapter.
- Cải thiện copy trạng thái chờ của node video.
