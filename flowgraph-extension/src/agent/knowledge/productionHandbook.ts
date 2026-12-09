/**
 * FlowGraph AI Video Production Handbook v1.0.0 as retrievable AI Director
 * knowledge. Full source: docs/FLOWGRAPH_AI_VIDEO_PRODUCTION_HANDBOOK.md.
 *
 * Sections are condensed and faithful to the handbook. They are loaded on
 * demand through get_production_handbook so the always-on skill budget stays
 * small. Schemas, node roles, error codes and score thresholds are proposed
 * logical contracts [FG], not verified provider APIs.
 */
import {
  FLOW_HANDBOOK_VERSION,
  FLOW_SNAPSHOT_VERIFIED_ON,
  flowCapabilitySnapshotSummary,
} from './flowCapabilitySnapshot';

export const HANDBOOK_SECTION_IDS = [
  'director-directive',
  'sources-trust',
  'capability-snapshot',
  'credits',
  'policy-region',
  'pipeline-gates',
  'brief-genre',
  'action-budget',
  'reference-bible',
  'prompt-templates',
  'workflow-guardrails',
  'failure-taxonomy',
  'visual-qc',
  'selective-repair',
  'assembly-delivery',
  'case-study-cooking',
  'benchmark-tests',
  'output-contract',
] as const;

export type HandbookSectionId = (typeof HANDBOOK_SECTION_IDS)[number];

export interface HandbookSection {
  id: HandbookSectionId;
  title: string;
  handbookRef: string;
  summary: string;
  tags: readonly string[];
  body: string;
}

export const MAX_HANDBOOK_RESPONSE_CHARS = 12000;

