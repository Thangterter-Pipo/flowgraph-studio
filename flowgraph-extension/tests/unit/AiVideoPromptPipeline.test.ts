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
import {
  applyTemplateMentionSelection,
  expandTemplateMentionsForDirector,
  filterTemplateMentionOptions,
  findActiveTemplateQuery,
  listTemplateMentionOptions,
} from '../../src/agent/templates/templateMentions';
import { fetchGatewayImageModels, generateGatewayImage } from '../../src/agent/gatewayImageClient';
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

  it('triggers bounded professional self-review in plan_video_workflow when actionable warnings exist and clears after refinement', async () => {
    const s = createRunner();
    const sparseIntent = {
      genre: 'noir drama',
      style: 'Cinematic photorealistic live-action',
      aspectRatio: '16:9' as const,
      durationSeconds: 16,
      entities: [
        { id: 'linh', consistency: 'strict', description: 'Young Vietnamese detective woman' },
      ],
      shots: [
        {
          id: 's1',
          strategy: 'reference' as const,
          durationSeconds: 8,
          boundary: 'initial',
          action: 'Linh walks through a rainy alley and looks around cautiously under neon streetlamps',
          camera: 'medium wide tracking shot',
          entityIds: ['linh'],
        },
        {
          id: 's2',
          strategy: 'reference' as const,
          durationSeconds: 8,
          boundary: 'hard_cut',
          action: 'Linh pushes the wet iron door open and steps inside the dim corridor',
          camera: 'medium shot',
          entityIds: ['linh'],
        },
      ],
    };

    const pass1 = await s.runner.executeTool('plan_video_workflow', { intent: sparseIntent }) as {
      success: boolean;
      planPass: number;
      selfReviewRequired: boolean;
      actionableWarnings: string[];
      note: string;
    };
    expect(pass1.success).toBe(true);
    expect(pass1.planPass).toBe(1);
    expect(pass1.actionableWarnings.length).toBeGreaterThan(0);
    expect(pass1.selfReviewRequired).toBe(true);
    expect(pass1.note).toMatch(/self-review/i);

    // Refined pass resolves sparse DNA + adds close-up emotional beat
    const refinedIntent = {
      ...sparseIntent,
      entities: [
        {
          id: 'linh',
          consistency: 'strict',
          description: '26-year-old Vietnamese detective woman in weathered dark navy trench coat',
          dna: {
            ageGender: '26-year-old Vietnamese woman',
            face: 'oval face, sharp dark eyes, light freckles, subtle scar on left brow',
            hair: 'shoulder-length straight jet-black hair tucked behind ears',
            wardrobe: 'weathered dark navy trench coat over charcoal turtleneck, silver watch',
            proportions: 'slender 165cm build, upright poised posture',
            accessories: 'worn leather satchel strapped diagonally',
            personality: 'calm, observant, quietly determined',
            forbiddenDrift: 'never change coat color, never add glasses, keep hair length fixed',
          },
        },
      ],
      shots: [
        sparseIntent.shots[0],
        {
          id: 's2',
          strategy: 'reference' as const,
          durationSeconds: 8,
          boundary: 'hard_cut',
          action: 'Linh pauses at the iron door with a resolved expression, exhales visibly in the cool night air and grips the cold iron handle',
          camera: 'close-up emotional reaction shot, shallow depth of field',
          entityIds: ['linh'],
        },
      ],
    };

    const pass2 = await s.runner.executeTool('plan_video_workflow', { intent: refinedIntent }) as {
      success: boolean;
      planPass: number;
      selfReviewRequired: boolean;
      actionableWarnings: string[];
      planId: string;
    };
    expect(pass2.success).toBe(true);
    expect(pass2.planPass).toBe(2);
    expect(pass2.actionableWarnings).toEqual([]);
    expect(pass2.selfReviewRequired).toBe(false);

    const buildRes = await s.runner.executeTool('build_planned_video', { planId: pass2.planId });
    expect(buildRes.success).toBe(true);
  });

  it('exposes list_workflow_templates and inspect_workflow_template with Google Flow editable slot analysis', async () => {
    const s = createRunner();
    const listRes = await s.runner.executeTool('list_workflow_templates', { category: 'all' }) as {
      success: boolean;
      count: number;
      templates: Array<{ id: string; title: string; directConfigSlotKeys: string[]; contentSlotKeys: string[] }>;
    };
    expect(listRes.success).toBe(true);
    expect(listRes.count).toBeGreaterThan(0);
    const first = listRes.templates[0]!;
    expect(first.directConfigSlotKeys).toContain('tỷ_lệ');
    expect(first.contentSlotKeys).toContain('sản_phẩm_món_ăn');
    expect(first.contentSlotKeys).toContain('âm_thanh_hiện_trường');

    const inspectRes = await s.runner.executeTool('inspect_workflow_template', { templateId: first.id }) as {
      success: boolean;
      template: { id: string; nodesSummary: unknown[]; edges: unknown[] };
      editableAnalysis: {
        directConfigSlots: unknown[];
        contentSlots: unknown[];
        googleFlowCompatibilityNotes: string[];
      };
    };
    expect(inspectRes.success).toBe(true);
    expect(inspectRes.template.id).toBe(first.id);
    expect(inspectRes.template.nodesSummary.length).toBeGreaterThan(0);
    expect(inspectRes.editableAnalysis.googleFlowCompatibilityNotes.length).toBeGreaterThan(0);

    const missing = await s.runner.executeTool('inspect_workflow_template', { templateId: 'does-not-exist' }) as {
      success: boolean;
      error: string;
    };
    expect(missing.success).toBe(false);
    expect(missing.error).toBe('TEMPLATE_NOT_FOUND');
  });

  it('flags Google Flow lighting conflicts, multi-camera moves, and abstract buzzword overload as actionable warnings', async () => {
    const s = createRunner();
    const noisyIntent = {
      genre: 'scenery montage',
      style: 'epic stunning masterpiece 8K ultra HD film-look',
      aspectRatio: '16:9' as const,
      durationSeconds: 8,
      entities: [],
      shots: [
        {
          id: 's1',
          strategy: 't2v' as const,
          durationSeconds: 8,
          boundary: 'initial',
          action: 'Empty neon street at midnight during a heavy downpour',
          lighting: 'warm golden hour bright sunlight',
          camera: 'slow dolly in then orbit 360-degree and crane up',
          entityIds: [],
        },
      ],
    };

    const res = await s.runner.executeTool('plan_video_workflow', { intent: noisyIntent }) as {
      success: boolean;
      selfReviewRequired: boolean;
      actionableWarnings: string[];
    };
    expect(res.success).toBe(true);
    expect(res.selfReviewRequired).toBe(true);
    expect(res.actionableWarnings.some((w) => w.includes('CONFLICTING_LIGHTING_WEATHER'))).toBe(true);
    expect(res.actionableWarnings.some((w) => w.includes('MULTI_CAMERA_MOVE_IN_SHOT'))).toBe(true);
    expect(res.actionableWarnings.some((w) => w.includes('ABSTRACT_BUZZWORD_OVERLOAD'))).toBe(true);
  });

  it('propagates dna.forbiddenDrift Anti-drift locks into video shot prompts while keeping <= 1150 chars without compaction', async () => {
    const s = createRunner();
    const planned = await s.runner.executeTool('plan_video_workflow', {
      intent: {
        genre: 'family heartwarming 3D animation',
        durationSeconds: 10,
        aspectRatio: '16:9',
        style: '3D Stylized Pixar-like, warm honey-gold morning light, soft depth of field',
        entities: [
          {
            id: 'mam',
            description: 'Tiny round seed with speckled chestnut shell, big amber eyes, bright-green sprout tuft',
            consistency: 'strict',
            dna: {
              ageGender: 'Newborn seed, gender-neutral',
              face: 'Round face, big curious amber eyes, tiny smile',
              hair: 'Bright-green sprout tuft with two leaves',
              wardrobe: 'Smooth chestnut shell with cream speckles',
              proportions: 'Tiny marble-sized round body',
              accessories: 'Single dewdrop on sprout',
              personality: 'Curious, brave, stubbornly hopeful',
              forbiddenDrift: 'Never humanoid limbs or adult face; keep seed shape, sprout tuft',
            },
          },
          {
            id: 'ong_tu',
            description: 'Elderly Vietnamese gardener with weathered kind face, straw hat, faded linen apron',
            consistency: 'strict',
            dna: {
              ageGender: 'Elderly Vietnamese man, 70s',
              face: 'Kind wrinkled smile, grey moustache',
              hair: 'Short grey hair under straw hat',
              wardrobe: 'Faded linen shirt, brown apron',
              proportions: 'Slightly stooped, gentle hands',
              accessories: 'Wide straw hat, small watering can',
              personality: 'Patient, quiet, tender',
              forbiddenDrift: 'Always straw hat outdoors; seen from behind or in soft profile only',
            },
          },
        ],
        shots: [
          {
            id: 'S1',
            strategy: 'reference',
            durationSeconds: 4,
            boundary: 'initial',
            action: 'The tiny round seed wakes inside a wooden drawer as golden light widens',
            camera: 'Slow push-in, eye-level macro',
            environment: 'Old wooden drawer interior',
            lighting: 'Warm golden light shaft',
            audio: 'Wood creak, distant birdsong, No music',
            speakerIds: [],
            entityIds: ['mam'],
          },
          {
            id: 'S2',
            strategy: 'reference',
            durationSeconds: 6,
            boundary: 'match_cut',
            action: 'Time-lapse bloom: the sprout grows into a small sunflower while the gardener smiles warmly in soft profile',
            camera: 'Wide pull-back revealing rooftop garden',
            environment: 'Rooftop garden in morning light',
            lighting: 'Warm golden morning light',
            audio: 'Morning birdsong chorus, soft breeze, No music',
            speakerIds: [],
            entityIds: ['mam', 'ong_tu'],
          },
        ],
      },
    }) as {
      success: boolean;
      error?: string;
      actionableWarnings: string[];
      warnings: string[];
      graph: { nodes: Array<{ alias: string; config: Record<string, string> }> };
    };

    expect(planned.success, planned.error).toBe(true);
    expect(planned.actionableWarnings).toEqual([]);
    expect(planned.warnings.filter((w) => w.includes('auto-compacted'))).toEqual([]);

    const shot0Prompt = planned.graph.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '';
    const shot1Prompt = planned.graph.nodes.find((n) => n.alias === 'shot1p')?.config.prompt ?? '';
    expect(shot0Prompt.length).toBeLessThanOrEqual(1150);
    expect(shot1Prompt.length).toBeLessThanOrEqual(1150);
    expect(shot0Prompt).not.toContain('…');
    expect(shot1Prompt).not.toContain('…');
    expect(shot0Prompt).toContain('mam: Tiny round seed');
    expect(shot0Prompt).toContain('Anti-drift: Never humanoid limbs or adult face');
    expect(shot1Prompt).toContain('ong_tu: Elderly Vietnamese gardener');
    expect(shot1Prompt).toContain('Anti-drift: Always straw hat outdoors; seen from behind or in soft profile only');
    expect(auditPrompt(shot0Prompt).filter((i) => i.severity !== 'INFO')).toEqual([]);
    expect(auditPrompt(shot1Prompt).filter((i) => i.severity !== 'INFO')).toEqual([]);

    // Tight budget case: when full forbiddenDrift clauses would cross 1150 chars, dynamic camera/motion clauses still fit without forcing compaction
    const tightPlan = compileVideoIntent({
      genre: '3D animated drama',
      durationSeconds: 4,
      aspectRatio: '16:9',
      style: '3D stylized animation, soft morning light',
      entities: [
        {
          id: 'hero',
          consistency: 'strict',
          description: 'Small green sprout creature with big round amber eyes and brown jacket',
          dna: {
            face: 'Big amber eyes',
            forbiddenDrift: 'keep warm jacket color, never humanoid limbs, seen from behind or in soft profile only, keep matte foliage texture across sunlit frames, never add extra glasses or wings or accessories',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          strategy: 'reference',
          durationSeconds: 4,
          boundary: 'initial',
          action: 'Hero steps onto a sun-warmed stone ledge above the courtyard and gazes toward the bright horizon as morning wind bends every leaf across the railing and dust motes shimmer around clay pots '.repeat(2).trim(),
          camera: 'Slow crane-up over the courtyard parapet wall',
          environment: 'Detailed terracotta courtyard rooftop lined with pots, wet stone tiles, weathered plaster archways, and glowing morning mist',
          lighting: 'Warm golden morning sunlight with soft blue shadows across the tiles and shimmering dust',
          audio: 'Soft wind gusts, distant sparrows, rustling green foliage, stone scrape, No music',
          speakerIds: [],
          entityIds: ['hero'],
        },
      ],
    }, 'proj-tight');

    const tightPrompt = tightPlan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '';
    expect(tightPrompt.length).toBeLessThanOrEqual(1150);
    expect(tightPrompt).not.toContain('…');
    expect(tightPlan.warnings.some((w) => w.includes('auto-compacted'))).toBe(false);
    expect(tightPrompt).toContain('Anti-drift:');
    expect(tightPrompt).toMatch(/never humanoid limbs|seen from behind or in soft profile/i);
  });

  it('supports @ template mention autocomplete, filtering, insertion, and director context expansion', () => {
    const all = listTemplateMentionOptions();
    expect(all.length).toBeGreaterThan(0);

    const active = findActiveTemplateQuery('Dùng @char', 10);
    expect(active).toEqual({ start: 5, end: 10, query: 'char' });
    expect(findActiveTemplateQuery('email@domain.com', 16)).toBeNull();

    const filtered = filterTemplateMentionOptions(all, 'char');
    expect(filtered.length).toBeGreaterThan(0);
    const chosen = filtered[0]!;

    const applied = applyTemplateMentionSelection('Dùng @char', active!, chosen);
    expect(applied.nextText).toBe(`Dùng @${chosen.id} `);

    const expanded = expandTemplateMentionsForDirector(
      `Dùng @${chosen.id} đổi nhân vật thành Mướp`,
      `Dùng @${chosen.id} đổi nhân vật thành Mướp`,
    );
    expect(expanded).toContain('[TEMPLATE_MENTION — GOOGLE FLOW]');
    expect(expanded).toContain(`templateId="${chosen.id}"`);
    expect(expanded).toContain('inspect_workflow_template');
  });

  it('supports full AI Director CRUD for custom templates while protecting built-in templates', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });

    const s = createRunner();
    // Create by cloning a built-in template
    const listBefore = await s.runner.executeTool('list_workflow_templates', { category: 'all' }) as {
      templates: Array<{ id: string }>;
    };
    const builtinId = listBefore.templates[0]!.id;

    // Built-in templates must be protected from direct update/delete
    const blockedUpdate = await s.runner.executeTool('update_workflow_template', { templateId: builtinId, title: 'Hack' }) as {
      success: boolean;
      error: string;
    };
    expect(blockedUpdate.success).toBe(false);
    expect(blockedUpdate.error).toBe('BUILTIN_TEMPLATE_PROTECTED');

    const blockedDelete = await s.runner.executeTool('delete_workflow_template', { templateId: builtinId }) as {
      success: boolean;
      error: string;
    };
    expect(blockedDelete.success).toBe(false);
    expect(blockedDelete.error).toBe('BUILTIN_TEMPLATE_PROTECTED');

    // Create custom template
    const created = await s.runner.executeTool('save_workflow_template', {
      title: 'Mẫu Mướp Nấu Ăn',
      description: 'Bản mẫu riêng của Bố',
      sourceTemplateId: builtinId,
      tags: ['Mướp', 'ẨmThực'],
    }) as { success: boolean; template: { id: string; title: string; category: string } };
    expect(created.success).toBe(true);
    expect(created.template.category).toBe('custom');

    // Read
    const inspected = await s.runner.executeTool('inspect_workflow_template', { templateId: created.template.id }) as {
      success: boolean;
      template: { title: string };
    };
    expect(inspected.success).toBe(true);
    expect(inspected.template.title).toBe('Mẫu Mướp Nấu Ăn');

    // Update
    const updated = await s.runner.executeTool('update_workflow_template', {
      templateId: created.template.id,
      title: 'Mẫu Mướp Nấu Ăn v2',
    }) as { success: boolean; template: { title: string } };
    expect(updated.success).toBe(true);
    expect(updated.template.title).toBe('Mẫu Mướp Nấu Ăn v2');

    // Delete
    const deleted = await s.runner.executeTool('delete_workflow_template', { templateId: created.template.id }) as {
      success: boolean;
      deletedTemplateId: string;
    };
    expect(deleted.success).toBe(true);
    expect(deleted.deletedTemplateId).toBe(created.template.id);

    const afterDelete = await s.runner.executeTool('inspect_workflow_template', { templateId: created.template.id }) as {
      success: boolean;
      error: string;
    };
    expect(afterDelete.success).toBe(false);
    expect(afterDelete.error).toBe('TEMPLATE_NOT_FOUND');
  });

  it('supports 9Router /v1/models/image discovery and /v1/images/generations b64_json output', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ id: 'gemini/gemini-3-pro-image-preview' }, { id: 'openai/gpt-image-1' }],
      }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        created: 1735000000,
        data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }],
      }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const models = await fetchGatewayImageModels('https://example.invalid/v1', 'test-token');
    expect(models).toEqual(['gemini/gemini-3-pro-image-preview', 'openai/gpt-image-1']);

    const img = await generateGatewayImage({
      baseUrl: 'https://example.invalid/v1',
      apiKey: 'test-token',
      model: 'gemini/gemini-3-pro-image-preview',
      prompt: 'Studio reference portrait of an orange tabby cat wearing a green apron',
      aspectRatio: '16:9',
    });
    expect(img.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(img.size).toBe('1792x1024');
    expect(img.model).toBe('gemini/gemini-3-pro-image-preview');

    // Codex image model SSE stream response (cx/gpt-image-2.5)
    const ssePayload = [
      'data: {"status":"generating"}',
      'data: {"data":[{"b64_json":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}]}',
      'data: [DONE]',
    ].join('\n\n');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(
      new Response(ssePayload, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    ));
    const codexImg = await generateGatewayImage({
      baseUrl: 'https://example.invalid/v1',
      apiKey: 'test-token',
      model: 'cx/gpt-image-2.5',
      prompt: 'A cute tabby cat chef in a sunlit kitchen',
      aspectRatio: '9:16',
    });
    expect(codexImg.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(codexImg.size).toBe('1024x1792');
    expect(codexImg.model).toBe('cx/gpt-image-2.5');
  });
});
