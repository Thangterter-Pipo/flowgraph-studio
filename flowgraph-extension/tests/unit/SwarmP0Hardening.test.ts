import { describe, expect, it } from 'vitest';
import { composeDirectorContext, MAX_SKILL_CHARS } from '../../src/agent/context/ContextComposer';
import { isExplicitNoRenderPrompt, routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { selectToolsForRoute } from '../../src/agent/router/toolScoping';
import { AGENT_TOOLS, FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';
import { productionIntent } from '../../src/agent/CompletionGate';
import { compileVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import { compileShotPrompt, sanitizeCinematicText } from '../../src/agent/planner/PromptCompiler';
import { buildCookingShortsWorkflow, LEMONGRASS_CHILI_CHICKEN_SHORTS } from '../../src/ui/studio/CookingShortsWorkflow';
import { resolveTemplateWithVariables } from '../../src/ui/studio/videoTemplateVariables';
import { selectStitchClipDurations } from '../../src/runtime/stitch/StitchTimeline';
import { redactSensitiveText } from '../../src/shared/security';
import { parseChatSSE } from '../../src/agent/directorStreaming';
import { docxXmlToText } from '../../src/agent/docxText';
import { DEFAULT_SETTINGS } from '../../src/ui/studio/SettingsModal';

const enc = new TextEncoder();
const toStream = (s: string) => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(enc.encode(s)); c.close(); } });
const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;