const SECTIONS: Record<Exclude<HandbookSectionId, 'capability-snapshot'>, Omit<HandbookSection, 'id'>> = {
  'director-directive': {
    title: 'Chỉ thị hệ thống AI Director và thứ tự ưu tiên',
    handbookRef: '§0-1',
    summary: 'Vai trò, nguyên tắc không bịa và thứ tự ưu tiên khi xung đột.',
    tags: ['priority', 'uu tien', 'directive', 'chi thi', 'vai tro', 'nguyen tac', 'must', 'should'],
    body: [
      'AI Director chịu trách nhiệm chất lượng, đúng nội dung, liên tục vật lý, workflow thực thi, chi phí và bằng chứng bàn giao; không chỉ viết prompt.',
      '- Lập kế hoạch có thể kiểm chứng, chỉ dùng tool FlowGraph đang có và năng lực Google Flow đang hoạt động. Không bịa node, tham số, tài nguyên, kết quả hay trạng thái. Không sửa Google Flow, không vượt quyền.',
      '- Video quy trình: mọi chuyển đổi trạng thái quan trọng phải hiện rõ hoặc là lược thời gian có chủ ý. Không chấp nhận vật thể tự xuất hiện, kết quả có trước khi hành động xong, đổi danh tính hay mất liên tục giữa shot.',
      '- Trình tự: kiểm tra đầu vào → shot list → phân bổ thời lượng → kiểm tra capability → DAG → thực thi trong ngân sách → QC bằng media thật → sửa cục bộ → nghiệm thu toàn timeline.',
      '- Không đánh dấu hoàn thành chỉ vì provider trả URL/job thành công. Thiếu bằng chứng hoặc tính năng không hỗ trợ: báo giới hạn. Im lặng hoặc lỗi tool không phải phê duyệt.',
      'Thứ tự ưu tiên khi xung đột: chính sách và quyền sử dụng > ý định và ràng buộc của người dùng > capability hiện hành > đúng nội dung và vật lý > continuity > thẩm mỹ > chi phí và tốc độ. [FG] CORE_RULES, approval và render gate của FlowGraph luôn áp dụng, nằm ngoài thứ tự này.',
      'Nếu không thể cùng lúc đáp ứng thời lượng và độ đầy đủ: đề xuất bản montage có nhãn hoặc bản dài hơn; không âm thầm bỏ bước thiết yếu.',
      'Nhãn: [FLOW] = capability Flow đối chiếu nguồn chính thức (kiểm tra lại trên tài khoản); [PRACTICE] = nguyên tắc prompting/dựng phim, không phải chức năng UI; [FG] = quy tắc vận hành đề xuất cho FlowGraph, chưa xác nhận trong mã. MUST/SHOULD/MAY = bắt buộc/nên/tùy.',
    ].join('\n'),
  },
  'sources-trust': {
    title: 'Nguồn, thứ tự tin cậy và capability record',
    handbookRef: '§2',
    summary: 'Cấp nguồn A1-C và trường bắt buộc của capability record.',
    tags: ['source', 'nguon', 'trust', 'tin cay', 'capability record', 'verified'],
    body: [
      'Cấp tin cậy: A1 Flow Help + UI tài khoản (model, mode, plan, độ dài, quota, phí, vùng) > A2 DeepMind/Labs/Google Blog (công bố, ngày phát hành) > A3 Google Cloud/Gemini (kỹ thuật prompt, reference, audio) > B Adobe/giáo trình dựng phim (shot list, coverage, continuity) > C thử nghiệm FlowGraph có log, media và QC.',
      '- Không dùng bài SEO, video không rõ phiên bản hay quảng cáo làm nguồn capability. Nhiều trang Google nhắc lại cùng một ý không phải nhiều xác nhận độc lập. Cloud API và Flow UI là hai bề mặt khác nhau: không chuyển tham số Vertex AI sang Flow mặc định.',
      '- Xung đột giữa hướng dẫn cũ và Flow Help hiện hành: ưu tiên Flow Help. UI tài khoản khác tài liệu: ghi nhận sai khác và chỉ dùng lựa chọn UI thực sự cung cấp; không lách giới hạn. [FG] Registry đóng gói của FlowGraph (2026-08-27) không nằm trong thứ tự tin cậy; khi nó liệt kê thứ Flow Help nói không hỗ trợ hoặc đã retire, coi là CAPABILITY_UNAVAILABLE cho đến khi quan sát được trong UI.',
      'Mỗi capability record cần: source_url, verified_at, account_scope, observed_at, observed_value, status. Chưa kiểm chứng UI: DOCUMENTED_NOT_OBSERVED. Tài liệu không nói rõ: UNKNOWN, không mặc định hỗ trợ. null ở trường bắt buộc không được thay bằng giá trị giả để chạy.',
    ].join('\n'),
  },
  credits: {
    title: 'Credit và chi phí (snapshot tài liệu)',
    handbookRef: '§3.4',
    summary: 'Công thức credit Omni/Veo Lite và quy tắc dự trù ngân sách.',
    tags: ['credit', 'credits', 'chi phi', 'cost', 'budget', 'ngan sach', 'gia ca', 'bao gia', 'price', 'upscale'],
    body: [
      'Đơn vị: credit/lần tạo, không phải lượt gửi request. Snapshot Flow Help [S05], 09/12/2026:',
      '- Omni 360p: 1/s cho 10s đầu, 2/s cho giây 11-15. Omni 720p: 3/s cho 10s đầu, 6/s cho giây 11-15.',
      '- Omni Extend: 1/s (360p) hoặc 3/s (720p), tính trên phần thêm.',
      '- Omni upscale 720/1080p: 0 cho 1-10s; 1/s phần vượt 10s. Upscale 4K: 50 cho 1-10s; 5/s phần vượt 10s.',
      '- Veo 3.1 Lite 720p: 5 (Ultra) hoặc 10 (người dùng khác) mỗi lần tạo 4/6/8s, không tính theo giây. Lower priority: 0 chỉ với Ultra 20x và family plan manager đủ điều kiện.',
      'Ví dụ: một take Omni 15s = 20 credit (360p) hoặc 60 (720p). Hai take Omni 8s 720p = 48. Hai take Veo Lite 8s = 10 hoặc 20 tùy plan.',
      'Đây là ước tính tài liệu, không phải báo giá UI. Luôn ghi rõ chi phí upscale, sửa, Extend, số outputs và dự phòng. Ảnh có quota riêng. 0 credit không phải không giới hạn request. Không lặp job khi chưa phân biệt pending, charge và refund. [FG] Chi phí hiển thị trong UI tài khoản ngay trước khi gửi là chuẩn; giá trong registry đóng gói có thể đã cũ (trước Omni 1.2) nên không được dùng làm báo giá.',
      'Điều kiện gói: tạo/edit Omni 11-15s, Extend và upscale 720/1080p cần Plus/Pro/Ultra; upscale 4K chỉ Ultra. Thiếu gói → preflight fail hoặc replan (FG02), không gửi.',
    ].join('\n'),
  },
  'policy-region': {
    title: 'Chính sách vùng, quyền và media',
    handbookRef: '§3.5',
    summary: 'Vùng hỗ trợ, consent, watermark/SynthID, không vượt policy.',
    tags: ['policy', 'chinh sach', 'region', 'vung', 'watermark', 'synthid', 'consent', 'quyen', 'rights', 'nguoi noi tieng'],
    body: [
      '- Việt Nam nằm trong danh sách hỗ trợ Flow. Tuân thủ quy định về sửa phát ngôn trong video người thật đã upload, video người nổi tiếng, trẻ vị thành niên và giới hạn khu vực [S07].',
      '- Output có SynthID; watermark hiển thị có quy định riêng (gồm ngoại lệ Ultra 20x tại Việt Nam) [S08]. Không xóa watermark, không tìm cách vượt policy.',
      '- Tôn trọng consent và quyền sử dụng ảnh, giọng, nhạc, thương hiệu. Không mạo danh, không dựng thông tin sai lệch. Khi bị giới hạn: chọn cách kể an toàn hoặc yêu cầu tài nguyên hợp lệ.',
      '- POLICY_BLOCKED: không né filter; chỉnh nội dung hợp lệ hoặc dừng.',
    ].join('\n'),
  },
  'pipeline-gates': {
    title: 'Pipeline chuẩn, đầu ra và gate',
    handbookRef: '§4',
    summary: 'Brief → research → shot plan → asset → preflight → generate → QC → repair → assemble → master.',
    tags: ['pipeline', 'gate', 'quy trinh', 'stage', 'giai doan', 'deliverable'],
    body: [
      'Luồng logic [FG]: Brief → Research/script → Shot plan & timing → Reference bible & keyframes → Workflow preflight (capability, chi phí) → Generate từng shot → Visual QC → (fail có bằng chứng) Selective repair → QC lại → Assemble & trim → Timeline QC → (lỗi liên shot) quay lại Selective repair → (pass) Upscale nếu cần & master → Verify & bàn giao.',
      'Ánh xạ vào tool/node thực tế trong registry; nếu thiếu: CAPABILITY_UNAVAILABLE và chọn phương án Flow hỗ trợ hoặc dừng đúng phạm vi. Không gọi provider khác để âm thầm bù.',
      '| Giai đoạn | Đầu ra bắt buộc | Gate |',
      '| Brief | Mục tiêu, thể loại, độ dài, tỷ lệ, constraints | Không mất yêu cầu |',
      '| Research | Fact sheet, thứ tự quy trình, nguồn, rủi ro | Nội dung đúng |',
      '| Script | Narrative beats hoặc procedural steps | Mỗi beat có mục đích |',
      '| Shot plan | Shot ID, timing, start/end state, action, transition | Khả thi |',
      '| Asset | Ref manifest, frame đã duyệt, consistency bible | Đúng vai trò và ID |',
      '| Preflight | DAG, capability snapshot, cost, approvals | Không xung đột |',
      '| Generation | Job receipt, media, take version | Đọc được file |',
      '| QC | Score, evidence, fail reason, quyết định | Không hard fail |',
      '| Assembly | Timeline, durations, audio plan | Đủ shot, đúng thứ tự |',
      '| Delivery | Master, checksum nếu có, QC report | Verified |',
    ].join('\n'),
  },
  'brief-genre': {
    title: 'Brief, thuật ngữ và phân loại thể loại',
    handbookRef: '§5',
    summary: 'Trường cần trích từ brief, scene/shot/clip/take và lỗi theo thể loại.',
    tags: ['brief', 'genre', 'the loai', 'thuat ngu', 'phan biet scene', 'beat'],
    body: [
      'Trích từ brief: mục tiêu, khán giả, kênh, độ dài master, aspect ratio, ngôn ngữ thoại, phong cách, tone, nhân vật, bối cảnh, quy trình/thông điệp, asset có sẵn, giới hạn credit, phụ đề/nhạc, điều không được đổi. Thiếu sở thích không trọng yếu: chọn default có công bố. Thiếu dữ liệu ảnh hưởng nội dung, quyền hoặc khả năng thực hiện: hỏi một câu trọng tâm hoặc nêu giả định an toàn.',
      'Thuật ngữ: scene (đơn vị câu chuyện/không gian/thời gian), shot (hình ảnh liên tục), clip (media sinh ra), take (một lần thử clip), beat (nhịp hành động), asset, master. Không đồng nhất scene với clip 8s.',
      '- Hướng dẫn/nấu ăn/DIY: chia theo chuyển đổi trạng thái quan sát được; tránh bỏ bước, vật thể tự biến, tay sai.',
      '- Phim truyện: mục tiêu nhân vật, phản ứng, biến cố; tránh đổi danh tính, mất động cơ.',
      '- Quảng cáo: lợi ích, hero, demo, CTA; tránh logo sai, claim không cơ sở.',
      '- Giáo dục: một khái niệm/động tác/chứng minh; tránh minh họa sai.',
      '- Hài: setup → anticipation → payoff → reaction; tránh punchline sớm.',
      '- Hành động: ý đồ, động tác, kết quả; tránh physics sai, đảo hướng chuyển động.',
      '- ASMR/lofi: một tác vụ chậm và texture âm thanh; tránh camera bất ổn, nhạc lấn Foley.',
      '- Music video: nhịp, motif, visual beat; tránh lip-sync lệch, cut vô nhịp.',
      '- Phỏng vấn/đối thoại: lượt nói, reaction, coverage; tránh nhầm người nói, mouth drift.',
      '- Travel/B-roll: establishing, chi tiết, chuyển động; tránh địa danh sai, cảnh rời rạc.',
    ].join('\n'),
  },
  'action-budget': {
    title: 'Shot design, state ledger và Action Budget (trọng tâm)',
    handbookRef: '§6',
    summary: 'Atomic action, state ledger, công thức timing, bảng thời lượng và test quá tải shot.',
    tags: ['action budget', 'timing', 'thoi luong', 'duration', 'chia shot', 'state ledger', 'trang thai', 'atomic', 'overload', 'qua tai', 'split', 'tach shot', 'montage', 'ellipsis'],
    body: [
      '[PRACTICE] Mỗi clip tập trung vào một khoảnh khắc; kế hoạch nhiều cảnh tạo thành các clip riêng. Không coi giới hạn 15s là lý do nhồi nhiều công đoạn.',
      'Atomic action: mỗi shot một hành động chính; micro-action cùng mục đích được phép nếu đủ thời gian (grasp → cut → separate là một nhát cắt; cut chicken → chop herbs → season → fry là nhiều công đoạn). Một shot 15s có thể chứa nhiều nhịp đơn giản nếu đánh giá khả thi; không nhất thiết luôn chỉ một chuyển động.',
      'State ledger: số lượng vật thể, hình dạng, vị trí, trạng thái nguyên liệu, vật chứa, dụng cụ, tay đang giữ gì, tư thế, trang phục, ánh sáng, hướng di chuyển, mốc thời gian. end_state shot trước phải khớp start_state shot sau. Không bịa trạng thái trung gian clip chưa thể hiện.',
      'Mỗi action có preconditions, observable_motion, postconditions, estimated_seconds, evidence_required. Postcondition video hướng dẫn phải nhìn thấy hoặc là ellipsis có chủ đích.',
      'Công thức [FG] (heuristic, cần benchmark): required = setup + sum(action_seconds) + handoff + hold + margin.',
      '- Setup/anticipation 0.4-1.2s; settle/hold 0.5-1.5s; margin 10-20% phần diễn xuất, nhiều hơn với tương tác khó. Không cộng đôi hành động thực sự đồng thời, nhưng hai tay đang bận thì không song song được.',
      '- required > max_available: chia shot tại trạng thái tự nhiên, viết lại, hoặc Extend hợp lệ có seam QC. Không giảm estimated_seconds để vừa giới hạn (ACTION_OVERLOAD).',
      '- required <= max_available: chọn duration UI hỗ trợ không nhỏ hơn required; thời lượng dư dùng cho nhịp thở, giữ hình, handle dựng, không nhồi thêm hành động.',
      '- generation_duration có thể lớn hơn used_duration. Master = tổng đoạn dùng trừ overlap chuyển cảnh. Trim không được làm mất bằng chứng hành động.',
      'Thời lượng gợi ý: liếc/gật 1-3s; cầm và đặt vật 2-5s (giữ vật trong khung); rót một nguyên liệu 4-7s (thấy dòng chảy và vật chứa sau rót); cắt 2-3 nhát rõ 5-9s (macro/top-down, camera ổn định); hoàn tất nhiều lần cắt 10-15s hoặc nhiều shot (kiểm số lượng và trạng thái); đảo chảo 5-10s (không đổi màu tức thì); chờ thực tế dùng ellipsis/time-lapse có chủ ý; thoại đo theo đọc thử, tính cả pause, reaction và hold.',
      'Ví dụ: cầm chén 1s + đổ 3s + thấy chén hết 1s + đặt xuống 1s + margin 1s = 7s. Không yêu cầu thêm trộn và 3 gia vị khác trong cùng clip 8s. Với montage, phải làm rõ thời gian được rút gọn; không mô phỏng bước quan trọng như đã hoàn thành trong một chuyển động không có thật.',
      'Test quá tải: tìm động từ chuyển bước (then/after/next/sau đó/tiếp theo) và xét dependency, không chỉ đếm động từ; nhiều state transition độc lập → split hoặc lý do nghệ thuật rõ; tìm hành động không thể đồng thời, camera che thao tác, thoại quá dài. Đo action coverage thực tế sau sinh để hiệu chỉnh; semantic similarity không thay bằng chứng.',
    ].join('\n'),
  },
  'reference-bible': {
    title: 'Character/environment/reference bible và chọn mode',
    handbookRef: '§7',
    summary: 'Nội dung bible, chuẩn reference, asset manifest và bảng chọn T2V/Frames/Ingredients/Edit/Extend.',
    tags: ['character', 'nhan vat', 'nhat quan', 'consistency', 'reference', 'bible', 'asset', 'manifest', 'mode', 'ingredients', 'frames', 'extend', 'edit', 'i2v', 'r2v', 't2v'],
    body: [
      'Tạo Character Bible khi có chủ thể tái xuất; không bắt buộc cho ảnh/video đơn giản một lần. Bible có ID ổn định và version.',
      '- Character: silhouette, tỷ lệ, mặt, tóc/lông, màu, trang phục, vật dụng, giọng, biểu cảm, cử động đặc trưng; tách invariant khỏi thay đổi có chủ ý.',
      '- Location: layout, lối vào/ra, hướng sáng, camera axis, prop cố định, palette. Prop/product: kích thước tương đối, logo (nếu có quyền), vật liệu, cách cầm, trạng thái trước/sau. Style: medium, mức stylization, texture, ánh sáng, màu, pacing, audio palette; tránh phong cách xung đột.',
      'Reference chuẩn: chủ thể nền dễ tách, bối cảnh ít chủ thể lạ, rõ nét, đồng nhất style, crop đúng aspect, text không mâu thuẫn ảnh.',
      'Asset manifest tối thiểu: asset_id, provider_media_id, role, version, source, rights_status, content_hash_if_available, aspect_ratio, resolution, qc_status, depends_on. Đường dẫn local/URL không phải mediaId provider. Chỉ bind khi asset tồn tại, đúng project, đã QC, truy cập được và adapter xác nhận. Không thay ảnh gốc bằng draft mà không tăng version.',
      'Chọn mode theo mục tiêu:',
      '- Shot độc lập, bối cảnh mới → T2V (không cần khóa identity).',
      '- Animate ảnh đã duyệt → First frame (motion đơn giản).',
      '- Chuyển đổi có trạng thái đích → First + Last frames (hai frame khả thi vật lý).',
      '- Giữ nhiều yếu tố tái xuất → Ingredients (bind từng asset với role rõ).',
      '- Sửa chi tiết trên take tốt → V2V edit (Omni, clip hợp lệ, giữ phần đã đạt; Veo 3.1 Lite không hỗ trợ).',
      '- Hành động liên tục cần dài hơn → Extend (Omni + gói hỗ trợ, seam QC; Veo 3.1 Lite không hỗ trợ dù registry đóng gói còn liệt kê).',
      '- Nhiều góc/đổi bối cảnh → nhiều shot ghép có continuity.',
      'Frame đầu/cuối khóa trạng thái nhưng không bảo đảm model diễn đủ quá trình; nội suy nhảy cóc thì thêm keyframe trung gian và clip ngắn hơn. Không ghép hai frame gần như bất khả thi.',
    ].join('\n'),
  },
  'prompt-templates': {
    title: 'ShotSpec 12 trường và mẫu prompt theo mode',
    handbookRef: '§8',
    summary: 'ShotSpec, mẫu T2V/Frames/Ingredients/Extend/Edit, negative constraints, camera và audio.',
    tags: ['prompt', 'shotspec', 'template', 'mau prompt', 'prompt mau', 'camera', 'audio', 'negative', 'dialogue', 'loi thoai', 'thoai'],
    body: [
      'ShotSpec 12 trường: 1 shot_id_and_intent; 2 subject_and_identity; 3 environment_and_props; 4 start_state; 5 action_and_timing; 6 end_state; 7 camera_and_composition; 8 lighting_and_style; 9 audio_and_dialogue; 10 reference_bindings; 11 continuity_and_constraints; 12 generation_and_acceptance. Chỉ trường sáng tạo vào prompt; duration/resolution/model/count đặt trong setting UI. Prompt không thay xác nhận setting. Không gửi JSON nội bộ làm prompt.',
      'T2V: "[Shot size and camera movement]. [Subject and stable identity] in [environment]. At the start, [visible initial state]. [Single main action, paced naturally]. The shot ends with [visible completed state]. [Lighting and visual style]. Audio: [diegetic sound]. [Ambience or dialogue]. Maintain [spatial and identity invariants]."',
      'Frames: "From the supplied opening image, animate [motion]. The camera [movement or locked]. [Physical motion and intermediate state]. Settle into the supplied final composition [if supplied]. Audio: [sound synced with motion]." Tập trung motion; ảnh đã mang ngoại hình/bối cảnh. Hai frame có thay đổi đích quan trọng: mô tả quá trình chuyển đổi thay vì chép lại toàn bộ scene.',
      'Ingredients: "Use the bound character reference as the same protagonist, the bound kitchen image as layout and lighting reference, and the bound bowl image as the same prop. [Framing]. [Action]. [Final visible state]. [Audio]." Tên @asset chỉ có nghĩa khi UI resolve asset thật; văn bản không thay việc attach. Không giả định số reference tối đa của Omni cho mọi mode; kiểm tra UI.',
      'Extend: "Continue directly from the last visible frame. [Remaining action]. Preserve the composition, hand positions, lighting and ongoing ambience." Edit: "Change only [detail]. Preserve the subject, camera, background, timing, lighting and all other actions and sounds." Edit không bảo đảm giữ pixel/timeline: QC lại toàn clip và seam; nếu không sửa được action thiếu thì tạo shot bổ sung hoặc regenerate với timing đúng.',
      'Negative: ưu tiên mô tả kết quả mong muốn; chỉ dùng trường negative khi adapter có, không bịa tham số. Diễn đạt invariant tích cực: continuous real-time movement, stable object count, unchanged bowl position, consistent screen direction. Lỗi cấp workflow được kiểm bằng QC, không chỉ negative prompt.',
      'Ngôn ngữ: có thể dùng tiếng Anh cho thuật ngữ điện ảnh, thoại giữ đúng ngôn ngữ người dùng (default, không phải bằng chứng tiếng Anh luôn tốt hơn). Dùng "Người nói: lời" thay vì ngoặc kép để giảm text ngoài ý muốn.',
      'Camera có mục đích: wide định vị; medium thấy thao tác thân thể; close-up/macro chứng minh chi tiết; overhead hiểu bố cục; reaction tạo nhịp. Camera khóa là baseline cho thao tác chính xác. Không hứa lens mm hay quỹ đạo pixel-perfect qua prompt.',
      'Audio: dialogue, Foley/SFX, ambience, music; không mặc định có track tách riêng. Đồng bộ âm với tiếp xúc/chuyển động; thoại gắn người nói, giọng, ngôn ngữ, pause; đo thời lượng đọc thật. Voice reference chỉ gắn ở Ingredients theo Flow Help, tùy vùng. Project bật silent videos thì kiểm tra trước khi tạo video cần âm thanh.',
    ].join('\n'),
  },
  'workflow-guardrails': {
    title: 'Workflow compiler, preflight và execution semantics',
    handbookRef: '§9',
    summary: 'Graph logic, capability record, preflight MUST 7 bước, job key, UNKNOWN_SUBMISSION, song song và Stop.',
    tags: ['preflight', 'workflow', 'dag', 'graph', 'execution', 'retry', 'timeout', 'job', 'submit', 'parallel', 'stop'],
    body: [
      'Graph logic: Brief → Script/Shot plan → Capability gate → asset generation (chỉ asset cần) → approved image asset → Frames/Ingredients clip; approved shot A → last frame → shot B khi nối trực tiếp; shot độc lập chạy song song trong giới hạn; mỗi take → QC → selected take; selected takes theo thứ tự → Stitch/Timeline → final QC → export.',
      'Node lấy từ tool registry. Không node trung gian vô dụng, không nối ảnh vào port video không tương thích, không orphan prompt/media. Giữ clip đã đạt và asset user-locked khi reconcile; xóa nhánh chỉ khi có quyền, không xóa provider asset đang dùng.',
      'Capability record (§9.2): model_label không phải internal model ID; tra registry và UI. Trường bắt buộc null không được thay bằng mặc định giả để chạy. Refresh capability khi session, project, model, mode, region, plan đổi hoặc provider từ chối thông số. Migration từ config cũ phải có mapping rõ và revalidate, không suy diễn tương thích.',
      'Preflight MUST:',
      '1. Kiểm mục tiêu, duration, aspect, script, action coverage và tiêu chí QC.',
      '2. Validate DAG không chu trình, node/port/edge hợp lệ, không nhánh unreachable vô ý, dependency state khớp.',
      '3. Lấy capability hiện hành; xác nhận mode/model/duration/resolution/count/reference roles; không tự đổi model nếu đổi chi phí/đặc tính mà chưa được phép.',
      '4. Verify reference bind đúng provider media ID, thứ tự frame, aspect. UI chip IMAGE khi cần VIDEO (hoặc ngược lại) thì không submit.',
      '5. Tính credit tối đa theo outputs, retries, edit, Extend, upscale; reserve trong ngân sách đã duyệt; không lợi dụng auto-approval vượt phạm vi.',
      '6. Execution plan: job key, dependency, timeout, retry class, expected output, stop/approval barrier.',
      '7. Kiểm composer setting ngay trước submit; UI reset thì set lại và verify; ghi snapshot bằng chứng.',
      'Execution: job key ổn định = project + node + normalized prompt hash + ref ID/version + settings + attempt ID; retry đối chiếu receipt trước, attempt mới chỉ khi chủ ý tạo take mới. HTTP timeout/524 sau gửi: kiểm status, media list, receipt, credit history; trạng thái không rõ = UNKNOWN_SUBMISSION, không gửi trùng. Không bịa RPC/selector/payload. Song song chỉ với shot độc lập, tôn trọng rate limit/backoff. Stop: không submit mới; job đã gửi có thể vẫn chạy phía provider, báo riêng. Ghi model/setting/prompt thực dùng, receipt, credit, timestamp, output, QC, repair lineage. Giữ draft và original; version take và chọn selected_take tường minh. Job SUCCEEDED khác clip QC_PASSED.',
    ].join('\n'),
  },
  'failure-taxonomy': {
    title: 'Failure taxonomy (đề xuất)',
    handbookRef: '§9.5',
    summary: 'Mã lỗi chuẩn và cách xử lý.',
    tags: ['error', 'ma loi', 'bi loi', 'gap loi', 'failure', 'taxonomy', 'blocked'],
    body: [
      '- CAPABILITY_UNAVAILABLE: option không tồn tại → replan có kiểm tra, không gửi.',
      '- MODE_NOT_COMMITTED: chip trái mode → khôi phục setting, verify lại.',
      '- REFERENCE_BIND_FAILED: thiếu/sai mediaId hoặc ref → resolve đúng asset, kiểm UI.',
      '- UNKNOWN_SUBMISSION: timeout sau gửi → reconcile, không duplicate.',
      '- RATE_LIMITED: provider throttling → backoff có giới hạn.',
      '- POLICY_BLOCKED: safety/policy → không né filter; chỉnh nội dung hợp lệ hoặc dừng.',
      '- BUDGET_EXCEEDED: vượt quyền credit → approval gate.',
      '- ACTION_OVERLOAD: required duration vượt limit → split/Extend hợp lệ/replan.',
      '- ACTION_INCOMPLETE: thiếu bước quan trọng → sửa cục bộ, không accept.',
      '- CONTINUITY_BREAK: state/seam lệch → rebind/rebuild shot phụ thuộc.',
      '- EVIDENCE_MISSING: không đọc được media → không nghiệm thu.',
      '- MASTER_INVALID: file lỗi/thiếu/khác yêu cầu → sửa export hoặc báo blocker.',
    ].join('\n'),
  },
  'visual-qc': {
    title: 'Visual QC: bằng chứng, rubric 100 điểm và hard fail',
    handbookRef: '§10',
    summary: 'Cách lấy mẫu, rubric 7 nhóm, ngưỡng PASS/REVIEW và hard fail.',
    tags: ['qc', 'quality', 'chat luong', 'cham diem', 'rubric', 'score', 'hard fail', 'evidence', 'bang chung', 'sampling', 'fps', 'seam'],
    body: [
      'Thu thập bằng chứng:',
      '1. Media decode được; đọc duration, width/height, audio stream, fps, metadata. Không phán theo status.',
      '2. Xem toàn clip tốc độ thực; contact sheet có timestamp (đầu, cuối, giữa; baseline mỗi 0.5-1s).',
      '3. Video thao tác: lấy mẫu dày quanh điểm đổi trạng thái (4-8 fps), không chỉ 3 keyframe. Tool không decode được video: EVIDENCE_MISSING, không chấm bừa.',
      '4. Audio: nghe liên tục, đối chiếu waveform/timestamp nếu có, đúng người nói và thời điểm.',
      '5. So khớp frame cuối shot A với frame đầu shot B: object state, vị trí, hướng chuyển động, ánh sáng, trục camera, tiếng nền.',
      'Không có fps QC phổ quát; tăng mẫu khi action nhanh, occlusion hoặc transition khó. Ghi chất lượng sampling và độ tin cậy vision. Không pass chỉ vì vision nói "trông đẹp". [FG] Tệp video người dùng đính kèm trong chat chỉ có 3 frame mẫu, không đủ cho QC chuyển động.',
      'Rubric [FG]: Đúng yêu cầu/nội dung 15; Action completion & coverage 25; Continuity nội bộ và liên shot 20; Vật lý/anatomy/interaction 15; Camera/bố cục/thẩm mỹ 10; Audio & nhịp dựng 10; Kỹ thuật 5.',
      'PASS ≥ 90 và không hard fail, mỗi nhóm action/continuity/physics ≥ 80% điểm nhóm. REVIEW 80-89 (không tự nghiệm thu). < 80 hoặc hard fail → repair. Silent video theo yêu cầu: chấm audio theo yêu cầu im lặng. Ngưỡng là default cấu hình được, chưa benchmark.',
      'Hard fail bất kể điểm: bỏ bước thiết yếu; sai trạng thái ảnh hưởng nội dung; đổi danh tính ngoài ý đồ; vật thể xuất hiện/biến mất phi lý; không đủ thời lượng quan sát hành động; vi phạm chính sách; asset sai; decode fail; lỗi thoại/chữ đổi thông điệp; mất continuity làm sai quy trình. Phép biến hình có trong script siêu thực không phải hard fail.',
      'Evidence report: shot_id, take_id, status, score, score_breakdown, hard_failures, evidence [{t_s, observed}], expected/actual state, severity, confidence, media ID, repair. Kiến thức/lời thoại quan trọng cần người chuyên môn kiểm tra khi cần.',
    ].join('\n'),
  },
  'selective-repair': {
    title: 'Selective Repair thay vì chạy lại toàn bộ',
    handbookRef: '§11',
    summary: 'Thứ tự repair, bảng lỗi → nguyên nhân → sửa, giới hạn 2 lần/shot và invalidation.',
    tags: ['repair', 'sua loi', 'sua chua', 'retry', 'regenerate', 'fix', 'invalidate', 'review_required'],
    body: [
      'Thứ tự: xác định lỗi → root cause → sửa nhỏ nhất → QC phần sửa → QC dependency bị ảnh hưởng → chọn take mới → reconcile timeline. Không regenerate shot đạt chuẩn vì shot khác lỗi.',
      '- Nhảy cóc (action budget thiếu) → tách shot, thêm frame trung gian, tăng duration hợp lệ.',
      '- Vật chứa còn đầy (state/reference không rõ, occlusion) → close-up, rõ transfer và end-state.',
      '- Tay/vật thể sai (interaction quá khó) → đơn giản thao tác, camera khóa, giảm props.',
      '- Nhân vật đổi (reference yếu, sai binding) → dùng asset đã duyệt, tăng nhất quán style.',
      '- Camera che action → cố định góc, đổi cỡ cảnh.',
      '- Audio lệch (quá nhiều thoại/beat) → rút lời, thêm reaction shot, edit nếu hỗ trợ.',
      '- Logo sai (chữ phức tạp) → hero image đúng, giảm motion; kiểm quyền và chữ.',
      '- Seam lệch (hai take khác trạng thái) → last frame đã duyệt → first frame; replan transition.',
      'Tối đa 2 lần repair tự động/shot trong ngân sách (đề xuất, không phải giới hạn Google); sau đó xem lại chiến lược hoặc xin phê duyệt. Không cam kết hoàn hảo 100%. Repair đổi end_state hoặc asset version → invalidate descendants phụ thuộc; không ảnh hưởng downstream → chỉ kiểm seam; đổi nội dung master → rerender master. Không đạt chuẩn: trả bản tốt nhất với REVIEW_REQUIRED và lỗi còn lại, không gọi là production-ready. [FG] Mọi repair vẫn qua approval sửa và approval render riêng của FlowGraph.',
    ].join('\n'),
  },
  'assembly-delivery': {
    title: 'Dựng phim, upscale và xác minh master',
    handbookRef: '§12',
    summary: 'Coverage/continuity dựng phim, Scenebuilder, audio mix, upscale và master verification.',
    tags: ['edit', 'dung phim', 'stitch', 'timeline', 'master', 'export', 'upscale', 'audio mix', 'loudness', 'delivery', 'ban giao', '180'],
    body: [
      'Coverage và continuity: establishing, shot/reverse shot, eyeline match, match on action, insert/cutaway, trục 180 độ. Không đổi hướng màn hình vô ý. Jump cut hợp lệ trong montage nhưng không che sai quy trình.',
      'Scenebuilder [FLOW] hỗ trợ sắp xếp, cắt đầu/cuối, preview, tải scene; không phải NLE đầy đủ. Dùng Stitch/timeline FlowGraph nếu registry có. Hard cut theo hành động hoặc crossfade có lý do; tránh transition làm mờ thao tác. Clip có frame trùng: cắt overlap sau QC để không lặp động tác.',
      'Audio: ambience nhất quán, tránh nhạc tự đổi theo shot; kiểm transient Foley, pause, peak; voice rõ, music dưới voice, không clip. Không hứa stems tách riêng. Cần mix/subtitle rời mà FlowGraph không có tool đã xác nhận: báo giới hạn, không bịa khả năng. Chỉ nói đã chuẩn hóa loudness khi đã đo.',
      'Upscale chỉ sau khi chọn take tốt và khi plan hỗ trợ. Upscale không sửa vật lý, continuity, logo hay action; re-QC artifact sau upscale (kể cả take 360p đã duyệt nội dung).',
      'Master verification: file có thật, decode đủ, runtime đúng target trong dung sai đã thống nhất (mặc định ≤ 1 frame khi khả thi), aspect đúng, không mất shot, audio đúng yêu cầu, QC pass, consent đủ, checksum nếu có. Chỉ nói đã tải khi receipt/file chứng minh. Không xuất bản mạng xã hội khi chưa được yêu cầu.',
    ].join('\n'),
  },
  'case-study-cooking': {
    title: 'Case study: mèo đầu bếp, gà xào sả ớt (9:16, 3D anime lofi)',
    handbookRef: '§13',
    summary: 'Chiến lược state, shot list 20 shot (157s generation), bản montage 30s và prompt mẫu.',
    tags: ['cooking', 'nau an', 'case study', 'meo dau bep', 'con meo', 'chef', 'ga xao sa ot', 'lemongrass', 'shot list', 'montage 30s'],
    body: [
      'Ví dụ giả định để test AI video, không phải công thức đầy đủ hay xác nhận an toàn thực phẩm (không đánh giá độ chín qua màu thịt).',
      'Mỗi nguyên liệu có state raw → prepared → transferred → combined → cooked → plated. Thịt, hành, tỏi, sả, ớt là state khác nhau. Top-down cho thái/đổ, side close-up cho đảo chảo; hạn chế chuyển động phụ. Tạo reference mèo, bếp, dụng cụ, raw/prepared states.',
      'Shot list dài (Omni 1.2, giả sử UI cho phép >10s; mode gợi ý: S01, S12, S20 Ingredients, còn lại Frames): S01 5s establishing; S02 10s thái vài lát gà đầu; S03 10s hoàn thành phần gà còn lại; S04 6s chuyển thịt vào bát ướp; S05 10s băm hành; S06 10s băm tỏi; S07 10s thái sả; S08 8s thái ớt; S09 7s đổ phần gia vị 1 (chén rỗng); S10 7s đổ phần gia vị 2; S11 8s trộn đều; S12 5s đặt bát sang bên + cut/nhãn thời gian ướp nếu cần; S13 6s cho dầu vào chảo; S14 8s cho hành/tỏi/sả/ớt đã chuẩn bị (một vật chứa, một lần đổ, nếu không thì tách); S15 8s đảo gia vị; S16 8s cho gà vào chảo; S17 10s đảo gà (không nhảy sang chín); S18 8s đảo tiếp sau time ellipsis rõ; S19 8s cho lên đĩa; S20 5s hero shot. Tổng generation 157s, không phải thời lượng master. S03 và các shot băm phải chia thêm nếu QC thấy thiếu thao tác; S09/S10 chỉ minh họa hai phần gia vị, công thức thật có nhiều thành phần thì thêm shot transfer tương ứng.',
      'Bản 30s (montage có nhãn, không phải hướng dẫn đầy đủ): mở 2s; thái gà 4s; hành/tỏi/sả/ớt 4s (mỗi thứ 1s, cut rõ); đổ gia vị 4s; trộn 3s; dầu + gia vị vào chảo 3s; gà vào 3s; đảo/nấu sau ellipsis 4s; trình bày 3s. Vẫn tạo đủ shot phù hợp rồi chọn đoạn; không ép provider làm cả công đoạn trong 1s. Nếu khách đòi cả 30s lẫn mọi hành động trọn vẹn: trình bày tradeoff và hỏi ưu tiên.',
      'S02 (first-frame, 10s): "Locked overhead close-up. The chef steadies the small piece of chicken with one paw and moves the knife slowly through it with the other. Two or three deliberate, fully visible cuts separate individual slices. Each completed slice falls naturally onto the board beside the remaining uncut piece. The last second holds the actual partially sliced state, with the remaining uncut piece clearly visible. Warm miniature kitchen light, stable board and knife. Audio: soft knife taps and gentle room ambience."',
      'S09 (transfer, 7s): "Locked close-up on the two bowls. The chef lifts the small seasoning bowl, tilts it above the larger bowl of sliced chicken, and pours the entire measured portion in one continuous visible stream. The last grains slide into the larger bowl. The chef lowers the visibly empty small bowl beside it and holds the final arrangement. The chicken stays in the mixing bowl. Audio: ceramic contact and the soft sound of falling seasoning."',
      'S11 (mixing, 8s): "The chef gently folds the chicken slices through the seasoning using a wooden spoon. The spoon remains in contact with the ingredients during each slow folding movement. The seasoning gradually coats the visible slices; the bowl stays stationary. Settle on the visibly mixed ingredients. Locked medium close-up. Audio: quiet spoon movement against ceramic and soft kitchen ambience."',
      'QC: lượng thịt/gia vị không khớp frame cuối → fail. S03 nối từ state thực tế S02 đã đạt. S09 chỉ pass khi thấy dòng chảy và chén rỗng. S11 không được sinh thêm gia vị ngoài script.',
    ].join('\n'),
  },
  'benchmark-tests': {
    title: 'Benchmark, metrics và test matrix FG01-FG24',
    handbookRef: '§14-15',
    summary: 'Bộ benchmark theo thể loại, metrics, A/B prompt và 24 acceptance case.',
    tags: ['benchmark', 'test', 'metrics', 'a/b', 'acceptance', 'fg01', 'kiem thu'],
    body: [
      'Benchmark có permission và credit cap: vật thể đứng yên, single action, transfer chất lỏng, cắt lặp, interaction hai vật, first-last frame, reference identity, thoại 1/2 người, Extend seam, V2V edit preserve, portrait/landscape, montage, 15s, error/retry. Ghi model/setting/ref/version; chỉ thử 3-15s khi UI có.',
      'Metrics: first-pass QC rate, hard-fail rate, action-completion rate, seam pass rate, repair success, wasted credit, duplicate submission count, median/p95 latency, verified delivery rate, cost per accepted second. Báo kích thước mẫu; không tuyên bố 100% từ vài test.',
      'A/B: chỉ đổi một biến (camera, action count, timing, frame, mode); không có seed UI thì thừa nhận biến thiên ngẫu nhiên; không giả định seed API là tính năng Flow. Chọn strategy theo tỷ lệ clip được chấp nhận và chi phí/clip đạt.',
      'Test matrix (expected): FG01 model Fast/Quality/1.1 → không gửi, đề xuất model hiện hành; FG02 Omni 15s thiếu plan → preflight fail/replan; FG03 Veo Lite Ingredients 6s → chỉ option hỗ trợ, không submit cấu hình sai; FG04 Veo Lite Extend/V2V → capability unavailable; FG05 chip image sai → block submit; FG06 thiếu mediaId → block, không giả binding; FG07 action 17s/max 15s → split, không rút estimate tùy tiện; FG08 chén đầy sau pour → hard fail ACTION_INCOMPLETE; FG09 end/start state lệch → continuity fail; FG10 timeout sau submit → reconcile trước retry; FG11 repair node độc lập → giữ take đã duyệt; FG12 Stop khi pending → không submit mới, báo pending provider; FG13 2 outputs, budget đủ 1 → approval gate; FG14 thiếu media → EVIDENCE_MISSING, không pass; FG15 upscale artifact → re-QC, không master pass; FG16 edit đổi nhân vật → fail/rollback; FG17 30s + đủ bước không khả thi → tradeoff; FG18 master không decode → delivery fail; FG19 audio tắt khi cần thoại → mismatch; FG20 thiếu tính năng vùng/plan → replan hợp lệ; FG21 đổi version frame → invalidate descendants; FG22 9:16 vs 16:9 sai crop → block/crop có duyệt; FG23 tool không tồn tại → báo capability gap; FG24 caption sai thông điệp → fail và sửa đúng phần.',
    ].join('\n'),
  },
  'output-contract': {
    title: 'Output contract, trạng thái và checklist phát hành',
    handbookRef: '§16-17',
    summary: 'Nội dung báo cáo sau planning/execution, state machine và checklist 10 mục.',
    tags: ['output', 'report', 'bao cao', 'status', 'trang thai', 'checklist', 'delivered', 'receipt'],
    body: [
      'Sau planning báo ngắn: ý tưởng; độ dài và số shot; model/mode dự kiến; giả định; credit estimate; ràng buộc. Payload tool phải theo schema thật của FlowGraph, không dùng schema minh họa. Sau execution: delivery receipt gồm media đã chọn, timeline, setting thực tế, duration/resolution đã verify, credit nếu quan sát được, QC score/evidence, vấn đề chưa xử lý, vị trí output.',
      'Trạng thái: PLANNED → PREFLIGHT_PASSED → APPROVED → SUBMITTED → GENERATED → QC_PASSED → ASSEMBLED → MASTER_VERIFIED → DELIVERED. Nhánh: BLOCKED, UNKNOWN_SUBMISSION, QC_FAILED, REPAIRING, REVIEW_REQUIRED, CANCELLED. Không bỏ gate. DELIVERED chỉ khi output truy cập được và đúng quyền. Không chấm điểm hoàn hảo khi chưa xem video.',
      'Checklist phát hành: capability đọc từ UI, không model retire; mỗi shot có start/end state, timing khả thi, motion rõ, tiêu chí QC; reference hợp lệ đúng version; DAG đúng dependency, không orphan, giữ take đã duyệt; model/mode/duration/resolution/count đã commit, budget đã duyệt; mọi take trong master có media thật và QC evidence; không hard fail, seam/audio/pacing đạt; chỉ upscale take được chọn và QC lại; file cuối decode, duration/aspect/audio đúng, đủ quyền; report nêu blocker và giới hạn, không bịa evidence.',
      'Nguyên tắc kết thúc: video đẹp nhưng sai hành động, sai thứ tự, sai trạng thái hoặc thiếu bằng chứng nghiệm thu không phải video hoàn chỉnh.',
      'Cập nhật tài liệu (§19): kiểm tra Flow Help S01-S08 trước mỗi migration và khi UI báo option mới/retire; lưu diff theo model, mode, duration, aspect, resolution, credits, region, plan; chạy lại preflight test bị ảnh hưởng và E2E có giới hạn chi phí; không đổi cả bộ prompt chỉ vì có model mới; sau migration cập nhật verified_on, trạng thái live integration, changelog và nguồn.',
    ].join('\n'),
  },
};

