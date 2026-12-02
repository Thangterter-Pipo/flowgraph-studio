# Điều tra RPC đọc video của Google Flow — vì sao `as29s` trả về `[5]` cho video

**Ngày:** 2026-10-26
**Dự án test:** `dfbb6531-5dee-4592-982a-f721e2aed98d`
**Tài khoản:** `<redacted-test-account>` (tier PRO)
**Môi trường:** Chrome 155 + CDP `127.0.0.1:9222`, extension `doibgbebcgbecadimjcclbbhpaodijdp` (từ `dist/`)
**Phạm vi:** Chỉ điều tra + chụp runtime. **Không sửa mã nguồn production.**

---

## 0. Tóm tắt kết luận (TL;DR)

- `as29s` **không hề sai với video** về mặt giao thức — nó vẫn hoạt động cho video, **nhưng phải gọi bằng đúng ID**.
- Một video trong Flow có **HAI id khác nhau**:
  1. **`media record id` (id workflow)** — ví dụ `035082f4-…` — chính là `mediaId` mà Studio lưu vào `node.data.result.mediaId` và `runHistory`.
  2. **`asset id` (id tài sản media thật)** — ví dụ `ccf32050-…` — chính là id mà `as29s` cần để trả URL video.
- Với **ảnh**, hai id này **trùng nhau**, nên `as29s(mediaId)` chạy đúng.
- Với **video**, hai id này **khác nhau**. FlowGraph (`FlowBatchVideoPoller.pollMedia`) gọi `as29s` bằng **id workflow** → Flow trả `[5]` (NOT_FOUND).
- App Flow thật **không** gọi `as29s` bằng id workflow. Nó đọc listing **`Zzl0ze`** (PROJECT_MEDIA), lấy **asset id** nằm ở ô `record[3][4]`, rồi mới gọi **`as29s` bằng asset id đó** → nhận về URL video.
- Đã xác nhận trên **video vừa tạo mới** (không phải video cũ/đã xoá): `as29s` vẫn trả `[5]` cho id workflow, và trả đầy đủ record khi dùng asset id.

**Khuyến nghị:** `pollMedia`/`FlowBatchVideoPoller` cho video phải **giải id qua `Zzl0ze` trước** để lấy asset id (`record[3][4]`), rồi mới gọi `as29s` bằng asset id — thay vì gọi thẳng `as29s(workflowMediaId)`. Chi tiết ở mục 5.

---

## 1. Video mới tạo & credits

### Cách tạo (để tối thiểu credits)
- Seed workflow `schemaVersion:4` vào `localStorage` tab **Studio** (`flowgraph.workflow.v1.<projectId>.main`) gồm 2 node `type:'flowNode'`: Prompt → Text-to-Video (`kind:'t2v'`), 1 cạnh `type:'smoothstep'`.
- Đặt `flowgraph.qualityMode.v1 = 'DRAFT'` (ép 4s/720p, 1 video).
- Prompt ngắn: `a red fox walking in snow, cinematic`.
- Chạy qua nút **`.run-flow-ui-btn`** ("Chạy qua giao diện Flow (Flow UI)") trong menu `aria-label="Tùy chọn chạy"`.

> **Lưu ý về model:** lần chạy đầu để `model: 'Veo 3.1 - Fast'` → **thất bại ngay** với
> `Flow model did not commit "Veo 3.1 - Fast" (chip: none)` (đúng hành vi fail-closed; **không tốn credit**).
> Composer của tài khoản này **không commit được chip Veo** nhưng **commit được Omni**. Đổi `model: 'Omni 1.1 Flash'` thì chạy thành công.
> Đây là lưu ý phụ cho việc verify, không phải chủ đề chính của báo cáo.

### Kết quả
| Hạng mục | Giá trị |
|---|---|
| **Video mediaId (id workflow)** | `035082f4-64e5-4571-8e1f-41d09442681f` |
| **Asset id (id media thật)** | `ccf32050-adcc-4054-8aa2-1f65e090062e` |
| Model thật đã chạy | `abra_t2v_4s` (Omni 1.1 Flash, 4s, 720p, 16:9, batch 1) |
| Trạng thái node Studio | `success` (video/mp4) |
| URL video | `https://flow-content.google/video/ccf32050-…` — kiểm tra HTTP **206 `video/mp4`** (phát được thật) |

