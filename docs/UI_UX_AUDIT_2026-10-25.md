# Đánh giá UI/UX toàn hệ thống FlowGraph Extension (2026-10-25)

Phạm vi: `flowgraph-extension/src/ui` (Sidepanel, Studio, node, theme). Quan sát live qua CDP trên Chrome đang chạy (tab Studio `projectId=dfbb6531…d98d`, tab Sidepanel). Ảnh chụp ở `docs/ui-audit-screenshots/`. Không sửa code, không bấm Run, không đổi project. Theme Studio được bật Light để chụp rồi trả lại Dark.

## 1. Tóm tắt điều hành

**Điểm UI/UX tổng: 4.5/10.**

Phần khung (dark theme, thanh dock trái, modal Templates/Settings) nhìn khá chuyên nghiệp. Vấn đề là vòng lặp cốt lõi "chạy → thấy kết quả → hiểu lỗi → tải về" đang hỏng ở nhiều chỗ. Chữ trong node nhỏ hơn mức người dùng chấp nhận được. UI cũng tự đổi trạng thái theo tab Flow mà người dùng không ra lệnh.

5 vấn đề nghiêm trọng nhất:

1. **Chạy thành công nhưng không thấy kết quả, lỗi thì không đọc được.** Lần chạy `CDP Live T2I` lúc 21:50:48 báo SUCCESS 2/2 node (mediaId `541780bc…`), nhưng cả node Text to Image lẫn node Output đều hiện "Không tải được bản xem trước" (ảnh 01). Node không hiển thị thông báo lỗi nào, chỉ có một badge X với title "Lỗi". Lỗi chỉ xem được trong Logs, ở dạng thô như `ogiZ0b failed: [5]` hoặc trace CDP dài kết thúc bằng `| undefined` (ảnh 09).
2. **Nút chạy mặc định đi đúng đường đang hỏng.** T2I mặc định dùng `BATCH_RPC` (ogiZ0b), còn đường chạy được "Chạy qua giao diện Flow (Flow UI)" nằm trong menu phụ (ảnh 03). Nút chính ghi "Tiếp tục chạy" kể cả khi canvas mới. Chế độ này còn có thể âm thầm chạy lại (tốn credit) các node thiếu receipt mà không hỏi người dùng.
3. **UI không ổn định, tự đổi theo tab Flow.** Studio tự đổi project khi tab Flow điều hướng, khi đó canvas được nạp lại và lượt chạy đang chạy bị hủy. Sidepanel thì tự mở hoặc reload Studio khi project của Flow thay đổi. Canvas cũng bị khóa ngay khi health-check báo CHECKING/ERROR thoáng qua. Đây rất có thể là nguyên nhân của lời phàn nàn "ui lại tắt rồi".
4. **Chữ quá nhỏ và tương phản kém.** Ở mức zoom mặc định 0.77, chữ thực tế trong node chỉ khoảng 8.5–10px. Chrome (topbar, dock, pill tài khoản) dùng 10–11px. Nút "Mở" và "⋯" của node Download có tỷ lệ tương phản 1.65:1.
5. **Responsive hỏng ở kích thước phổ biến.** Ở cửa sổ rộng 1024px, nút Run và "Xuất" bị đẩy ra ngoài màn hình (ảnh 11). Ở sidepanel rộng 320px, tên project chỉ còn "A…" và badge "Đang chọn" vỡ thành từng chữ dọc (ảnh 12). Ở 1280×720, dock AI Director che mất phần điều khiển Model/Ratio/Batch của node (ảnh 10).

Ngoài ra, ngôn ngữ trong UI trộn Việt/Anh khắp nơi, kể cả trong các hộp thoại quan trọng về credit.

## 2. Chấm theo 10 yêu cầu của người dùng

