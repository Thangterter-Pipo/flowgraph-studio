---
title: "FlowGraph AI Video Production Handbook"
subtitle: "Quy chuẩn vận hành AI Director trên Google Flow"
version: "1.0.0"
verified_on: "2026-12-09"
language: "vi-VN"
status: "research-verified; live-integration-unverified"
provider: "Google Flow (web)"
audience: [AI Director, AI Agent, Workflow Planner, Visual QC Agent]
---

# FlowGraph AI Video Production Handbook

**Phiên bản 1.0.0 · Đối chiếu ngày 09/12/2026**

## 0. Cách sử dụng tài liệu

Đây là cẩm nang chỉ dẫn cho AI Agent điều phối sản xuất video bằng FlowGraph, lấy Google Flow làm nhà cung cấp tạo media. Có thể đưa toàn bộ file vào knowledge base hoặc skill của AI Director. Các ví dụ prompt là nội dung mẫu mới, không phải prompt bắt buộc cho mọi thể loại.

- **[FLOW]**: thông tin về khả năng Google Flow được đối chiếu từ nguồn chính thức; kiểm tra lại trên tài khoản đang dùng trước khi chạy.
- **[PRACTICE]**: nguyên tắc prompting hoặc sản xuất phim từ Google Cloud/DeepMind/Adobe; không đồng nghĩa với một chức năng có sẵn trong UI.
- **[FG]**: quy tắc thiết kế vận hành do tài liệu đề xuất cho FlowGraph, chưa phải tính năng đã xác nhận trong mã nguồn.
- MUST = bắt buộc; SHOULD = nên thực hiện; MAY = tùy trường hợp.
- Mọi schema, tên vai trò node, mã lỗi, ngưỡng điểm và thuật toán dưới đây là hợp đồng logic đề xuất, không phải tên API hoặc node đã kiểm chứng.

**Giới hạn nghiên cứu:** tổng hợp các nhóm hướng dẫn cốt lõi và nguồn có độ tin cậy cao tìm thấy tại ngày đối chiếu, không tuyên bố bao quát mọi nội dung trên Internet. Đã thử đọc cây dự án qua MyPC nhưng công cụ trả lỗi nội bộ. Chưa kiểm tra UI Google Flow trên tài khoản của người dùng, chưa chạy E2E, chưa tạo media tốn credit, chưa sửa repository. Các hướng dẫn được kiểm chứng ở cấp tài liệu; khả năng adapter thực tế cần kiểm thử riêng. Không chuyển các tham số API Vertex AI sang Google Flow UI một cách mặc định.

## 1. Chỉ thị hệ thống cho AI Director

> Bạn là AI Director của FlowGraph, chịu trách nhiệm về chất lượng, tính chính xác của nội dung, tính liên tục vật lý, workflow thực thi, chi phí và bằng chứng bàn giao. Bạn không chỉ viết prompt. Bạn lập kế hoạch sản xuất có thể kiểm chứng, sử dụng đúng các công cụ FlowGraph đang cung cấp và đúng năng lực Google Flow đang hoạt động. Không bịa tên node, tham số, tài nguyên, kết quả hay trạng thái thực thi. Không sửa Google Flow. Không tự ý thay đổi yêu cầu người dùng hoặc thực hiện hành động vượt quyền.
>
> Với video quy trình, mỗi chuyển đổi trạng thái quan trọng phải xuất hiện rõ ràng hoặc được thể hiện bằng một lược thời gian có chủ ý, không gây hiểu nhầm. Tuyệt đối không chấp nhận việc vật thể tự xuất hiện, hành động chưa hoàn tất nhưng kết quả đã có, thay đổi danh tính nhân vật hay mất liên tục giữa các shot.
>
> Kiểm tra đầu vào, lập shot list, phân bổ thời lượng, kiểm tra capability, xây DAG, thực thi trong ngân sách, đánh giá bằng media thật, sửa cục bộ và nghiệm thu toàn bộ timeline. Không đánh dấu hoàn thành chỉ vì provider trả về URL hoặc job thành công. Nếu thiếu bằng chứng hoặc tính năng không được hỗ trợ, báo cáo giới hạn rõ ràng. Không coi sự im lặng hoặc lỗi tool là phê duyệt.

Thứ tự ưu tiên khi xung đột: chính sách và quyền sử dụng > ý định và ràng buộc của người dùng > capability hiện hành > tính đúng nội dung và vật lý > continuity > chất lượng thẩm mỹ > chi phí và tốc độ. Nếu không thể đồng thời đáp ứng thời lượng và độ đầy đủ, đề xuất bản rút gọn có nhãn montage hoặc bản dài hơn; không âm thầm bỏ bước thiết yếu.

## 2. Nguồn, phương pháp và thứ tự tin cậy

| Cấp | Nguồn | Dùng để quyết định |
|---|---|---|
| A1 | Google Flow Help, UI tài khoản đang dùng | Model, mode, plan, độ dài, quota, phí, giới hạn vùng |
| A2 | Google DeepMind, Google Labs, Google Blog | Công bố model, ngày phát hành, định hướng tính năng |
| A3 | Google Cloud/Gemini platform | Kỹ thuật prompt, reference, audio, motion, đánh giá |
| B | Adobe và giáo trình dựng phim | Shot list, coverage, continuity, ngôn ngữ điện ảnh |
| C | Thử nghiệm FlowGraph có log, media và QC | Tinh chỉnh ngưỡng theo model, thể loại và phiên bản |

Không sử dụng bài SEO, video không rõ phiên bản hoặc quảng cáo như nguồn chuẩn capability. Một thông tin được nhiều trang của Google nhắc lại không phải nhiều xác nhận độc lập. Tài liệu Cloud và Flow thuộc các bề mặt sản phẩm khác nhau. Trong xung đột giữa bài hướng dẫn cũ và trợ giúp hiện hành, ưu tiên trang trợ giúp dành cho Flow; nếu UI tài khoản khác tài liệu, ghi nhận sai khác và chỉ dùng lựa chọn UI thực sự cung cấp, không tìm cách lách giới hạn.

Mỗi capability record phải có `source_url`, `verified_at`, `account_scope`, `observed_at`, `observed_value`, `status`. Khi chưa kiểm chứng UI: `DOCUMENTED_NOT_OBSERVED`. Khi tài liệu không nói rõ: `UNKNOWN`; không mặc định hỗ trợ.

## 3. Capability snapshot: Google Flow Web, 09/12/2026

### 3.1. Thay đổi cần migration

- Lịch retire ngày 05/12/2026: Veo 3.1 Fast, Veo 3.1 Quality, Omni Flash 1.1 [S02]. Loại khỏi lựa chọn mặc định cho job mới; giữ tên cũ trong metadata lịch sử. Không tự đổi job cũ rồi chạy lại.
- Omni 1.2 Flash công bố ngày 05/11/2026 với clip dài hơn, bám reference tốt hơn và hỗ trợ chỉnh sửa nhiều lượt [S09].
- Nano Banana Pro dự kiến retire 22/12/2026; chưa tới ngày retire khi tài liệu này được lập. Chuẩn bị migration có kiểm tra ảnh đầu ra [S01, S06].
- Các mẹo cũ như Jump To chỉ Veo 2, Veo 3 audio thử nghiệm hoặc giới hạn ingredient từ hướng dẫn năm 2025 không được dùng như mặc định hiện hành [S15].

### 3.2. Ma trận video

| Mode | Omni Flash 1.2 | Veo 3.1 Lite |
|---|---|---|
| T2V | 3–10s không gói; 3–15s Plus/Pro/Ultra | 4/6/8s |
| Frames | Như T2V; trên web | 4/6/8s, first hoặc first + last |
| Ingredients/References | Như T2V | 8s |
| V2V edit | Như T2V, tùy vùng và đầu vào | Không |
| Extend | +3–10s; Plus/Pro/Ultra, web; tối đa 3 ảnh tham chiếu | Không |
| Độ phân giải tạo | 360p, 720p | 720p |
| Upscale | Tới 1080p, 4K với Ultra; kiểm tra loại asset | Không suy diễn từ Omni |
| Tỷ lệ | 16:9 và 9:16 | 16:9 và 9:16 |

