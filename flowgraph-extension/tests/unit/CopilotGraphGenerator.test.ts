import { describe, it, expect, vi } from 'vitest';
vi.mock('../../src/adapters/gemini/GatewayGeminiAdapter', () => ({
  GatewayGeminiAdapter: class {
    async enhancePrompt(): Promise<string> { throw new Error('Test-only offline AI fallback'); }
  },
}));
import {
  parseCopilotPromptFallback,
  generateWorkflowFromPrompt,
} from '../../src/ui/studio/CopilotGraphGenerator';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { supportedKinds } from '../../src/runtime/executors';
import { registryModelResolver } from '../../src/runtime/registryModelResolver';
import { portsForKind } from '../../src/ui/studio/ports';


function validateGenerated(template: Awaited<ReturnType<typeof generateWorkflowFromPrompt>>['template']) {
  const nodes = template.nodes.map((n) => ({
    id: n.id,
    kind: n.data.kind,
    config: n.data.config || {},
    inputs: portsForKind(n.data.kind).inputs,
    outputs: portsForKind(n.data.kind).outputs,
  }));
  return validateGraph(nodes, template.edges, {
    activeProject: { projectId: 'test-proj' },
    supportedKinds,
    modelResolver: registryModelResolver,
  });
}

describe('CopilotGraphGenerator - AI Director Engine', () => {
  it('phân tích chính xác prompt có từ khóa Cửu Cung 9 Ô', () => {
    const raw = 'Phim kịch bản Cửu Cung 9 ô: Linh 17 tuổi cứu mèo con trong mưa đêm Hà Nội, nhận nuôi và cùng chiến thắng hội thi vẽ.';
    const parsed = parseCopilotPromptFallback(raw);
    expect(parsed.strategy).toBe('STORYBOARD_9GRID');
    expect(parsed.scenes.length).toBe(9);
  });

  it('phân tích chính xác format kịch bản đánh số nhiều cảnh (Multi-Scene)', () => {
    const raw = `
    Kịch bản phim: Thám tử mèo
    1. Thám tử mèo phát hiện dấu chân bí ẩn trong thư viện.
    2. Chạy theo vệt sáng ra sân sau.
    3. Tìm thấy quyển sách cổ bị đánh cắp dưới gốc cây sồi.
    4. Mỉm cười đắc thắng dưới ánh trăng rằm.
    `;
    const parsed = parseCopilotPromptFallback(raw);
    expect(parsed.strategy).toBe('MULTI_SCENE');
    expect(parsed.scenes.length).toBe(4);
    expect(parsed.scenes[0].prompt).toContain('Thám tử mèo phát hiện');
    expect(parsed.scenes[3].prompt).toContain('Mỉm cười đắc thắng');
  });

  it('phân tích chính xác format kịch bản gạch đầu dòng (- hoặc *)', () => {
    const raw = `
    - Phi hành gia đáp xuống sao Hỏa
    - Gặp bão cát màu tím khổng lồ
    - Tìm thấy hang động pha lê phát sáng
    `;
    const parsed = parseCopilotPromptFallback(raw);
    expect(parsed.strategy).toBe('MULTI_SCENE');
    expect(parsed.scenes.length).toBe(3);
    expect(parsed.scenes[1].prompt).toContain('bão cát màu tím');
  });

  it('phân tích prompt tự do 1 câu thành quy trình Video Đơn Lẻ (Single Shot)', () => {
    const raw = 'Một cô gái tóc ngắn mặc áo mưa vàng đạp xe qua cánh đồng hoa hướng dương.';
    const parsed = parseCopilotPromptFallback(raw);
    expect(parsed.strategy).toBe('SINGLE_SHOT');
    expect(parsed.scenes.length).toBe(1);
  });

  it('tạo đồ thị Cửu Cung 9 Ô hoàn chỉnh với đầy đủ các liên kết hợp lệ', async () => {
    const { template, summary } = await generateWorkflowFromPrompt('Cửu cung 9 ô hành trình Linh và mèo Mít');
    expect(template.nodes.length).toBeGreaterThanOrEqual(8);
    expect(template.edges.length).toBeGreaterThanOrEqual(7);
    expect(summary).toContain('Cửu Cung 9 Ô');

    const report = validateGenerated(template);
    expect(report.valid, JSON.stringify(report.errors, null, 2)).toBe(true);
    expect(template.nodes.filter((n) => n.data.kind === 'i2v')).toHaveLength(9);
    const videoEdges = template.edges.filter((e) => e.target === 'cp-stitch-timeline');
    expect(videoEdges).toHaveLength(9);
    expect(videoEdges.every((e) => e.targetHandle === 'videos')).toBe(true);
    expect(template.nodes.find((n) => n.id === 'cp-stitch-timeline')?.data.config.transition).toBe('cut');

  });

  it('tạo đồ thị Multi-Scene tuần tự và kiểm tra kết nối Stitch Timeline', async () => {
    const raw = `
    Cảnh 1: Con tàu vũ trụ xuất phát
    Cảnh 2: Bay qua vành đai sao Thổ
    Cảnh 3: Tiến vào lỗ sâu không gian
    `;
    const { template, summary } = await generateWorkflowFromPrompt(raw);
    expect(template.nodes.some((n) => n.id === 'cp-stitch-timeline')).toBe(true);
    expect(template.nodes.some((n) => n.id === 'cp-final-film')).toBe(true);
    expect(summary).toContain('phân cảnh');
    const report = validateGenerated(template);
    expect(report.valid, JSON.stringify(report.errors, null, 2)).toBe(true);
  });

  it('builds a valid single-shot workflow with real port definitions', async () => {
    const { template } = await generateWorkflowFromPrompt('Một chú mèo đi dưới mưa.');
    const report = validateGenerated(template);
    expect(report.valid, JSON.stringify(report.errors, null, 2)).toBe(true);
  });
});
