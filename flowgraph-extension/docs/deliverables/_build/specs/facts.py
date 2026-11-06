"""Project facts shared by all documents (bilingual).

Sources: flowgraph-extension/package.json, public/manifest.json, README.md,
src/ (runtime, executors, bridge, ui), docs/ and evidence/. Parent-folder
material (E:/Flow_veo/docs, .ai) is used only for history/timeline.
"""
from specs.common import L, pick


def t(vi, en):
    return (vi, en)


GLOSSARY = [
    ('FlowGraph / FGE', t('Tên sản phẩm: tiện ích Chrome dựng workflow trực quan cho Google Flow', 'Product name: Chrome extension for visual Google Flow workflows')),
    ('Google Flow', t('Nền tảng tạo ảnh/video AI của Google (labs.google/fx, flow.google.com)', 'Google AI image/video creation platform (labs.google/fx, flow.google.com)')),
    ('Veo', t('Họ mô hình tạo video của Google dùng trong Flow', 'Google video generation model family used by Flow')),
    ('Nano Banana / Imagen', t('Mô hình tạo ảnh dùng trong Flow', 'Image generation models used by Flow')),
    ('MV3', t('Chrome Extension Manifest V3', 'Chrome Extension Manifest V3')),
    ('SW', t('Service Worker – tiến trình nền của extension MV3', 'Service Worker – background process of an MV3 extension')),
    ('CS', t('Content Script – script chạy trong trang Google Flow', 'Content Script – script running in the Google Flow page')),
    ('DAG', t('Directed Acyclic Graph – đồ thị có hướng không chu trình', 'Directed Acyclic Graph')),
    ('Node / Port / Edge', t('Đơn vị xử lý / cổng vào-ra có kiểu / kết nối giữa hai cổng', 'Processing unit / typed input-output port / connection between ports')),
    ('Executor', t('Lớp thực thi runtime cho một loại node', 'Runtime implementation for one node kind')),
    ('MediaRef', t('Tham chiếu media an toàn (mediaId, projectId, loại) truyền giữa node', 'Safe media reference (mediaId, projectId, type) passed between nodes')),
    ('Project Gate', t('Cổng khóa canvas cho đến khi xác minh tài khoản, Flow và dự án', 'Gate that locks the canvas until account, Flow and project are verified')),
    ('T2I / T2V / I2V', t('Text-to-Image / Text-to-Video / Image-to-Video', 'Text-to-Image / Text-to-Video / Image-to-Video')),
    ('RUNTIME_VERIFIED / PARTIAL', t('Đã kiểm chứng chạy thật / mới hỗ trợ một phần', 'Verified with real runs / only partially supported')),
    ('AI Gateway', t('Endpoint tương thích OpenAI/Gemini do người dùng cấu hình để cải thiện prompt', 'User-configured OpenAI/Gemini-compatible endpoint for prompt enhancement')),
    ('AI Director', t('Trợ lý AI trong Studio đề xuất và chỉnh sửa workflow', 'In-Studio AI assistant that proposes and edits workflows')),
    ('CDP', t('Chrome DevTools Protocol (chrome.debugger)', 'Chrome DevTools Protocol (chrome.debugger)')),
    ('reCAPTCHA', t('Cơ chế chống bot của Google; FlowGraph không vượt qua', 'Google anti-bot mechanism; FlowGraph never bypasses it')),
]


def glossary(lang, n=None):
    rows = [[k, pick(v, lang)] for k, v in GLOSSARY]
    return rows[:n] if n else rows


def references(lang):
    return [pick(x, lang) for x in [
        t('FlowGraph README – flowgraph-extension/README.md', 'FlowGraph README – flowgraph-extension/README.md'),
        t('FlowGraph Extension Proposal – docs/FLOWGRAPH_EXTENSION_PROPOSAL.md', 'FlowGraph Extension Proposal – docs/FLOWGRAPH_EXTENSION_PROPOSAL.md'),
        t('Architecture Driver – docs/FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md', 'Architecture Driver – docs/FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md'),
        t('Google Flow API Reference – docs/GOOGLE_FLOW_API_REFERENCE.md và docs/01–11', 'Google Flow API Reference – docs/GOOGLE_FLOW_API_REFERENCE.md and docs/01–11'),
        t('Chrome Extensions Manifest V3 – developer.chrome.com/docs/extensions', 'Chrome Extensions Manifest V3 – developer.chrome.com/docs/extensions'),
        t('React Flow (@xyflow/react) – reactflow.dev', 'React Flow (@xyflow/react) – reactflow.dev'),
    ]]