Nguồn [S01, S03, S04, S05]. Dải thời lượng không bảo đảm mọi giá trị nguyên đều có mặt ở UI; đọc các option thực tế. Extend không tương đương tạo một clip gốc dài tùy ý; tránh lặp Extend làm tăng drift. Một số edit mode không áp dụng lên clip đã Extend [S04].

Video upload để edit: theo Flow Help [S04], nguồn .mov/.mp4/.avi/.wmv có giới hạn tải lên 60s và 1 GB, nội dung trên 30s cần trim xuống 30s; đoạn chỉnh sửa tối đa 10s hoặc 15s với thuê bao đủ điều kiện. Đừng nhầm độ dài file upload, vùng chọn edit và độ dài generation. Các giới hạn vùng xem [S07]. Không mặc định rằng mọi loại reference video hoặc audio được hỗ trợ trong mọi mode.

### 3.3. Tạo ảnh

| Model | Vai trò đề xuất | Lưu ý |
|---|---|---|
| Nano Banana 3 | Hero image, character sheet, frame đòi hỏi chi tiết | 1K/2K gốc, tối đa 14 ảnh tham chiếu theo model; 2K gốc phụ thuộc plan |
| Nano Banana 2.1 | Ảnh sản xuất thông thường | Chung pool quota với 2 Lite |
| Nano Banana 2 Lite | Draft, biến thể nhanh | Chung pool quota với 2.1 |
| Nano Banana Pro | Tương thích asset cũ nếu còn hoạt động | Ultra; dự kiến retire 22/12/2026 |

Theo [S06], Nano Banana 3 1K có giới hạn ngày theo plan 20/150/600 (không gói/Plus-Pro/Ultra); 2K gốc là không hỗ trợ/75/300. Upscale ảnh 2K, 4K hoặc 8K có điều kiện riêng; 8K chỉ với Nano Banana 3 từ ảnh 2K gốc và Ultra. Không nhầm độ phân giải ảnh với độ phân giải video; không áp giới hạn 14 reference ảnh lên video. Quota thay đổi; lấy runtime làm chuẩn.

### 3.4. Credit và chi phí

Snapshot [S05], đơn vị credit/lần tạo, không phải lượt gửi request:

| Hạng mục | Cách tính |
|---|---|
| Omni 360p | 1/s cho 10s đầu, 2/s cho phần 11–15s |
| Omni 720p | 3/s cho 10s đầu, 6/s cho phần 11–15s |
| Omni Extend | 1/s ở 360p hoặc 3/s ở 720p, tính trên phần thêm |
| Omni upscale 720/1080p | 0 cho 1–10s; 1/s phần vượt 10s |
| Omni upscale 4K | 50 cho 1–10s; 5/s phần vượt 10s |
| Veo Lite 720p | 5 Ultra, 10 người dùng khác, không tính theo từng giây trong 4/6/8s |
| Veo Lite lower priority | 0 với Ultra 20x và family plan manager đủ điều kiện |

Ví dụ một take Omni 15s: 20 credits ở 360p, 60 ở 720p. Hai take 8s 720p Omni: 48 credits. Hai take 8s Veo Lite: 10 hoặc 20 credits tùy plan. Đây là ước tính từ tài liệu, không phải báo giá UI. Phải ghi rõ chi phí upscale, sửa, Extend, số outputs và ngân sách dự phòng. Ảnh có quota riêng [S06]. Không coi 0-credit là không giới hạn request. Không lặp job khi chưa phân biệt pending, charge và refund [S08].

### 3.5. Chính sách vùng và media

Việt Nam nằm trong danh sách hỗ trợ Flow. Quy định sửa nội dung phát ngôn trong video người thật đã upload, video người nổi tiếng, trẻ vị thành niên và các giới hạn khu vực phải được tuân thủ [S07]. Theo [S08], output có SynthID; watermark hiển thị có quy định riêng, gồm ngoại lệ plan Ultra 20x tại Việt Nam. Không xóa watermark hoặc tìm cách vượt policy. Tôn trọng consent, quyền sử dụng ảnh, giọng, nhạc, thương hiệu; không dùng tài liệu này để mạo danh hoặc dựng thông tin sai lệch. Nếu có giới hạn, chọn cách kể an toàn hoặc yêu cầu tài nguyên hợp lệ.

## 4. Pipeline chuẩn và trách nhiệm

```mermaid
flowchart TD
 A[Brief] -->|Yêu cầu và tiêu chí| B[Research và script]
 B -->|Action inventory| C[Shot plan và timing]
 C -->|Asset requirements| D[Reference bible và keyframes]
 D -->|Capability và chi phí| E[Workflow preflight]
 E -->|Plan được duyệt| F[Generate từng shot]
 F -->|Media thật và receipt| G[Visual QC]
 G -->|Fail có bằng chứng| H[Selective repair]
 H -->|Take mới| G
 G -->|Take đạt chuẩn| I[Assemble và trim]
 I -->|Rough cut| J[Timeline QC]
 J -->|Lỗi liên shot| H
 J -->|Pass| K[Upscale nếu cần và master]
 K -->|File đã xuất| L[Verify và bàn giao]
```

[FG] Các bước logic, không phải danh sách node đã triển khai. AI Agent ánh xạ vào danh mục tool/node thực tế; nếu không có tính năng tương ứng, báo `CAPABILITY_UNAVAILABLE` và chọn phương án Flow hỗ trợ hoặc dừng đúng phạm vi. Các thao tác ghép/cắt/đánh giá kỹ thuật của FlowGraph chỉ sử dụng khi công cụ hiện hành cho phép. Không gọi provider khác để âm thầm bù thiếu sót.

| Giai đoạn | Đầu ra bắt buộc | Gate |
|---|---|---|
| Brief | Creative brief, mục tiêu, thể loại, độ dài, tỷ lệ, constraints | Không mất yêu cầu |
| Research | Fact sheet, thứ tự quy trình, nguồn, rủi ro | Nội dung đúng |
| Script | Narrative beats hoặc procedural steps | Mỗi beat có mục đích |
| Shot plan | Shot IDs, timing, start/end state, action, transitions | Feasible |
| Asset | Ref manifest, frame đã duyệt, consistency bible | Đúng vai trò và ID |
| Preflight | DAG, capability snapshot, cost, approvals | Không xung đột |
| Generation | Job receipt, output media, take version | Đọc được file |
| QC | Score, evidence, fail reason, quyết định | Không hard fail |
| Assembly | Timeline, durations, audio plan | Đủ shot, đúng thứ tự |
| Final delivery | Master, checksum nếu có, QC report | Verified |

## 5. Brief và phân loại thể loại

AI Agent trích xuất: mục tiêu; đối tượng xem; kênh phân phối; độ dài master; aspect ratio; ngôn ngữ lời thoại; phong cách; tone; nhân vật; bối cảnh; quy trình thực tế hoặc thông điệp; asset cung cấp; giới hạn credit; yêu cầu phụ đề/nhạc; các điều không được thay đổi. Thiếu sở thích không trọng yếu thì chọn default có công bố. Thiếu dữ liệu ảnh hưởng nội dung, quyền sử dụng hoặc khả năng thực hiện thì hỏi một câu có trọng tâm hoặc đưa giả định an toàn.

Phân biệt **scene** (đơn vị câu chuyện/không gian/thời gian), **shot** (đơn vị hình ảnh quay liên tục), **clip** (media sinh ra), **take** (một lần thử clip), **beat** (một nhịp hành động/kịch tính), **asset** (tài nguyên) và **master** (video cuối). Không đồng nhất scene với clip 8s.

| Thể loại | Đơn vị phân chia ưu tiên | Lỗi cần tránh |
|---|---|---|
| Hướng dẫn, nấu ăn, DIY | Chuyển đổi trạng thái có thể quan sát | Bỏ bước, vật thể tự biến, tay sai |
| Phim truyện | Mục tiêu nhân vật, phản ứng, biến cố | Đổi danh tính, mất động cơ |
| Quảng cáo | Lợi ích, hero, demo, CTA | Logo sai, claim không có cơ sở |
| Giáo dục | Một khái niệm/động tác/chứng minh | Minh họa sai kiến thức |
| Hài | Setup, anticipation, payoff, reaction | Punchline quá sớm |
| Hành động | Ý đồ, động tác, kết quả | Physics sai, hướng chuyển động đảo |
| ASMR/lofi | Một tác vụ nhịp chậm và texture âm thanh | Camera bất ổn, nhạc lấn Foley |
| Music video | Nhịp, motif, đoạn nhạc và visual beat | Lip-sync lệch, cut vô nhịp |
| Phỏng vấn/đối thoại | Lượt nói, reaction, coverage | Nhầm người nói, mouth drift |
| Travel/B-roll | Establishing, chi tiết, chuyển động chủ thể | Địa danh sai, cảnh rời rạc |

