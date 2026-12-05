import { describe, it, expect, vi, afterEach } from 'vitest';
import { composeDirectorContext, MAX_SKILL_CHARS } from '../../src/agent/context/ContextComposer';
import { isExplicitNoRenderPrompt, routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { selectToolsForRoute } from '../../src/agent/router/toolScoping';
import { compileShotPrompt, sanitizeCinematicText } from '../../src/agent/planner/PromptCompiler';
import { compileVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import { compileStoryDnaToVideoIntent, createStoryVariationBatch, saveStoryDna } from '../../src/agent/story/UniversalStoryEngine';
import { AGENT_TOOLS, FlowGraphAgentToolRunner, type ToolExecutionContext } from '../../src/agent/FlowGraphAgentTools';
import { FlowGraphAgent } from '../../src/agent/FlowGraphAgent';
import { auditPrompt } from '../../src/ui/studio/promptSkills/promptRules';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';

function createRunner() {
  let nodes: FlowNode[] = [];
  let edges: FlowEdge[] = [];
  const ctx: ToolExecutionContext = {
    getNodes: () => nodes,
    setNodes: (u) => { nodes = u(nodes); },
    getEdges: () => edges,
    setEdges: (u) => { edges = u(edges); },
    getActiveProject: () => ({ projectId: 'cinema-proj-1' }),
    onRequestApproval: vi.fn().mockResolvedValue(true),
  };
  return {
    runner: new FlowGraphAgentToolRunner(ctx),
    ctx,
    get nodes() { return nodes; },
    get edges() { return edges; },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AI Video Prompt Pipeline — Multilingual Intent Routing & Recovered Skills', () => {
  it('routes Vietnamese & English T2V, I2V with attached media, multi-scene scripts, canvas edits, and memory writes accurately', () => {
    // Multi-scene script without explicit "tạo video" verb
    expect(routeDirectorIntent('Cảnh 1: Bình minh trên vịnh Hạ Long sương mờ. Cảnh 2: Thuyền gỗ lướt nhẹ qua núi đá.').route).toBe('production');
    expect(routeDirectorIntent('Scene 1: Rain falls on neon asphalt. Scene 2: A cyber-detective steps out of a cab.').route).toBe('production');

    // Commercial / TVC / shoot / animate
    expect(routeDirectorIntent('Quay một TVC nước hoa sang trọng 15s tỷ lệ 9:16').route).toBe('production');
    expect(routeDirectorIntent('Shoot a 20s cinematic trailer about a samurai at sunset').route).toBe('production');

    // Attached image + I2V motion request -> production (must have build tools, not inspect)
    const i2vRoute = routeDirectorIntent('Biến ảnh này thành video chuyển động chậm 8s', true);
    expect(i2vRoute.route).toBe('production');
    expect(selectToolsForRoute(i2vRoute.route, AGENT_TOOLS).some((t) => t.function.name === 'build_workflow')).toBe(true);
    expect(routeDirectorIntent('Animate this keyframe with a slow dolly-in', true).route).toBe('production');

    // Pure media inspection without generation intent -> inspect
    expect(routeDirectorIntent('Kiểm tra bố cục bức ảnh này giúp tôi', true).route).toBe('inspect');

    // Canvas edit commands (VN & EN)
    expect(routeDirectorIntent('Đổi thời lượng cảnh 2 sang 8 giây').route).toBe('production');
    expect(routeDirectorIntent('Xóa node số 3 khỏi canvas').route).toBe('production');
    expect(routeDirectorIntent('Dàn trang lại bố cục workflow').route).toBe('production');
    expect(routeDirectorIntent('Change duration of shot 2 to 8s').route).toBe('production');

    // Film Bible / Story DNA / Custom Skill write commands expose write tools
    const bibleRoute = routeDirectorIntent('Nhớ nhân vật Linh mặc áo đỏ cho phim này');
    expect(bibleRoute.route).toBe('production');
    expect(selectToolsForRoute(bibleRoute.route, AGENT_TOOLS).some((t) => t.function.name === 'update_film_bible')).toBe(true);
    expect(routeDirectorIntent('Sinh thêm 4 tập biến thể từ Story DNA vừa lưu').route).toBe('production');

    // Pure explanation remains chat
    expect(routeDirectorIntent('Giải thích sự khác nhau giữa i2v và reference').route).toBe('chat');

    // Short Vietnamese approval/proceed confirmations unlock production build tools
    expect(routeDirectorIntent('ok chốt').route).toBe('production');
    expect(routeDirectorIntent('chốt nhé').route).toBe('production');
    expect(routeDirectorIntent('duyệt, triển khai đi').route).toBe('production');
    expect(routeDirectorIntent('xin chào').route).toBe('chat');
  });

  it('loads recovered cinematography (lighting & color) and audio-design skills by default on production within MAX_SKILL_CHARS', () => {
    const drama = composeDirectorContext('Tạo phim ngắn điện ảnh 3 cảnh về nữ thám tử Linh đi dưới mưa đêm');
    expect(drama.route).toBe('production');
    expect(drama.deferred).toEqual([]);
    expect(drama.chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);
    expect(drama.loaded).toEqual(expect.arrayContaining([
      'cinematography',
      'audio-design',
      'character-consistency',
      'prompt-engineering',
      'shot-planning',
      'transition-planning',
    ]));
    expect(drama.systemPrompt).toContain('motivated key/fill/rim');
    expect(drama.systemPrompt).toContain('NEVER write raw Kelvin');

    // Pure landscape montage still omits character-consistency while getting cinematography & audio-design
    const landscape = composeDirectorContext('Tạo video phong cảnh vùng cao nguyên sương sớm');
    expect(landscape.loaded).toContain('cinematography');
    expect(landscape.loaded).toContain('audio-design');
    expect(landscape.loaded).not.toContain('character-consistency');
    expect(landscape.deferred).toEqual([]);
  });

  it('recognizes explicit Vietnamese & English no-render directives', () => {
    expect(isExplicitNoRenderPrompt('Tạo workflow 15s, không tự động render')).toBe(true);
    expect(isExplicitNoRenderPrompt('Dựng kịch bản 3 cảnh, chưa cần bấm render')).toBe(true);
    expect(isExplicitNoRenderPrompt('Build a 3-shot sci-fi workflow, plan only without rendering')).toBe(true);
    expect(isExplicitNoRenderPrompt('Chỉ dựng đồ thị 4 cảnh')).toBe(true);
    expect(isExplicitNoRenderPrompt('Tạo workflow 15s và render ngay')).toBe(false);
  });
});

describe('PromptCompiler & WorkflowPlanner — Cinema Hygiene, Keyframe Safety & 1:1 Handling', () => {
  it('sanitizes em dashes, raw Kelvin tokens, #hex leaks, and conflicting buzzwords so auditPrompt reports zero warnings', () => {
    const stylized = sanitizeCinematicText(
      'Medium tracking shot — cute orange chef cat stirring ramen, 3200K warm lamp #FFAA33, photorealistic 8k uhd trending on artstation masterpiece, non-photorealistic cel shading',
      true,
    );
    expect(stylized.changed).toBe(true);
    expect(stylized.text).not.toContain('—');
    expect(stylized.text).not.toMatch(/\b3200K\b/i);
    expect(stylized.text).toContain('warm tungsten light');
    expect(stylized.text).not.toContain('#FFAA33');
    expect(stylized.text).not.toMatch(/\b(?:artstation|masterpiece|8k)\b/i);
    expect(stylized.text).toContain('non-photorealistic');
    expect(stylized.text).not.toMatch(/(?<!non-)photorealistic/i);
    expect(auditPrompt(stylized.text).filter((i) => i.severity !== 'INFO')).toEqual([]);

    // Genuine live-action photorealistic style keeps "photorealistic" while still cleaning em-dash & Kelvin leaks
    const liveAction = compileShotPrompt({
      camera: 'Handheld medium close-up — shallow DOF',
      core: ['Elderly fisherman mending nets on wooden pier'],
      lighting: '5600K crisp coastal morning light',
      style: 'Photorealistic live-action documentary cinema',
      audio: 'Gentle harbour waves and creaking wood',
    });
    expect(liveAction.text.toLowerCase()).toContain('photorealistic live-action');
    expect(liveAction.text).toContain('natural daylight');
    expect(auditPrompt(liveAction.text).filter((i) => i.severity !== 'INFO')).toEqual([]);
  });

  it('absorbs adjacent lighting words around Kelvin tokens without duplicate phrasing while keeping standalone tokens intact', () => {
    const deduped = sanitizeCinematicText('Warm 3200K tungsten lighting over wooden table');
    expect(deduped.changed).toBe(true);
    expect(deduped.text).toBe('warm tungsten lighting over wooden table');

    expect(sanitizeCinematicText('Warm 3200K tungsten lighting').text).toBe('warm tungsten lighting');
    expect(sanitizeCinematicText('3200K key').text).toBe('warm tungsten light key');
    expect(sanitizeCinematicText('Cool 6500K daylight lighting').text).toBe('cool daylight');
    expect(sanitizeCinematicText('5600K daylight').text).toBe('natural daylight');
    expect(sanitizeCinematicText('4000K lighting').text).toBe('warm golden lighting');
    expect(auditPrompt(deduped.text).filter((i) => i.severity !== 'INFO')).toEqual([]);
  });

  it('excludes dialogue/SFX audio from t2i still keyframes while preserving audio on video shot prompts', async () => {
    const s = createRunner();
    const planned = await s.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'sci-fi thriller',
        durationSeconds: 10,
        aspectRatio: '16:9',
        style: 'Anamorphic cinema, moody rain-soaked neon',
        entities: [
          { id: 'KIRA', description: '28-year-old courier in matte black rain jacket with silver collar', consistency: 'strict' },
        ],
        shots: [
          {
            id: 'S1',
            action: 'Kira crouches beside a glowing terminal and inspects a data drive',
            camera: 'Low-angle medium shot, slow dolly-in',
            lighting: 'Cool cyan monitor key light with warm amber street rim glow',
            environment: 'Narrow rain-slicked Tokyo back alley with steam vents',
            audio: 'Spoken dialogue "Found the signal" over rain pattering on asphalt',
            durationSeconds: 5,
            entityIds: ['KIRA'],
            boundary: 'initial',
            strategy: 'keyframe_i2v',
          },
          {
            id: 'S2',
            action: 'Kira sprints down the alley as camera whip-pans right',
            camera: 'Lateral tracking shot',
            lighting: 'Cool cyan and amber wet reflections',
            environment: 'Narrow rain-slicked Tokyo back alley',
            audio: 'Splashing footsteps on wet pavement and distant siren',
            durationSeconds: 5,
            entityIds: ['KIRA'],
            boundary: 'whip_pan',
            strategy: 'reference',
          },
        ],
      },
    });

    expect(planned.success, planned.error).toBe(true);
    const keyframePrompt = planned.graph.nodes.find((n: { alias: string }) => n.alias === 'shot0keyp')?.config.prompt ?? '';
    const videoShotPrompt = planned.graph.nodes.find((n: { alias: string }) => n.alias === 'shot0p')?.config.prompt ?? '';
    const whipShotPrompt = planned.graph.nodes.find((n: { alias: string }) => n.alias === 'shot1p')?.config.prompt ?? '';

    // Keyframe t2i prompt MUST NOT contain spoken dialogue/audio (prevents speech bubbles in generated image)
    expect(keyframePrompt).not.toContain('Found the signal');
    expect(keyframePrompt).toContain('Narrow rain-slicked Tokyo back alley');
    expect(keyframePrompt).toContain('Cool cyan monitor key light');

    // Video shot prompt MUST contain audio + lighting + environment + whip-pan exit cue
    expect(videoShotPrompt).toContain('Audio: Spoken dialogue "Found the signal"');
    expect(videoShotPrompt).toContain('whip-pan');
    expect(whipShotPrompt).toContain('whip-pan');

    const built = await s.runner.executeTool('build_planned_video', { planId: planned.planId });
    expect(built.success).toBe(true);
    const validation = await s.runner.executeTool('validate_graph', {});
    expect(validation.valid).toBe(true);
    expect(validation.warnings.filter((w: { code: string }) => w.code.startsWith('PROMPT_'))).toEqual([]);
  });

  it('gracefully compiles aspectRatio="1:1" into valid 16:9 Flow nodes with 1:1 center-safe framing and warning', async () => {
    const s = createRunner();
    const planned = await s.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'product commercial',
        durationSeconds: 5,
        aspectRatio: '1:1',
        entities: [],
        shots: [
          { id: 'S1', action: ' Matte ceramic coffee cup rotating on oak pedestal with rising steam', durationSeconds: 5, entityIds: [], boundary: 'initial', strategy: 't2v' },
        ],
      },
    });
    expect(planned.success, planned.error).toBe(true);
    expect(planned.warnings.some((w: string) => w.includes('1:1 square video is not natively supported'))).toBe(true);
    const shotPrompt = planned.graph.nodes.find((n: { alias: string }) => n.alias === 'shot0p')?.config.prompt ?? '';
    expect(shotPrompt).toContain('1:1 square-safe');
    const built = await s.runner.executeTool('build_planned_video', { planId: planned.planId });
    expect(built.success).toBe(true);
    expect((await s.runner.executeTool('validate_graph', {})).valid).toBe(true);
  });
});