def tech_layers(lang):
    return [[pick(a, lang), pick(b, lang), pick(c, lang)] for a, b, c in [
        (t('Giao diện', 'Presentation'), 'React 18.3, TypeScript 5.x, @xyflow/react 12.8, lucide-react', t('Studio toàn trang và Side Panel; canvas node, inspector, mẫu, log.', 'Full-page Studio and Side Panel; node canvas, inspector, templates, logs.')),
        (t('Runtime workflow', 'Workflow runtime'), t('TypeScript (src/runtime)', 'TypeScript (src/runtime)'), t('Kiểm tra đồ thị, lập kế hoạch topo, executor, cache, retry, polling, hủy.', 'Validation, topological planning, executors, cache, retry, polling, cancel.')),
        (t('Tích hợp trình duyệt', 'Browser integration'), t('Chrome MV3: service worker, content script, sidePanel, scripting, downloads, debugger', 'Chrome MV3: service worker, content script, sidePanel, scripting, downloads, debugger'), t('Typed bridge giữa UI ↔ SW ↔ trang Google Flow.', 'Typed bridge between UI ↔ SW ↔ Google Flow page.')),
        (t('Nhà cung cấp AI', 'AI providers'), t('Google Flow (Veo, Nano Banana); AI Gateway tương thích OpenAI/Gemini', 'Google Flow (Veo, Nano Banana); OpenAI/Gemini-compatible AI Gateway'), t('Tạo ảnh/video; cải thiện prompt và trợ lý AI Director.', 'Image/video generation; prompt enhancement and AI Director.')),
        (t('Xử lý media', 'Media processing'), 'WebCodecs + mediabunny 1.65.0', t('Ghép video offline trong trình duyệt (Video Concat).', 'Offline in-browser video concatenation (Video Concat).')),
        (t('Lưu trữ', 'Persistence'), 'chrome.storage.local / session, IndexedDB', t('Workflow, ràng buộc dự án, lịch sử chạy, cài đặt; không có DBMS riêng.', 'Workflows, project binding, run history, settings; no standalone DBMS.')),
        (t('Build & kiểm thử', 'Build & test'), 'Vite 6, esbuild 0.25, Vitest 2, happy-dom, Testing Library, ESLint 9, Prettier', t('Build đa entry, bundle service worker, kiểm thử đơn vị offline.', 'Multi-entry build, service-worker bundle, offline unit tests.')),
    ]]


def proposal_plan(lang):
    return [[pick(c, lang) for c in r] for r in [
        ['08/2026', 'CS1', t('Nghiên cứu Google Flow API', 'Google Flow API research'), t('Thu thập bằng chứng endpoint, enum, lỗi\nXác định luồng tạo media\nViết API reference', 'Collect endpoint, enum and error evidence\nIdentify media generation flows\nWrite the API reference')],
        [t('09/2026 (tuần 1–2)', '09/2026 (wk 1–2)'), 'CS1', t('Proposal, Architecture Driver', 'Proposal, Architecture Driver'), t('Phân tích vấn đề, mục tiêu\nChọn kiến trúc MV3 + adapter\nXác định MVP', 'Problem and objective analysis\nChoose MV3 + adapter architecture\nDefine the MVP')],
        [t('09/2026 (tuần 2–3)', '09/2026 (wk 2–3)'), 'CS1–2', t('Project Gate, Studio cơ bản', 'Project Gate, basic Studio'), t('Phát hiện tài khoản/dự án\nCanvas React Flow\nBảng node và inspector', 'Account/project detection\nReact Flow canvas\nNode palette and inspector')],
        [t('09/2026 (tuần 3–4)', '09/2026 (wk 3–4)'), 'CS2', t('Runtime lõi', 'Runtime core'), t('GraphValidator, lập kế hoạch\nTypedValue, MediaRef\nT2I chạy thật', 'GraphValidator, planning\nTyped values, MediaRef\nReal T2I run')],
        [t('10/2026 (tuần 1–2)', '10/2026 (wk 1–2)'), 'CS2–3', t('Pipeline V1', 'V1 pipeline'), t('I2V gắn media chính xác\nDownload/Preview\nCache, retry, lịch sử chạy', 'Exact-media I2V\nDownload/Preview\nCache, retry, run history')],
        [t('10/2026 (tuần 3–4)', '10/2026 (wk 3–4)'), 'CS3', t('Node mở rộng, UI/UX', 'Extended nodes, UI/UX'), t('T2V, interpolation, reference, extend\nAudit UI/UX\nMẫu workflow', 'T2V, interpolation, reference, extend\nUI/UX audit\nWorkflow templates')],
        [t('11/2026 (tuần 1)', '11/2026 (wk 1)'), 'CS4', t('Bảo mật, Video Concat, tài liệu', 'Security, Video Concat, documents'), t('Bỏ API key nhúng sẵn\nGhép video offline (R24)\nBộ tài liệu dự án', 'Remove baked-in API key\nOffline video concat (R24)\nProject document set')],
        [t('11–12/2026', '11–12/2026'), 'CS4–5', t('Film layer, ổn định', 'Film layer, hardening'), t('Workflow nhiều cảnh\nLưu/khôi phục cảnh\nXuất bản chuyên nghiệp', 'Multi-scene workflows\nScene persistence\nProfessional export')],
        [t('Kết thúc (dự kiến)', 'Close-out (planned)'), 'CS5', t('Nghiệm thu, báo cáo', 'Acceptance, report'), t('Kiểm thử hồi quy toàn bộ\nDemo với Google Flow thật\nBáo cáo tổng kết', 'Full regression\nLive Google Flow demo\nFinal report')],
    ]]