| # | Yêu cầu | Kết quả | Bằng chứng chính |
|---|---|---|---|
| 1 | Gọn, sạch, ít nhiễu, tối ưu canvas | Một phần | Dark theme gọn, nhưng dock AI Director mở sẵn chiếm khoảng 25% chiều cao canvas (ảnh 01, 10; `FloatingCopilotDock.tsx:196` không lưu trạng thái thu gọn). Nhãn port giữa các node chồng lên nhau ("Media -•- I", "Prom" bị cắt, ảnh 01). Node T2I đang trống vẫn cao 345px. |
| 2 | Chữ không quá nhỏ | **Không đạt** | Đo bằng getComputedStyle × zoom 0.771: tiêu đề node 13px → ~10px, nhãn port 12 → ~9.3px, prompt 12 → ~9.3px, combobox 11.5 → ~8.9px, nút Tải xuống/Mở 11 → ~8.5px. Topbar 11px, pill tài khoản 10px, nhãn dock 10px. `theme.css` có khoảng 280 khai báo font-size ≤ 9.5px. Nút Retry hard-code 9px (`WorkflowNode.tsx:1368`). |
| 3 | Không lặp nhãn | Một phần | Chuỗi Prompt → T2I có "Prompt" 3 lần (header node, port ra, port vào). Cùng một node Download mang 3 tên khác nhau: "Download" (palette), "Output"/"Output Video" (header, `WorkflowNode.tsx:1037`), "Output Preview" (preview). |
| 4 | IO dạng `IN: … / OUT: …` | **Không đạt** | Không có chỗ nào render tóm tắt IN/OUT. IO chỉ thể hiện qua các nhãn port rời (`WorkflowNode.tsx:1903-1935`). |
| 5 | Giảm khung viền/mô tả thừa | Một phần | Header đã tối giản. Nhưng mỗi node media có giếng preview lớn ngay cả khi rỗng, thanh nút Download có 3 khung (trong đó nút "⋯" làm y như "Mở", `WorkflowNode.tsx:1663`). Các node input có HUD "Choose existing Flow media" kèm ô nhập mediaId/projectId thô (`WorkflowNode.tsx:1384-1450`). |
| 6 | Interpolation phân biệt Start/End | Một phần | Chỉ phân biệt bằng nhãn chữ "Start"/"End" trên port, cùng kiểu IMAGE nên cùng màu (`ports.ts` interpolation). Không có hai ô preview khung đầu/khung cuối. Node i2v cũng dùng nhãn "Start" dù không có End, dễ gây hiểu lầm. |
| 7 | Preview đủ lớn hoặc có phóng to; node gọn khi rảnh | Một phần | Video có nút toàn màn hình (nhưng là `<span onClick>`, `WorkflowNode.tsx:1371`). Ảnh không có cách phóng to nào (`SafeImage` trong `WorkflowNode.tsx:625-637`). Node không gọn khi rảnh: T2I trống vẫn chiếm 278×345px. |
| 8 | Hiển thị model được hỗ trợ từ registry | Một phần | Combobox lấy từ `modelFamilyOptions` (registry), nhưng khi registry trả rỗng thì dùng danh sách hard-code (`WorkflowNode.tsx:728-732`). Gemini Enhance mặc định `cx/gpt-5.6-luna` (`:1678`), lấy từ danh sách gateway chứ không phải registry Flow. |
| 9 | UI ổn định, không tự bật/tắt | **Không đạt** | `useStudioConnection.ts:286-305` tự đổi activeProject theo tab Flow. `main.tsx:692-718` khi project đổi thì hủy run và nạp lại canvas (dependency có cả projectName). `Sidepanel.tsx:157-163` tự gọi openStudio. `navigation.ts` reload tab Studio bằng `tabs.update({url})`. Canvas khóa theo mọi trạng thái CHECKING/ERROR (`useStudioConnection.ts:386`). |
| 10 | Canvas khóa khi chưa chọn project | Đạt (theo code) | `ProjectGate.tsx:142-150` hiện màn hình khóa khi chưa có project. `computeRunBlockReason` khóa khi project không khớp. Chưa test live trạng thái "không có project" để tránh thay đổi project đang chọn. |

## 3. Phát hiện chi tiết

Mức độ: **NT** = Nghiêm trọng, **C** = Cao, **TB** = Trung bình, **T** = Thấp.

### A. Kiến trúc thông tin và luồng chính

Luồng tối thiểu: mở icon extension → sidepanel (chờ "Đang kết nối") → bấm thẻ project (vừa chọn project vừa mở Studio) → kéo 3 node → nối 2–3 dây → bấm vào node Prompt để nhập → chọn model → bấm "Tiếp tục chạy" → có thể gặp modal experimental/restart → chờ → xem preview → bấm "Tải xuống". Tổng cộng khoảng 12–15 thao tác. Template giúp rút xuống còn khoảng 6.

