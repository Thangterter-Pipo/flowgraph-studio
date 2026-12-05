import type { AgentTool } from '../types';
import { videoIntentSchema } from '../planner/videoIntentSchema';

export const GRAPH_TOOL_DEFS: AgentTool[] = [
  {type:'function',function:{name:'plan_video_workflow',description:'Lập DAG video thông minh từ intent có entity (kèm hồ sơ Character DNA có cấu trúc dna + Voice Bible voice + anchorMode để dựng Bảng DNA nhân vật -> Hero Ref chuẩn studio), shot (kèm dialogue, speakerIds khóa lip-sync & ngậm miệng người nghe, spatial khóa vị trí trái/giữa/phải & số lượng đạo cụ), chiến lược từng cảnh (t2v, keyframe_i2v, reference, extend 16s Extend Forward, continuous videoLastFrame->i2v, morph interpolation), camera, thời lượng và ranh giới; kiểm tra capability registry, không sửa canvas/không render. Trả planId để dùng build_planned_video.',parameters:{type:'object',properties:{intent:videoIntentSchema},required:['intent'],additionalProperties:false}}},
  {type:'function',function:{name:'build_planned_video',description:'Áp dụng đúng DAG từ plan_video_workflow. Dùng mode="replace" khi dựng workflow MỚI khác chủ đề để xóa sạch workflow cũ (tránh chồng đè); dùng mode="reconcile" khi chỉnh sửa workflow hiện tại; dùng mode="append" chỉ khi thêm nhánh độc lập song song. Không render. Sau đó gọi validate_graph.',parameters:{type:'object',properties:{planId:{type:'string'},mode:{type:'string',enum:['reconcile','append','replace']}},required:['planId'],additionalProperties:false}}},
  {
    type: 'function',
    function: {
      name: 'get_available_nodes',
      description: 'Lấy danh sách tất cả các loại node được hỗ trợ trong FlowGraph Studio, bao gồm cổng vào (inputs), cổng ra (outputs) và các cấu hình mặc định.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_current_graph',
      description: 'Lấy trạng thái hiện tại của canvas gồm tất cả các node và các đường dây nối (edges).',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build_workflow',
      description: 'Dựng một workflow gồm nhiều node và dây nối trong MỘT lần thao tác. Dùng alias riêng cho mỗi node; nối bằng alias và handle chính xác từ get_available_nodes. Nếu đã plan_video_workflow, dùng build_planned_video với planId; không dựng lại từng phần thủ công. Kiểm tra toàn bộ trước khi áp dụng; không render hoặc tiêu credit. mode=replace yêu cầu xác nhận khi canvas có dữ liệu.',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['reconcile', 'append', 'replace'], description: 'replace để xóa workflow cũ khi dựng workflow mới khác chủ đề (tránh đè lên nhau); reconcile để cập nhật/dọn nhánh trên workflow hiện tại; append chỉ để thêm nhánh độc lập.' },
          nodes: { type: 'array', description: 'Các node của kế hoạch, theo thứ tự hợp lý; mỗi node có alias duy nhất, kind được hỗ trợ, title và config.', items: {
            type: 'object', properties: {
              alias: { type: 'string' }, kind: { type: 'string' }, title: { type: 'string' },
              config: { type: 'object' },
              x: { type: 'number' }, y: { type: 'number' },
            }, required: ['alias', 'kind'],
          }},
          edges: { type: 'array', description: 'Các dây nối tham chiếu alias nguồn/đích và handle hợp lệ. Reconcile/append có thể dùng source=existing:<nodeId> từ get_current_graph; target vẫn là alias node mới.', items: {
            type: 'object', properties: {
              source: { type: 'string' }, sourceHandle: { type: 'string' },
              target: { type: 'string' }, targetHandle: { type: 'string' },
            }, required: ['source', 'sourceHandle', 'target', 'targetHandle'],
          }},
        }, required: ['nodes', 'edges'], additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_node',
      description: 'Thêm một node mới vào canvas với loại node (kind), tiêu đề tùy chỉnh, vị trí và cấu hình ban đầu.',
      parameters: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            description: 'Loại node trong toàn bộ 31 loại được hỗ trợ: Tạo sinh (prompt, gemini, t2i, t2v, i2v, extend, interpolation, reference, creationAgent), Nhân vật (characterAssign, likenessCheck, likenessList), Xử lý ảnh (storyboardSplit, imageTransform, imageUpscale, imageSelect, uploadImage, imageInput), Video & Ghép (videoConcat, videoLastFrame, videoUpscale, videoInput, mediaInput), Tiện ích (note, download, condition, delay, cancelGeneration).',
          },
          title: {
            type: 'string',
            description: 'Tiêu đề hiển thị của node (ví dụ: "Cảnh 1: Xe chạy trong mưa", "Ghép Video Cuối").',
          },
          x: {
            type: 'number',
            description: 'Tọa độ X trên canvas (tùy chọn, mặc định tự tính).',
          },
          y: {
            type: 'number',
            description: 'Tọa độ Y trên canvas (tùy chọn, mặc định tự tính).',
          },
          config: {
            type: 'object',
            description: 'Cấu hình chi tiết (ví dụ: prompt, model, duration, aspectRatio, promptSource, ...).',
          },
        },
        required: ['kind'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'import_chat_image',
      description: 'Nhập hình ảnh do người dùng đính kèm hoặc dán trong khung chat vào workflow thành một node uploadImage cục bộ hợp lệ (lưu vào IndexedDB, chưa tốn credit), và tùy chọn nối ngay vào node đích (t2i, i2v, interpolation, reference...). Luôn dùng công cụ này khi người dùng gửi ảnh trong chat và muốn đưa ảnh đó vào workflow.',
      parameters: {
        type: 'object',
        properties: {
          attachmentId: {
            type: 'string',
            description: 'ID chính xác của ảnh đính kèm trong khung chat (nếu chỉ có 1 ảnh có thể bỏ trống).',
          },
          index: {
            type: 'integer',
            minimum: 1,
            description: 'Số thứ tự ảnh trong khung chat tính từ 1 (ví dụ: 1 = ảnh đầu tiên).',
          },
          title: {
            type: 'string',
            description: 'Tiêu đề hiển thị của node ảnh trên canvas (mặc định dùng tên file).',
          },
          targetNodeId: {
            type: 'string',
            description: 'Tùy chọn: ID của node đích trên canvas (ví dụ i2v, t2i, interpolation, uploadImage) để nối dây ngay hoặc nạp trực tiếp vào node uploadImage có sẵn.',
          },
          targetHandle: {
            type: 'string',
            description: 'Tùy chọn: cổng đích khi nối dây (ví dụ: "image" cho Start của i2v, "references" cho Ref của i2v/t2i, "startImage"/"endImage" cho interpolation).',
          },
          x: { type: 'number', description: 'Tọa độ X trên canvas (tùy chọn).' },
          y: { type: 'number', description: 'Tọa độ Y trên canvas (tùy chọn).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_reference_image',
      description: 'Sinh ảnh tham chiếu (nhân vật, bối cảnh, đạo cụ) thông qua AI Gateway (9Router /v1/images/generations) khi người dùng đã bật nguồn "AI Gateway" trong Cài đặt, rồi tự động lưu vào IndexedDB và tạo node uploadImage trên Canvas để nối vào workflow Google Flow.',
      parameters: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description: 'Mô tả hình ảnh chi tiết bằng tiếng Anh (tràn viền full-bleed edge-to-edge, không viền trắng, không khung trang trí, không chữ, không watermark, nền/ánh sáng rõ ràng để làm ảnh tham chiếu cho Google Flow).',
          },
          title: {
            type: 'string',
            description: 'Tiêu đề hiển thị của node uploadImage trên Canvas (VD: "Ref · Mướp").',
          },
          aspectRatio: {
            type: 'string',
            enum: ['16:9', '9:16', '1:1'],
            description: 'Tỷ lệ ảnh tham chiếu (mặc định 16:9).',
          },
          targetNodeId: {
            type: 'string',
            description: 'Tùy chọn: ID của node đích trên Canvas để nối dây ngay sau khi tạo.',
          },
          targetHandle: {
            type: 'string',
            description: 'Tùy chọn: cổng đích khi nối dây (image, references, startImage, endImage).',
          },
          x: { type: 'number', description: 'Tọa độ X trên canvas (tùy chọn).' },
          y: { type: 'number', description: 'Tọa độ Y trên canvas (tùy chọn).' },
        },
        required: ['prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_node_config',
      description: 'Cập nhật tiêu đề hoặc các thông số cấu hình của một node đã có trên canvas.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'ID của node cần cập nhật.',
          },
          title: {
            type: 'string',
            description: 'Tiêu đề mới của node (tùy chọn).',
          },
          expectedPrompt: {
            type: 'string',
            description: 'Prompt gốc trước khi sửa, dùng cho QC để chặn cập nhật khi node đã thay đổi.',
          },
          config: {
            type: 'object',
            description: 'Các cặp key-value cấu hình cần ghi đè hoặc bổ sung (ví dụ: { prompt: "...", duration: "10 seconds" }).',
          },
        },
        required: ['nodeId', 'config'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connect_nodes',
      description: 'Nối dây giữa cổng ra (output handle) của node nguồn với cổng vào (input handle) của node đích. Hệ thống sẽ tự kiểm tra tính tương thích dữ liệu giữa hai cổng.',
      parameters: {
        type: 'object',
        properties: {
          sourceNodeId: {
            type: 'string',
            description: 'ID của node nguồn phát dữ liệu.',
          },
          sourceHandle: {
            type: 'string',
            description: 'Tên cổng ra của node nguồn (ví dụ: prompt, image, video, shot1).',
          },
          targetNodeId: {
            type: 'string',
            description: 'ID của node đích nhận dữ liệu.',
          },
          targetHandle: {
            type: 'string',
            description: 'Tên cổng vào của node đích (ví dụ: prompt, image, videos, startImage, endImage).',
          },
        },
        required: ['sourceNodeId', 'sourceHandle', 'targetNodeId', 'targetHandle'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'disconnect_edge',
      description: 'Xóa một đường dây nối cụ thể trên canvas bằng edgeId.',
      parameters: {
        type: 'object',
        properties: {
          edgeId: {
            type: 'string',
            description: 'ID của dây nối cần xóa.',
          },
        },
        required: ['edgeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remove_node',
      description: 'Xóa một node khỏi canvas và tự động loại bỏ tất cả các dây nối gắn vào node đó.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'ID của node cần xóa.',
          },
        },
        required: ['nodeId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clear_canvas',
      description: 'Yêu cầu người dùng xác nhận trước khi xóa sạch tất cả node và dây nối trên canvas để dựng kịch bản hoàn toàn mới.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'auto_layout',
      description: 'Tự động tính toán lại vị trí các node trên canvas theo cấu trúc trực quan thẳng hàng, luồng pipeline hoặc dạng lưới để người dùng dễ nhìn.',
      parameters: {
        type: 'object',
        properties: {
          strategy: {
            type: 'string',
            enum: ['pipeline', 'diamond', 'grid'],
            description: 'Chiến lược dàn trang: pipeline (tuần tự ngang), diamond (phân nhánh ghép), grid (dạng lưới). Mặc định là pipeline.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'validate_graph',
      description: 'Chạy bộ kiểm tra quy tắc đồ thị (GraphValidator) để phát hiện các lỗi kết nối, cổng bắt buộc chưa nối, chu trình khép kín (cycle) hoặc dây nối treo trước khi yêu cầu render.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
];
