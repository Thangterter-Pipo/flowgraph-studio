# T2I x2–x4 qua Flow UI composer — Design

Bổ sung cho `2026-11-04-t2i-multi-image-design.md`. Hợp đồng output (`outputs.images` có thứ tự, `imageSelect`, cache/receipt) giữ nguyên; tài liệu này chỉ thay **transport** từ batch RPC sang Flow UI composer.

## Vì sao

- Mọi lần gọi `ogiZ0b` trực tiếp trong repo đều trả `[5]`: 2026-10-25, 2026-10-30 (x1, project khác), và hai lần x2 ngày 2026-11-05. Lần thứ hai có chẩn đoán từng biến thể: cả hai biến thể dừng ở bước `response` với `rpcPrimaryCode: 5`.
- Request của mình khớp từng byte với golden fixture của FlowKit. Transport và reCAPTCHA cũng giống nhau. Vì vậy `[5]` gần như chắc chắn là do Google chặn đường gọi trực tiếp cho tài khoản/session này, không phải do định dạng request (suy luận, chưa chứng minh).
- Đường Flow UI của cùng tài khoản tạo ảnh x1 thành công (`docs/RUNTIME_VERIFY_2026-10-25.md`). Composer có sẵn lựa chọn x1–x4, và content script đã có `writeBatch` để set và kiểm tra lựa chọn đó.

## Hiện trạng (đã đọc code)

- `handleGenerate` (`service-worker.ts`) chặn T2I `batchCount !== 1` ngay đầu hàm, trước khi lấy lease.
- `syncAndVerifyBeforeGenerate` đã đẩy `FLOWGRAPH_SYNC_SET_BATCH` và đưa `batchCount` vào `requestedScalars`. `assertScalarReadyToSubmit` kiểm tra lại chip trước khi bấm Generate.
- Attribution ảnh x1: chụp `readMediaIds()` trước khi submit. Sau khi submit, poll mỗi 4 s: lấy các ID mới chưa bị claim, mở info panel đọc prompt, rồi `selectAttributedImageMediaId` trả **ID khớp đầu tiên**. Sau đó `markMediaIdClaimed` và `completeGenerate` với **một** ref.
- Network listener của submit đã nhận diện các request batchexecute có chứa prompt (`isPromptCarryingBatchexecute`), đọc response và gom `responseHintIds` (`extractBatchexecuteUuids`). Hiện các ID này chỉ dùng làm gợi ý.
- `handleFlowFailure` có thể tự bấm nút retry của Flow tối đa 2 lần khi gặp lỗi chung chung.
- `FLOWGRAPH_GENERATE_BATCH` → `createT2iBatchDispatch`. Dispatcher này đã có sẵn: admission mutex, theo dõi abort, kiểm tra số lượng/duy nhất/project/type, kiểm tra membership `as29s`, và hủy toàn bộ khi Stop. Hiện `submit` trỏ tới batch RPC.

## Thiết kế

### 1. Route

- `FLOWGRAPH_GENERATE` (scalar) **vẫn chặn x2–x4**, không đổi.
- `FLOWGRAPH_GENERATE_BATCH` giữ nguyên dispatcher, nhưng `submit` trỏ tới hàm mới `generateT2iCollectionViaFlowUi(payload, requestId)`. Hàm này dùng chung lease/admission, tab watch và debugger attach với đường x1.
- Code batch RPC được giữ lại nhưng không còn được route tới cho x2–x4. Không fallback từ UI sang batch, và cũng không fallback ngược lại.
- `assertT2iCollectionRequest` bỏ điều kiện "route phải là `BATCH_RPC`". Điều kiện mới: model phải có `modelLabel` để `syncAndVerifyBeforeGenerate` bind được trên UI.

### 2. Preflight

- Dùng nguyên `syncAndVerifyBeforeGenerate` với `batchCount = N`. Nếu chip không hiện `xN` thì fail closed trước khi click, như hiện tại.
- Gọi `assertScalarReadyToSubmit()` ngay trước click. Mục đích là chặn trường hợp ai đó đổi chip giữa chừng.

### 3. Submit

- **Đúng một** lần bấm Generate. Flow tự gửi N RPC `ogiZ0b`, mỗi RPC có reCAPTCHA riêng.
- Với N > 1, **tắt** cơ chế tự retry của `handleFlowFailure`. Retry có thể tạo lại chỉ một biến thể và làm lệch thứ tự. Gặp failure card thì fail closed (`MEDIA_FAILED`, non-retryable), không click thêm gì.

### 4. Attribution collection

Thêm helper thuần `selectAttributedImageCollection` (đặt cạnh `selectAttributedImageMediaId` trong `videoTileDetection.ts`). Đầu vào:

- `count` = N;
- `baselineIds`: các ID có trên gallery trước khi submit;
- `claimedIds`;
- `candidates`: các ID mới kèm prompt đọc từ info panel;
- `responseIdsByRequest`: các ID trích từ response của từng RPC chứa prompt, **theo thứ tự `requestWillBeSent`**.

Kết quả trả về là một trong bốn trạng thái:

| Trạng thái | Điều kiện | Hành động |
|---|---|---|
| `COMPLETE` | Đúng N ID: mới, chưa claim, khớp prompt, mỗi ID xuất hiện trong response của đúng một RPC của lần submit này | Trả về N ID theo thứ tự RPC |
| `PENDING` | Ít hơn N, chưa hết thời gian | Poll tiếp |
| `AMBIGUOUS` | Nhiều hơn N ID khớp, hoặc một ID xuất hiện ở hai RPC, hoặc ID khớp prompt nhưng không có trong response nào | Fail closed `BATCH_PROTOCOL_ERROR` |
| `PARTIAL` | Hết `MEDIA_WAIT_IMAGE_MS` mà mới có k < N ID | Fail closed `BATCH_PARTIAL_RESULT`, không publish |

- **Thứ tự**: thứ tự RPC mà UI gửi đi, tức là thứ tự biến thể. Không dùng thứ tự trên gallery, vì gallery có thể sắp xếp khác.
- **Network là bằng chứng bắt buộc** cho x2–x4. Với x1, ID trong response chỉ là gợi ý; với collection, ID nào không có trong response của lần submit này thì không được nhận.
- Claim từng ID ngay khi nó được nhận. ID đã claim vẫn giữ trạng thái claim kể cả khi batch fail, để ảnh mồ côi không bị một node khác nhận nhầm.

### 5. Sau attribution

- Dispatcher tiếp tục làm việc như hiện tại: kiểm tra số lượng/duy nhất/project/type, kiểm tra membership `as29s` cho từng ID, `finalizeBatchGenerateAgainstAbort`, rồi trả `{ images }`.
- Không gọi `completeGenerate` cho từng ảnh, để tránh publish từng phần.

### 6. Stop và mất tab

- Mọi ID đã nhận đều được `trackGenerationMedia` theo dõi. Stop sẽ hủy từng ID đúng một lần (claim-once), giống đường batch.
- Mất tab (`watchFlowTab`) → `FLOW_TAB_LOST`, non-retryable.

### 7. Chẩn đoán

- Mở rộng `T2iBatchDiagnostic`:
  - `transport: 'BATCH_RPC' | 'FLOW_UI'`;
  - stage cho UI: `preflight` / `submit` / `attribution` / `returned`;
  - `rpcCount`: số RPC chứa prompt quan sát được;
  - `matchedCount`.
- Ghi vào cùng key `flowgraph.debug.lastT2iBatch`, qua cùng allowlist. Không lưu prompt, URL hay token.
- Ghi thêm, đã làm sạch, **dạng (shape) body `ogiZ0b` do chính UI gửi**: kiểu từng slot, model, aspect, số item; không lưu prompt hay token. Mục đích là có thể so với request của mình và trả lời câu hỏi `[5]` mà không tốn thêm lượt gọi.

## Test (offline, TDD)

1. `selectAttributedImageCollection`: các trạng thái COMPLETE / PENDING / AMBIGUOUS / PARTIAL; thứ tự theo RPC chứ không theo gallery; loại ID baseline và ID đã claim; ID khớp prompt nhưng không có trong response; ID xuất hiện ở hai RPC.
2. Dispatcher với `submit` UI được mock: x2 trả đúng thứ tự; partial và ambiguous không publish; Stop giữa chừng hủy các ID đã biết.
3. Source-contract:
   - scalar `handleGenerate` vẫn chặn x2–x4;
   - nhánh collection không gọi `clickAtCenter` của retry;
   - không có đường fallback sang batch RPC.
4. Sanitizer cho các trường chẩn đoán mới.
5. Các suite hiện có (batch, dispatch, admission, executor, runtime, `imageSelect`) vẫn xanh. Full gate PASS.

## Nghiệm thu live (tách riêng)

- Sau gate, build và reload: chạy **một** lần x2 qua UI, với thư mục latch mới và dòng cho phép riêng trong `check_cdp_t2i_x2_one_shot.mjs`.
- PASS khi: đủ 2 ảnh đúng thứ tự, đúng project, không có ảnh thừa trên gallery, chẩn đoán `transport: FLOW_UI` ghi `outcome: SUCCEEDED`, và Studio hiển thị collection.
- Tạo ảnh hiện được ghi chú là không trừ credit tháng (ghi chú cũ, chưa kiểm tra lại).

## Rủi ro và điểm chưa xác minh

- Chưa xác minh trên UI hiện tại rằng x2 gửi **hai** RPC `ogiZ0b`. FlowKit ghi nhận như vậy cho frontend tháng 9.
- Chưa xác minh rằng `extractBatchexecuteUuids` lấy được media ID từ response `ogiZ0b` của UI. Nếu không lấy được, cần trích ID từ URL `flow-content.google/image/<id>` trong response bằng `readFlowGeneratedImages`.
- Chưa xác minh rằng info panel của cả hai tile đều hiện cùng prompt.
- Người dùng có thể tự tạo ảnh với cùng prompt trong lúc chạy. Trường hợp này rơi vào AMBIGUOUS, fail closed; tốn credit nhưng không publish sai.
- UI cũng gọi `ogiZ0b` nhưng thành công, nghĩa là khác biệt nằm ngoài phần body mà FlowKit đã capture (có thể là điểm reCAPTCHA hoặc gesture). Bản ghi shape ở mục 7 sẽ giúp kiểm chứng.

## Non-goals

- Không retry, không fallback giữa hai transport.
- Không đổi hợp đồng output của x1 hay contract `images`.
- Không tự chạy live trong quá trình implement.