- **A1 (NT) Thất bại ở bước "xem kết quả".** Run SUCCESS nhưng preview hiện "Không tải được bản xem trước" ở cả T2I và Output (ảnh 01; Logs ảnh 08 cho thấy SUCCESS với mediaId). Người dùng không biết là đã thành công hay đã hỏng. *Đề xuất:* khi preview lỗi thì hiện trạng thái "Đã tạo · không tải được preview" kèm nút "Mở trong Flow"/"Thử tải lại", thay cho câu bị động như hiện nay.
- **A2 (C) Studio không hiển thị tên project.** Topbar chỉ có "FlowGraph Studio" (`main.tsx:2338`). ProjectDropdown chỉ xuất hiện trong gate. Tên project cũng không nhất quán giữa các màn hình: sidepanel gọi project `dfbb…d98d` là "AI Creative Studio for Video, Images & Custom Tools", còn Media Library/tab Flow gọi là "Tháng 10 03 - 15:47". *Đề xuất:* đưa ProjectDropdown lên topbar và lấy tên từ một nguồn duy nhất.
- **A3 (C) Bấm thẻ project là mở Studio luôn** (`Sidepanel.tsx:226-231`), trong khi selectProject chưa xác nhận xong. Mỗi thẻ còn có thêm nhãn "Mở Studio" giả nút (`:238`) và có một nút "Mở Studio" nữa ở footer, nên cùng một hành động xuất hiện 22 lần. *Đề xuất:* bấm thẻ chỉ để chọn, giữ lại một nút "Mở Studio".
- **A4 (TB) Empty state chỉ sai vị trí.** Câu "chọn **Mẫu** ở góc trên" (`main.tsx:2581`) trong khi Templates nằm ở dock trái và được gọi là "Templates".
- **A5 (TB) Áp template thay toàn bộ canvas mà không hỏi** (`main.tsx:2235-2266`). Có thể Undo, nhưng không có cảnh báo nào.

### B. Sidepanel

- **B1 (C) Không hiển thị credit và trạng thái lượt chạy gần nhất.** `creditsView` được tính nhưng không render (`Sidepanel.tsx:165`). `lastRun` và `historyError` được truyền vào nhưng không dùng (`:145`). Trạng thái Flow (READY/PROJECT_REQUIRED) cũng không hiển thị, chỉ có "Đã kết nối" của tài khoản.
- **B2 (C) Vỡ layout khi sidepanel hẹp** (ảnh 12, 320px): tên project còn "A…", badge "Đang chọn" xếp dọc từng chữ, nút "Mở Studio" chiếm chỗ. *Đề xuất:* ở sidepanel hẹp thì ẩn nhãn "Mở Studio" trong thẻ, cho badge `white-space: nowrap`, và cho tiêu đề xuống 2 dòng.
- **B3 (TB) Ẩn thanh cuộn** (`sidepanel.css:24` `scrollbar-width: none`) với danh sách 21 project, người dùng không biết là còn cuộn được.
- **B4 (TB) Chữ phụ nhỏ:** "Đã kết nối" 10px, nút "Mở Studio" trong thẻ 10px, "Sao chép"/ID 10px, chữ viết tắt trên thumbnail 8px, footer 9px (`sidepanel.css`: `.sp-account-label`, `.sp-open-studio-btn`, `.sp-copy-btn`, `.sp-thumbnail > span`, `.sp-brand-footer`). Thẻ project cũng không hiện ngày tạo trên live (thiếu `creationTime`).
- **B5 (T) Sidepanel luôn dùng light** (`sidepanel.css:20` `color-scheme: light`), trong khi Studio mặc định dark, nên chuyển qua lại giữa hai màn hình bị lệch tông.
- Điểm tốt: dialog tạo project có focus, nhãn, bộ đếm ký tự, aria đầy đủ (`Sidepanel.tsx:59-87`). Các trạng thái empty/loading/error đều có thông điệp tiếng Việt.

### C. Studio (topbar, thư viện, canvas, dock, logs, modal)