### Credits
Không đọc được số dư credit từ DOM Flow ở view dự án cho tài khoản PRO này (đường REST
`FLOWGRAPH_CREDITS` đã chết, DOM không in số dư — chỉ hiện `Video · 720p · 4 giây`).
Ước lượng theo tham số: **một** clip `abra_t2v_4s` (4s/720p, batch 1) ≈ **12–20 credits** (trong hạn mức user đã duyệt cho đúng 1 lần tạo). Lần chạy "Veo fail" trước đó **không tốn credit** (fail trước khi submit).

---

## 2. Danh sách `rpcids` batchexecute quan sát khi app tải/mở video

Bật `Network.enable` trên tab Flow **sau khi** generation đã xong (không đính debugger lúc đang chạy),
rồi reload trang dự án và mở view `/project/<pid>/edit/<mediaId>`. Thứ tự các `rpcids` ghi được (mỗi request 1 rpcid):

```
o30O0e   (profile người dùng "me")
cPZSdc   []
nzlxg    []
NfrxTb   [16] / [17] / [14]   (feature flags)
Yizz8d   []
KV2T2d   [22]
HTrJv    []
LPzVkd   [[4,8,5,6,9]]
Zzl0ze   ["projects/<pid>",null,null,null,[1]]      ← LISTING media dự án (PROJECT_MEDIA)
ngNC2    ["tools/PINHOLE/projects/<pid>"]
tRARke / qJcgMc / yBhWQ / ve2Lsc  []
as29s    ["<assetId>"]   (lặp lại nhiều lần, MỖI lần 1 asset id khác nhau)   ← ĐỌC từng media
```

Nhận xét then chốt:
- `Zzl0ze` là **nguồn chân lý** ánh xạ: với mỗi item trong dự án, nó trả về cả **id workflow** lẫn **asset id**.
- Mọi lời gọi `as29s` của app thật đều mang **asset id**, **không bao giờ** mang id workflow của video.
- Trong chuỗi bắt được, `as29s` được gọi cho các asset id như `ccf32050-…` (chính là video của ta),
  `0944fc82-…`, `b7c10ae3-…`, và các asset id của ảnh (`c55af4f4-…` v.v.).

---

## 3. Shape `f.req` của RPC đọc được record video

RPC đọc record media (cả ảnh lẫn video) vẫn là **`as29s`**, body tối giản:

```
f.req = [[["as29s","[\"<assetId>\"]",null,"generic"]]]
```

Với **`<assetId> = ccf32050-adcc-4054-8aa2-1f65e090062e`** (asset id của video), `as29s` trả về (rút gọn):

```
["wrb.fr","as29s","[
  \"ccf32050-…\",                 // asset id
  \"dfbb6531-…\",                 // projectId
  \"035082f4-…\",                 // id workflow (liên kết ngược)
  null,null,
  [[ts], \"a red fox walking in snow, cinematic\", …,
     \"abra_t2v_4s\", …,
     \"https://storage.googleapis.com/ai-sandbox-videofx/image/ccf32050-…\",  // poster/nguồn
     …,
     [null,28319,…,\"a red fox…\",
       \"https://flow-content.google/video/ccf32050-…?Expires=…&KeyName=…&Signature=…\",  // URL VIDEO
       …,\"abra_t2v_4s\", …],
     …,
     [null,[\"https://flow-content.google/video/ccf32050-…\", \"https://storage.googleapis.com/…/image/ccf32050-…\"]]
  ]
]",null,null,null,"generic"]
```

→ `as29s(assetId)` trả **URL video `flow-content.google/video/<assetId>`** — đúng thứ `readFlowMediaUrls` cần.

### Shape record trong listing `Zzl0ze` (nơi lấy asset id)

```
[
  "035082f4-…",            // [0] id workflow (= mediaId của Studio)
  null, null,
  [                        // [3] metadata tuple
    "Red fox walking in snow",  // [3][0] caption
    [1793035492, …],            // [3][1] created ts
    null, null,
    "ccf32050-…",               // [3][4] ← ASSET ID (dùng cho as29s)  ★
    "2EC55EF6-…",               // [3][5] uuid workflow/op (chữ hoa)
    [1793035497, …]
  ],
  "dfbb6531-…"             // [4] projectId
]
```

Ghi chú: hàm `findFlowMediaId()` hiện có trong `FlowBatchProtocol.ts` **đã** lấy đúng ô `detail[4]`
(asset id) khi match theo `operationId`. Vấn đề không nằm ở hàm đó, mà ở `pollMedia`.

