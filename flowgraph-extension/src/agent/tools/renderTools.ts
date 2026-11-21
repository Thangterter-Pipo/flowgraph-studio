import type { AgentTool } from '../types';

export const RENDER_TOOL_DEFS: AgentTool[] = [
  {
    type: 'function',
    function: {
      name: 'request_render_approval',
      description: 'Trình bày tóm tắt kịch bản, các phân cảnh đã dựng và số lượng node/chi phí ước tính để người dùng DUYỆT một lần trước khi kích hoạt render thực tế.',
      parameters: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Tên phim hoặc tiêu đề workflow.',
          },
          summary: {
            type: 'string',
            description: 'Đánh giá phân tích của đạo diễn AI về bố cục, nhịp điệu và lý do thiết kế đồ thị.',
          },
          scenes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'number' },
                title: { type: 'string' },
                prompt: { type: 'string' },
                model: { type: 'string' },
                duration: { type: 'string' },
              },
              required: ['index', 'title', 'prompt'],
            },
            description: 'Danh sách các phân cảnh trong phim.',
          },
          estimatedCredits: {
            type: 'string',
            description: 'Ước tính số credit hoặc ghi chú chi phí.',
          },
          mode: {
            type: 'string',
            enum: ['continue', 'restart'],
            description: 'Phê duyệt đúng chế độ chạy; mặc định continue.',
          },
        },
        required: ['title', 'summary', 'scenes'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trigger_render',
      description: 'Kích hoạt quy trình render các node video/ảnh trên Google Flow runtime. Chỉ gọi sau khi đã validate_graph thành công (0 lỗi) và sau khi đã nhận được duyệt kịch bản (hoặc khi người dùng yêu cầu chạy render ngay).',
      parameters: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['continue', 'restart'],
            description: "Chế độ chạy: 'continue' (tận dụng kết quả cũ, mặc định) hoặc 'restart' (chạy lại tất cả, cần phê duyệt riêng).",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_run_status',
      description: 'Đọc trạng thái thực thi hiện tại của quy trình làm phim: tiến độ các node, trạng thái render trên Google Flow và phản hồi hệ thống.',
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
      name: 'cancel_render',
      description: 'Dừng hoặc hủy bỏ quy trình render đang chạy trên Google Flow.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
];