- **C1 (C) Dock AI Director mở sẵn ở giữa đáy canvas,** cao khoảng 270px trên 1009px. Ở 1280×720 nó che controls của node (ảnh 10). Trạng thái thu gọn không được lưu (`FloatingCopilotDock.tsx:196`). *Đề xuất:* mặc định thu gọn thành nút nổi và lưu trạng thái vào localStorage.
- **C2 (C) Nút Run gây hiểu nhầm.** Nhãn mặc định "Tiếp tục chạy" (`RunModeControl.tsx:28-29`) ngay cả trên canvas mới. Ở chế độ continue, node thiếu receipt sẽ âm thầm bị chuyển sang chạy lại, bỏ cache, không qua modal credit (`main.tsx:1172-1177`). *Đề xuất:* đổi nhãn thành "Chạy" và hiện modal credit mỗi khi có node sẽ tạo lại.
- **C3 (C) Banner lỗi hard-code màu sáng** `#fee2e2`/`#991b1b` (`main.tsx:2378-2410`), không theo theme, và chỉ hiện lỗi đầu tiên. Hướng dẫn UNUSUAL_ACTIVITY bảo người dùng tự mở menu "Chạy qua Giao diện Flow" (ghi khác chữ hoa so với nhãn menu thật). *Đề xuất:* đưa nút "Chạy qua Flow UI" thẳng vào banner.
- **C4 (TB) Thư viện node:** filter pills "All/Image/Video/Utility" và tên category đều tiếng Anh (`NodeLibrary.tsx:20-28, 94-104`). Nhiều tên bị xuống 2 dòng ("Storyboard 9-Grid", "Extend / Edit Video"). Không có badge thử nghiệm cho Image Upscale/Video Upscale (RUNTIME_PARTIAL, bị reCAPTCHA chặn). Thư viện chiếm 215px, cộng dock 85px là 300/1920px.
- **C5 (TB) Logs:** trạng thái ghi tiếng Anh SUCCESS/FAILED/CANCELLED. Danh sách chỉ có giờ, không có ngày, dù các lượt chạy trải trên nhiều ngày (ảnh 08). Tên node trùng với id ("cook-…-p-hook (cook-…-p-hook)"). Câu hướng dẫn "Bấm Chạy workflow" không khớp nhãn nút thật. Có 19/26 lượt chạy FAILED.
- **C6 (TB) Settings:** dễ đọc (ảnh 05), có focus trap và Escape. Nhưng phần mô tả lộ thuật ngữ nội bộ (`SERVICE_TIER_ADVANCED`, "registry", "entitlement"), và dropdown 90 model gateway không có nhóm.
- **C7 (T) Templates modal tốt về a11y** (role=dialog, focus trap, Escape: `TemplatesModal.tsx:55-70, 104`), nhưng có cả "Dùng Template" và "Nạp vào Canvas" cho cùng một hành động. Nhãn trộn ngôn ngữ ("Tất Cả", "Cinematic Master", "Mẫu Của Tôi").

### D. Thiết kế node

| Node | Nhận xét (live = L, code = C) |
|---|---|
| prompt | L: 247×91, chữ ~9.3px thực. Click là vào chế độ sửa ngay, trong khi title lại ghi "Kéo thả để di chuyển" (`WorkflowNode.tsx:1086-1100`). Placeholder dài. |
| t2i | L: 278×345 khi trống, preview lỗi. Controls Model/Ratio/Batch nằm bên dưới, ngoài khung card. Nhãn "Model/Ratio/Batch" tiếng Anh. Model hiển thị "Banana 2" (rút gọn từ registry). |
| t2v / i2v / reference / extend | C: dùng chung WorkflowNode. Overlay video mặc định hiện "Video playback not verified" (`:757`). Khi lỗi hiện "Cannot recover exact video. Retry…" (`:828`) với nút Retry 9px (`:1368`). Phiên này chưa quan sát được vì canvas không có node video. |
| interpolation | C: chỉ có nhãn port Start/End/Prompt, không có hai ô preview khung (xem yêu cầu 6). |
| videoConcat | C: chỉ có combobox "Transition", nhãn "Cross-fade/Hard Cut" tiếng Anh. |
| download | L: header "Output". C: hiện "Output Video" khi chưa có kết quả, kể cả khi đầu vào là ảnh (`:1037`, lặp lại ở `BaseNodeContainer.tsx:90`). Tên file mặc định cố định là `Buu_Thiep_Tu_Ngay_Mai_Master_Film.mp4`, áp dụng cả cho ảnh (`:955, 964, 972`). Nút "⋯ Chi tiết file" làm giống "Mở". |
| preview | C: empty copy tiếng Anh "Connect a branch to run" (`:883-891`). |
| imageInput / videoInput | C: "Drop image here", "Browse file", "Choose existing Flow media", và ô nhập mediaId/projectId thô với nút "Bind" (`mediaInputUi.ts:3-6`, `WorkflowNode.tsx:1384-1450`). Đây là UI dành cho developer. |
| storyboardSplit | C: 9 port ra "Shot 1…9" dàn đều trên card 360px. Nhãn Việt/Anh trộn ("Cửu cung (3x3 · 9 Shots)"). |
| sceneGroup | C: inline style dùng `var(--sp-text, #0f172a)` và `var(--card-bg, #ffffff)` (`:1267-1290`). Studio không định nghĩa các biến này, nên ở dark theme sẽ thành chữ tối trên nền tối và ô input nền trắng. Chưa kiểm chứng live. |
| characterCreate | C: chỉ có ảnh và chip ID. Config có model nhưng không có control chọn model. |
| gemini | C: badge cố định "Prompt Điện Ảnh (8K)" (`:1144`) dù không liên quan độ phân giải. Model mặc định là GPT qua gateway trong khi tên node là "Gemini". |