---

## 4. `as29s` có trả `[5]` cho video MỚI không? → CÓ

Xác nhận trực tiếp bằng probe MAIN-world fetch (dùng cookie + WIZ token `SNlM0e/cfb2h/FdrFJe` của chính trang Flow):

| Gọi `as29s` với id | Kết quả |
|---|---|
| `035082f4-…` (id workflow của video **mới**) | HTTP 200, payload `["wrb.fr","as29s",null,null,null,[5],"generic"]` → **lỗi gRPC [5] NOT_FOUND** |
| `ccf32050-…` (asset id của chính video đó) | HTTP 200, record đầy đủ + URL video (2315 byte) |
| `c55af4f4-…` (một **ảnh** trong dự án) | HTTP 200, record ảnh + URL ảnh |

→ Khẳng định: `[5]` **không** phải do video cũ bị xoá/hết hạn. Ngay cả video **vừa tạo** cũng trả `[5]`
khi gọi `as29s` bằng **id workflow**. Nguyên nhân thuần tuý là **dùng sai id**: với video, id workflow ≠ asset id.

Vì sao ảnh "có vẻ" chạy đúng: với ảnh, id workflow và asset id **trùng nhau**, nên `as29s(mediaId)` tình cờ đúng.

---

## 5. Khuyến nghị cụ thể cho FlowGraph

Lỗi nằm ở `FlowBatchVideoPoller.pollMedia(mediaId, …)` trong
`src/adapters/google-flow/batch/FlowBatchPolling.ts`: nó truyền thẳng `mediaId` (id workflow) vào
`buildFlowMediaRequest` → `as29s` → `[5]` cho video.

**Hướng sửa đề xuất (KHÔNG đổi RPC id; vẫn dùng `as29s`, chỉ sửa ID đầu vào cho video):**

1. Khi id cần poll là **video** (hoặc khi `as29s(id)` trả `[5]`), **trước tiên gọi `Zzl0ze`** (`buildFlowProjectMediaRequest(projectId)`), tìm record có `record[0] === mediaId` (id workflow), lấy **asset id** ở `record[3][4]`.
2. Gọi lại `as29s` bằng **asset id** đó → lấy URL video qua `readFlowMediaUrls`.
3. Giữ `as29s` trực tiếp cho ảnh (id trùng nên không cần vòng `Zzl0ze`).

Lưu ý triển khai:
- `FlowBatchProtocol.findFlowMediaId()` hiện match theo `operationId` và đọc `detail[4]`. Cần một biến thể
  match theo **id workflow ở `record[0]`** (thay vì operationId) để lấy `record[3][4]` — vì lúc `pollMedia`
  ta có mediaId workflow chứ không chắc có operationId.
- Đường `pollOperation` đã đi qua `Zzl0ze` để tìm mediaId từ operationId; nhưng mediaId nó tìm ra
  (`findFlowMediaId` → `detail[4]`) **chính là asset id** — do đó `pollOperation` **vốn đã dùng đúng id**.
  Bug chủ yếu phát sinh ở **đường `pollMedia` trực tiếp** (khi SW gọi `flowBatchPollerForTab(tab.id).pollMedia(mediaId, projectId)` với id workflow của video — xem `service-worker.ts` quanh dòng gọi `pollMedia`).

**Không cần** chuyển video sang đọc qua DOM Flow UI: `as29s` vẫn trả URL video đầy đủ, **miễn là** truyền asset id.

---

## 6. Bằng chứng gốc (đã chụp trong phiên này)

- `as29s(035082f4-…)` → `)]}'` … `["wrb.fr","as29s",null,null,null,[5],"generic"]` (HTTP 200).
- `as29s(ccf32050-…)` → record 2315 byte chứa `https://flow-content.google/video/ccf32050-…`.
- `Zzl0ze(projects/dfbb6531-…)` → record `["035082f4-…",null,null,["Red fox walking in snow",…,"ccf32050-…","2EC55EF6-…",…],"dfbb6531-…"]`.
- Chuỗi network thật: … `Zzl0ze` … rồi `as29s["ccf32050-…"]` (reqid 1401677) trả URL video.
- URL video `flow-content.google/video/ccf32050-…` → `GET Range 0-1023` = HTTP **206 `video/mp4`**.

> Nội dung được diễn giải lại để tuân thủ; mọi chuỗi id/URL là dữ liệu runtime thật đã bắt được.