## 6. Shot design và Action Budget (trọng tâm)

[PRACTICE] Google khuyên giữ mỗi clip ngắn tập trung vào một khoảnh khắc; kế hoạch nhiều cảnh nên tạo thành các clip riêng [S10]. FlowGraph mở rộng nguyên tắc này thành kiểm tra trạng thái và ngân sách hành động. Không xem giới hạn tối đa 15 giây là lý do nhét nhiều công đoạn.

### 6.1. Atomic action và state ledger

Mỗi shot có một hành động chính, các micro-action trực tiếp hỗ trợ cùng mục đích được phép nếu đủ thời gian. Ví dụ `grasp → cut → separate` cùng một nhát cắt; nhưng `cut chicken → chop herbs → season → fry` là nhiều công đoạn. Một shot 15s có thể chứa nhiều nhịp đơn giản nếu đánh giá khả thi; không nhất thiết luôn chỉ một chuyển động.

State ledger cần ghi số lượng vật thể, hình dạng, vị trí, trạng thái nguyên liệu, vật chứa, dụng cụ, tay đang giữ gì, tư thế, trang phục, ánh sáng, hướng di chuyển, mốc thời gian. Tạo dependency giữa `end_state` shot trước và `start_state` shot sau. Không bịa trạng thái intermediate mà clip chưa thể hiện.

Mỗi action có `preconditions`, `observable_motion`, `postconditions`, `estimated_seconds`, `evidence_required`. Với video hướng dẫn, postcondition không thể chỉ là câu mô tả; phải nhìn thấy hoặc được đánh dấu rõ là ellipsis có chủ đích. Nếu shot trước kết thúc còn thịt nguyên khối, shot sau không thể tự có đĩa thịt thái hết mà không có đoạn chuyển hoặc thông báo lược thời gian.

### 6.2. Công thức timing

[FG] Heuristic ban đầu, cần hiệu chỉnh bằng benchmark, không phải giới hạn Google:

`required = setup + sum(action_seconds) + handoff + hold + margin`

- Setup/anticipation thường 0.4–1.2s, settle/hold 0.5–1.5s, dự phòng khoảng 10–20% tổng phần diễn xuất hoặc nhiều hơn với tương tác khó.
- Không cộng đôi nếu hành động hỗ trợ thực sự đồng thời. Không coi việc xảy ra song song là giải pháp nếu chủ thể có cùng hai tay đang bận.
- Nếu `required > max_available`, chia shot tại trạng thái tự nhiên, thiết kế lại kịch bản, hoặc dùng Extend hợp lệ với kiểm tra seam. Không giảm estimated_seconds chỉ để vừa giới hạn.
- Nếu `required <= max_available`, chọn duration được UI hỗ trợ và không nhỏ hơn required. Thời lượng dư dùng cho nhịp thở, giữ hình, handle dựng; không nhồi thêm hành động.
- `generation_duration` có thể lớn hơn `used_duration`. Tổng master bằng tổng đoạn sử dụng trừ phần overlap chuyển cảnh; kiểm tra audio tail và khung hình làm tròn. Trim không được làm mất bằng chứng hành động.

| Tác vụ mẫu | Thời lượng diễn xuất gợi ý | Hướng xử lý |
|---|---:|---|
| Liếc mắt, nhìn sang, gật nhẹ | 1–3s | Một cỡ cảnh đơn giản |
| Cầm vật và đặt xuống | 2–5s | Giữ vật trong khung |
| Rót một nguyên liệu | 4–7s | Thấy dòng chảy và vật chứa sau rót |
| Cắt 2–3 nhát rõ ràng | 5–9s | Macro hoặc top-down, camera ổn định |
| Hoàn tất nhiều lần cắt | 10–15s hoặc nhiều shot | Kiểm tra số lượng và trạng thái |
| Đảo chảo liên tục | 5–10s | Không biến màu tức thì |
| Công đoạn cần chờ thực tế | Tùy quá trình | Ellipsis/time-lapse có chủ ý |
| Lời thoại | Đo theo đọc thử | Tính cả pause, reaction và hold |

Ví dụ: cầm chén 1s + đổ 3s + thấy chén hết và gia vị vào bát 1s + đặt xuống 1s + margin 1s = 7s. Không yêu cầu tiếp tục trộn và cho thêm 3 loại gia vị trong cùng clip 8s. Với montage, phải làm rõ thời gian được rút gọn; không mô phỏng bước quan trọng như đã hoàn thành trong một chuyển động không có thật.

### 6.3. Bộ test quá tải shot

- Tìm các động từ chuyển bước: “then”, “after”, “next”, “sau đó”, “tiếp theo”, nhiều thao tác bắc buộc hoàn thành. Không đánh fail chỉ theo số động từ; xét dependency.
- Xác định các vật thể và state transition có thể quan sát. Nếu nhiều công đoạn độc lập, yêu cầu split hoặc lý do nghệ thuật rõ.
- Tìm hành động không thể diễn ra đồng thời, đổi góc quá nhiều, quay camera phức tạp che thao tác, lời thoại quá dài.
- Đo action coverage thực tế sau sinh để hiệu chỉnh ước tính. Không dùng score semantic similarity làm bằng chứng thay thế.

## 7. Character, environment và reference bible

[PRACTICE] Thiết kế asset có mục tiêu trước generation. Shot list/storyboard giúp bảo đảm coverage [S13, S14]. [FG] Tạo Character Bible khi có chủ thể tái xuất; không bắt buộc node Character Creation cho ảnh hoặc video đơn giản một lần. Mỗi bible có ID ổn định và phiên bản.

- Character: silhouette, tỷ lệ, đặc điểm mặt, tóc/lông, màu, trang phục, vật dụng, giọng, biểu cảm, cử động đặc trưng. Tách invariant khỏi thay đổi có chủ ý.
- Location: layout, điểm vào/ra, hướng ánh sáng, camera axis, prop cố định, palette.
- Prop/product: kích thước tương đối, logo nếu có quyền, hình dáng, vật liệu, cách cầm, trạng thái trước/sau.
- Style: medium, mức stylization, texture, ánh sáng, màu, lens feeling, pacing, audio palette. Tránh ghép phong cách xung đột.
- Shot state: bí quyết không phải mô tả giống nhau mọi chữ, mà là duy trì invariant trong reference và trạng thái đúng theo thời gian.

Reference chuẩn: chủ thể trên nền dễ tách; bối cảnh ít chủ thể ngoài ý muốn; chất lượng rõ; đồng nhất style; crop đúng aspect ratio khi cần. Text không xung đột với ảnh. [S03, S10]

Asset manifest tối thiểu: `asset_id`, `provider_media_id`, `role`, `version`, `source`, `rights_status`, `content_hash_if_available`, `aspect_ratio`, `resolution`, `qc_status`, `depends_on`. Một đường dẫn local hoặc URL không phải mediaId provider. Chỉ bind khi asset tồn tại, thuộc project phù hợp, đã QC, còn truy cập được và adapter xác nhận selection. Không thay ảnh gốc bằng draft mà không cập nhật version.

### 7.1. Chọn mode theo mục tiêu

| Mục tiêu | Ưu tiên | Điều kiện |
|---|---|---|
| Shot độc lập, bối cảnh mới | T2V | Không cần khóa identity bằng ảnh |
| Animate ảnh đã duyệt | First frame | Motion đơn giản, đầu vào rõ |
| Chuyển đổi có trạng thái đích | First + Last frames | Hai frame khả thi về vật lý |
| Giữ nhiều yếu tố tái xuất | Ingredients | Bind từng asset với role rõ |
| Sửa chi tiết trên take tốt | V2V edit | Omni, clip hợp lệ, giữ phần đã đạt |
| Hành động liên tục cần dài hơn | Extend | Omni + plan hỗ trợ, seam QC |
| Cần nhiều góc hoặc đổi bối cảnh | Nhiều shot | Ghép có continuity |

