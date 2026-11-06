from specs.common import *  # noqa: F401,F403

t = lambda vi, en: (vi, en)  # noqa: E731

CTRL_HDR = ['ID', t('Điều kiện', 'Condition'), t('Loại điều khiển', 'Control Type'), t('Đích / Kết quả', 'Target')]

SCREENS = [
    {
        'id': 'UI-01', 'img': 'after_studio-final-run.png',
        'name': t('Studio Canvas', 'Studio Canvas'),
        'cap': t('Hình 1 – UI-01 Studio Canvas: workflow Prompt → Text to Image → Xuất ảnh', 'Figure 1 – UI-01 Studio Canvas: Prompt → Text to Image → Output workflow'),
        'rows': [
            ['1', t('Project Gate đã mở khóa', 'Project Gate unlocked'), t('Thanh điều hướng trái (Nodes, Media, Templates, Logs, Settings)', 'Left navigation rail (Nodes, Media, Templates, Logs, Settings)'), t('Mở panel tương ứng', 'Opens the matching panel')],
            ['2', t('Luôn hiển thị', 'Always shown'), t('Ô tìm node + danh sách palette theo nhóm', 'Node search box + grouped palette'), t('Kéo thả node lên canvas', 'Drag a node onto the canvas')],
            ['3', t('Có node', 'Node present'), t('Node card với cổng vào/ra có kiểu', 'Node card with typed input/output ports'), t('Nối cạnh khi kiểu tương thích', 'Creates an edge when types match')],
            ['4', t('Node được chọn', 'Node selected'), t('Combobox Model / Ratio / Batch', 'Model / Ratio / Batch comboboxes'), t('Cập nhật data.config', 'Updates data.config')],
            ['5', t('Node có kết quả hoặc lỗi', 'Node has a result or error'), t('Vùng xem trước + nút Thử lại / Tải xuống / Mở', 'Preview area + Retry / Download / Open buttons'), t('Retry node, tải media, mở trong Flow', 'Retries the node, downloads media, opens in Flow')],
            ['6', t('Tài khoản kết nối', 'Account connected'), t('Pill tài khoản, Lưu, Xuất, theme', 'Account pill, Save, Export, theme toggle'), t('Lưu/xuất JSON; đổi theme', 'Saves/exports JSON; switches theme')],
            ['7', t('Graph hợp lệ', 'Valid graph'), t('Nút Chạy + menu mũi tên', 'Run button + chevron menu'), t('Chạy workflow / mở UI-03', 'Runs the workflow / opens UI-03')],
        ],
    },
    {
        'id': 'UI-02', 'img': '02-sidepanel-current.png',
        'name': t('Side Panel – Dự án', 'Side Panel – Projects'),
        'cap': t('Hình 2 – UI-02 Side Panel: tài khoản và danh sách dự án', 'Figure 2 – UI-02 Side Panel: account and project list'),
        'rows': [
            ['1', t('Mở extension', 'Extension opened'), t('Pill tài khoản (email đã che)', 'Account pill (email redacted)'), t('Hiển thị CONNECTED / SESSION_EXPIRED…', 'Shows CONNECTED / SESSION_EXPIRED…')],
            ['2', t('Đã kết nối', 'Connected'), t('Nút Tạo mới', 'New button'), t('FLOWGRAPH_PROJECT_CREATE', 'FLOWGRAPH_PROJECT_CREATE')],
            ['3', t('Có dự án', 'Projects exist'), t('Thẻ dự án (ảnh, tên, ID rút gọn)', 'Project card (thumbnail, title, short ID)'), t('Đánh dấu “Đang chọn”', 'Marks “Selected”')],
            ['4', t('Mỗi thẻ dự án', 'Each project card'), t('Nút Mở Studio / Sao chép ID', 'Open Studio / Copy ID buttons'), t('FLOWGRAPH_PROJECT_SELECT, mở studio.html', 'FLOWGRAPH_PROJECT_SELECT, opens studio.html')],
            ['5', t('Luôn hiển thị', 'Always shown'), t('Nút Mở Studio, Trang Flow, Tệp đã tải', 'Open Studio, Flow page, Downloaded files buttons'), t('Mở Studio / tab Flow / thư mục tải', 'Opens Studio / Flow tab / downloads')],
            ['6', t('Danh sách cũ', 'Stale list'), t('Nút làm mới', 'Refresh button'), t('FLOWGRAPH_PROJECT_LIST', 'FLOWGRAPH_PROJECT_LIST')],
        ],
    },
    {
        'id': 'UI-03', 'img': '03-run-menu.png',
        'name': t('Menu tùy chọn chạy', 'Run Options Menu'),
        'cap': t('Hình 3 – UI-03 Menu tùy chọn chạy', 'Figure 3 – UI-03 Run options menu'),
        'rows': [
            ['1', t('Có lần chạy trước', 'A previous run exists'), t('Nút Tiếp tục chạy', 'Continue button'), t('Chế độ continue: giữ node thành công', 'Continue mode: keeps successful nodes')],
            ['2', t('Mở menu', 'Menu open'), t('Mục Chạy lại từ đầu', 'Restart from beginning item'), t('Chế độ restart', 'Restart mode')],
            ['3', t('Mở menu', 'Menu open'), t('Mục Chạy qua giao diện Flow (Flow UI)', 'Run through Flow UI item'), t("transportPreference = 'FLOW_UI'", "transportPreference = 'FLOW_UI'")],
            ['4', t('Mở menu', 'Menu open'), t('Mục Chuyển sang Draft (4s/720p)', 'Switch to Draft (4s/720p) item'), t('qualityMode = DRAFT', 'qualityMode = DRAFT')],
            ['5', t('Đang chạy', 'Running'), t('AI Director dock thu gọn', 'Collapsed AI Director dock'), t('Không chặn canvas', 'Does not block the canvas')],
        ],
    },
    {
        'id': 'UI-04', 'img': '04-templates-modal.png',
        'name': t('Thư viện mẫu workflow', 'Workflow Templates Library'),
        'cap': t('Hình 4 – UI-04 Thư viện mẫu workflow', 'Figure 4 – UI-04 Workflow templates library'),
        'rows': [
            ['1', t('Mở Templates', 'Templates opened'), t('Ô tìm kiếm mẫu, hashtag, model', 'Search box for templates, hashtags, models'), t('Lọc danh sách mẫu', 'Filters templates')],
            ['2', t('Luôn hiển thị', 'Always shown'), t('Tab Tất cả / Cinematic Master / Standard / Mẫu của tôi', 'All / Cinematic Master / Standard / My templates tabs'), t('Lọc theo nhóm', 'Filters by group')],
            ['3', t('Mỗi thẻ mẫu', 'Each template card'), t('Nút Dùng Template', 'Use Template button'), t('Hiển thị cấu trúc node bên phải', 'Shows the node structure on the right')],
            ['4', t('Đã chọn mẫu', 'Template selected'), t('Danh sách node pipeline', 'Pipeline node list'), t('Xem trước số node, loại node', 'Previews node count and kinds')],
            ['5', t('Đã chọn mẫu', 'Template selected'), t('Nút Nạp vào Canvas', 'Load into Canvas button'), t('Thay đồ thị hiện tại', 'Replaces the current graph')],
            ['6', t('Graph đang mở', 'Graph open'), t('Nút Lưu Graph hiện tại', 'Save current graph button'), t('Lưu vào flowgraph.customTemplates.v1', 'Saves to flowgraph.customTemplates.v1')],
        ],
    },
    {
        'id': 'UI-05', 'img': '05-settings-modal.png',
        'name': t('Cài đặt', 'Settings'),
        'cap': t('Hình 5 – UI-05 Cài đặt (URL gateway và key đã che)', 'Figure 5 – UI-05 Settings (gateway URL and key redacted)'),
        'rows': [
            ['1', t('Mở Settings', 'Settings opened'), t('Menu mục: AI & Gateway, Canvas & Theme, Hệ thống & Log', 'Section menu: AI & Gateway, Canvas & Theme, System & Log'), t('Chuyển nhóm cài đặt', 'Switches settings group')],
            ['2', t('Mục AI & Gateway', 'AI & Gateway section'), t('Select Google Flow plan / entitlement', 'Google Flow plan / entitlement select'), t('Auto detect hoặc chọn gói', 'Auto-detect or pick a plan')],
            ['3', t('Mục AI & Gateway', 'AI & Gateway section'), t('Input Gateway Base URL', 'Gateway Base URL input'), t('Lưu flowgraph.settings.v1', 'Saved to flowgraph.settings.v1')],
            ['4', t('Mục AI & Gateway', 'AI & Gateway section'), t('Input API Key (ẩn ký tự)', 'API Key input (masked)'), t('Lưu chrome.storage.local flowgraph.secrets.v1', 'Saved to chrome.storage.local flowgraph.secrets.v1')],
            ['5', t('Gateway khả dụng', 'Gateway reachable'), t('Select model AI Enhance mặc định', 'Default AI Enhance model select'), t('Model cho Gemini Enhance', 'Model for Gemini Enhance')],
            ['6', t('Đã nhập URL/key', 'URL/key entered'), t('Nút Kiểm tra kết nối AI Gateway', 'Test AI Gateway connection button'), t('FLOWGRAPH_PROXY_FETCH thử', 'Test FLOWGRAPH_PROXY_FETCH')],
            ['7', t('Luôn hiển thị', 'Always shown'), t('Nút đóng (×)', 'Close (×) button'), t('Đóng modal', 'Closes the modal')],
        ],
    },
    {
        'id': 'UI-06', 'img': '06-media-library.png',
        'name': t('Thư viện media', 'Media Library'),
        'cap': t('Hình 6 – UI-06 Thư viện media của dự án', 'Figure 6 – UI-06 Project media library'),
        'rows': [
            ['1', t('Có dự án', 'Project active'), t('Tiêu đề dự án + ID rút gọn', 'Project title + short ID'), t('Xác nhận phạm vi dự án', 'Confirms the project scope')],
            ['2', t('Luôn hiển thị', 'Always shown'), t('Ô tìm media', 'Media search box'), t('Lọc media gần đây', 'Filters recent media')],
            ['3', t('Luôn hiển thị', 'Always shown'), t('Tab All / Images / Videos / Audio (vô hiệu)', 'All / Images / Videos / Audio (disabled) tabs'), t('Lọc theo loại', 'Filters by type')],
            ['4', t('Thêm media', 'Adding media'), t('Vùng kéo thả / chọn tệp; nút Image, Video', 'Drop zone / file browser; Image, Video buttons'), t('FLOWGRAPH_MEDIA_UPLOAD (video chưa kiểm chứng)', 'FLOWGRAPH_MEDIA_UPLOAD (video not verified)')],
            ['5', t('Có media', 'Media present'), t('Thẻ media gần đây', 'Recent media card'), t('Kéo vào canvas thành node Image/Video Input', 'Drag onto the canvas as an Image/Video Input node')],
        ],
    },
    {
        'id': 'UI-07', 'img': '07-logs-drawer.png',
        'name': t('Log thực thi – Live Events', 'Execution Log – Live Events'),
        'cap': t('Hình 7 – UI-07 Workflow Execution & Debug Log (Live Events)', 'Figure 7 – UI-07 Workflow Execution & Debug Log (Live Events)'),
        'rows': [
            ['1', t('Mở Logs', 'Logs opened'), t('Tiêu đề + số lần chạy', 'Title + run count'), t('Hiển thị tổng số runs', 'Shows the total runs')],
            ['2', t('Luôn hiển thị', 'Always shown'), t('Tab Live Events / Lịch sử', 'Live Events / History tabs'), t('Chuyển sang UI-08', 'Switches to UI-08')],
            ['3', t('Luôn hiển thị', 'Always shown'), t('Trạng thái luồng (SẴN SÀNG/ĐANG CHẠY)', 'Stream state (READY/RUNNING)'), t('Theo RuntimeRunState', 'Follows RuntimeRunState')],
            ['4', t('Đang chạy', 'Running'), t('Danh sách sự kiện realtime', 'Realtime event list'), t('FLOWGRAPH_EVENT theo node', 'Per-node FLOWGRAPH_EVENT')],
            ['5', t('Luôn hiển thị', 'Always shown'), t('Nút làm mới / xóa / đóng', 'Refresh / clear / close buttons'), t('Quản lý log', 'Manages the log')],
        ],
    },
    {
        'id': 'UI-08', 'img': '08-logs-history.png',
        'name': t('Lịch sử chạy', 'Run History'),
        'cap': t('Hình 8 – UI-08 Lịch sử phiên chạy và chi tiết từng node', 'Figure 8 – UI-08 Run history and per-node detail'),
        'rows': [
            ['1', t('Có lịch sử', 'History present'), t('Danh sách phiên chạy (tên, giờ, SUCCESS/FAILED)', 'Run list (name, time, SUCCESS/FAILED)'), t('Chọn phiên để xem', 'Selects a run')],
            ['2', t('Đã chọn phiên', 'Run selected'), t('Tiêu đề, ID, bắt đầu/kết thúc', 'Title, ID, start/end'), t('Từ RunRecord', 'From RunRecord')],
            ['3', t('Đã chọn phiên', 'Run selected'), t('Huy hiệu HOÀN THÀNH TOÀN DIỆN / CÓ LỖI', 'COMPLETED / HAS ERRORS badge'), t('Theo RunRecord.status', 'Follows RunRecord.status')],
            ['4', t('Đã chọn phiên', 'Run selected'), t('Thẻ tiến trình node + mediaId', 'Node progress card + mediaId'), t('Hiển thị kết quả, không URL', 'Shows results without URLs')],
            ['5', t('Có mediaId', 'mediaId present'), t('Nút sao chép', 'Copy button'), t('Sao chép mediaId', 'Copies the mediaId')],
        ],
    },
    {
        'id': 'UI-09', 'img': '09-logs-failed-run.png',
        'name': t('Chi tiết lần chạy lỗi', 'Failed Run Detail'),
        'cap': t('Hình 9 – UI-09 Chi tiết lần chạy có lỗi', 'Figure 9 – UI-09 Detail of a failed run'),
        'rows': [
            ['1', t('Phiên có lỗi', 'Run has errors'), t('Huy hiệu CÓ LỖI XẢY RA', 'ERROR OCCURRED badge'), t('Đánh dấu FAILED', 'Marks FAILED')],
            ['2', t('Phiên có lỗi', 'Run has errors'), t('Danh sách 16 node với trạng thái', 'List of 16 nodes with states'), t('Xác định node lỗi', 'Locates the failed node')],
            ['3', t('Node lỗi', 'Failed node'), t('Mã lỗi + diagnostic id', 'Error code + diagnostic id'), t('Gợi ý khắc phục; retry ở UI-01', 'Fix hint; retry in UI-01')],
            ['4', t('Danh sách dài', 'Long list'), t('Thanh cuộn', 'Scrollbar'), t('Xem toàn bộ node', 'Shows every node')],
        ],
    },
    {
        'id': 'UI-10', 'img': 'after_studio-genre-dock.png',
        'name': t('AI Director dock', 'AI Director Dock'),
        'cap': t('Hình 10 – UI-10 AI Director dock trên canvas', 'Figure 10 – UI-10 AI Director dock on the canvas'),
        'rows': [
            ['1', t('Có AI key', 'AI key configured'), t('Ô nhập “Hỏi AI Director…”', '“Ask AI Director…” input'), t('Gửi yêu cầu tới agent', 'Sends the request to the agent')],
            ['2', t('Luôn hiển thị', 'Always shown'), t('Select Thể loại (genre) + model', 'Genre + model selects'), t('Chọn prompt skill và model', 'Picks the prompt skill and model')],
            ['3', t('Agent đề xuất render', 'Agent proposes a render'), t('Thẻ phê duyệt', 'Approval card'), t('Chấp nhận / từ chối', 'Approve / decline')],
            ['4', t('Luôn hiển thị', 'Always shown'), t('Nút làm mới / thu gọn dock', 'Refresh / collapse dock buttons'), t('Lưu flowgraph.copilotDock.collapsed', 'Saved to flowgraph.copilotDock.collapsed')],
            ['5', t('Đang tải media', 'Media loading'), t('Trạng thái “Đang tải bản xem trước…”', '“Loading preview…” state'), t('Preview từ URL tạm thời', 'Preview from a transient URL')],
        ],
    },
]