Vấn đề chung:

- **D1 (C) Popover "Node settings" (có ước tính credit) không bao giờ mở được.** Chỉ có `setShowAdvancedSettings(false)` (`:1868`), nên người dùng không thấy chi phí trước khi chạy.
- **D2 (TB) Có 2 hệ render node song song.** `nodes/nodeRenderRegistry.ts`, `BaseNodeContainer.tsx` và `VideoNodes.tsx` không được dùng (`main.tsx:679` chỉ đăng ký `flowNode: WorkflowNode`), nhưng vẫn chứa copy riêng như "Output Video". Có thêm `CustomCombobox` bị nhân bản. Hệ quả là sửa nhãn ở chỗ này sẽ không thấy hiệu lực.
- **D3 (TB) Icon trùng nghĩa:** Film dùng cho i2v, videoInput và videoConcat. Layers dùng cho reference, mediaInput, sceneGroup và nút dock "Nodes". Maximize2 dùng cho upscale, toàn màn hình và "Vừa khung" (`nodePresentationSpec.ts`).
- **D4 (T) Class `undefined`** trên mọi node (do `data.tone` rỗng, thấy trong DOM live).

### E. Phản hồi và trạng thái

- **E1 (NT) Node không hiển thị errorMessage, errorCode hay diagnosticId.** `WorkflowNode.tsx` không đọc các trường này. Người dùng chỉ thấy badge X (title "Lỗi") cộng với banner của lỗi đầu tiên.
- **E2 (NT) Lỗi provider hiển thị thô:** `ogiZ0b failed: [5]`, "Timed out waiting for generated media … Trace a0:x1208y1035… | undefined" (ảnh 09). Không có hướng xử lý. *Đề xuất:* thêm một lớp ánh xạ mã lỗi sang câu tiếng Việt kèm hành động (Thử Flow UI / Mở trong Flow / Thử lại), và giấu trace sau nút "Chi tiết".
- **E3 (C) Thông báo khóa canvas/chặn chạy bằng tiếng Anh** ("No Google Flow tab detected…", "Studio project … does not match live Flow project…") ở `useStudioConnection.ts:25-67`, đi qua `runError` lên banner.
- **E4 (TB) Validation hiển thị dạng `CODE: message`** (`main.tsx:1222`), và chỉ báo node đầu tiên. Không có highlight node/port lỗi trên canvas.
- **E5 (T) Placeholder lỗi đặt `aria-hidden="true"`** (`WorkflowNode.tsx:611, 620`, `SafeImage.tsx:100, 109`), nên trình đọc màn hình không nghe được trạng thái.

### F. Nhất quán