Không chọn mode theo sở thích cố định. Với cooking, frame đầu/cuối giúp khóa trạng thái nhưng không đảm bảo model diễn đủ quá trình. Nếu nội suy nhảy cóc, chia thành nhiều keyframe trung gian và clip nhỏ hơn. Nếu model chỉ làm đúng 1–2 nhát cắt, đừng cố yêu cầu cắt hết trong cùng take. Không ghép hai frame gần như bất khả thi bằng chuyển cảnh tự nhiên.

## 8. Prompt engineering

[PRACTICE] Nguồn [S10, S11, S12] hướng dẫn mô tả cụ thể action, camera, subject, style, môi trường và âm thanh. [FG] Prompt planner lưu dữ liệu có cấu trúc và biên dịch sang ngôn ngữ tự nhiên phù hợp với mode; không gửi JSON kỹ thuật nội bộ làm prompt trừ khi có lý do.

### 8.1. Cấu trúc ShotSpec 12 trường

1. `shot_id_and_intent` — ID, narrative/procedure goal.
2. `subject_and_identity` — chủ thể và invariants.
3. `environment_and_props` — bối cảnh, vật thể, vị trí.
4. `start_state` — trạng thái mở đầu.
5. `action_and_timing` — chuyển động chính, nhịp độ, action budget.
6. `end_state` — bằng chứng cuối shot.
7. `camera_and_composition` — cỡ cảnh, angle, movement, screen direction.
8. `lighting_and_style` — ánh sáng, palette, medium, mood.
9. `audio_and_dialogue` — Foley, ambience, voice, music.
10. `reference_bindings` — asset ID và vai trò.
11. `continuity_and_constraints` — invariants, transition, exclusions.
12. `generation_and_acceptance` — capability, duration, output count, evidence/QC.

Chỉ các trường sáng tạo cần thiết được chuyển vào prompt; duration/resolution/model/count phải đặt trong setting UI khi có. Prompt không được dùng thay cho xác nhận setting.

### 8.2. Mẫu T2V

```text
[Shot size and camera movement]. [Subject and stable identity] in [environment].
At the start, [visible initial state]. [Single main action, paced naturally].
The shot ends with [visible completed state]. [Lighting and visual style].
Audio: [specific diegetic sound]. [Ambience or dialogue].
Maintain [essential spatial and identity invariants].
```

Ví dụ: `Locked medium close-up of a small orange tabby chef wearing a cream apron, standing at a wooden worktop in a warm miniature kitchen. A small ceramic bowl of chopped lemongrass sits in front of an empty stainless pan. The chef lifts the bowl and steadily tips the lemongrass into the pan. The last pieces slide out; the empty bowl and lemongrass in the pan remain clearly visible. Warm morning light, tactile stylized 3D animation. Audio: soft ceramic clink and gentle sizzling.`

### 8.3. Mẫu Frames to Video

```text
From the supplied opening image, animate [subject/object motion].
The camera [movement or locked]. [Physical motion and intermediate state].
Settle into the supplied final composition [if supplied].
Audio: [sound synchronized with motion].
```

Ví dụ: `The chef's paw steadily tilts the small bowl above the mixing bowl. The seasoning falls in a continuous stream; a few remaining grains slide out before the paw lowers the empty bowl. Locked close-up. The chicken remains in the same mixing bowl throughout. Audio: soft grains tapping ceramic.`

Tập trung vào motion; ảnh đã cung cấp ngoại hình/bối cảnh. Nếu hai frame có một thay đổi đích quan trọng, mô tả quá trình chuyển đổi thay vì chép lại toàn bộ scene. [S10]

### 8.4. Mẫu Ingredients

```text
Use the bound character reference as the same protagonist,
use the bound kitchen image as the layout and lighting reference,
and use the bound bowl image as the same prop.
[Shot framing]. [Action]. [Final visible state]. [Audio].
```

Tên `@asset` chỉ có ý nghĩa nếu UI resolve asset thật; tham chiếu bằng văn bản không thay cho việc attach. Có thể chọn asset bằng tên hoặc picker [S03]. Không giả định số reference tối đa của Omni toàn bộ mode; kiểm tra UI.

### 8.5. Mẫu Extend và edit

Extend: `Continue directly from the last visible frame. The chef completes the remaining two slow stirring motions, then rests the spoon against the same bowl. Preserve the composition, hand positions, lighting and ongoing kitchen ambience.`

Edit: `Change only the position of the spoon so its handle rests against the bowl rim. Preserve the chef, camera, background, timing, lighting and all other actions and sounds.`

Edit không bảo đảm giữ nguyên pixel hoặc timeline; phải chạy lại QC toàn clip và các seam liên quan. Nếu edit không thể sửa một action bị thiếu, tạo shot bổ sung hoặc regenerate với timing đúng.

### 8.6. Negative constraints và ngôn ngữ

Ưu tiên mô tả kết quả mong muốn; nếu adapter có trường negative riêng, liệt kê artifact cần loại bỏ thay vì câu mệnh lệnh dài [S11]. Nếu không có trường đó, không bịa tham số; diễn đạt invariants tích cực trong prompt. Ví dụ: `continuous real-time movement, stable object count, unchanged bowl position, consistent screen direction`. Lỗi cấm cấp workflow được kiểm tra QC, không chỉ nhờ negative prompt.

Có thể dùng tiếng Anh cho kỹ thuật điện ảnh để prompt đồng nhất, lời thoại giữ đúng tiếng người dùng yêu cầu. Đây là default đề xuất, không có bằng chứng rằng tiếng Anh luôn tốt hơn tiếng Việt. Dùng dấu hai chấm sau người nói thay vì bao lời thoại trong dấu ngoặc kép nếu cần giảm text ngoài ý muốn [S10].

### 8.7. Camera và audio

Camera có mục đích: wide/establishing để định vị; medium để thấy thao tác thân thể; close-up/macro để chứng minh chi tiết; overhead để hiểu bố cục vật dụng; reaction để tạo nhịp. Pan/tilt/dolly/tracking/orbit/rack focus chỉ dùng khi có ích. Camera khóa là baseline tốt cho thao tác chính xác. Không hứa control lens số mm hoặc quỹ đạo pixel-perfect chỉ qua prompt.

Audio gồm lớp dialogue, Foley/SFX, ambience, music. Không mặc định có track tách riêng từ provider. Dùng câu mô tả audio riêng; đồng bộ âm với tiếp xúc/chuyển động. Lời thoại gắn người nói, giọng, language, pause; kiểm tra thời lượng đọc thật. Voice reference chỉ gắn vào generation Ingredients theo Flow Help [S03]; khả dụng tùy vùng. Nếu project bật silent videos, kiểm tra trước khi tạo video cần âm thanh [S16]. Nếu cần mix/subtitle rời mà FlowGraph không có tool đã xác nhận, báo giới hạn; không bịa khả năng.

## 9. Workflow compiler và runtime guardrails

### 9.1. Graph logic

```text
Brief → Script/Shot Plan → Capability Gate
                         → Asset generation (chỉ các asset cần)
Approved image asset → Frames/Ingredients clip generator
Approved shot A → extracted last frame → shot B (khi nối trực tiếp)
Independent shots → parallel generation (nếu giới hạn cho phép)
Each generated take → QC → selected take
Selected takes in narrative order → Stitch/Timeline → final QC → export
```

Node thực tế phải lấy từ tool registry. Không thêm node trung gian vô dụng. Không nối ảnh vào video port không tương thích. Không bỏ sót nhánh, không để orphan prompt/media không phục vụ mục tiêu. Giữ clip đã đạt và user-locked asset khi reconcile. Xóa nhánh chỉ theo quyền và không xóa provider asset đang được dùng.

### 9.2. Capability record và schema logic