def business_reqs():
    return [
        ['BR-01', t('Chỉ cho phép thiết kế/chạy workflow khi đã xác minh tài khoản, Google Flow và dự án đang hoạt động (Project Gate).', 'Allow designing/running workflows only after the account, Google Flow and an active project are verified (Project Gate).'), t('Cao', 'High')],
        ['BR-02', t('Người dùng tạo workflow bằng kéo thả node, nối cổng có kiểu và cấu hình tham số.', 'Users build workflows by dragging nodes, connecting typed ports and setting parameters.'), t('Cao', 'High')],
        ['BR-03', t('Hệ thống kiểm tra workflow trước khi chạy và báo lỗi cụ thể.', 'The system validates workflows before running and reports specific errors.'), t('Cao', 'High')],
        ['BR-04', t('Thực thi thật các bước tạo ảnh và video trên Google Flow theo đúng thứ tự phụ thuộc.', 'Really execute image and video generation steps on Google Flow in dependency order.'), t('Cao', 'High')],
        ['BR-05', t('Truyền chính xác media đầu ra của bước trước cho bước sau, không chọn thay thế.', 'Pass the exact output media of one step to the next, never a substitute.'), t('Cao', 'High')],
        ['BR-06', t('Xem trước, tải về và ghép video kết quả.', 'Preview, download and concatenate result videos.'), t('Cao', 'High')],
        ['BR-07', t('Lưu, nạp workflow và dùng mẫu workflow; lưu lịch sử chạy.', 'Save/load workflows, use templates and keep run history.'), t('Trung bình', 'Medium')],
        ['BR-08', t('Cải thiện prompt bằng AI và trợ lý AI Director đề xuất workflow có phê duyệt.', 'AI prompt enhancement and an AI Director assistant proposing workflows behind approval.'), t('Trung bình', 'Medium')],
    ]


def resources(lang):
    return [[pick(c, lang) for c in r] for r in [
        [t('Nhân sự phát triển', 'Development staff'), t('Nhóm sinh viên thực hiện thiết kế, lập trình, kiểm thử, tài liệu', 'Student team for design, coding, testing and documentation'), t('0 VNĐ (học tập)', '0 (educational)')],
        [t('Tài khoản Google Flow', 'Google Flow account'), t('Tài khoản có quyền dùng Flow và credit để chạy kiểm chứng', 'Account with Flow access and credits for verification runs'), t('Theo gói Google AI (≈ 0–250 USD/tháng)', 'Google AI plan (≈ 0–250 USD/month)')],
        [t('AI Gateway', 'AI Gateway'), t('Endpoint OpenAI/Gemini-compatible cho Gemini Enhance và AI Director', 'OpenAI/Gemini-compatible endpoint for Gemini Enhance and AI Director'), t('Theo lượng token (thấp)', 'Per token usage (low)')],
        [t('Máy phát triển', 'Development machines'), t('PC/laptop chạy Chrome desktop, Node.js', 'PC/laptop with desktop Chrome and Node.js'), t('Sẵn có', 'Existing')],
        [t('Công cụ phần mềm', 'Software tools'), t('VS Code, Git/GitHub, Node.js, Vite, Vitest (mã nguồn mở)', 'VS Code, Git/GitHub, Node.js, Vite, Vitest (open source)'), t('0 VNĐ', 'Free')],
        [t('Trợ lý lập trình AI', 'AI coding assistants'), t('Hỗ trợ code review, nghiên cứu, tài liệu', 'Support for code review, research, documentation'), t('Theo gói sử dụng', 'Per subscription')],
        [t('Lưu trữ & phân phối', 'Storage & distribution'), t('Kho GitHub, gói .zip Load unpacked', 'GitHub repository, Load-unpacked .zip package'), t('0 VNĐ', 'Free')],
    ]]