- **F1 (C) Trộn ngôn ngữ có hệ thống.** Modal experimental toàn tiếng Anh và hiện mã nội bộ `RUNTIME_PARTIAL` với nút "Run anyway"/"Cancel" (`main.tsx:2645-2660`). Modal chạy lại: badge "CREDIT WARNING" + "Cancel" + "Xác nhận chạy lại" (`:2624-2634`). Badge cảnh báo credit lại dùng class `verified` (màu "đã xác minh"). Media Library gần như toàn tiếng Anh (`projectMediaUploadUi.ts:4-13`). Ảnh trống có lúc ghi "No photo available" (`SafeImage.tsx:100`), có lúc ghi "Chưa có ảnh" (`WorkflowNode.tsx:611`).
- **F2 (TB) Thuật ngữ lệch nhau:** Download/Output/Output Video; Interpolation/"Start - End Frame"/"Smooth" (`WorkflowNode.tsx:351`); Templates/Mẫu/My Templates.
- **F3 (TB) CSS khó bảo trì, gây lệch theme.** `theme.css` dài 9 850 dòng với 1 478 `!important`. `.port-badge-tag` được định nghĩa lại ít nhất 4 lần (dòng 1649, 5738, 5831, 7964). Có khối CSS chết cho các workspace không còn tồn tại (`asset-workspace`, `continuity-workspace`, `production-workspace`, `timeline-v2`) với font 6–9px. Có 10 theme nhưng chỉ Modern Minimal được chăm chút. Ở theme Light, dock AI Director thành khối xám đục, input composer và ô tìm node hiện viền native (ảnh 13).
- **F4 (T) Các modal tự dựng** (`modal-backdrop`, `fg-modal-backdrop`, `templates-modal-backdrop`) dùng 3 kiểu khác nhau. Lệnh "Làm trống canvas" dùng `window.confirm` native (`main.tsx:2495`).

### G. Accessibility

Lưu ý: muốn đánh giá đầy đủ theo WCAG cần test thủ công với công nghệ hỗ trợ (screen reader, chỉ dùng bàn phím) và có chuyên gia review. Phần dưới chỉ là kiểm tra tự động và đọc code.

- **G1 (C) Tương phản** (đo live, dark theme): nút "Mở"/"⋯" trên node Download là #334155 trên #121D28 = **1.65:1**. Nhãn dock đang active 10px là **3.35:1**. Cả hai không đạt mức 4.5:1. Chữ chính đạt: tiêu đề node 16.2:1, palette 15.5:1, nhãn port 6.95:1, text trống 6.09:1. Ở light theme, nhãn port đúng ngưỡng 4.5:1.
- **G2 (TB) Vùng bấm nhỏ:** handle port 8×8px trên màn hình ở zoom 0.77; nút đính kèm của composer 22×22px; nút Retry 9px. Ngưỡng nên có là ≥ 24×24px.
- **G3 (TB)** Nhiều nút chỉ có icon dựa vào `title` thay vì `aria-label` (Undo/Redo/Sắp xếp/Vừa khung/Theme/Thu gọn node). Icon toàn màn hình là `<span onClick>`, không focus được (`WorkflowNode.tsx:1371`). Các combobox trong node không có tên accessible rõ ràng.
- **G4 (T)** Có 29 quy tắc `:focus-visible` nhưng cũng có 23 chỗ `outline: none/0`. Palette hỗ trợ Enter/Space (`NodeLibrary.tsx:118-124`), đó là điểm tốt. Có `prefers-reduced-motion` (1 chỗ).

### H. Responsive

- **H1 (C) Ở 1024px,** nhóm nút topbar không xuống dòng, nút Run và "Xuất" ra ngoài viewport (ảnh 11). Bố cục chỉ có `@media (max-width: 1024px)` cho các phần khác.
- **H2 (TB) Ở 1280×720,** email trong pill tài khoản bị ẩn (chỉ còn icon) và dock AI Director che controls node (ảnh 10).
- **H3 (C) Sidepanel 320px:** xem B2.

### I. Tính trung thực của UI