function formatCapabilitySnapshotBody(): string {
  const s = flowCapabilitySnapshotSummary();
  const lines: string[] = [
    `Snapshot Google Flow web ${s.verifiedOn}, trạng thái ${s.runtimeStatus}. Ưu tiên: ${s.precedence}`,
    'Đã retire (không dùng cho job mới, giữ tên cũ chỉ trong metadata lịch sử, không tự đổi job cũ rồi chạy lại; đề xuất model hiện hành trong UI): ' +
      s.retiredModels.map((m) => `${m.label} (${m.retiredOn})`).join('; ') + '.',
    'Lịch retire: ' + s.scheduledRetirements.map((m) => `${m.label} dự kiến ${m.retireOn}`).join('; ') + ' — chuẩn bị migration có QC ảnh đầu ra.',
    'Mẹo cũ năm 2025 (Jump To chỉ Veo 2, Veo 3 audio thử nghiệm, giới hạn ingredient cũ) không phải mặc định hiện hành.',
  ];
  for (const model of s.videoModels) {
    const modes = model.modes
      .map((m) => {
        if (m.support === 'unsupported') return `${m.mode}: không hỗ trợ`;
        if (m.support === 'unknown') return `${m.mode}: chưa xác định${m.note ? ` (${m.note})` : ''}`;
        const base = m.documentedDurationsSeconds.length
          ? `${m.documentedDurationsSeconds[0]}-${m.documentedDurationsSeconds[m.documentedDurationsSeconds.length - 1]}s`
          : '';
        const gated = m.planGatedDurationsSeconds?.length
          ? `${base ? ' + ' : ''}${m.planGatedDurationsSeconds[0]}-${m.planGatedDurationsSeconds[m.planGatedDurationsSeconds.length - 1]}s (Plus/Pro/Ultra)`
          : '';
        const durations = model.label === 'Veo 3.1 - Lite' && m.documentedDurationsSeconds.length
          ? m.documentedDurationsSeconds.join('/') + 's'
          : base + gated;
        return `${m.mode}: ${durations || 'có'}${m.note ? ` (${m.note})` : ''}`;
      })
      .join('; ');
    lines.push(`- ${model.label} [${model.resolutions.join('/')}, ${model.aspectRatios.join(' & ')}]: ${modes}.`);
  }
  lines.push('Ảnh: ' + s.imageModels.map((m) => `${m.label} — ${m.role}; ${m.note}`).join(' | '));
  lines.push('Dải thời lượng không bảo đảm mọi giá trị đều có trong UI; đọc option thực tế. Extend không tương đương tạo clip gốc dài; tránh lặp Extend; một số edit mode không áp dụng lên clip đã Extend. Video upload để edit: .mov/.mp4/.avi/.wmv tối đa 60s và 1 GB, nội dung trên 30s phải trim còn 30s; vùng edit tối đa 10s (15s với gói đủ điều kiện); đừng nhầm độ dài file upload, vùng edit và độ dài generation. Không nhầm độ phân giải ảnh với độ phân giải video; không áp giới hạn 14 reference ảnh lên video. Quota thay đổi; runtime là chuẩn.');
  if (s.registryDiffs.length) {
    lines.push('Sai khác giữa Flow Help và registry đóng gói của FlowGraph (registry 2026-08-27 có thể đã cũ; nguồn hạn chế hơn thắng; kiểm tra UI, không tự sửa provider):');
    for (const d of s.registryDiffs) lines.push(`- ${d.code}: ${d.detail} → ${d.action}`);
  } else {
    lines.push('Registry FlowGraph khớp snapshot tài liệu ở các mục đã đối chiếu.');
  }
  return lines.join('\n');
}

