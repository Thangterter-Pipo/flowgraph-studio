from specs.common import *  # noqa: F401,F403
from specs import facts as X

TITLE = ('Tài liệu Đề xuất Dự án – FlowGraph Extension', 'Project Proposal Document – FlowGraph Extension')


def spec(lang):
    t = lambda vi, en: (vi, en)  # noqa: E731
    secs = [
        {'h': '1.1 Purpose of the Document', 'items': [
            ('p', t('Tài liệu này đề xuất dự án FlowGraph Extension – một tiện ích Chrome (Manifest V3) bổ sung lớp workflow trực quan dạng node/graph cho Google Flow, nền tảng tạo ảnh và video bằng AI của Google.',
                    'This document proposes FlowGraph Extension, a Chrome (Manifest V3) extension that adds a visual node/graph workflow layer on top of Google Flow, Google\'s AI image and video generation platform.')),
            ('p', t('Mục tiêu của tài liệu là trình bày bối cảnh, vấn đề cần giải quyết, giải pháp đề xuất, mục tiêu, phạm vi, kiến trúc, kế hoạch và kết quả kỳ vọng để làm cơ sở phê duyệt và triển khai các tài liệu tiếp theo (BRD, SRS, thiết kế API, thiết kế dữ liệu, UI, bảo mật, kiểm thử).',
                    'It presents the context, the problem, the proposed solution, objectives, scope, architecture, plan and expected outcomes, and serves as the basis for approval and for the follow-up documents (BRD, SRS, API, data, UI, security and test documents).')),
            ('p', pick(STATUS_NOTE[lang], lang)),
            ('b', t('Xác định rõ bài toán: quy trình tạo nội dung AI nhiều bước trên Google Flow đang phải thao tác thủ công.', 'Define the problem: multi-step AI content creation on Google Flow is performed manually.')),
            ('b', t('Mô tả giải pháp: trình soạn workflow node-based chạy cạnh tab Google Flow đã đăng nhập.', 'Describe the solution: a node-based workflow editor running beside an authorized Google Flow tab.')),
            ('b', t('Nêu mục tiêu đo lường được và tiêu chí nghiệm thu cho bản V1.', 'State measurable objectives and V1 acceptance criteria.')),
            ('b', t('Xác định phạm vi, giả định, ràng buộc và rủi ro chính.', 'Identify scope, assumptions, constraints and key risks.')),
            ('b', t('Đề xuất công nghệ, lộ trình và nguồn lực thực hiện.', 'Propose the technology stack, roadmap and resources.')),
            ('p', t('Tài liệu dành cho các đối tượng sau:', 'This document is intended for the following readers:')),
            ('b', t('Giảng viên hướng dẫn / hội đồng đánh giá: xem xét tính khả thi và phê duyệt đề tài.', 'Mentor / evaluation board: assess feasibility and approve the project.')),
            ('b', t('Nhóm phát triển: thống nhất mục tiêu, phạm vi và hướng kỹ thuật.', 'Development team: align on goals, scope and technical direction.')),
            ('b', t('Người dùng mục tiêu (content creator): hiểu giá trị và giới hạn của sản phẩm.', 'Target users (content creators): understand the value and limits of the product.')),
        ]},
        {'h': '1.2 Scope of the Document', 'items': [
            ('p', t('Tài liệu bao quát đề xuất ở mức tổng quan cho phiên bản FlowGraph V1 (Real Runtime) và định hướng các giai đoạn tiếp theo.',
                    'The document covers the high-level proposal for FlowGraph V1 (Real Runtime) and the direction of later phases.')),
            ('h', t('Phạm vi đề cập', 'Scope of reference')),
            ('p', t('Các nội dung chính được trình bày gồm:', 'The main topics presented include:')),
            ('b', t('Bối cảnh và động lực nghiệp vụ của dự án.', 'Project background and business motivation.')),
            ('b', t('Phân tích vấn đề của quy trình thủ công trên Google Flow.', 'Analysis of the problems of the manual Google Flow process.')),
            ('b', t('Giải pháp đề xuất, sơ đồ chức năng và sơ đồ ngữ cảnh hệ thống.', 'Proposed solution, business function diagram and system context diagram.')),
            ('b', t('Mục tiêu chung và mục tiêu cụ thể.', 'General and specific objectives.')),
            ('b', t('Phạm vi, giả định, ràng buộc; kiến trúc và công nghệ.', 'Scope, assumptions and constraints; architecture and technology.')),
            ('b', t('Kế hoạch, mốc thời gian, nguồn lực và kết quả kỳ vọng.', 'Plan, milestones, resources and expected outcomes.')),
            ('h', t('Ngoài phạm vi', 'Outside the scope')),
            ('b', t('Đặc tả yêu cầu chi tiết (thuộc BRD và SRS).', 'Detailed requirement specification (covered by the BRD and SRS).')),
            ('b', t('Thiết kế chi tiết message/API và dữ liệu (thuộc tài liệu 05 và 06).', 'Detailed message/API and data design (documents 05 and 06).')),
            ('b', t('Kịch bản và kết quả kiểm thử chi tiết (thuộc tài liệu 09 và 10).', 'Detailed test cases and results (documents 09 and 10).')),
            ('b', t('Hướng dẫn cài đặt và vận hành chi tiết.', 'Detailed installation and operation guide.')),
            ('b', t('Nội dung nội bộ của Google Flow ngoài những gì sản phẩm sử dụng.', 'Google Flow internals beyond what the product uses.')),
            ('p', t('Các số liệu kiểm thử trích dẫn trong tài liệu là kết quả đã ghi nhận tại thời điểm nêu rõ, không phải cam kết cho mọi phiên bản sau.',
                    'Test figures quoted here are recorded results at the stated date, not guarantees for every later build.')),
        ]},
        {'h': '1.3 Definitions, Acronyms, Abbreviations', 'items': [
            ('p', t('Bảng dưới đây liệt kê các thuật ngữ và từ viết tắt dùng trong tài liệu.', 'The table below lists the terms and abbreviations used in this document.')),
            ('table', X.glossary(lang, 14), {'header': [t('Thuật ngữ', 'Acronym'), t('Ý nghĩa', 'Meaning')]}),
        ]},
        {'h': '1.4 References', 'items': [('b', r) for r in X.references(lang)]},
        {'h': '1.5 Overview (Document Structure Overview)', 'items': [
            ('b', t('Mục 1–2: giới thiệu tài liệu, bối cảnh và động lực của dự án.', 'Sections 1–2: introduction, project background and motivation.')),
            ('b', t('Mục 3–4: phân tích vấn đề và giải pháp đề xuất.', 'Sections 3–4: problem analysis and proposed solution.')),
            ('b', t('Mục 5–7: mục tiêu, phạm vi – giả định – ràng buộc, kiến trúc và công nghệ.', 'Sections 5–7: objectives, scope–assumptions–constraints, architecture and technology.')),
            ('b', t('Mục 8–10: kế hoạch, nguồn lực, chi phí và kết quả kỳ vọng.', 'Sections 8–10: plan, resources, cost and expected outcomes.')),
        ]},
        {'h': '2.1 Background (project context)', 'items': [
            ('b', t('Google Flow cho phép tạo ảnh (Nano Banana / Imagen) và video (Veo) từ prompt, ảnh tham chiếu, khung đầu/cuối và mở rộng video, nhưng mỗi thao tác được thực hiện riêng lẻ trên giao diện web.',
                    'Google Flow generates images (Nano Banana / Imagen) and videos (Veo) from prompts, reference images, start/end frames and video extension, but each operation is performed individually in the web UI.')),
            ('b', t('Người làm nội dung thường phải lặp lại chuỗi: viết prompt → cải thiện prompt → tạo ảnh → chọn ảnh làm đầu vào video → chờ video → mở rộng/ghép → tải về, và tự quản lý media trung gian.',
                    'Creators repeat the chain prompt → refine prompt → generate image → pick image as video input → wait for video → extend/concat → download, while managing intermediate media by hand.')),
            ('b', t('Mô hình node/graph (lấy cảm hứng từ ComfyUI) đã chứng minh hiệu quả trong việc biểu diễn pipeline AI có thể tái sử dụng; FlowGraph áp dụng ý tưởng tương tác này cho Google Flow với schema riêng.',
                    'Node/graph tools inspired by ComfyUI have shown that reusable AI pipelines are best expressed as graphs; FlowGraph applies this interaction idea to Google Flow with its own schema.')),
        ]},
        {'h': '2.2 Business Motivation', 'items': [
            ('b', t('Giảm số thao tác thủ công và thời gian chờ khi sản xuất nội dung nhiều bước (short video, quảng cáo, phim ngắn nhiều cảnh).',
                    'Reduce manual steps and waiting time when producing multi-step content (short videos, ads, multi-scene short films).')),
            ('b', t('Biến quy trình sản xuất thành workflow có thể lưu, tái sử dụng và chia sẻ; đảm bảo media được truyền đúng giữa các bước, không nhầm lẫn giữa các dự án.',
                    'Turn production know-how into workflows that can be saved, reused and shared, with media passed exactly between steps and never mixed across projects.')),
        ]},
        {'h': '3. Business Problem Analysis', 'items': [
            ('table', [
                [t('Thao tác lặp lại', 'Repetitive operations'), t('Mỗi bước tạo ảnh/video phải nhập prompt, chọn chế độ, model, tỉ lệ và bấm tạo thủ công.', 'Every image/video step requires typing the prompt and choosing mode, model and ratio by hand.'), t('Tốn thời gian, dễ sai cấu hình giữa các lần chạy.', 'Time-consuming and settings drift between runs.')],
                [t('Truyền media trung gian', 'Passing intermediate media'), t('Người dùng phải tự tìm ảnh/video vừa tạo trong thư viện để dùng cho bước sau.', 'Users must find the just-generated image/video in the gallery to feed the next step.'), t('Dễ chọn nhầm media, kết quả không tái lập được.', 'Wrong media gets picked; results are not reproducible.')],
                [t('Không có pipeline tái sử dụng', 'No reusable pipeline'), t('Quy trình chỉ tồn tại trong trí nhớ người làm, không lưu được dưới dạng định nghĩa.', 'The process only exists in the creator\'s memory, not as a saved definition.'), t('Khó chuẩn hóa chất lượng và chia sẻ cho nhóm.', 'Hard to standardize quality or share with a team.')],
                [t('Tác vụ bất đồng bộ dài', 'Long asynchronous jobs'), t('Video Veo mất từ vài chục giây đến vài phút; phải ngồi chờ và kiểm tra trạng thái.', 'Veo videos take tens of seconds to minutes; users wait and check status manually.'), t('Gián đoạn công việc, dễ bỏ sót kết quả lỗi.', 'Workflow interruptions and missed failures.')],
                [t('Lỗi giữa chừng', 'Mid-pipeline failures'), t('Khi một bước lỗi, người dùng thường làm lại từ đầu.', 'When a step fails, users usually restart from the beginning.'), t('Lãng phí credit và thời gian tạo lại media đã có.', 'Credits and time are wasted regenerating existing media.')],
                [t('Ranh giới bảo mật', 'Security boundary'), t('Các script tự động hóa không chính thức thường lưu cookie/token hoặc tìm cách vượt CAPTCHA.', 'Ad-hoc automation scripts often store cookies/tokens or try to bypass CAPTCHA.'), t('Rủi ro lộ tài khoản và vi phạm điều khoản dịch vụ.', 'Account exposure and terms-of-service violations.')],
            ], {'header': [t('Vấn đề', 'Problem'), t('Mô tả', 'Description'), t('Hệ quả', 'Consequence')]}),
        ]},
        {'h': '4. Proposed Solution', 'items': [
            ('p', t('FlowGraph Extension là tiện ích Chrome chạy cạnh tab Google Flow đã được người dùng đăng nhập. Người dùng kéo thả node lên canvas, cấu hình tham số, nối các cổng vào/ra có kiểu, kiểm tra hợp lệ và bấm Chạy. Runtime lập kế hoạch theo phụ thuộc, thực thi từng node trên Google Flow, theo dõi tác vụ bất đồng bộ và trả kết quả về Studio.',
                    'FlowGraph Extension is a Chrome extension that runs beside a Google Flow tab the user has signed in to. Users drag nodes onto a canvas, configure parameters, connect typed input/output ports, validate and press Run. The runtime plans by dependency, executes each node on Google Flow, tracks asynchronous jobs and returns results to the Studio.')),
            ('p', t('Google Flow vẫn là nền tảng tạo media; FlowGraph cung cấp trình soạn workflow, runtime điều phối, cổng kiểm soát dự án (Project Gate), tích hợp trình duyệt, lưu trữ cục bộ và lớp tin cậy xung quanh.',
                    'Google Flow remains the media generation platform; FlowGraph provides the workflow editor, orchestration runtime, Project Gate, browser integration, local persistence and a reliability layer around it.')),
            ('h', t('Phương thức tích hợp hệ thống', 'System integration method')),
            ('p', t('Tích hợp được thực hiện hoàn toàn trong trình duyệt, không cần backend riêng cho lõi V1:', 'Integration happens entirely inside the browser; no dedicated backend is required for the V1 core:')),
            ('h', t('Thành phần tích hợp:', 'Integration components:')),
            ('b', t('Studio / Side Panel (React + React Flow): giao diện soạn và giám sát workflow.', 'Studio / Side Panel (React + React Flow): workflow editing and monitoring UI.')),
            ('b', t('Workflow Runtime: kiểm tra đồ thị, lập kế hoạch, thực thi executor, cache, retry, hủy.', 'Workflow Runtime: graph validation, planning, executor execution, cache, retry, cancel.')),
            ('b', t('Typed Bridge: các message có kiểu giữa UI, service worker và content script.', 'Typed Bridge: typed messages between UI, service worker and content script.')),
            ('b', t('MV3 Service Worker: điều phối nền, quản lý tab Flow, tải xuống, theo dõi media.', 'MV3 Service Worker: background orchestration, Flow tab management, downloads, media tracking.')),
            ('b', t('Content Script: quan sát và thao tác giao diện Google Flow trong phiên đã ủy quyền.', 'Content Script: observes and operates the Google Flow UI within the authorized session.')),
            ('b', t('Google Flow Adapter: chuẩn hóa thao tác dự án/media/generation và lỗi về mã nội bộ.', 'Google Flow Adapter: normalizes project/media/generation operations and errors into internal codes.')),
            ('b', t('AI Gateway (tương thích OpenAI/Gemini): cải thiện prompt và trợ lý AI Director.', 'AI Gateway (OpenAI/Gemini compatible): prompt enhancement and the AI Director assistant.')),
            ('h', t('Công nghệ bảo mật', 'Security technology')),
            ('p', t('Bảo mật dựa trên ranh giới phiên trình duyệt thay vì cơ chế đăng nhập riêng:', 'Security relies on the browser session boundary instead of a separate login system:')),
            ('h', t('Phiên Google Flow đã ủy quyền:', 'Authorized Google Flow session:')),
            ('p', t('Người dùng tự đăng nhập Google; FlowGraph không lưu mật khẩu, cookie, bearer token hay reCAPTCHA token và không vượt qua thử thách bảo mật (trả lỗi CAPTCHA_REQUIRED).',
                    'Users sign in to Google themselves; FlowGraph never stores passwords, cookies, bearer tokens or reCAPTCHA tokens and never bypasses security challenges (it surfaces CAPTCHA_REQUIRED).')),
            ('h', t('Project Gate:', 'Project Gate:')),
            ('p', t('Canvas và nút Chạy chỉ mở khi xác minh được tài khoản, trạng thái Google Flow và dự án đang hoạt động; đổi dự án sẽ khóa lại để tránh dùng media sai dự án.',
                    'The canvas and Run action unlock only after the account, Google Flow readiness and an active project are verified; switching projects locks it again to prevent cross-project media reuse.')),
            ('h', t('Kiểm soát dữ liệu:', 'Data control:')),
            ('b', t('Workflow JSON chỉ chứa cấu hình node và MediaRef an toàn, không chứa URL ký tạm thời.', 'Workflow JSON contains only node configuration and safe MediaRefs, never transient signed URLs.')),
            ('b', t('API key của AI Gateway do người dùng nhập, lưu trong chrome.storage.local, không nhúng trong mã nguồn.', 'The AI Gateway key is entered by the user and kept in chrome.storage.local, never baked into the bundle.')),
            ('b', t('Quyền host trong manifest giới hạn ở Google Flow, Google media và các gateway được cấu hình.', 'Manifest host permissions are limited to Google Flow, Google media hosts and configured gateways.')),
            ('b', t('Log và evidence được lọc bí mật trước khi ghi.', 'Logs and evidence are secret-scrubbed before writing.')),
            ('p', t('Sơ đồ chức năng nghiệp vụ và sơ đồ ngữ cảnh hệ thống được trình bày bên dưới.', 'The business function diagram and the system context diagram are shown below.')),
            ('h', t('Sơ đồ chức năng nghiệp vụ:', 'Business Function Diagram:')),
            ('img', d('bfd.png')),
            ('h', t('Sơ đồ ngữ cảnh hệ thống:', 'System Context Diagram:')),
            ('img', d('context.png')),
        ]},
        {'h': '5.1 General Objective', 'items': [
            ('p', t('Xây dựng tiện ích Chrome cho phép người làm nội dung thiết kế, lưu, kiểm tra, thực thi và tái sử dụng workflow tạo media trên Google Flow bằng giao diện node trực quan, với media được truyền chính xác giữa các bước và kết quả được xác minh từ dữ liệu thật thay vì mô phỏng.',
                    'Build a Chrome extension that lets creators visually design, save, validate, run and reuse Google Flow media workflows, with media passed exactly between steps and results verified from real data rather than simulated.')),
        ]},
        {'h': '5.2 Specific Objectives', 'items': [
            ('b', t('Trình soạn node có cổng định kiểu (PROMPT, IMAGE, VIDEO, MEDIA…) và từ chối kết nối không tương thích.', 'Node editor with typed ports (PROMPT, IMAGE, VIDEO, MEDIA…) that rejects incompatible connections.')),
            ('b', t('Kiểm tra đồ thị trước khi chạy: chu trình, đầu vào bắt buộc, node chưa hỗ trợ.', 'Pre-run graph validation: cycles, required inputs, unsupported nodes.')),
            ('b', t('Thực thi thật pipeline lõi Prompt → Text-to-Image → Image-to-Video → Download trên Google Flow.', 'Real execution of the core pipeline Prompt → Text-to-Image → Image-to-Video → Download on Google Flow.')),
            ('b', t('Truyền MediaRef chính xác giữa node, không chọn “ảnh gần nhất”.', 'Exact MediaRef passing between nodes, never “the latest image”.')),
            ('b', t('Theo dõi tác vụ bất đồng bộ, retry từ node lỗi và hủy chạy.', 'Track asynchronous jobs, retry from the failed node and cancel runs.')),
            ('b', t('Lưu/khôi phục workflow, lịch sử chạy và cache theo dự án.', 'Save/restore workflows, run history and project-scoped cache.')),
            ('b', t('Mở rộng dần các node nâng cao (interpolation, reference, extend, upscale, ghép video) kèm bằng chứng kiểm chứng.', 'Gradually extend advanced nodes (interpolation, reference, extend, upscale, video concat) with verification evidence.')),
        ]},
        {'h': '6. Project Scope, Assumptions, and Constraints', 'items': [
            ('table_rows', [
                [t('• Project Gate: phát hiện tài khoản, trạng thái Google Flow và dự án đang mở.\n'
                   '• Studio và Side Panel: canvas React Flow, bảng node, inspector, mẫu workflow, thư viện media, log.\n'
                   '• Runtime: kiểm tra đồ thị, lập kế hoạch, thực thi, cache, retry, hủy, lịch sử chạy.\n'
                   '• Node lõi: Prompt, Text-to-Image, Text-to-Video, Image-to-Video, Download/Preview.\n'
                   '• Node mở rộng: Gemini Enhance, Upload Image, Start–End Frame, Reference Images Video, Extend Video, Upscale, Video Concat.\n'
                   '• Lưu workflow, ràng buộc dự án, MediaRef an toàn trong bộ nhớ cục bộ.\n'
                   '• AI Director: trợ lý AI đề xuất/chỉnh sửa graph, có bước phê duyệt của người dùng.\n'
                   '• Bộ kiểm thử đơn vị và bằng chứng chạy thật có giới hạn.',
                   '• Project Gate: account, Google Flow readiness and active project detection.\n'
                   '• Studio and Side Panel: React Flow canvas, node palette, inspector, templates, media library, logs.\n'
                   '• Runtime: validation, planning, execution, cache, retry, cancel, run history.\n'
                   '• Core nodes: Prompt, Text-to-Image, Text-to-Video, Image-to-Video, Download/Preview.\n'
                   '• Extended nodes: Gemini Enhance, Upload Image, Start–End Frame, Reference Images Video, Extend Video, Upscale, Video Concat.\n'
                   '• Workflow persistence, project binding and safe MediaRefs in local storage.\n'
                   '• AI Director: AI assistant that proposes/edits graphs behind a user approval step.\n'
                   '• Unit test suite and bounded live verification evidence.')],
                [t('OUT-OF-SCOPE (Ngoài phạm vi)', 'OUT-OF-SCOPE')],
                [t('• Ứng dụng di động, mạng xã hội, marketplace thanh toán.\n• Hỗ trợ nhiều nhà cung cấp video khác ngoài Google Flow.\n• Hạ tầng worker phân tán, backend đám mây cho bản V1.\n• Lưu/replay bí mật xác thực, vượt CAPTCHA/reCAPTCHA.\n• Huấn luyện mô hình AI riêng.',
                   '• Mobile app, social publishing, payment marketplace.\n• Video providers other than Google Flow.\n• Distributed workers or a cloud backend for V1.\n• Storing/replaying authentication secrets, bypassing CAPTCHA/reCAPTCHA.\n• Training custom AI models.')],
                [t('ASSUMPTIONS (Giả định)', 'ASSUMPTIONS')],
                [t('• Người dùng có tài khoản Google truy cập được Google Flow và có credit.\n• Sử dụng Chrome/Chromium bản desktop.\n• Người dùng tự đăng nhập và tự xử lý thử thách bảo mật khi có.\n• Giao diện Google Flow giữ cấu trúc tương đối ổn định trong giai đoạn phát triển.\n• AI Gateway (nếu dùng) do người dùng cung cấp URL và key.',
                   '• Users have a Google account with Google Flow access and credits.\n• Desktop Chrome/Chromium is used.\n• Users sign in and resolve security challenges themselves.\n• The Google Flow UI stays reasonably stable during development.\n• The AI Gateway (when used) is supplied by the user (URL and key).')],
                [t('CONSTRAINTS (Ràng buộc)', 'CONSTRAINTS')],
                [t('**Nền tảng:** Chrome Manifest V3, service worker có vòng đời không liên tục.\n'
                   'Trạng thái chạy phải được lưu bền để khôi phục.\n'
                   '**Nhà cung cấp:** Google Flow là bề mặt nội bộ, có thể thay đổi.\n'
                   'Mọi logic riêng của Flow phải nằm sau adapter.\n'
                   '**Bảo mật:** không lưu cookie/token/reCAPTCHA/URL ký vào workflow, log hay evidence.\n'
                   'Không vượt qua kiểm soát bảo mật.\n'
                   '**Chi phí:** chạy thật tiêu tốn credit; kiểm thử live phải có phạm vi và ngân sách.\n'
                   'Kiểm thử offline là mặc định.\n'
                   '**Lưu trữ:** chỉ lưu metadata, không lưu nhị phân media lớn trong extension storage.\n'
                   'Media cuối được tải về qua Chrome Downloads.',
                   '**Platform:** Chrome Manifest V3 with a non-persistent service worker.\n'
                   'Run state must be persisted to recover.\n'
                   '**Provider:** Google Flow is an internal, changeable surface.\n'
                   'All Flow-specific logic must sit behind the adapter.\n'
                   '**Security:** no cookies/tokens/reCAPTCHA/signed URLs in workflows, logs or evidence.\n'
                   'Security controls are never bypassed.\n'
                   '**Cost:** live runs spend credits; live tests need explicit scope and budget.\n'
                   'Offline tests are the default.\n'
                   '**Storage:** metadata only, no large media binaries in extension storage.\n'
                   'Final media is saved through Chrome Downloads.')],
            ], 1),
        ]},
        {'h': '7. System Architecture and Technology Stack', 'items': [
            ('table', X.tech_layers(lang), {'header': [t('Tầng', 'Layer'), t('Công nghệ', 'Technology'), t('Mô tả', 'Description')]}),
        ]},
        {'h': '8. Project Planning and Milestones', 'items': [
            ('table', X.proposal_plan(lang), {'header': [t('Thời gian', 'Week / Period'), t('Case Study', 'Case Study'), t('Sản phẩm bàn giao', 'Deliverable'), t('Hoạt động', 'Activities')]}),
        ]},
        {'h': '9. Estimated Resources and Cost (for Educational Purposes)', 'items': [
            ('table', X.resources(lang), {'header': [t('Nguồn lực', 'Resource'), t('Mô tả', 'Description'), t('Chi phí ước tính', 'Estimated cost')]}),
        ]},
        {'h': '10. Expected Outcomes', 'items': [
            ('b', t('Tiện ích Chrome FlowGraph chạy được với Google Flow thật, tải bằng Load unpacked.', 'A working FlowGraph Chrome extension against real Google Flow, loadable via Load unpacked.')),
            ('b', t('Pipeline lõi Prompt → T2I → I2V → Download chạy thật, có bằng chứng media và MP4 tải về.', 'The core pipeline Prompt → T2I → I2V → Download running for real, with media and downloaded MP4 evidence.')),
            ('b', t('Runtime có kiểm tra đồ thị, cache, retry, hủy và lịch sử chạy; không giả lập kết quả thành công.', 'A runtime with validation, cache, retry, cancel and run history that never fakes success.')),
            ('b', t('Bộ node mở rộng được gắn nhãn trạng thái minh bạch (VERIFIED / PARTIAL / thử nghiệm).', 'Extended nodes carrying transparent status labels (VERIFIED / PARTIAL / experimental).')),
            ('b', t('Bộ tài liệu dự án (Proposal, Plan, BRD, SRS, API, Data, UI, Security, Test Plan, Test Case).', 'The project document set (Proposal, Plan, BRD, SRS, API, Data, UI, Security, Test Plan, Test Case).')),
            ('b', t('Bộ kiểm thử tự động chạy offline và quy trình kiểm chứng live có giới hạn.', 'An offline automated test suite and a bounded live verification procedure.')),
            ('b', t('Danh sách việc còn lại rõ ràng cho các giai đoạn sau (film layer, xuất bản chuyên nghiệp, cloud sync).', 'A clear backlog for later phases (film layer, professional export, cloud sync).')),
            ('p', t('Phụ lục:', 'Appendices:')),
            ('bb', t('Phụ lục A – Tham chiếu API Google Flow (docs/GOOGLE_FLOW_API_REFERENCE.md).', 'Appendix A – Google Flow API reference (docs/GOOGLE_FLOW_API_REFERENCE.md).')),
            ('bb', t('Phụ lục B – Architecture Driver (docs/FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md).', 'Appendix B – Architecture Driver (docs/FLOWGRAPH_EXTENSION_ARCHITECTURE_DRIVER.md).')),
            ('bb', t('Phụ lục C – Bằng chứng kiểm chứng runtime (evidence/).', 'Appendix C – Runtime verification evidence (evidence/).')),
        ]},
    ]
    return {
        'template': '01_Project_Proposal_Goc.docx',
        'title': pick(TITLE, lang),
        'replace': cover_replace(lang),
        'sections': sections(lang, secs),
        'post': front_post(lang, pick(('Tài liệu Đề xuất Dự án Phần mềm', 'Software Project Proposal Document'), lang),
                           f'01_Project_Proposal_FlowGraph_{"VI" if lang == "vi" else "EN"}.docx'),
    }