- **I1 Điểm tốt:** palette lọc theo `executor === true` (`model.ts:362-374`), nên 7 node UI_ONLY (likenessCheck, likenessList, characterAssign, creationAgent, condition, delay, note) và cancelGeneration (không có executor) không xuất hiện trong thư viện. Template và Copilot generator cũng không dùng các kind này (đã grep).
- **I2 (C)** Image Upscale và Video Upscale (RUNTIME_PARTIAL, bị reCAPTCHA chặn theo `capabilities.ts`) vẫn nằm trong palette mà không có badge. Người dùng chỉ biết khi bấm Run và gặp modal tiếng Anh. *Đề xuất:* thêm badge "Thử nghiệm" ngay trên palette và trên header node.
- **I3 (TB) Hai nguồn sự thật mâu thuẫn:** `capabilityRegistry` gán nhãn `VERIFIED` cho likenessCheck/likenessList/characterAssign, trong khi `runtimeCapabilityMatrix` gán `UI_ONLY`. Nếu workflow cũ hoặc import có các node này, `capabilityLabel` sẽ báo VERIFIED.
- **I4 (TB) Credit:** pill tài khoản chỉ hiện email, không có credit (live). Khi credit lỗi, UI im lặng thay vì báo "Không đọc được credit" (`ProjectGate.tsx:42-45`). Nguyên nhân HTTP 410 là theo phiên trước, phiên này chưa kiểm chứng lại endpoint.
- **I5 (T)** Node condition hiện chip TRUE/FALSE tĩnh (`WorkflowNode.tsx:1240-1248`), trông như có logic thật. Hiện node này đã bị ẩn khỏi palette, nhưng vẫn render nếu có trong dữ liệu cũ.

## 4. Điểm mạnh thực sự

- Canvas fail-closed được làm đúng: gate theo account/Flow/project, có thông điệp tiếng Việt (`ProjectGate.tsx`).
- Palette chỉ hiện các node có executor, nên không hứa hẹn tính năng UI_ONLY.
- Modal Templates/Settings và dialog Sidepanel có focus trap, Escape và ARIA đúng.
- Dark theme Modern Minimal có phân cấp rõ, chữ chính tương phản cao (15–16:1).
- Model trong node lấy từ registry, tên được rút gọn dễ đọc ("Banana 2").
- Logs lưu lịch sử theo node kèm mã lỗi và diag ID, có ích cho debug.

## 5. Lộ trình cải thiện

### Quick wins (≤ 1 ngày mỗi mục)

| Việc | Công sức | File |
|---|---|---|
| Hiển thị `errorMessage` rút gọn + nút "Chi tiết" trên node lỗi | 0.5 ngày | `WorkflowNode.tsx` |
| Ánh xạ lỗi thô (ogiZ0b/[5], timeout CDP, UNUSUAL_ACTIVITY) sang câu tiếng Việt kèm hành động; thêm nút "Chạy qua Flow UI" ngay trong banner | 0.5–1 ngày | `main.tsx` (banner, `runWorkflow`), file mapping mới |
| Đổi nhãn "Tiếp tục chạy" → "Chạy"; bắt modal credit khi continue chuyển sang restart | 0.5 ngày | `RunModeControl.tsx`, `main.tsx:1172-1177` |
| Nâng sàn chữ: node ≥ 12px thực ở zoom fit (tăng font gốc hoặc đặt `fitViewOptions.minZoom` ≈ 1); chrome ≥ 12px; sửa màu `.btn-stitch-secondary/.btn-stitch-icon` và nhãn dock để đạt ≥ 4.5:1 | 1 ngày | `theme.css`, `main.tsx` (fitViewOptions) |
| Thu gọn dock AI Director mặc định và lưu trạng thái | 0.25 ngày | `FloatingCopilotDock.tsx` |
| Việt hóa các chuỗi còn lại: modal experimental/rerun, `useStudioConnection` block messages, `mediaInputUi`, `projectMediaUploadUi`, `SafeImage`, emptyMediaCopy, Logs status, filter pills | 1 ngày | các file nêu ở F1/E3 |
| Sửa tiêu đề Download theo kiểu đầu vào; bỏ tên file `.mp4` cố định; bỏ nút "⋯" trùng chức năng | 0.25 ngày | `WorkflowNode.tsx:955-972, 1037, 1663` |
| Topbar: cho xuống dòng hoặc thu nhãn ở ≤ 1200px để nút Run luôn hiển thị; thêm tên project | 0.5 ngày | `main.tsx:2338-2370`, `theme.css` |
| Sidepanel hẹp: sửa badge, tiêu đề, ẩn nhãn "Mở Studio" trong thẻ; hiện thanh cuộn | 0.25 ngày | `sidepanel.css`, `Sidepanel.tsx` |
| Badge "Thử nghiệm" cho node RUNTIME_PARTIAL trong palette và header | 0.25 ngày | `NodeLibrary.tsx`, `WorkflowNode.tsx` |

### Trung hạn (1–2 tuần)

