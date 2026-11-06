from specs.common import *  # noqa: F401,F403
from specs import facts as X

t = lambda vi, en: (vi, en)  # noqa: E731

HDR = [t('Tên trường', 'Field Name'), t('Kiểu dữ liệu', 'Data Type'), t('Khóa', 'Key'), t('Mô tả', 'Description')]
MAP_HDR = [t('Nguồn', 'Source'), t('Trường', 'Field'), t('Đích', 'Target'), t('Trường', 'Field'), t('Mô tả ánh xạ', 'Mapping Description')]


def spec(lang):
    secs = [
        {'h': '1.1 Purpose', 'items': [
            ('p', t('Tài liệu này mô tả thiết kế dữ liệu và ánh xạ dữ liệu của FlowGraph Extension. FlowGraph không dùng hệ quản trị CSDL; dữ liệu được lưu trong bộ nhớ trình duyệt (localStorage, chrome.storage.local, IndexedDB), còn media nằm ở Google Flow và chỉ được tham chiếu qua mediaId/projectId.',
                    'This document describes the data design and data mapping of FlowGraph Extension. FlowGraph uses no DBMS: data lives in browser storage (localStorage, chrome.storage.local, IndexedDB), while media stays in Google Flow and is referenced only by mediaId/projectId.')),
            ('p', pick(STATUS_NOTE[lang], lang)),
        ]},
        {'h': '1.2 Scop', 'en': '1.2 Scope', 'vi': '1.2 Scope', 'items': [
            ('p', t('Tài liệu tập trung vào:', 'This document focuses on:')),
            ('b', t('Các khóa lưu trữ và cấu trúc bản ghi (SavedWorkflow, RunRecord, settings, secrets).', 'Storage keys and record structures (SavedWorkflow, RunRecord, settings, secrets).')),
            ('b', t('Mô hình dữ liệu runtime: node, edge, MediaRef, kết quả node.', 'The runtime data model: nodes, edges, MediaRef, node results.')),
            ('b', t('Ánh xạ dữ liệu Google Flow ↔ FlowGraph và runtime ↔ lưu trữ.', 'Google Flow ↔ FlowGraph and runtime ↔ storage data mapping.')),
            ('b', t('Quy tắc migrate schema, xử lý dữ liệu hỏng và hạn mức lưu trữ.', 'Schema migration, corrupted-data handling and storage quota rules.')),
            ('b', t('Sơ đồ quan hệ thực thể (ERD) logic.', 'A logical entity relationship diagram (ERD).')),
            ('p', t('Không bao gồm:', 'It does not include:')),
            ('b', t('Cấu trúc lưu trữ nội bộ của Google Flow.', 'Google Flow internal storage structures.')),
            ('b', t('Cơ sở dữ liệu máy chủ hay đồng bộ đám mây (không có trong V1).', 'Server databases or cloud sync (not in V1).')),
            ('b', t('Chi tiết message bridge (xem 05.1, 05.2).', 'Bridge message details (see 05.1, 05.2).')),
            ('b', t('Thiết kế giao diện (xem 07).', 'UI design (see 07).')),
        ]},
        {'h': '1.3 Definitions, Acronyms, and Abbreviations', 'items': [
            ('table', [
                ['localStorage', t('Lưu trữ key–value đồng bộ của trang extension (Studio, Side Panel)', 'Synchronous key–value store of extension pages (Studio, Side Panel)')],
                ['chrome.storage.local', t('Lưu trữ của extension, dùng cho bí mật và trạng thái service worker', 'Extension storage, used for secrets and service-worker state')],
                ['IndexedDB', t('CSDL đối tượng của trình duyệt cho dữ liệu lớn (data URL, blob video)', 'Browser object database for large data (data URLs, video blobs)')],
                ['MediaRef', t('Tham chiếu media an toàn: mediaId, type, projectId', 'Safe media reference: mediaId, type, projectId')],
                ['schemaVersion', t('Phiên bản cấu trúc SavedWorkflow, hiện là 4', 'SavedWorkflow structure version, currently 4')],
            ], {'header': [t('Thuật ngữ', 'Acronym/Term'), t('Định nghĩa', 'Definition')]}),
        ]},
        {'h': '1.4 References', 'items': [
            ('p', 'src/ui/studio/workflowPersistence.ts, useRunHistory.ts, src/shared/secretStore.ts'),
            ('p', 'src/runtime/RuntimeValue.ts, CacheStore.ts, src/shared/bridge.ts, src/types/media.ts'),
            ('p', t('Tài liệu 04 (SRS), 05.1 (Kế hoạch tích hợp API).', 'Documents 04 (SRS), 05.1 (API Integration Plan).')),
            ('p', t('MDN – Web Storage API, IndexedDB; Chrome – chrome.storage.', 'MDN – Web Storage API, IndexedDB; Chrome – chrome.storage.')),
        ]},
        {'h': '2. System Overview', 'items': [
            ('table', [
                ['Google Flow', t('Dịch vụ từ xa', 'Remote service'), t('Project, media, tác vụ tạo', 'Projects, media, generation jobs'), t('Nguồn sự thật cho media; FlowGraph chỉ giữ ID', 'Source of truth for media; FlowGraph keeps IDs only')],
                ['FlowGraph (browser)', 'localStorage, chrome.storage.local, IndexedDB', t('Workflow, lịch sử chạy, cài đặt, secrets, artifact', 'Workflows, run history, settings, secrets, artifacts'), t('Lưu cục bộ, khóa theo dự án', 'Local persistence keyed by project')],
            ], {'header': [t('Hệ thống', 'System'), t('Loại lưu trữ', 'Database Type'), t('Dữ liệu chính', 'Main Tables'), t('Vai trò trong tích hợp', 'Role in Integration')]}),
        ]},
        {'h': '3.1 HUMAN Database Schema', 'vi': '3.1 localStorage Schema (Studio / Side Panel)', 'en': '3.1 localStorage Schema (Studio / Side Panel)', 'items': [
            ('p', t('Bảng 1 – Các khóa localStorage:', 'Table 1 – localStorage keys:')),
            ('table', [
                ['flowgraph.workflow.v1.<projectId>.<workflowId>', 'JSON (SavedWorkflow)', 'PK', t('Workflow đã lưu, khóa theo dự án và workflow', 'Saved workflow keyed by project and workflow')],
                ['flowgraph.workflow.corrupted.v1', 'JSON {reason, backedUpAt, raw}', '—', t('Sao lưu workflow không đọc được', 'Backup of an unreadable workflow')],
                ['flowgraph.runHistory.v1', 'JSON (RunRecord[])', '—', t('Lịch sử chạy, giữ 50 bản ghi gần nhất', 'Run history, last 50 records')],
                ['flowgraph.activeProject / cachedProjects.v1', 'JSON', '—', t('Dự án đang chọn và danh sách dự án đệm', 'Selected project and cached project list')],
                ['flowgraph.settings.v1', 'JSON', '—', t('Cài đặt (gateway URL, model, theme…) – không chứa AI key', 'Settings (gateway URL, model, theme…) – no AI key')],
                ['flowgraph.customTemplates.v1 / mediaLibrary.v1', 'JSON', '—', t('Mẫu workflow tự tạo; thư viện media', 'Custom templates; media library')],
                ['flowgraph.qualityMode.v1, flowgraph.copilotDock.*', 'string', '—', t('DRAFT/MASTER; trạng thái dock AI Director', 'DRAFT/MASTER; AI Director dock state')],
            ], {'header': [t('Khóa', 'Key'), t('Kiểu giá trị', 'Value Type'), t('Khóa chính', 'Key'), t('Mô tả', 'Description')]}),
            ('p', t('Bảng 2 – SavedWorkflow (schemaVersion = 4):', 'Table 2 – SavedWorkflow (schemaVersion = 4):')),
            ('table', [
                ['workflowId', 'string', 'PK', t('Định danh workflow', 'Workflow identifier')],
                ['schemaVersion', 'number', '—', t('4; v0–v3 được migrate khi nạp', '4; v0–v3 are migrated on load')],
                ['name / savedAt', 'string / ISO datetime', '—', t('Tên và thời điểm lưu', 'Name and save time')],
                ['projectBinding', '{projectId, projectName}', 'FK', t('Dự án sở hữu workflow', 'Owning project')],
                ['nodes / edges', 'FlowNode[] / FlowEdge[]', '—', t('Đồ thị theo định dạng React Flow', 'Graph in React Flow format')],
                ['runtimeResults', '{[nodeId]: RuntimeResult}', '—', t('Kết quả cuối của node, không có URL', 'Last node results, no URLs')],
            ], {'header': HDR}),
            ('p', t('Bảng 3 – FlowNode / FlowNodeData:', 'Table 3 – FlowNode / FlowNodeData:')),
            ('table', [
                ['id', 'string', 'PK', t('Định danh node', 'Node identifier')],
                ['type / position', 'string / {x, y}', '—', t('Loại hiển thị và vị trí trên canvas', 'Render type and canvas position')],
                ['data.kind', 'NodeKind', '—', t('Loại node: prompt, t2i, i2v, t2v, extend, videoConcat, download…', 'Node kind: prompt, t2i, i2v, t2v, extend, videoConcat, download…')],
                ['data.title / subtitle / tone', 'string', '—', t('Nhãn hiển thị', 'Display labels')],
                ['data.config', 'Record<string, string>', '—', t('Cấu hình: prompt, model, aspectRatio, duration, batchCount…', 'Config: prompt, model, aspectRatio, duration, batchCount…')],
                ['data.status', 'NodeStatus', '—', 'idle | queued | running | success | failed | skipped'],
                ['data.result', 'RuntimeResult?', 'FK', t('Kết quả media của node', 'Node media result')],
                ['data.maturity / capabilityLabel', 'string', '—', t('Mức độ hỗ trợ (VERIFIED, EXPERIMENTAL…)', 'Support level (VERIFIED, EXPERIMENTAL…)')],
                ['data.errorCode / cacheHit', 'string / boolean', '—', t('Mã lỗi cuối; kết quả lấy từ cache', 'Last error code; result came from cache')],
            ], {'header': HDR}),
            ('p', t('Bảng 4 – FlowEdge:', 'Table 4 – FlowEdge:')),
            ('table', [
                ['id', 'string', 'PK', t('Định danh cạnh', 'Edge identifier')],
                ['source / target', 'string', 'FK', t('Node nguồn / đích', 'Source / target node')],
                ['sourceHandle / targetHandle', 'string', '—', t('Cổng ra / vào (ví dụ image, prompt, videos)', 'Output / input port (e.g. image, prompt, videos)')],
                ['type', 'string', '—', t('Kiểu cạnh tùy chỉnh (AvoidObstacleEdge)', 'Custom edge type (AvoidObstacleEdge)')],
            ], {'header': HDR}),
        ]},
        {'h': '3.2 [Section / module name]', 'vi': '3.2 Run History, chrome.storage.local and IndexedDB', 'en': '3.2 Run History, chrome.storage.local and IndexedDB', 'items': [
            ('p', t('Bảng 5 – RunRecord (flowgraph.runHistory.v1):', 'Table 5 – RunRecord (flowgraph.runHistory.v1):')),
            ('table', [
                ['runId', 'string', 'PK', t('Định danh lần chạy', 'Run identifier')],
                ['workflowId / workflowName', 'string', 'FK', t('Workflow được chạy', 'Workflow that was run')],
                ['status', 'success | failed | cancelled', '—', t('Kết quả lần chạy', 'Run outcome')],
                ['projectId / projectName', 'string', 'FK', t('Chỉ ghi khi có dự án đang hoạt động', 'Recorded only with an active project')],
                ['startedAt / finishedAt', 'ISO datetime', '—', t('Thời gian', 'Timing')],
                ['nodeRuns[]', 'NodeRun[]', '—', t('nodeId, status, errorCode, errorMessage, diagnosticId, creditsUsed, result', 'nodeId, status, errorCode, errorMessage, diagnosticId, creditsUsed, result')],
            ], {'header': HDR}),
            ('p', t('Bảng 6 – chrome.storage.local:', 'Table 6 – chrome.storage.local:')),
            ('table', [
                ['flowgraph.secrets.v1', '{aiApiKey}', 'PK', t('AI key; không xuất cùng settings', 'AI key; never exported with settings')],
                ['flowgraph.developerMode.v1', 'boolean', '—', t('Bật chế độ nhà phát triển', 'Developer mode flag')],
                ['flowgraph_claimed_image_ids / _video_ids', 'string[] (≤ 500)', '—', t('ID media đã gán cho yêu cầu, chống gán nhầm', 'Media IDs already attributed, prevents misattribution')],
            ], {'header': HDR}),
            ('p', t('Bảng 7 – IndexedDB:', 'Table 7 – IndexedDB:')),
            ('table', [
                ['flowgraph_media_db / media_cache', 'object store', 'PK key', t('Data URL lớn của media cục bộ', 'Large data URLs of local media')],
                ['flowgraph-stitch-artifacts-v1 / artifacts', 'object store', 'PK stitch-idb:…', t('StitchArtifact {blob, duration, width, height}', 'StitchArtifact {blob, duration, width, height}')],
                [t('Kết quả runtime (cache)', 'Runtime result cache'), t('chỉ trong bộ nhớ', 'memory only'), t('fingerprint', 'fingerprint'), t('TTL 24 giờ, ≤ 200 mục, theo dự án; không lưu xuống đĩa', '24 h TTL, ≤ 200 entries, per project; never persisted')],
            ], {'header': HDR}),
            ('p', t('Bảng 8 – MediaRef (src/types/media.ts, RuntimeMediaRef):', 'Table 8 – MediaRef (src/types/media.ts, RuntimeMediaRef):')),
            ('table', [
                ['mediaId', 'string', 'PK', t('ID media trong Google Flow', 'Google Flow media ID')],
                ['type / provider', "'IMAGE' | 'VIDEO' / 'GOOGLE_FLOW'", '—', t('Loại media, nhà cung cấp', 'Media type, provider')],
                ['projectId / workflowId', 'string', 'FK', t('Dự án sở hữu (bắt buộc cho cô lập)', 'Owning project (required for isolation)')],
                ['mimeType / fileName', 'string', '—', 'image/jpeg, video/mp4'],
                ['previewUrl', t('string tạm thời', 'transient string'), '—', t('Không bao giờ lưu xuống đĩa', 'Never persisted')],
                ['segments', 'RuntimeMediaRef[]', '—', t('Dòng dõi Extend dùng khi ghép', 'Extend lineage used for stitching')],
            ], {'header': HDR}),
        ]},
        {'h': '4.1 Department Data Mapping', 'vi': '4.1 Media and Project Data Mapping', 'en': '4.1 Media and Project Data Mapping', 'items': [
            ('table', [
                ['Google Flow project', 'projectId / projectTitle', 'ProjectInfo, projectBinding', 'projectId / projectName', t('Gắn workflow với dự án; dùng để khóa lưu trữ', 'Binds a workflow to a project; used in storage keys')],
                ['Google Flow media', 'media name / mediaType', 'NormalizedMediaRef', 'mediaId / type', t('Chuẩn hóa IMAGE/VIDEO; thêm projectId', 'Normalized to IMAGE/VIDEO; projectId attached')],
            ], {'header': MAP_HDR}),
            ('p', t('Ánh xạ runtime → lưu trữ:', 'Runtime → storage mapping:')),
            ('table', [
                ['RuntimeNodeEvent', 'state', 'FlowNodeData', 'status', t('Cập nhật trạng thái node trên canvas', 'Updates the node state on the canvas')],
                ['RuntimeNodeEvent', 'result', 'SavedWorkflow.runtimeResults', '[nodeId]', t('Chỉ lưu mediaId/type/mimeType/fileName/projectId; bỏ URL', 'Stores only mediaId/type/mimeType/fileName/projectId; drops URLs')],
                ['RuntimeNodeEvent', 'error', 'NodeRun', 'errorCode / diagnosticId', t('Ghi vào lịch sử chạy', 'Written to run history')],
                ['RunSession', 'runId / state', 'RunRecord', 'runId / status', t('Lưu khi lần chạy kết thúc', 'Saved when the run ends')],
                ['Settings form', 'aiApiKey', 'chrome.storage.local', 'flowgraph.secrets.v1', t('Tách khỏi flowgraph.settings.v1', 'Kept apart from flowgraph.settings.v1')],
            ], {'header': MAP_HDR}),
        ]},
        {'h': '4.3 Position Data Mapping', 'vi': '4.2 Workflow Schema Migration Mapping', 'en': '4.2 Workflow Schema Migration Mapping', 'items': [
            ('table', [
                ['SavedWorkflow v0–v3', t('toàn bộ', 'all fields'), 'SavedWorkflow v4', t('toàn bộ', 'all fields'), t('Migrate tiến khi nạp; schema mới hơn không rõ thì chuyển sang khóa corrupted', 'Forward-migrated on load; an unknown newer schema is parked in the corrupted key')],
                ['FlowNodeData', 'signedPreviewUrl / transientUrl', '—', '—', t('Bị xóa trước khi lưu; chỉ giữ preview data:/blob: cục bộ', 'Removed before saving; only local data:/blob: previews are kept')],
            ], {'header': MAP_HDR}),
        ]},
        {'h': '5. Integration Logic Explanation', 'items': [
            ('p', t('Dữ liệu chảy giữa Google Flow, runtime và lưu trữ trình duyệt theo nguyên tắc: media ở lại Google Flow, FlowGraph chỉ lưu tham chiếu đã kiểm tra dự án.',
                    'Data flows between Google Flow, the runtime and browser storage on one principle: media stays in Google Flow; FlowGraph stores only project-checked references.')),
            ('p', t('Quy trình:', 'Process:')),
            ('b', t('Project Gate xác định projectId đang hoạt động.', 'The Project Gate determines the active projectId.')),
            ('b', t('Workflow được nạp từ khóa flowgraph.workflow.v1.<projectId>.<workflowId> và migrate về v4.', 'The workflow is loaded from flowgraph.workflow.v1.<projectId>.<workflowId> and migrated to v4.')),
            ('b', t('Kết quả cũ chỉ được khôi phục khi projectId của workflow khớp dự án hiện tại.', 'Old results are restored only when the workflow projectId matches the active project.')),
            ('b', t('Khi chạy, mỗi kết quả NormalizedMediaRef được gắn projectId tin cậy (mediaProvenance).', 'During a run each NormalizedMediaRef result gets a trusted projectId (mediaProvenance).')),
            ('b', t('Autosave ghi lại workflow đã làm sạch; lịch sử chạy được ghi khi lần chạy kết thúc.', 'Autosave writes the sanitized workflow; run history is written when the run ends.')),
            ('b', t('Artifact ghép video được lưu ở IndexedDB và tham chiếu bằng ID stitch-idb:…', 'Stitched video artifacts are stored in IndexedDB and referenced by stitch-idb:… IDs.')),
            ('p', t('Xử lý lỗi:', 'Error handling:')),
            ('b', t('QuotaExceededError: bỏ localDataUrl rồi ghi lại.', 'QuotaExceededError: drop localDataUrl values and write again.')),
            ('b', t('JSON hỏng hoặc schema lạ: sao lưu sang flowgraph.workflow.corrupted.v1, mở canvas trống.', 'Corrupt JSON or unknown schema: back up to flowgraph.workflow.corrupted.v1 and open an empty canvas.')),
            ('b', t('mediaId cục bộ giả (local-, dropped-, local-vid-) không bao giờ được khôi phục thành success.', 'Local pseudo mediaIds (local-, dropped-, local-vid-) are never restored as success.')),
            ('b', t('Thiếu projectId hoặc lệch dự án: fail-closed, không ghi kết quả.', 'Missing projectId or project mismatch: fail closed, no result written.')),
            ('p', t('Luồng hệ thống:', 'System flow:')),
            ('p', t('Google Flow (media) → Service Worker (NormalizedMediaRef) → Runtime (RuntimeMediaRef + provenance) → UI (FlowNodeData) → localStorage (SavedWorkflow, RunRecord).',
                    'Google Flow (media) → Service Worker (NormalizedMediaRef) → Runtime (RuntimeMediaRef + provenance) → UI (FlowNodeData) → localStorage (SavedWorkflow, RunRecord).')),
        ]},
        {'h': '6. Entity Relationship Diagram', 'items': [
            ('img', d('erd.png'), {'max_h': 6.5}),
        ]},
        {'h': '7. Summary and Future Work', 'items': [
            ('p', t('Thiết kế dữ liệu V1 đơn giản, cục bộ và an toàn: không lưu bí mật xác thực hay URL ký, mọi bản ghi gắn với dự án. Hướng phát triển: mô hình Scene/Shot/Sequence cho film layer (Phase 3), lưu phiên bản dự án, và tùy chọn đồng bộ đám mây/đa người dùng (2027+).',
                    'The V1 data design is simple, local and safe: no auth secrets or signed URLs are stored, and every record is bound to a project. Future work: a Scene/Shot/Sequence model for the film layer (Phase 3), project versioning, and optional cloud sync/multi-user support (2027+).')),
        ]},
    ]
    return {
        'template': '06_Database_Design_Data_Mapping_Goc.docx',
        'title': pick(t('Thiết kế Dữ liệu & Ánh xạ Dữ liệu – FlowGraph Extension', 'Database Design & Data Mapping – FlowGraph Extension'), lang),
        'replace': cover_replace(lang, {'API Integration Plan Document': 'Database Design & Data Mapping Document'}),
        'sections': sections(lang, secs),
        'post': chain(keep_captions, front_post(lang, pick(t('Thiết kế Dữ liệu & Ánh xạ Dữ liệu', 'Database Design & Data Mapping'), lang),
                                                 f'06_Database_Design_Data_Mapping_FlowGraph_{"VI" if lang == "vi" else "EN"}.docx')),
    }