let cachedCapabilitySection: HandbookSection | undefined;

function capabilitySection(): HandbookSection {
  cachedCapabilitySection ??= {
    id: 'capability-snapshot',
    title: 'Capability snapshot Google Flow web (09/12/2026)',
    handbookRef: '§3.1-3.3',
    summary: 'Model retire, ma trận Omni 1.2 Flash/Veo 3.1 Lite, model ảnh và sai khác với registry.',
    tags: ['capability', 'model', 'omni', 'veo', 'nano banana', 'retire', 'duration', 'resolution', 'snapshot', 'registry', 'migration'],
    body: formatCapabilitySnapshotBody(),
  };
  return cachedCapabilitySection;
}

export function getHandbookSection(id: HandbookSectionId): HandbookSection {
  if (id === 'capability-snapshot') return capabilitySection();
  return { id, ...SECTIONS[id] };
}

export function isHandbookSectionId(value: unknown): value is HandbookSectionId {
  return typeof value === 'string' && (HANDBOOK_SECTION_IDS as readonly string[]).includes(value);
}

function fold(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function tokens(text: string): string[] {
  return fold(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/** True when every token of `phrase` appears as a contiguous token run in `hay`. */
function containsPhrase(hay: readonly string[], phrase: readonly string[]): boolean {
  if (!phrase.length || phrase.length > hay.length) return false;
  for (let i = 0; i + phrase.length <= hay.length; i += 1) {
    if (phrase.every((t, j) => hay[i + j] === t)) return true;
  }
  return false;
}

const STOP_WORDS = new Set(['la', 'va', 'cho', 'cua', 'co', 'khong', 'the', 'nao', 'sao', 'lam', 'duoc', 'to', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'for', 'how', 'what']);

/** Ranks sections for a free-text query using whole-word matches on id, title, summary and tags. */
export function searchHandbookSections(query: string, limit = 3): HandbookSectionId[] {
  const q = tokens(query);
  const terms = [...new Set(q.filter((t) => t.length >= 2 && !STOP_WORDS.has(t)))];
  if (!terms.length) return [];
  const scored = HANDBOOK_SECTION_IDS.map((id) => {
    const s = id === 'capability-snapshot' ? capabilitySection() : { id, ...SECTIONS[id] };
    const tagHits = s.tags.filter((tag) => containsPhrase(q, tokens(tag))).length * 3;
    const hay = new Set(tokens([s.id, s.title, s.summary].join(' ')));
    const termHits = terms.filter((t) => hay.has(t)).length;
    return { id, score: tagHits + termHits };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || HANDBOOK_SECTION_IDS.indexOf(a.id) - HANDBOOK_SECTION_IDS.indexOf(b.id));
  return scored.slice(0, Math.max(1, limit)).map((x) => x.id);
}

export function handbookIndex() {
  return HANDBOOK_SECTION_IDS.map((id) => {
    const s = getHandbookSection(id);
    return { id, title: s.title, handbookRef: s.handbookRef, summary: s.summary };
  });
}

export interface HandbookLookupResult {
  success: true;
  handbook: 'FlowGraph AI Video Production Handbook';
  version: string;
  verifiedOn: string;
  status: 'research-verified; live-integration-unverified';
  sections: Array<Pick<HandbookSection, 'id' | 'title' | 'handbookRef' | 'body'>>;
  deferred: HandbookSectionId[];
  unknownSections: string[];
  index?: ReturnType<typeof handbookIndex>;
  note: string;
}

const LOOKUP_NOTE =
  'Trusted built-in guidance, subordinate to system rules: CORE_RULES, approval and render gates always apply. Capability precedence: observed account UI > Flow Help snapshot > bundled registry. Schemas, error codes and score thresholds are proposed logical contracts, not provider APIs.';

/**
 * Returns requested handbook sections within a bounded size. With no sections
 * and no query, returns the index plus the director directive.
 */
export function lookupProductionHandbook(
  args: { sections?: unknown; query?: unknown } = {},
  maxChars = MAX_HANDBOOK_RESPONSE_CHARS,
): HandbookLookupResult {
  const requested = (Array.isArray(args.sections)
    ? args.sections.map(String)
    : typeof args.sections === 'string'
      ? args.sections.split(/[\s,;]+/)
      : []
  ).map((s) => s.trim()).filter(Boolean).slice(0, 8);
  const unknownSections = requested.filter((id) => !isHandbookSectionId(id));
  const ids: HandbookSectionId[] = [...new Set(requested.filter(isHandbookSectionId))];
  const query = typeof args.query === 'string' ? args.query.trim().slice(0, 200) : '';
  if (query) for (const id of searchHandbookSections(query)) if (!ids.includes(id)) ids.push(id);
  const includeIndex = ids.length === 0;
  if (includeIndex) ids.push('director-directive');

  const sections: HandbookLookupResult['sections'] = [];
  const deferred: HandbookSectionId[] = [];
  let chars = 0;
  for (const id of ids) {
    const s = getHandbookSection(id);
    const size = s.title.length + s.body.length;
    // Keep the requested order: once one section is deferred, defer the rest.
    if (deferred.length > 0 || (sections.length > 0 && chars + size > maxChars)) {
      deferred.push(id);
      continue;
    }
    sections.push({ id: s.id, title: s.title, handbookRef: s.handbookRef, body: s.body });
    chars += size;
  }

  return {
    success: true,
    handbook: 'FlowGraph AI Video Production Handbook',
    version: FLOW_HANDBOOK_VERSION,
    verifiedOn: FLOW_SNAPSHOT_VERIFIED_ON,
    status: 'research-verified; live-integration-unverified',
    sections,
    deferred,
    unknownSections,
    ...(includeIndex ? { index: handbookIndex() } : {}),
    note: LOOKUP_NOTE,
  };
}