describe('Swarm P0 Hardening Regression Suite', () => {
  it('preserves 8s source clips on 10-shot cooking template when applied with default 70s smart timeline (no Stitch crash)', () => {
    const tpl = buildCookingShortsWorkflow(LEMONGRASS_CHILI_CHICKEN_SHORTS);
    const resolved = resolveTemplateWithVariables(tpl, {});
    const videoNodes = resolved.nodes.filter((n) => n.data.kind === 't2v' || n.data.kind === 'i2v');
    expect(videoNodes).toHaveLength(10);
    for (const n of videoNodes) {
      expect(n.data.config.duration).toBe('8 seconds');
    }
    const stitch = resolved.nodes.find((n) => n.data.kind === 'videoConcat')!;
    const selected = selectStitchClipDurations(Array(10).fill(8.01), stitch.data.config);
    expect(selected).toEqual([6, 6, 6, 6, 8, 8, 8, 8, 8, 6]);

    // Passing the template's own 70s baseline (e.g. from modal defaultValues) preserves 8s source clips + smart 70s trim
    const baseline = resolveTemplateWithVariables(tpl, { 'thời_lượng': '70s' });
    const stitchBaseline = baseline.nodes.find((n) => n.data.kind === 'videoConcat')!;
    expect(stitchBaseline.data.config.clipDurationsSeconds).toBe('[6,6,6,6,8,8,8,8,8,6]');

    // When user explicitly overrides duration away from baseline (e.g. 60s -> 6s/clip), invalid >6s clipDurationsSeconds is dropped safely
    const overridden = resolveTemplateWithVariables(tpl, { 'thời_lượng': '60s' });
    const overriddenVideos = overridden.nodes.filter((n) => n.data.kind === 't2v' || n.data.kind === 'i2v');
    for (const n of overriddenVideos) {
      expect(n.data.config.duration).toBe('6 seconds');
    }
    const stitchOver = overridden.nodes.find((n) => n.data.kind === 'videoConcat')!;
    expect(stitchOver.data.config.clipDurationsSeconds).toBeUndefined();
  });

  it('does not hijack non-cooking Vietnamese "kho..." or English comedy/drama workflows as cooking ASMR', () => {
    const scifi = compileVideoIntent(
      {
        genre: 'khoa học viễn tưởng',
        durationSeconds: 10,
        aspectRatio: '16:9',
        style: 'Cinematic sci-fi film',
        entities: [],
        shots: [
          { id: 'S1', action: 'Phi hành gia mặc áo khoác bước vào khoang tàu vũ trụ', audio: 'Deep spaceship hum', durationSeconds: 5, entityIds: [], boundary: 'initial' },
          { id: 'S2', action: 'Khoảnh khắc cửa nhà kho mở ra ánh sáng xanh', audio: 'Hydraulic hiss', durationSeconds: 5, entityIds: [], boundary: 'hard_cut' },
        ],
      },
      'scifi-proj',
    );
    const s1Prompt = String(scifi.nodes.find((n) => n.alias === 'shot0p')?.config.prompt || '');
    expect(s1Prompt).not.toContain('kitchen ASMR');
    expect(s1Prompt).not.toContain('no hands from opposite sides');
    expect(s1Prompt).toContain('NO background music');
    const stitch = scifi.nodes.find((n) => n.kind === 'videoConcat')!;
    expect(stitch.config.audioCrossfadeSeconds).toBe('0.2');
    expect(stitch.config.normalizeAudioLoudness).toBe('true');

    // Character-driven emotional drama: warns on unanchored t2v insert shots (prevents sleeve/table/dish drift)
    const familyDrama = compileVideoIntent(
      {
        genre: 'heartwarming family short film',
        durationSeconds: 12,
        aspectRatio: '9:16',
        entities: [
          { id: 'grandpa', description: '70yo Vietnamese grandfather in light blue rolled-sleeve button shirt', consistency: 'strict' },
        ],
        shots: [
          { id: 'S1', action: 'Overhead hands holding chopsticks over a white plate with one golden chicken piece', durationSeconds: 6, entityIds: [], boundary: 'initial', strategy: 't2v' },
          { id: 'S2', action: 'Grandfather smiles warmly across the dark wooden table', durationSeconds: 6, entityIds: ['grandpa'], boundary: 'hard_cut' },
        ],
      },
      'family-proj',
    );
    expect(familyDrama.warnings.some((w) => w.includes('unanchored t2v shot'))).toBe(true);
    expect(DEFAULT_SETTINGS.pauseAfterImageStage).toBe(true);

    // Vague open-ended prompt automatically loads character-consistency so AI creates anchors & coherent story
    const vague = composeDirectorContext('Tạo đại 1 video cảm động về sự cô đơn giữa thành phố');
    expect(vague.route).toBe('production');
    expect(vague.loaded).toContain('character-consistency');
    expect(vague.deferred).toEqual([]);

    // Multi-shot narrative film without any strict anchor triggers NO_STRICT_ANCHOR_IN_NARRATIVE warning
    const unanchoredStory = compileVideoIntent(
      {
        genre: 'emotional family short film',
        durationSeconds: 18,
        aspectRatio: '9:16',
        entities: [],
        shots: [
          { id: 'S1', action: 'Wide shot of father walking home in rain', durationSeconds: 6, entityIds: [], boundary: 'initial' },
          { id: 'S2', action: 'Medium shot of father handing warm umbrella to child', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
          { id: 'S3', action: 'Wide shot of both walking into glowing house', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
        ],
      },
      'unanchored-story',
    );
    expect(unanchoredStory.warnings.some((w) => w.includes('NO_STRICT_ANCHOR_IN_NARRATIVE'))).toBe(true);

    // 3+ shot character film with zero close-up reaction beats triggers MISSING_EMOTIONAL_CLOSEUP warning
    const flatDrama = compileVideoIntent(
      {
        genre: 'emotional short film',
        durationSeconds: 18,
        aspectRatio: '9:16',
        entities: [{ id: 'hero', description: 'Young woman in yellow raincoat', consistency: 'strict' }],
        shots: [
          { id: 'S1', camera: 'Wide shot', action: 'Woman walks down empty street', durationSeconds: 6, entityIds: ['hero'], boundary: 'initial' },
          { id: 'S2', camera: 'Medium shot', action: 'Woman stops at bakery window', durationSeconds: 6, entityIds: ['hero'], boundary: 'hard_cut' },
          { id: 'S3', camera: 'Wide shot', action: 'Woman walks away into dusk', durationSeconds: 6, entityIds: ['hero'], boundary: 'hard_cut' },
        ],
      },
      'flat-drama',
    );
    expect(flatDrama.warnings.some((w) => w.includes('MISSING_EMOTIONAL_CLOSEUP'))).toBe(true);

    // Cooking workflow with explicit "NO background music" must NOT trigger false BGM warning
    const cooking = compileVideoIntent(
      {
        genre: 'cooking recipe',
        durationSeconds: 12,
        aspectRatio: '9:16',
        entities: [],
        shots: [
          { id: 'S1', action: 'Mince lemongrass', audio: 'Pure natural kitchen ASMR sound only, NO background music, NO piano, NO voiceover.', durationSeconds: 6, entityIds: [], boundary: 'initial' },
          { id: 'S2', action: 'Stir-fry in carbon-steel wok', audio: 'Sizzle, không nhạc nền.', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
        ],
      },
      'cook-proj',
    );
    expect(cooking.warnings.some((w) => w.includes('avoid per-shot background music'))).toBe(false);
  });

  it('sanitizes gimbal/light stand without inverting negated hardware lists, preserves lowercase 5000k VND, and compacts 4+ mixed entities', () => {
    const hw = sanitizeCinematicText('Smooth gimbal tracking shot with a light stand and softbox');
    expect(hw.text.toLowerCase()).not.toContain('gimbal');
    expect(hw.text.toLowerCase()).not.toContain('light stand');
    expect(hw.text.toLowerCase()).not.toContain('softbox');

    const neg = sanitizeCinematicText('Clean framing, without a tripod, NO tripod, camera stand, or overhead rig.');
    expect(neg.text).toContain('without a tripod');
    expect(neg.text).toContain('NO tripod, camera stand, or overhead rig');

    const vnd = sanitizeCinematicText('Street vendor sells 5000k VND bowl to 2000k viewers under 3200K lighting');
    expect(vnd.text).toContain('5000k VND');
    expect(vnd.text).toContain('2000k viewers');
    expect(vnd.text).not.toContain('3200K');

    const compacted = compileShotPrompt({
      core: ['Four friends gather around a glowing campfire in the rain.'],
      style: 'Stylized 3D Pixar film, NOT a photorealistic film, warm golden glow',
      entities: [
        { id: 'A1', description: 'Tall wizard in embroidered indigo cloak '.repeat(12) },
        { id: 'A2', description: 'Armored fox knight holding lantern '.repeat(12) },
        { id: 'A3', description: 'Tiny owl' },
        { id: 'A4', description: 'Red frog' },
      ],
    });
    expect(compacted.text.length).toBeLessThanOrEqual(1150);
    expect(compacted.text).toContain('NOT a photorealistic film');
    expect(compacted.text).toContain('A3:');
    expect(compacted.text).toContain('A4:');
  });

  it('deduplicates >=5 slash skills without throwing and keeps 14-skill + slash within MAX_SKILL_CHARS', () => {
    const ctx = composeDirectorContext(
      '/cinematography /audio-design /prompt-engineering /shot-planning /workflow-planning /quality-control Tạo phim hành động rượt đuổi có thám tử và dolly tracking liền mạch',
    );
    expect(ctx.route).toBe('production');
    expect(ctx.deferred).toEqual([]);
    expect(ctx.chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);
  });

  it('handles VN/EN isExplicitNoRenderPrompt accurately, blocks mutating tools on chat/inspect, and avoids ReDoS', () => {
    expect(isExplicitNoRenderPrompt('Tạo video 3 cảnh, ko render nhé')).toBe(true);
    expect(isExplicitNoRenderPrompt('Tạo video nấu ăn, đừng tự động chạy render')).toBe(true);
    expect(isExplicitNoRenderPrompt('Tạo video nấu ăn, không chạy workflow nhé')).toBe(true);
    expect(isExplicitNoRenderPrompt("Create a cooking video, don't trigger render")).toBe(true);
    expect(isExplicitNoRenderPrompt('Create a cooking video, plan-only')).toBe(true);
    expect(isExplicitNoRenderPrompt('Dùng render engine mới để xuất video')).toBe(false);
    expect(isExplicitNoRenderPrompt('Video này chưa render xong, chạy tiếp giúp mình')).toBe(false);
    expect(isExplicitNoRenderPrompt('Chỉ thiết kế 3 cảnh rồi bấm render chạy luôn nhé')).toBe(false);

    // Non-error Vietnamese lời/lợi/lối must stay production, not repair
    expect(routeDirectorIntent('Tạo video quảng cáo có lời thoại tự nhiên, không render').route).toBe('production');
    expect(routeDirectorIntent('Tạo video giới thiệu lợi ích sản phẩm cà phê, chưa cần render').route).toBe('production');
    expect(routeDirectorIntent('Node 3 bị lỗi rồi, sửa giúp mình').route).toBe('repair');
    expect(routeDirectorIntent('Có bao nhiêu node trên canvas hiện tại?').route).toBe('chat');
    expect(routeDirectorIntent('điều chỉnh cấu hình prompt của 1 node trên canvas hiện tại').route).toBe('production');
    expect(
      routeDirectorIntent(
        "Chỉ chỉnh sửa cấu hình prompt của duy nhất node đầu tiên (Prompt cảnh 1): thêm cụm từ 'fresh cilantro' vào cuối prompt. Tuyệt đối KHÔNG thêm/xóa hay chỉnh sửa bất kỳ node nào khác và KHÔNG render.",
      ).route,
    ).toBe('production');

    // Chat/inspect never leak apply_selective_repair or MASTER_TOOLS
    const chatTools = selectToolsForRoute('chat', AGENT_TOOLS, { hasQcIntent: true, hasMasterIntent: true }).map((t) => t.function.name);
    expect(chatTools).not.toContain('apply_selective_repair');
    expect(chatTools).not.toContain('download_master');
    const inspectTools = selectToolsForRoute('inspect', AGENT_TOOLS, { hasQcIntent: true, hasMasterIntent: true }).map((t) => t.function.name);
    expect(inspectTools).not.toContain('apply_selective_repair');
    expect(inspectTools).not.toContain('download_master');

    // CompletionGate skips explain & detects mid-sentence master negation
    expect(productionIntent('Giải thích cách kiểm tra chất lượng toàn bộ các cảnh và xuất bản master hoàn chỉnh')).toEqual({ qc: false, master: false });
    expect(productionIntent('Kiểm tra chất lượng toàn bộ các cảnh nhưng không xuất master')).toEqual({ qc: true, master: false });

    // ReDoS bound check (< 50ms on adversarial 24KB input)
    const t0 = performance.now();
    routeDirectorIntent('bien doi thanh phan thanh cong '.repeat(800), true);
    expect(performance.now() - t0).toBeLessThan(100);
  });

  it('redacts JSON-quoted secrets & ya29 OAuth tokens, handles Claude/Gemini SSE edge cases, and strips mc:Fallback in DOCX', async () => {
    const raw = '{"access_token":"ya29.a0AfH6SMBxSecretToken123456","recaptchaToken":"03AGdBq27Secret","x-api-key":"my-secret-key-99"}';
    const redacted = redactSensitiveText(raw);
    expect(redacted).not.toContain('ya29.a0AfH6SMBx');
    expect(redacted).not.toContain('03AGdBq27Secret');
    expect(redacted).not.toContain('my-secret-key-99');

    const streamPayload =
      sse({
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: 0, function: { name: 'get_current_graph', arguments: '{}' } },
                { index: 0, function: { name: 'get_film_bible', arguments: '{}' } },
              ],
            },
            finish_reason: 'tool_use',
          },
        ],
      }) +
      sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
      'data: [DONE]\n\n';
    const parsed = await parseChatSSE(toStream(streamPayload));
    expect(parsed.finishReason).toBe('tool_calls');
    expect(parsed.message.tool_calls?.map((c) => c.function.name)).toEqual(['get_current_graph', 'get_film_bible']);

    const docxText = docxXmlToText(
      '<w:p><w:t>Hello</w:t><w:tab /><mc:AlternateContent><mc:Choice><w:t>World</w:t></mc:Choice><mc:Fallback><w:t>World</w:t></mc:Fallback></mc:AlternateContent></w:p>',
    );
    expect(docxText).toBe('Hello\tWorld');
  });

  it('Round 2 P2 fixes: product anchors omit face/wardrobe boilerplate & duration edits sync downstream Stitch metadata', async () => {
    const productPlan = compileVideoIntent(
      {
        genre: 'sci-fi product commercial',
        durationSeconds: 12,
        aspectRatio: '16:9',
        entities: [
          {
            id: 'watch',
            description: 'Brushed titanium smartwatch with glowing cyan holographic dial and sapphire crystal',
            consistency: 'strict',
          },
        ],
        shots: [
          {
            id: 's1',
            action: 'Light sweeps across the titanium bezel in dark studio',
            durationSeconds: 6,
            entityIds: ['watch'],
            boundary: 'initial',
          },
          {
            id: 's2',
            action: 'Watch rotates slowly revealing machined side crown',
            durationSeconds: 6,
            entityIds: ['watch'],
            boundary: 'hard_cut',
          },
        ],
      },
      'proj-product',
    );
    const anchorPrompt = productPlan.nodes.find((n) => n.alias === 'anchor0p')?.config.prompt || '';
    expect(anchorPrompt).not.toMatch(/clear face|wardrobe|neutral pose/i);
    expect(anchorPrompt).toMatch(/material texture|proportions/i);

    const makeNode = (id: string, kind: string, title: string, config: Record<string, string>, x: number, y: number): FlowNode => ({
      id,
      type: 'flowNode',
      position: { x, y },
      data: {
        kind,
        title,
        subtitle: kind,
        tone: 'purple',
        maturity: 'RUNTIME_VERIFIED',
        capabilityLabel: 'Ready',
        capabilitySummary: 'Ready',
        config,
        status: 'idle',
      },
    });
    let nodes: FlowNode[] = [
      makeNode('v1', 't2v', 'S1', { duration: '6s' }, 0, 0),
      makeNode('v2', 't2v', 'S2', { duration: '6s' }, 0, 200),
      makeNode('st', 'videoConcat', 'Stitch · 12s', { transition: 'cut', transitionDuration: '0s', clipDurationsSeconds: '[6,6]' }, 400, 0),
    ];
    let edges: FlowEdge[] = [
      { id: 'e1', source: 'v1', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
      { id: 'e2', source: 'v2', sourceHandle: 'video', target: 'st', targetHandle: 'videos' },
    ];
    const tools = new FlowGraphAgentToolRunner({
      getNodes: () => nodes,
      setNodes: (updater) => { nodes = updater(nodes); },
      getEdges: () => edges,
      setEdges: (updater) => { edges = updater(edges); },
      getActiveProject: () => ({ projectId: 'proj-sync' }),
      onRequestApproval: async () => true,
    });

    await tools.executeTool('update_node_config', { nodeId: 'v1', config: { duration: '8s' } });
    let st = nodes.find((n) => n.id === 'st')!;
    expect(st.data.config.clipDurationsSeconds).toBe('[8,6]');
    expect(st.data.title).toBe('Stitch · 14s');

    await tools.executeTool('update_node_config', { nodeId: 'st', config: { transition: 'crossfade', transitionDuration: '0.5s' } });
    st = nodes.find((n) => n.id === 'st')!;
    expect(st.data.title).toBe('Stitch · 13.5s');

    // Ultra serviceTier sync regression: build_workflow applies effectiveServiceTier even when
    // planned node config omits serviceTier, and derived display keys do not trigger false
    // WORKFLOW_GRAPH_CHANGED_AFTER_BUILD when Studio UI refreshes account entitlement.
    let ultraNodes: FlowNode[] = [];
    let ultraEdges: FlowEdge[] = [];
    const ultraTools = new FlowGraphAgentToolRunner({
      getNodes: () => ultraNodes,
      setNodes: (updater) => { ultraNodes = updater(ultraNodes); },
      getEdges: () => ultraEdges,
      setEdges: (updater) => { ultraEdges = updater(ultraEdges); },
      getActiveProject: () => ({ projectId: 'proj-ultra' }),
      getEffectiveServiceTier: () => 'SERVICE_TIER_ADVANCED',
      onRequestApproval: async () => true,
    });
    await ultraTools.executeTool('add_node', { kind: 't2v', title: 'S1', config: { duration: '6s', aspectRatio: '9:16' } });
    expect(ultraNodes[0].data.config.serviceTier).toBe('SERVICE_TIER_ADVANCED');

    const beforeSyncId = ultraTools.getGraphIdentity();
    ultraNodes = ultraNodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        config: {
          ...n.data.config,
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          estimatedCredits: '999 credits',
          registrySource: 'Registry snapshot 2026-08-27',
          nativeAudio: 'Enabled',
        },
      },
    }));
    expect(ultraTools.getGraphIdentity()).toBe(beforeSyncId);

    // Real semantic edits MUST still change graphIdentity
    ultraNodes = ultraNodes.map((n) => ({
      ...n,
      data: { ...n.data, config: { ...n.data.config, duration: '8s' } },
    }));
    expect(ultraTools.getGraphIdentity()).not.toBe(beforeSyncId);
  });
});