ROLES = t('Content creator', 'Content creator')


def spec(lang):
    ui_items = []
    for i, s_ in enumerate(SCREENS):
        if i > 0:
            ui_items.append(('b', (f"{s_['id']}: {s_['name'][0]}", f"{s_['id']}: {s_['name'][1]}")))
        ui_items += [
            ('img', s(s_['img']), {'max_h': 4.2 if s_['img'].startswith('02') else 6.0}),
            ('cap', s_['cap']),
            ('table', s_['rows'], {'header': CTRL_HDR}),
            ('cap', t(f"Bảng {i + 1} – Điều khiển của {s_['id']}", f"Table {i + 1} – {s_['id']} controls")),
        ]
    secs = [
        {'h': '1.1 Purpose', 'items': [
            ('p', t('Tài liệu Thiết kế Giao diện mô tả các màn hình chính của FlowGraph Extension phiên bản 0.1.4 dựa trên ảnh chụp thực tế từ đợt audit UI/UX ngày 25/10/2026 (email và URL gateway đã được che).',
                    'This UI Design document describes the main screens of FlowGraph Extension version 0.1.4 using real screenshots from the 25/10/2026 UI/UX audit (email and gateway URL redacted).')),
            ('p', t('Mục đích của tài liệu là:', 'The purpose of this document is to:')),
            ('b', t('Liệt kê các màn hình và vai trò người dùng.', 'List the screens and user roles.')),
            ('b', t('Mô tả điều khiển, điều kiện hiển thị và hành vi của từng màn hình.', 'Describe each screen\'s controls, display conditions and behavior.')),
            ('b', t('Làm căn cứ cho kiểm thử giao diện và cải tiến UI/UX tiếp theo.', 'Serve as the basis for UI testing and further UI/UX improvements.')),
        ]},
        {'h': '1.2 Scope', 'items': [
            ('p', t('Hệ thống là extension Chrome (không phải web app độc lập) hỗ trợ:', 'The system is a Chrome extension (not a standalone web app) that supports:')),
            ('b', t('Thiết kế workflow trực quan trên canvas node.', 'Visual workflow design on a node canvas.')),
            ('b', t('Chạy workflow trên Google Flow và theo dõi kết quả.', 'Running workflows on Google Flow and tracking results.')),
            ('b', t('Quản lý dự án, media, mẫu và cài đặt.', 'Managing projects, media, templates and settings.')),
            ('p', t('Thiết kế giao diện bao gồm các module chính:', 'The UI design covers selected major modules including:')),
            ('b', t('Studio Canvas và Side Panel.', 'Studio Canvas and Side Panel.')),
            ('b', t('Menu chạy, Templates, Settings.', 'Run menu, Templates, Settings.')),
            ('b', t('Media Library.', 'Media Library.')),
            ('b', t('Debug Log và lịch sử chạy.', 'Debug Log and run history.')),
            ('b', t('AI Director dock. Màn hình film layer (Phase 3) chưa thuộc phạm vi.', 'AI Director dock. Film-layer screens (Phase 3) are out of scope.')),
        ]},
        {'h': '1.3 Definitions, Acronyms, and Abbreviations', 'items': [
            ('table', [
                ['UI', t('User Interface – giao diện người dùng', 'User Interface')],
                ['Studio', t('Trang editor toàn màn hình (studio.html)', 'Full-page editor (studio.html)')],
                ['Side Panel', t('Bảng bên của Chrome (sidepanel.html)', 'Chrome side panel (sidepanel.html)')],
                ['Canvas', t('Vùng vẽ đồ thị node (React Flow)', 'Node graph area (React Flow)')],
                ['Palette', t('Danh sách node có thể kéo thả', 'Draggable node list')],
                ['Inspector', t('Vùng cấu hình node', 'Node configuration area')],
                ['Project Gate', t('Overlay khóa canvas khi chưa xác minh dự án', 'Overlay locking the canvas until the project is verified')],
                ['AI Director', t('Trợ lý AI chỉnh sửa workflow', 'AI assistant that edits workflows')],
            ], {'header': [t('Thuật ngữ', 'Acronym/Term'), t('Định nghĩa', 'Definition')]}),
        ]},
        {'h': '1.4 References', 'items': [
            ('b', 'docs/UI_UX_AUDIT_2026-10-25.md, docs/ui-audit-screenshots/'),
            ('b', t('Tài liệu 04 (SRS) – mục 4.3 Giao diện ngoài.', 'Document 04 (SRS) – section 4.3 External interfaces.')),
        ]},
        {'h': 'List of User Interface', 'items': [
            ('table', [[ROLES, s_['id'], s_['name'], c] for s_, c in zip(SCREENS, [
                t('Canvas chính: palette, node, cạnh, chạy', 'Main canvas: palette, nodes, edges, run'),
                t('Tài khoản, danh sách dự án, mở Studio', 'Account, project list, open Studio'),
                t('Restart, continue, Flow UI, Draft', 'Restart, continue, Flow UI, Draft'),
                t('Duyệt và nạp mẫu workflow', 'Browse and load workflow templates'),
                t('AI Gateway, Flow plan, theme, debug', 'AI Gateway, Flow plan, theme, debug'),
                t('Media của dự án, upload ảnh', 'Project media, image upload'),
                t('Sự kiện realtime của lần chạy', 'Realtime run events'),
                t('Danh sách phiên và kết quả node', 'Run list and node results'),
                t('Node lỗi, mã lỗi, diagnostic id', 'Failed nodes, error codes, diagnostic ids'),
                t('Trợ lý AI, phê duyệt render', 'AI assistant, render approval'),
            ])], {'header': [t('Vai trò', 'Roles'), t('Mã giao diện', 'User Interface ID'), t('Tên giao diện', 'UI Name'), t('Mô tả', 'Description')]}),
            ('cap', t('Danh sách giao diện', 'List of user interfaces')),
        ]},
        {'h': 'UI-01: Login', 'vi': 'UI-01: Studio Canvas', 'en': 'UI-01: Studio Canvas', 'items': ui_items},
    ]
    revisions = [
        ['0.1', '10/2026', pick(t('Audit UI/UX, chụp màn hình hiện trạng', 'UI/UX audit, current-state screenshots'), lang)],
        ['0.1.4', '05/11/2026', pick(t('Bản nháp tài liệu thiết kế giao diện (dự án đang phát triển)', 'Draft UI design document (project in development)'), lang)],
    ]
    return {
        'template': '07_UI_Design_Goc.docx',
        'title': pick(t('Thiết kế Giao diện – FlowGraph Extension', 'User Interface Design – FlowGraph Extension'), lang),
        'replace': cover_replace(lang, {'16/05/2025': '05/11/2026'}),
        'sections': sections(lang, secs),
        'post': chain(clean_drawing_placeholders, lambda doc, ctx: keep_captions(doc, ctx, ('Hình ', 'Figure ', 'UI-')),
                      front_post(lang, pick(t('Tài liệu Thiết kế Giao diện', 'User Interface Design Document'), lang),
                                 f'07_UI_Design_FlowGraph_{"VI" if lang == "vi" else "EN"}.docx', revisions=revisions)),
    }