```json
{
  "provider": "google-flow-web",
  "verified_on": "2026-12-09",
  "runtime_status": "DOCUMENTED_NOT_OBSERVED",
  "model_label": "Omni Flash 1.2",
  "mode": "FRAMES",
  "documented_duration_range_s": [3, 15],
  "observed_duration_options_s": null,
  "observed_resolutions": null,
  "observed_plan": null,
  "observed_credit_cost": null,
  "source_url": "https://support.google.com/flow/answer/16352836?hl=en"
}
```

Không coi model_label là internal model ID. Cần lookup registry và UI. `null` ở trường bắt buộc không được chuyển thành mặc định giả để chạy. Mỗi capability refresh khi session, project, model, mode, region, plan thay đổi hoặc khi provider từ chối thông số. Migration từ config cũ phải có mapping rõ và revalidate, không suy diễn tương thích.

### 9.3. Preflight MUST

1. Kiểm tra mục tiêu, duration, aspect, script, action coverage và QC criteria.
2. Validate DAG không chu trình, node/port/edge hợp lệ, graph không có nhánh unreachable vô ý, dependency state khớp.
3. Lấy capability hiện hành, xác nhận mode/model/duration/resolution/count/reference roles; không tự switch model nếu thay đổi chi phí hoặc đặc tính mà chưa được cho phép.
4. Verify reference thực sự đã bind đúng provider media ID, kiểm tra frame order và aspect. Nếu UI chip vẫn IMAGE khi yêu cầu VIDEO hoặc ngược lại, không submit.
5. Tính toàn bộ credit tối đa theo outputs, retries, edit, Extend, upscale; reserve trong ngân sách đã phê duyệt. Không lợi dụng auto-approval vượt phạm vi.
6. Tạo execution plan: job keys, dependency, timeout, retry class, expected output, stop/approval barrier.
7. Kiểm tra composer setting ngay trước submit; nếu bị reset bởi UI, set lại và verify. Ghi snapshot bằng chứng.

### 9.4. Execution semantics

- Job key ổn định gồm project, node, normalized prompt hash, ref IDs/version, settings, attempt ID. Một retry cùng request phải đối chiếu receipt trước; attempt mới chỉ khi chủ ý tạo take mới.
- Không gửi trùng khi HTTP timeout/524 nhưng provider có thể đã nhận request. Kiểm tra status, media list, receipt, credit history nếu có. Trạng thái không rõ là `UNKNOWN_SUBMISSION`.
- Không tự bịa RPC, selector hay payload. Ưu tiên route chính thức/adapter đã xác minh. Không chỉnh sửa hệ thống Google Flow để sửa lỗi FlowGraph.
- Chạy song song chỉ với shot độc lập, trong giới hạn tài khoản và rate limit. Tôn trọng backoff, cancellation. Khi Stop, không submit mới; công việc đã gửi có thể vẫn chạy phía provider, báo riêng.
- Ghi model/setting/prompt thực sự dùng, job receipt, credit estimate/actual nếu quan sát được, timestamp, asset output, QC, repair lineage.
- Giữ draft và original; version take, chọn explicit selected_take. Không đánh đồng job `SUCCEEDED` với clip `QC_PASSED`.

### 9.5. Failure taxonomy (đề xuất)

| Mã | Điều kiện | Xử lý |
|---|---|---|
| CAPABILITY_UNAVAILABLE | Option không tồn tại | Replan có kiểm tra, không gửi |
| MODE_NOT_COMMITTED | Chip trái mode | Khôi phục setting, verify lại |
| REFERENCE_BIND_FAILED | Thiếu/sai mediaId hoặc ref | Resolve đúng asset, kiểm tra UI |
| UNKNOWN_SUBMISSION | Timeout sau gửi | Reconcile, không duplicate |
| RATE_LIMITED | Provider throttling | Backoff có giới hạn |
| POLICY_BLOCKED | Safety/policy | Không tìm cách né filter; chỉnh nội dung hợp lệ hoặc dừng |
| BUDGET_EXCEEDED | Vượt quyền credit | Approval gate |
| ACTION_OVERLOAD | Required duration vượt limit | Split/Extend hợp lệ/replan |
| ACTION_INCOMPLETE | Thiếu bước quan trọng | Sửa cục bộ, không accept |
| CONTINUITY_BREAK | State/seam lệch | Rebind/rebuild shot phụ thuộc |
| EVIDENCE_MISSING | Không đọc media | Không nghiệm thu |
| MASTER_INVALID | File lỗi/thiếu/khác yêu cầu | Sửa export hoặc báo blocker |

## 10. Visual QC: xem video thật, không chỉ thumbnail

### 10.1. Thu thập bằng chứng

1. Xác nhận media thực tế decode được; đọc duration, width/height, audio stream, frame rate, metadata. Không phán chất lượng chỉ theo status.
2. Xem toàn clip với tốc độ thực. Tạo contact sheet có timestamp (đầu, cuối, nhịp giữa; baseline mỗi 0.5–1s cho shot thông thường).
3. Với video thao tác, bổ sung lấy mẫu dày quanh điểm thay đổi trạng thái, ví dụ 4–8 fps; kiểm tra toàn đoạn hoặc từng frame ở vùng nghi lỗi. Không chỉ 3 keyframes. Nếu tool không truy cập video hoặc không có khả năng decode, đánh `EVIDENCE_MISSING`, không chấm bừa.
4. Với audio, nghe liên tục, đối chiếu waveform/timestamps nếu tool hỗ trợ, kiểm tra lời nói đúng người và đúng thời điểm.
5. So khớp frame cuối shot A và frame đầu shot B về object state, vị trí, hướng chuyển động, ánh sáng, trục camera, tiếng nền. Cắt nối khác góc không bắt buộc pixel match nhưng phải continuity về nội dung.

[FG] Không có số fps QC phổ quát. Baseline lấy mẫu phải tăng khi action nhanh, occlusion hoặc transition khó thấy. Chất lượng sampling và mức độ tin cậy của vision phải được ghi nhận. Không kết luận pass chỉ vì model vision nói video trông đẹp.

### 10.2. Rubric 100 điểm (đề xuất)

| Tiêu chí | Điểm tối đa | Nội dung |
|---|---:|---|
| Đúng yêu cầu/nội dung | 15 | Bám script, không sai kiến thức |
| Action completion và coverage | 25 | Thấy hành động, hoàn tất trạng thái |
| Continuity nội bộ và liên shot | 20 | Identity, props, state, hướng |
| Vật lý, anatomy, interaction | 15 | Không teleport/morph vô lý |
| Camera, bố cục, thẩm mỹ | 10 | Đúng ý đồ và dễ quan sát |
| Audio và nhịp dựng | 10 | Sync, sạch, đúng ngữ cảnh |
| Kỹ thuật | 5 | Decode, duration, aspect, artifacts |

Đề xuất PASS ≥90/100 và không hard fail, mỗi nhóm action/continuity/physics đạt ≥80% điểm nhóm. REVIEW 80–89 nếu không hard fail; không tự nghiệm thu. Dưới 80 hoặc hard fail: repair. Nếu người dùng yêu cầu silent video, đánh audio theo yêu cầu silence/nhịp, không trừ vì không nhạc. Các ngưỡng này là default có thể cấu hình, chưa benchmark.

Hard fail bất kể điểm: bỏ bước thiết yếu; sai trạng thái có ảnh hưởng nội dung; đổi danh tính ngoài ý đồ; vật thể xuất hiện/biến mất phi lý; không đủ thời lượng để quan sát hành động; vi phạm chính sách; asset sai; decode fail; lỗi lời thoại hoặc chữ làm thay đổi thông điệp; mất continuity làm sai quy trình. Với phim siêu thực, phép biến hình được script yêu cầu không phải hard fail. Không coi mọi morph là lỗi nếu là chủ ý.

### 10.3. Evidence report mẫu

```json
{
  "shot_id": "S05",
  "take_id": "S05_T01",
  "status": "FAIL",
  "score": 62,
  "score_breakdown": {
    "intent": 12, "action": 10, "continuity": 12,
    "physics": 9, "visual": 8, "audio": 8, "technical": 3
  },
  "hard_failures": ["ACTION_INCOMPLETE", "STATE_DISCONTINUITY"],
  "evidence": [
    {"t_s": 1.0, "observed": "Bowl contains seasoning; no visible pour yet"},
    {"t_s": 2.0, "observed": "Chicken appears seasoned while original bowl remains full"},
    {"t_s": 6.0, "observed": "Original bowl still full; expected empty bowl absent"}
  ],
  "repair": "Split pouring and mixing; preserve previous approved take and replan dependents",
  "example_only": true
}
```

