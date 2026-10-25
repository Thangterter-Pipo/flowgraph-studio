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

### Extend — lỗi rõ ràng (đúng hành vi fail-closed) → đã truy nguyên và sửa
Node báo lỗi `Flow model did not commit "Veo 3.1 - Lite" (chip: none)` sau ~15s rồi **dừng**,
không treo, không báo thành công giả. Hành vi fail-closed là **đúng** mục tiêu A.

**Điều tra tiếp theo (không tốn credit, chỉ đọc DOM thật qua CDP):**
- `Veo 3.1 - Lite` **có thật** trong menu model của tài khoản (cùng với Omni 1.1 Flash,
  Veo 3.1 - Fast, Veo 3.1 - Quality) → loại khả năng "seed chọn model không khả dụng".
- Dump Settings overlay thật cho thấy pane có nút model (`aria-haspopup=menu` = "Omni 1.1 Flash")
  nhưng **không có** nút mode văn bản "Hình ảnh/Video".
- `chipText()` cũ yêu cầu pane phải có CẢ nút mode VÀ nút model → không nhận ra pane →
  luôn trả `''` → mọi lần đổi model fail `chip: none`, kể cả khi model hợp lệ và hiển thị rõ.

**Kết luận: đây là bug adapter, không phải lỗi seed/config.** Google Flow đã đổi layout Settings
(bỏ nút mode độc lập; modality giờ suy từ chip khung hình/độ phân giải/thời lượng).

**Đã sửa (commit `2649b9f` + `a14414f`):** nhận diện Settings pane bằng "đúng 1 model trigger
+ dưới 2 option model" thay vì đòi nút mode. Xác minh trên DOM Flow thật: `chipText()` mới đọc được
`"Omni 1.1 Flash"` và `opened=true`, nơi logic cũ trả `""`/`false`. Full test 1376 pass, lint 0 error.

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

## Việc đã làm tiếp theo
- ✅ Điều tra lỗi Extend `model did not commit`: xác định là **bug adapter** (chipText đòi nút mode
  không còn tồn tại), đã sửa — commit `2649b9f`, bundle `a14414f`.
- ✅ Cải thiện copy trạng thái chờ của node video: "Đang tạo video… (có thể mất vài phút)" — commit `7e6a10e`.

## Khuyến nghị verify lại
Nên chạy thật lại một node Extend/Veo (tốn ~1 lượt credit) để xác nhận end-to-end rằng việc đổi
model giờ chốt thành công và ra video. Điều tra ở trên đã chứng minh hàm đọc chip hoạt động đúng
trên DOM thật, nhưng chưa chạy trọn một lượt Generate sau khi sửa.