- **Ổn định trạng thái (yêu cầu 9), 3–4 ngày.** Bỏ việc tự đổi project theo tab Flow, thay bằng banner "Tab Flow đang ở project khác. [Chuyển] [Giữ]". Bỏ auto-openStudio trong sidepanel. Không reload tab Studio khi vẫn là cùng project. Thêm debounce/hysteresis trước khi khóa canvas, chỉ khóa nút Run khi CHECKING chứ không phủ overlay. Bỏ `projectName` khỏi dependency hydrate. File: `useStudioConnection.ts`, `main.tsx:692-718`, `Sidepanel.tsx:157-163`, `navigation.ts`.
- **Preview đáng tin cậy, 2–3 ngày.** Khi preview lỗi thì retry có backoff, có nút "Mở trong Flow", và cho phóng to ảnh bằng lightbox. Node rảnh dùng chiều cao thu gọn. File: `WorkflowNode.tsx` (SafeImage cục bộ), `media/SafeImage.tsx`, `SafeVideoPlayer.tsx`.
- **IO gọn (yêu cầu 3, 4, 6), 2 ngày.** Thêm dòng `IN: Prompt, Ref · OUT: Image`, chỉ hiện nhãn port khi hover hoặc kết nối; tô màu port theo vai trò; thêm hai ô Start/End cho interpolation. File: `WorkflowNode.tsx`, `ports.ts`, `theme.css`.
- **Hiển thị credit, 1 ngày.** Cho cả sidepanel và Studio, có trạng thái "không đọc được". Cho mở popover ước tính credit. File: `Sidepanel.tsx`, `ProjectGate.tsx`, `WorkflowNode.tsx`.

### Dài hạn (> 2 tuần)

- **Tách WorkflowNode (1 870 dòng) thành renderer theo archetype** dùng chung một `BaseNodeContainer`, và xóa hệ render chết. Khoảng 1–1.5 tuần. File: `WorkflowNode.tsx`, `nodes/**`.
- **Viết lại `theme.css` thành design tokens** (thang chữ ≥ 12px, khoảng cách, màu theo vai trò), bỏ `!important` và CSS chết, giữ 2 theme (light/dark) cho chất lượng. Khoảng 1–2 tuần. File: `theme.css`, `themeSystem.ts`, `sidepanel.css`.
- **Hợp nhất `capabilityRegistry` và `runtimeCapabilityMatrix`** thành một nguồn duy nhất dùng chung cho palette, badge và modal. Khoảng 2–3 ngày. File: `capabilities.ts`, `model.ts`.
- **Hệ i18n** (tối thiểu một file chuỗi tiếng Việt) để chấm dứt việc trộn ngôn ngữ. Khoảng 1 tuần.

## 6. Kiểm chứng trực tiếp và suy ra từ code

**Kiểm chứng live (CDP, Chrome thật):**
- Bố cục Studio dark/light, sidepanel (ảnh 01, 02, 13).
- Cỡ chữ và màu đo bằng getComputedStyle; zoom viewport 0.771.
- Tỷ lệ tương phản tính từ màu computed.
- Kích thước node và vùng bấm.
- Preview lỗi trên run SUCCESS.
- Menu Tùy chọn chạy (ảnh 03), Templates (04), Settings (05), Media (06), Logs và lỗi thô (07–09).
- Viewport 1280/1024 và sidepanel 320 (10–12).
- Pill tài khoản không có credit.
- Tên project lệch giữa sidepanel và Studio.

**Chỉ suy ra từ code (chưa tái hiện live):**
- Các node video/interpolation/concat/storyboard/sceneGroup/character/gemini, vì canvas hiện chỉ có Prompt → T2I → Output và không áp template để tránh thay canvas của người dùng.
- Thông báo "Cannot recover exact video"/Retry.
- Chuyển âm thầm continue → restart.
- Tự đổi project, reload và hủy run (yêu cầu 9).
- Gate khi không có project (yêu cầu 10).
- Màu sai của sceneGroup ở dark theme.
- Đường BATCH_RPC mặc định cho T2I (`FlowCapabilityRouter.ts:35-40`), có đối chiếu với lỗi `ogiZ0b failed: [5]` trong Logs.
- Nguyên nhân HTTP 410 của credit (theo phiên trước, không kiểm lại).

Script CDP tạm đã xóa. Git working tree của `flowgraph-extension` sạch.