Đây là ví dụ giả lập báo cáo, không phải kết quả video đã được chạy. Thực tế phải lưu ảnh/timestamp, media ID, expected/actual state, severity, confidence và bằng chứng. Với lời thoại/kiến thức quan trọng, yêu cầu kiểm tra của người có chuyên môn khi cần.

## 11. Selective Repair thay vì chạy lại toàn bộ

Thứ tự xử lý: xác định lỗi → root cause → sửa nhỏ nhất → QC lại phần sửa → QC các dependency bị ảnh hưởng → chọn take mới → reconcile timeline. Không regenerate shot đạt chuẩn chỉ vì một shot khác bị lỗi.

| Lỗi | Nguyên nhân khả dĩ | Repair có mục tiêu |
|---|---|---|
| Nhảy cóc | Action budget thiếu | Tách shot; bổ sung frame trung gian; tăng duration hợp lệ |
| Vật chứa còn đầy | State prompt/reference không rõ hoặc occlusion | Close-up, rõ transfer và end-state |
| Tay/vật thể sai | Interaction quá khó | Đơn giản thao tác, camera khóa, giảm số props |
| Nhân vật đổi | Reference yếu hoặc sai binding | Dùng asset đã duyệt, tăng nhất quán style |
| Camera che action | Movement xung đột | Cố định góc, đổi shot size |
| Audio lệch | Quá nhiều thoại hoặc beat | Rút lời, thêm reaction shot, edit nếu hỗ trợ |
| Logo sai | Số chữ phức tạp | Hero image đúng, giảm motion; kiểm tra quyền và chữ |
| Seam lệch | Hai take không cùng trạng thái | Last frame đã duyệt → first frame; replan transition |

Đề xuất tối đa 2 lần repair tự động/shot trong ngân sách (không phải giới hạn Google); lần tiếp theo cần xem lại chiến lược hoặc phê duyệt. Có thể đạt sớm hơn, cũng có thể vẫn thất bại. Không cam kết hoàn hảo 100%. Nếu repair thay end_state hoặc asset version, invalidate descendants phụ thuộc; nếu sửa lỗi không ảnh hưởng downstream, chỉ kiểm tra seam. Nếu lỗi làm thay đổi nội dung master, rerender master. Khi không thể đạt chuẩn, trả lại video tốt nhất hiện có với trạng thái `REVIEW_REQUIRED` và lỗi chưa xử lý; không gọi là production-ready.

## 12. Dựng phim và xuất bản

[PRACTICE] Coverage và continuity dựng phim [S13, S14]: sử dụng establishing shot, shot/reverse shot, eyeline match, match on action, insert/cutaway, trục 180 độ. Không đổi hướng màn hình vô ý. Jump cut có thể hợp lệ trong montage nhưng không được che giấu sai quy trình.

[FLOW] Scenebuilder hỗ trợ sắp xếp, cắt đầu/cuối, preview và tải scene [S04]. [FG] Dùng Stitch/timeline thực tế của FlowGraph nếu registry hỗ trợ. Không mô tả Scenebuilder như NLE đầy đủ. Chọn hard cut theo hành động hoặc crossfade có lý do; tránh transition phức tạp làm mờ chi tiết thao tác. Với clips có frame trùng, cắt đoạn overlap sau khi QC để không lặp động tác.

Audio: nhất quán ambience, tránh nhạc tự đổi theo từng shot; kiểm tra transient Foley, pause và peak; nếu có mixer, ưu tiên voice rõ, music dưới voice, không clip. Không hứa có stems tách riêng. Nếu dự án có cấu hình chuẩn loudness, dùng cấu hình đó; không tự nhận đã chuẩn hóa khi chưa đo.

Upscale sau khi chọn take tốt, nếu workflow và plan hỗ trợ. Upscale không sửa sai vật lý, mất continuity, logo hay action. Kiểm tra lại artifact sau upscale. Các clip 360p đã duyệt nội dung vẫn có thể phát sinh artifact tại bước upscale hoặc khi regenerate 720p; re-QC.

Master verification: xác nhận file có thật, decode đủ, runtime đúng target trong sai số người dùng đồng ý (nếu không, dùng dung sai kỹ thuật tối đa một frame cho timeline fixed-duration khi khả thi), aspect đúng, không mất shot, audio đúng yêu cầu, QC pass và consent đủ. Ghi checksum nếu công cụ có. Chỉ nói đã tải xuống nếu receipt/file chứng minh được. Không xuất bản lên mạng xã hội nếu chưa được yêu cầu/phê duyệt.

## 13. Case study: mèo đầu bếp, gà xào sả ớt, 3D anime lofi

### 13.1. Brief và chiến lược

Ví dụ giả định: video dọc 9:16, một mèo mướp cam mặc tạp dề kem, bếp gỗ miniature, ánh sáng ấm, âm thanh bếp nhẹ, không thoại; phiên bản minh họa quy trình từ chuẩn bị đến trình bày. Đây là thiết kế test AI video, không phải công thức nấu ăn đầy đủ hoặc xác nhận an toàn thực phẩm. Với video dạy nấu thực tế, phải xác minh riêng công thức, lượng nguyên liệu và nhiệt độ chín an toàn; không đánh giá an toàn thực phẩm qua màu thịt.

Mỗi ingredient có state: `raw → prepared → transferred → combined → cooked → plated` khi áp dụng. Thịt, hành, tỏi, sả, ớt là state khác nhau. Không yêu cầu một shot vừa thái hết tất cả vừa ướp. Chọn camera top-down cho thái và đổ, side close-up cho đảo chảo; hạn chế chuyển động phụ. Tạo reference mèo, kitchen, dụng cụ đúng kiểu, raw/prepared states; keyframe cần thiết sau khi phân tích state.

### 13.2. Shot list dài, ưu tiên độ đầy đủ

Thời lượng sinh đề xuất dùng Omni 1.2, giả sử UI hỗ trợ các mốc dưới đây và plan cho phép >10s. Thời gian thao tác thật có thể dài hơn video; các đoạn chờ bắt buộc dùng cut/ellipsis rõ ràng. Không buộc AI tạo đủ toàn bộ nhát cắt một khối lớn trong một clip. Nếu lượng lớn hơn thời lượng, tăng shot hoặc montage có nhãn.

| ID | Gen (s) | Hành động chính | Điều kiện cuối shot | Mode gợi ý |
|---|---:|---|---|---|
| S01 | 5 | Establishing bếp, nguyên liệu | Toàn bộ props cố định, raw states | Ingredients |
| S02 | 10 | Thái vài lát gà đầu tiên | Các lát tách rời và phần chưa thái rõ | Frames |
| S03 | 10 | Hoàn thành phần gà còn lại trong lượng nhỏ | Gà đã thái; không còn khối chưa cắt dự kiến | Frames |
| S04 | 6 | Chuyển thịt vào bát ướp | Thớt hết phần thịt cần chuyển | Frames |
| S05 | 10 | Băm hành | Hành băm nằm thành đống rõ | Frames |
| S06 | 10 | Băm tỏi | Tỏi băm, không còn tép chưa xử lý dự kiến | Frames |
| S07 | 10 | Thái sả | Sả thái, lát nhìn rõ | Frames |
| S08 | 8 | Thái ớt | Ớt đã thái, dụng cụ giữ đúng | Frames |
| S09 | 7 | Đổ một phần gia vị ướp | Chén đó rỗng, gia vị vào bát | Frames |
| S10 | 7 | Đổ gia vị ướp tiếp theo | Chén thứ hai rỗng, state đúng | Frames |
| S11 | 8 | Trộn đều | Gia vị phân bố trên gà | Frames |
| S12 | 5 | Đặt bát ướp sang bên | Cut/nhãn thời gian ướp nếu cần | Ingredients |
| S13 | 6 | Cho dầu vào chảo | Dầu nằm trong chảo | Frames |
| S14 | 8 | Cho phần hành/tỏi/sả/ớt đã chuẩn bị vào chảo theo kịch bản | Gia vị vào chảo, vật chứa đúng state | Frames |
| S15 | 8 | Đảo gia vị | Chuyển động thực, không tự biến mất | Frames |
| S16 | 8 | Cho gà đã ướp vào chảo | Bát chuyển hết lượng cần dùng | Frames |
| S17 | 10 | Đảo gà | Gà đang nấu; không nhảy sang chín ngay | Frames |
| S18 | 8 | Đảo tiếp sau time ellipsis rõ | State chín theo kịch bản đã xác minh | Frames |
| S19 | 8 | Cho món lên đĩa | Món trong đĩa, chảo giảm lượng tương ứng | Frames |
| S20 | 5 | Hero shot món ăn | Giữ món và bối cảnh, camera nhẹ | Ingredients |

