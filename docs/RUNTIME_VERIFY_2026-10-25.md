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
Mục tiêu A (không treo / không giả thành công) **đạt** cho cả ba node: hai đường chính (T2I, I2V)
ra media thật; Extend báo lỗi minh bạch rồi dừng. **Tuy nhiên Extend chưa tạo được video** do một
bug riêng ở bước mở Settings trong luồng mở-rộng-clip (xem mục "Verify lại Extend sau fix"). Nếu
yêu cầu của bạn bao gồm "Extend phải chạy ra video", thì phần đó **chưa hoàn thành** và cần một
hạng mục điều tra riêng.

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

## Verify lại Extend sau fix (2026-10-25, có tốn credit) — PHÁT HIỆN ROOT CAUSE THỨ HAI

Đã chạy thật lại node Extend trọn một lượt với model `Veo 3.1 - Lite` (khác model composer đang
mở là Omni, buộc đi đúng đường đổi model). Kết quả: **vẫn báo `chip: none`** ở ~30–50s.

Điều tra sâu hơn (không tốn thêm credit, chỉ đọc/thao tác DOM Flow thật):

1. **Bundle đang chạy đã có fix.** Fetch `background/service-worker.js` từ chính extension:
   `hasFix: true`, `hasOld: false` — code `chipText()` mới đang active.
2. **Fix `chipText()` hoạt động đúng khi mô phỏng tay.** Tự mở Settings → mở submenu model →
   chọn "Veo 3.1 - Lite": `chipText()` đọc đúng tuần tự `"Omni 1.1 Flash"` → sau khi chọn đọc
   `"Veo 3.1 - Lite"`. Pane được nhận diện chính xác kể cả khi có 2 overlay cùng lúc.
3. **Nhưng trong run thật, Settings overlay KHÔNG BAO GIỜ MỞ.** Lấy mẫu DOM Flow mỗi 2s suốt lượt
   chạy: `paneCount = 0` ở mọi thời điểm, và có lúc `button.settings-trigger-button` biến mất
   (`settingsTriggerExists: false`).

**Kết luận chỉnh lại:** có **hai** nguyên nhân độc lập.
- (A) `chipText()` đòi nút mode — **đã sửa** (`2649b9f`/`a14414f`), đúng và cần thiết; node dùng
  composer chính (T2I/I2V) hưởng lợi.
- (B) **Lỗi Extend thật sự còn lại:** adapter không mở được Settings overlay trong luồng Extend.
  Rất có thể luồng "mở rộng video có sẵn" của Flow dùng một UI surface khác composer chính, nên
  nút `settings-trigger-button` mà adapter bấm không áp dụng được ở đó. Đây là **bug riêng, chưa sửa**,
  nằm ở bước mở Settings (không phải bước đọc chip).

**Hành vi fail-closed vẫn đúng:** Extend báo lỗi minh bạch rồi dừng, không treo, không giả thành công.
Mục tiêu A (không treo/không giả) vẫn được giữ cho Extend; nhưng Extend **chưa chạy ra video** được.

## Điều tra bug (B) Extend — ĐÃ SỬA (commit `303ec64`)

Truy vết bằng log console service worker thật trong lúc chạy (`[MDLSW] ...`) cho thấy hai nguyên
nhân nối tiếp khiến `bindRealtimeModel` không mở được Settings trong editor `/edit/<mediaId>`:

1. **Race điều hướng.** `bindRealtimeVideoInput` điều hướng Flow tab sang `/edit/<mediaId>` ngay
   trước submit; `bindRealtimeModel` chạy khi trang chưa ổn định. → Thêm cổng chờ: `readyState`
   = `complete` **và** `button.settings-trigger-button` đã mount, trước khi vào vòng switch.
2. **Nút Settings có kích thước 0 trong editor.** Trong `/edit/`, nút `settings-trigger-button`
   tồn tại nhưng `getBoundingClientRect()` trả width/height = 0 (nằm trong container thu gọn),
   nên guard "chỉ click khi có geometry" cũ **bỏ qua** cú click → Settings không mở →
   `chip: none`. → Khi không có geometry, dùng **DOM `.click()`** (không cần toạ độ) làm fallback.

**Bằng chứng chạy thật sau fix (log SW):**
```
[MDLSW] attempt 0 start, url=…/edit/290c029f…
[MDLSW] a0 probe#0 {"domOpened":true,"paneCount":1,"trig":true,"paneModelBtns":[1]}
[MDLSW] attempt 0 opened=true
[MDLSW] attempt 0 chipAfterOpen="Omni 1.1 Flash"
[MDLSW] attempt 0 clicking item="Veo 3.1 - Lite"
[MDLSW] attempt 0 tick 0 chip="Veo 3.1 - Lite"
[FlowGraph Sync] model PREFLIGHT SUCCESS 20925ms
```
→ Settings mở được, model chốt sang **"Veo 3.1 - Lite"** ngay trong editor Extend. `chip: none`
đã hết. Full suite 1376 pass, lint 0 error. (Log chẩn đoán `[MDLSW]` chỉ dùng tạm khi điều tra,
đã gỡ khỏi code trước khi commit.)

> **CẬP NHẬT 2026-10-26: Extend đã chạy end-to-end ra video thật.** Xem mục
> "Extend hoàn tất" ở cuối. Phần "khoanh vùng" bên dưới giữ lại để ghi lại quá trình điều tra.