describe('UniversalStoryEngine -> VideoIntent End-to-End Bridge & Network Resilience', () => {
  it('compiles 20-component UniversalStoryDna directly into a validated multi-shot FlowGraph DAG', async () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    const dna = saveStoryDna({
      id: 'dna:cyber-pho',
      story: {
        theme: 'Tình người nơi quán phở đêm tương lai',
        genre: 'sci-fi slice_of_life',
        characters: [
          { id: 'ba_tu', name: 'Bà Tư', role: 'protagonist', traits: 'Bà chủ quán 60 tuổi, tóc bạc búi gọn, tạp dề vải chàm' },
        ],
        world: 'Hà Nội năm 2088 đèn lồng hologram',
        setting: 'Quán phở vỉa hè gỗ ấm dưới hiên mưa nhỏ',
        time: 'Đêm khuya mưa phùn ấm áp',
        initial_state: 'Nồi nước dùng sôi lăn tăn tỏa hương quế hồi',
        actions: ['Chần bánh phở', 'Chan nước dùng nóng hổi'],
        objects: ['bát gốm Bát Tràng', 'muôi đồng'],
        outcome: 'Bát phở nóng trao tận tay vị khách đi mưa',
      },
      disabled_components: ['obstacles', 'turning_points', 'climax'],
      structure: {
        type: 'slice_of_life',
        beats: [
          { id: 'b1', phase: 'initial', summary: 'Bà Tư mở nắp nồi nước dùng bốc hơi nghi ngút dưới ánh đèn ấm', transitionHint: 'cut' },
          { id: 'b2', phase: 'progression', summary: 'Bà Tư thoăn thoắt chần bánh phở và chan nước dùng vào bát gốm', transitionHint: 'continuous' },
          { id: 'b3', phase: 'outcome', summary: 'Bà Tư mỉm cười đặt bát phở nóng hổi lên bàn gỗ trước hiên mưa', transitionHint: 'cut' },
        ],
      },
      presentation: {
        visual_style: 'Cinematic photorealistic live-action, warm tungsten glow against cool rainy night',
        aspect_ratio: '9:16',
        duration: 15,
      },
      variation: { locked_fields: ['characters'], variable_fields: ['world', 'setting'] },
    }, 'cinema-proj-1', st);

    const intent = compileStoryDnaToVideoIntent(dna, { qualityTarget: 'master' });
    expect(intent.durationSeconds).toBe(15);
    expect(intent.aspectRatio).toBe('9:16');
    expect(intent.shots).toHaveLength(3);
    expect(intent.shots[1]?.boundary).toBe('continuous');

    const compiled = compileVideoIntent(intent, 'cinema-proj-1');
    expect(compiled.shotCount).toBe(3);
    expect(compiled.methods).toContain('i2v');

    const s = createRunner();
    const planRes = await s.runner.executeTool('plan_video_workflow', { intent });
    expect(planRes.success).toBe(true);
    const buildRes = await s.runner.executeTool('build_planned_video', { planId: planRes.planId });
    expect(buildRes.success).toBe(true);
    expect((await s.runner.executeTool('validate_graph', {})).valid).toBe(true);

    // Batch variations on world + setting adapt beats cleanly
    const batch = createStoryVariationBatch(dna.id, {
      axes: {
        world: ['Trạm vũ trụ quỹ đạo Trái Đất', 'Thành phố ngầm dưới lòng biển'],
        setting: ['Khoang bếp kính nhìn ra các vì sao', 'Quán nhỏ bên vòm kính san hô phát sáng'],
      },
      count: 2,
      similarityThreshold: 0.92,
    }, 'cinema-proj-1', st);
    expect(batch.created.length).toBe(2);
  });

  it('continues FlowGraphAgent.runPrompt cleanly even if YouTube storyboard fetch fails CORS/network and localStorage is absent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const s = createRunner();
    const agent = new FlowGraphAgent(s.ctx, { maxTurns: 4 });
    const chatSpy = vi.spyOn((agent as unknown as { client: { chat: (...a: unknown[]) => Promise<unknown> } }).client, 'chat')
      .mockResolvedValueOnce({ message: { role: 'assistant', content: 'Đã ghi nhận link YouTube; không tải được khung hình do mạng.' } });

    const res = await agent.runPrompt('Kiểm tra xem https://youtube.com/shorts/riqjdNVlG_s có dựng được không');
    expect(res.success).toBe(true);
    const sentMessages = chatSpy.mock.calls[0]?.[0] as Array<{ role: string; content: unknown }>;
    expect(sentMessages.some((m) => typeof m.content === 'string' && m.content.includes('YOUTUBE LINK DETECTED'))).toBe(true);
  });
});