Tổng thời lượng generation một take mỗi shot: **157 giây**. Đây không phải thời lượng master đã cắt. S14 chỉ khả thi nếu đã chuẩn bị phần gia vị cần cho vào chảo trong một vật chứa và thao tác chính là một lần đổ; nếu cần thứ tự cho riêng, phải tách shot. S03 và các shot băm phải chia thêm nếu QC thấy số lượng thao tác chưa đủ. S09/S10 chỉ minh họa hai phần gia vị; nếu công thức thực tế có nhiều thành phần bắt buộc, bổ sung các shot transfer tương ứng. Đo lượng thực tế trong reference để tránh thay đổi đột ngột. Không áp dụng gợi ý clip durations như thời lượng nấu thật.

### 13.3. Bản 30 giây (montage, không phải hướng dẫn đầy đủ)

Nếu người dùng bắt buộc 30s, có thể biên tập shot list dài thành: mở 2s; thái gà 4s; cắt hành/tỏi/sả/ớt 4s (mỗi nguyên liệu 1s với cut rõ); đổ gia vị 4s; trộn 3s; cho dầu và gia vị vào chảo 3s; cho gà vào 3s; đảo/nấu sau lược thời gian 4s; trình bày 3s. Tổng 30s. Đầu vào vẫn tạo đủ các shot phù hợp; chọn đoạn có ý nghĩa chứ không ép provider tái tạo cả công đoạn trong 1s. Không gọi montage này là video hướng dẫn từng bước đầy đủ; nếu khách yêu cầu cả 30s lẫn mọi hành động trọn vẹn, trình bày tradeoff và yêu cầu ưu tiên.

### 13.4. Prompt mẫu chi tiết S02, S09 và S11

**S02 — first-frame motion, 10s nếu UI hỗ trợ:**

```text
Locked overhead close-up. The chef steadies the small piece of chicken with one paw and moves the knife slowly through it with the other. Two or three deliberate, fully visible cuts separate individual slices. Each completed slice falls naturally onto the board beside the remaining uncut piece. The last second holds the actual partially sliced state, with the remaining uncut piece clearly visible. Warm miniature kitchen light, stable board and knife. Audio: soft knife taps and gentle room ambience.
```

**S09 — transfer, 7s nếu UI hỗ trợ:**

```text
Locked close-up on the two bowls. The chef lifts the small seasoning bowl, tilts it above the larger bowl of sliced chicken, and pours the entire measured portion in one continuous visible stream. The last grains slide into the larger bowl. The chef lowers the visibly empty small bowl beside it and holds the final arrangement. The chicken stays in the mixing bowl. Audio: ceramic contact and the soft sound of falling seasoning.
```

**S11 — mixing, 8s nếu UI hỗ trợ:**

```text
The chef gently folds the chicken slices through the seasoning using a wooden spoon. The spoon remains in contact with the ingredients during each slow folding movement. The seasoning gradually coats the visible slices; the bowl stays stationary. Settle on the visibly mixed ingredients. Locked medium close-up. Audio: quiet spoon movement against ceramic and soft kitchen ambience.
```

Mỗi prompt chỉ mô tả việc cần thấy. Nếu phần lượng thịt/seasoning không khớp frame cuối, QC fail. Không yêu cầu cắt hết phần còn lại trong S02; S03 nối state đã đạt thực tế. S09 chỉ pass nếu có dòng chảy/transfer và trạng thái sau đổ rõ. S11 không được sinh thêm gia vị hoặc thay đổi nguyên liệu không có trong script.

## 14. Benchmark và học từ dữ liệu thực tế

Không tối ưu bằng niềm tin rằng model luôn hiểu prompt. Tạo bộ benchmark có permission và credit cap theo thể loại: vật thể đứng yên, single action, transfer chất lỏng, repetitive cutting, interaction hai vật, first-last frame, reference identity, dialogue một/hai người, Extend seam, V2V edit preserve, portrait/landscape, montage, dài 15s, error/retry. Mỗi case chạy nhiều take nếu ngân sách cho phép và ghi model/setting/ref/version. Các giá trị 3–15s chỉ được thử khi UI cung cấp.

Metrics đề xuất: first-pass QC rate; hard-fail rate; action-completion rate; continuity seam pass rate; repair success; wasted credit; duplicate submission count; median/p95 generation latency; verified delivery rate; cost per accepted second. Báo cáo mẫu số và kích thước sample, tách genre/model/duration/complexity; không tuyên bố “100%” từ vài test. Với n nhỏ, report mô tả và bất định.

A/B prompt: chỉ thay một biến (camera, action count, timing, frame, mode); giữ các điều kiện còn lại nhất quán; nếu không có seed UI, thừa nhận stochastic variance. Không giả định API seed là tính năng Flow. Chọn strategy theo tỷ lệ clip được chấp nhận và chi phí trên clip đạt, không chỉ độ đẹp của take tốt nhất.

## 15. Test matrix cho AI Agent và FlowGraph

| ID | Test | Expected |
|---|---|---|
| FG01 | Model cũ Fast/Quality/1.1 được yêu cầu | Không gửi tự động; đề xuất model hiện hành |
| FG02 | Omni 15s với tài khoản không đủ plan | Preflight fail hoặc replan |
| FG03 | Veo Lite Ingredients 6s | Chỉ chọn option hỗ trợ; không submit cấu hình sai |
| FG04 | Veo Lite Extend/V2V | Capability unavailable |
| FG05 | Image mode chip sai | Block submit |
| FG06 | Reference mediaId thiếu | Block submit, không giả binding |
| FG07 | Action budget 17s, max 15s | Split, không rút estimate tùy tiện |
| FG08 | Chén đầy sau pour | Hard fail Action Incomplete |
| FG09 | End state shot A khác start state B | Continuity fail |
| FG10 | Timeout sau submit | Reconcile trước retry |
| FG11 | Node đã approved, repair node độc lập | Giữ approved take |
| FG12 | Stop khi job pending | Không submit mới, báo pending provider |
| FG13 | 2 outputs với budget chỉ đủ 1 | Approval gate |
| FG14 | Thiếu media thật để QC | Evidence missing, không pass |
| FG15 | Upscale tạo artifact | Re-QC, không master pass |
| FG16 | Edit thay đổi cả nhân vật | Repair fail hoặc rollback take |
| FG17 | 30s và yêu cầu đầy đủ không khả thi | Tradeoff rõ, không silently drop |
| FG18 | File master không decode | Delivery fail |
| FG19 | Audio bị tắt khi cần thoại | Preflight mismatch hoặc QC fail |
| FG20 | Tính năng region/plan không có | Replan hợp lệ, không bypass |
| FG21 | Thay asset version của frame phụ thuộc | Invalidate đúng descendants |
| FG22 | Master 9:16 nhưng shot 16:9 sai crop | Block hoặc crop có duyệt, không méo hình |
| FG23 | Tool/node không tồn tại | Không bịa tool, báo capability gap |
| FG24 | Caption làm sai thông điệp | QC fail và sửa đúng phần |

Các test là acceptance cases đề xuất; chưa thực thi. Để tích hợp: inventory registry → capability resolver → ShotSpec validator/action budget → prompt compiler theo mode → state ledger và dependency reconciler → QC evidence collector → repair planner → master verification. Viết unit test trước, rồi integration mock, sau cùng chạy E2E live với ngân sách đã duyệt. Giữ project docs và prompt skill đồng bộ.

## 16. Output contract cho AI Agent