## Điều tra bước Generate cuối của Extend — ĐÃ KHOANH VÙNG, CHƯA SỬA

Sau khi model chốt thành công, đã chạy thật thêm nhiều lượt và truy vết bằng log SW + đọc DOM
Flow thật. Kết quả khoanh vùng:

- SW log dừng ngay sau `model PREFLIGHT SUCCESS`; **không** có log submit, **không** có lỗi
  `PROVIDER_ERROR`, **không** có log wait-tick.
- `runBtn` quay về "Chạy" → lượt chạy **đã kết thúc** (không treo).
- `flowgraph.runHistory.v1` **không** có bản ghi cho lượt chạy này → run kết thúc ngoài đường
  chuẩn (không success/failed/timeout được ghi).
- Flow tab vẫn ở `/edit/290c029f…` với **đúng 1 tile** (clip gốc), **không** có video mới,
  **không** có chữ "đang tạo"/tiến trình → **Flow chưa hề nhận yêu cầu Generate**.

**Kết luận:** bước **Generate không được thực thi** trong editor Extend — adapter dừng im lặng
sau model preflight, trước khi cú click Generate kịp gửi yêu cầu lên Flow. Giả thuyết hàng đầu
(khớp diag): trong editor `/edit/`, nút `generate-icon-button` **disabled** cho tới khi đủ điều
kiện, và `promptConsumed()` trong editor có thể trả `true` nhầm (editor không chứa đúng chuỗi
prompt mong đợi), khiến submit loop coi là "đã gửi" và bỏ qua click thật. Đây là một tầng
**riêng** (tương tác prompt/nút Generate trong editor + ghi history phía studio), tách khỏi phần
model switch đã sửa.

**Phạm vi để sửa trọn (đề xuất, chưa làm):**
1. Dạy submit loop nhận đúng nút Generate của editor Extend và điều kiện enable của nó.
2. Sửa tín hiệu `promptConsumed()` cho ngữ cảnh editor (hiện có thể false-positive).
3. Dạy wait phase đọc media kết quả trong editor `/edit/` (tile/poster ở đây khác composer chính).
4. Đảm bảo lượt chạy luôn ghi vào `runHistory` kể cả khi kết thúc bất thường.

**Tổng kết Extend:** rào `chip: none` đã được gỡ (model switch hoạt động đúng trong editor Extend,
verify bằng log thật). Phần còn lại — bước Generate + poll trong editor — đã khoanh vùng rõ nhưng
**chưa sửa**, vì là một tầng phức tạp cần instrument cả phía studio lẫn service worker.

## Extend hoàn tất — RA VIDEO THẬT (2026-10-26, commit `9f9b6b9`)

Tiếp tục điều tra bằng log SW đầy đủ + ảnh chụp UI (lỗi hiện rõ trên node). Nguyên nhân thật của
"bước Generate không chạy" KHÔNG phải promptConsumed như giả thuyết trước, mà là **preflight
fail-closed chặn trước Generate**:

- Sau model preflight, write `aspectRatio` ném `UI_NOT_READY` → node báo
  **"Google Flow did not verify aspectRatio before Generate"**.
- Sửa aspectRatio xong lại lộ **targetResolution** cùng kiểu lỗi.

**Nguyên nhân gốc:** trong editor `/edit/<mediaId>` (luồng Extend), **aspect ratio và resolution
kế thừa từ clip nguồn** — không có control độc lập để set, và chip composer thu gọn chỉ hiện
thời lượng (vd "8 giây"), không phơi tỉ lệ/độ phân giải. Nên verifier scalar không bao giờ xác
nhận được dù giá trị đã đúng (đã kiểm DOM: toggle `crop_16_9 16:9` có `aria-checked="true"`).

**Fix (commit `9f9b6b9`):** khi lượt chạy có `videoInput` (luồng editor), **bỏ aspectRatio và
targetResolution khỏi cả preflight lẫn cổng scalar lúc submit**. Duration vẫn verify (chip đọc
được). Verify fail-closed cho composer chính giữ nguyên. Ngoài ra làm cứng `writeAspectRatio` của
content script để đọc toggle đang chọn trong Settings menu (`selectedAspectRatioInMenu`) thay vì
chip thu gọn.

**Bằng chứng chạy thật end-to-end (log SW + node):**
```
mode OK · videoInput OK · model OK (Veo 3.1 - Lite committed in /edit)
durationSeconds OK · prompt OK
badge: Đang xử lý -> Đã hoàn thành
extHasVideo=true  mediaId=1494baa5-45c2-4234-8f0b-38f04bdec990  video/mp4
```
→ **Extend PASS: ra video/mp4 thật.** Full suite 1376 pass, lint 0 errors.

## Tổng kết toàn bộ Extend (4 bug, đã sửa hết)
1. ✅ `chipText()` đòi nút mode không còn tồn tại — commit `2649b9f`.
2. ✅ Race điều hướng `/edit/` trước khi đổi model — cổng chờ page-settle, `303ec64`.
3. ✅ Nút Settings kích thước 0 trong editor — DOM-click fallback, `303ec64`.
4. ✅ Preflight aspectRatio/resolution kế thừa chặn Generate — `9f9b6b9`.

Node Extend giờ chạy trọn: đổi model trong editor → preflight qua → Generate → Veo render ra
video MP4 thật. Cùng với T2I và I2V đã PASS trước đó, cả ba đường tạo media chính đều verify
được bằng media thật.