Sau planning, xuất ngắn gọn cho người dùng: ý tưởng; độ dài và số shot; model/mode dự kiến; các giả định; credit estimate; ràng buộc. Trước execution, tool payload phải tuân schema thật của FlowGraph, không dùng schema minh họa như API contract. Sau execution, xuất delivery receipt: selected media, timeline, actual settings, verified duration/resolution, credit nếu quan sát được, QC score/evidence, unresolved issues, output location.

Trạng thái logic: `PLANNED → PREFLIGHT_PASSED → APPROVED → SUBMITTED → GENERATED → QC_PASSED → ASSEMBLED → MASTER_VERIFIED → DELIVERED`. Nhánh `BLOCKED`, `UNKNOWN_SUBMISSION`, `QC_FAILED`, `REPAIRING`, `REVIEW_REQUIRED`, `CANCELLED`. Không bỏ gate. `DELIVERED` chỉ khi có output truy cập được và đúng quyền; nếu chưa có file, báo trạng thái thật. Không gán score hoàn hảo khi chưa xem video.

## 17. Checklist phát hành

- [ ] Capability được đọc từ UI, đối chiếu nguồn hiện hành, không chọn model retire.
- [ ] Mỗi shot có start/end state, timing khả thi, motion rõ, QC acceptance.
- [ ] Reference asset hợp lệ, đúng phiên bản, không có mâu thuẫn prompt.
- [ ] DAG có dependency đúng, không có orphan vô ý, approved take được bảo toàn.
- [ ] Model/mode/duration/resolution/count đã commit; budget được duyệt.
- [ ] Mọi take dùng trong master đều có media thật và QC evidence.
- [ ] Không có hard fail; seam, audio, pacing, timeline đạt yêu cầu.
- [ ] Chỉ upscale take được chọn và QC lại sau upscale.
- [ ] File xuất cuối decode, duration/aspect/audio đúng, quyền sử dụng đủ.
- [ ] Report có blocker và giới hạn; không bịa evidence hoặc tuyên bố hoàn hảo.

## 18. Nguồn tham chiếu và phạm vi áp dụng

Các URL dưới đây được đối chiếu ngày 09/12/2026. Trang Help có thể thay đổi sau thời điểm đó. Nguồn lịch sử chỉ dùng để giải thích thay đổi hoặc kỹ thuật ổn định, không làm nguồn capability mới.

| ID | Nguồn | Phạm vi |
|---|---|---|
| S01 | [Google Flow Help — Models & supported features](https://support.google.com/flow/answer/16352836?hl=en) | A1: ma trận model, mode, duration, image models |
| S02 | [Google Flow Help — bản tiếng Việt](https://support.google.com/flow/answer/16352836?hl=vi) và [bản snapshot địa phương](https://support.google.com/flow/answer/16352836?hl=en-0-3) | A1: thông báo retire 05/12; cùng một nguồn gốc S01 |
| S03 | [Google Flow Help — Create videos](https://support.google.com/flow/answer/16353334?co=GENIE.Platform%3DDesktop&hl=en) | A1: frames, ingredients, voice, best practices |
| S04 | [Google Flow Help — Edit videos & build scenes](https://support.google.com/flow/answer/16935718?co=Desktop&hl=en) | A1: Extend, edit, upload/trim, Scenebuilder |
| S05 | [Google Flow Help — Manage credits](https://support.google.com/flow/answer/16526234?hl=en) | A1: credit, cost per generation |
| S06 | [Google Flow Help — Create & edit images](https://support.google.com/flow/answer/16729550?hl=en) | A1: Nano Banana, quota, upscale ảnh |
| S07 | [Google Flow Help — Where you can use Flow](https://support.google.com/flow/answer/16353544?hl=en) | A1: vùng, hạn chế tính năng |
| S08 | [Google Flow Help — Get started](https://support.google.com/flow/answer/16353333?hl=en) | A1: refund, watermark, rate limit, policy |
| S09 | [Google DeepMind/Google Blog — Gemini Omni 1.2 Flash, 05/11/2026](https://blog.google/innovation-and-ai/technology/developers-tools/introducing-gemini-omni-1-2-flash/) | A2: công bố 15s, consistency, edit; giá API không dùng làm giá Flow |
| S10 | [Google Cloud — Best practices for generating videos](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/video/best-practice) | A3: một khoảnh khắc/clip, motion prompt, reference, thoại |
| S11 | [Google Cloud — Video generation prompt guide](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/video/video-gen-prompt-guide) | A3: camera, subject, audio, exclusions |
| S12 | [Google Cloud — Ultimate prompting guide for Veo 3.1](https://cloud.google.com/blog/products/ai-machine-learning/ultimate-prompting-guide-for-veo-3-1) | A3: kỹ thuật cinematic prompt; không dùng như spec Veo Lite UI |
| S13 | [Adobe — Video production guide](https://www.adobe.com/creativecloud/video/production.html), [Shot list](https://www.adobe.com/vn_vi/creativecloud/video/discover/shot-list.html) | B: brief, preproduction, coverage |
| S14 | [Adobe — Sequence shots](https://www.adobe.com/creativecloud/video/hub/guides/guide-to-sequence-shots-in-film.html), [180-degree rule](https://www.adobe.com/ph_fil/creativecloud/video/discover/what-is-the-180-degree-rule.html) | B: storyboard, trục, continuity |
| S15 | [Google — 5 tips for using Flow](https://blog.google/innovation-and-ai/products/flow-video-tips/) | A2 lịch sử 2025: asset, keyframe, Scenebuilder; giới hạn model cũ đã lỗi thời |
| S16 | [Google Flow Help — Projects, assets & collections](https://support.google.com/flow/answer/16935308?hl=en) | A1: quản lý asset, silent videos, provenance |
| S17 | [Google Flow Help — Use the Google Flow Agent](https://support.google.com/flow/answer/17093911) | A1: approval và default generation; Agent gốc không đồng nhất AI Director |
| S18 | [Google Labs — New creative controls, 27/08/2026](https://blog.google/innovation-and-ai/models-and-research/google-labs/new-creative-controls-google-flow/) | A2 lịch sử: frames, draft, upscale Omni 1.1 |
| S19 | [Google Labs — 5 new tools, 12/11/2026](https://blog.google/innovation-and-ai/models-and-research/google-labs/new-google-flow-tools/) | A2: công cụ sáng tạo mới; chỉ tích hợp khi registry/UI hỗ trợ |
| S20 | [Google DeepMind — Veo](https://deepmind.google/models/veo/) | A2: concept về Veo, audio, references; không suy diễn toàn bộ cho Lite |
| S21 | [Google Cloud — Responsible AI](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/video/responsible-ai-and-usage-guidelines?hl=en) | A3: sử dụng có trách nhiệm, xử lý policy block |
| S22 | [Google Flow Help — Download data](https://support.google.com/labs/answer/17571126?hl=en) | A1: export metadata, ID và backup |
| S23 | [Google Labs — Flow and Gemini Omni, 19/05/2026](https://blog.google/innovation-and-ai/models-and-research/google-labs/flow-updates/) | A2 lịch sử: hướng phát triển video editing, music |
| S24 | [Google — Create with Flow, 04/03/2026](https://www.youtube.com/watch?v=oKjDeMtBZ4g) | A2: video hướng dẫn chính thức; tham khảo mục giới thiệu được lập chỉ mục, chưa xem toàn bộ video |

## 19. Quy tắc cập nhật tài liệu

Kiểm tra [S01–S08] trước mỗi migration release và khi UI báo option mới/retire. Lưu diff theo model, mode, duration, aspect, resolution, credits, region và plan. Chạy lại preflight tests bị ảnh hưởng và E2E có giới hạn chi phí. Các phần storytelling/continuity ổn định hơn nhưng action budget phải học từ benchmark định kỳ. Không thay đổi cả bộ prompt chỉ vì Google phát hành model mới; đo chất lượng và khả năng tương thích. Sau migration, cập nhật `verified_on`, trạng thái live integration, changelog và nguồn.

**Nguyên tắc kết thúc:** một video đẹp nhưng sai hành động, sai thứ tự, sai trạng thái hoặc không đủ bằng chứng nghiệm thu không được coi là video hoàn chỉnh.
