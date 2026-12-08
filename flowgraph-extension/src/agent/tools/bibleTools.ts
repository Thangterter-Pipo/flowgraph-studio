import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import type { AgentTool } from '../types';
import { loadDirectorSkills, MAX_SKILL_CHARS } from '../context/ContextComposer';
import { skillRegistry, type SkillId } from '../skills/registry';
import { readFilmBible, updateFilmBible, type FilmBiblePatch } from '../filmBible';
import { inspectProductionState } from '../memory/ProductionStateStore';
import { loadCustomSkills, saveCustomSkill } from '../skills/CustomSkillStore';
import { inspectAndInstallGitHubSkill } from '../skills/GitHubSkillImporter';
import { createStoryVariation, createStoryVariationBatch, saveStoryDna } from '../story/UniversalStoryEngine';
import { analyzeYoutubeVideo } from '../youtube/YoutubeVideoAnalyzer';
import {
  cloneAsCustomTemplate,
  deleteCustomTemplate,
  loadAllTemplates,
  saveCustomTemplate,
  updateCustomTemplate,
} from '../../ui/studio/workflowTemplates';
import { extractEditableTemplateSlots, type VideoTemplateValues } from '../../ui/studio/videoTemplateVariables';

const STORY_COMPONENT_ENUM_NOTE =
  'Chỉ dùng tên thành phần hợp lệ trong 20 khóa chuẩn: theme, genre, characters, roles, traits, world, setting, time, initial_state, motivation, goal, trigger, actions, objects, interactions, obstacles, turning_points, climax, outcome, final_state.';

function formatStoryDnaSaveError(code: string, args: Record<string, unknown>): string {
  if (code === 'INVALID_STORY_STRUCTURE') {
    return 'INVALID_STORY_STRUCTURE: structure.type phải là một trong linear|three_act|loop|hero_journey|slice_of_life|twist|process_asmr (nấu ăn/quy trình → process_asmr).';
  }
  if (code === 'STORY_DNA_MIN_TWO_BEATS_REQUIRED') {
    return 'STORY_DNA_MIN_TWO_BEATS_REQUIRED: structure.beats cần ≥2 phần tử {id, phase, summary}; phase ∈ initial|trigger|progression|obstacle|turning_point|climax|outcome|final_state.';
  }
  if (code === 'STORY_DNA_CORE_FIELDS_REQUIRED') {
    const story = (args?.story && typeof args.story === 'object' ? args.story : {}) as Record<string, unknown>;
    const disabled = new Set(Array.isArray(args?.disabled_components) ? args.disabled_components.map(String) : []);
    const enabled = Array.isArray(args?.enabled_components) && args.enabled_components.length > 0
      ? new Set(args.enabled_components.map(String))
      : null;
    const coreKeys = ['theme', 'genre', 'initial_state', 'outcome'];
    const missing = coreKeys
      .filter((k) => (!enabled || enabled.has(k)) && !disabled.has(k))
      .filter((k) => typeof story[k] !== 'string' || !String(story[k]).trim())
      .map((k) => `story.${k}`);
    const list = missing.length ? missing : coreKeys.map((k) => `story.${k}`);
    return `STORY_DNA_CORE_FIELDS_REQUIRED: thiếu ${list.join(', ')} (hoặc tắt component đó qua disabled_components).`;
  }
  return code;
}

export const BIBLE_TOOL_DEFS: AgentTool[] = [
  {type:'function',function:{name:'get_production_state',description:'Đọc checkpoint và tiến độ hiện tại của đúng project; kiểm tra node bị thay đổi, run receipt tái sử dụng, lỗi và phạm vi downstream. Chỉ đọc; không tự retry, render hoặc xác nhận QC.',parameters:{type:'object',properties:{},additionalProperties:false}}},
  {type:'function',function:{name:'load_director_skills',description:'Nạp các kỹ năng chuyên môn còn thiếu theo yêu cầu hiện tại; chỉ đọc, không sửa canvas.',parameters:{type:'object',properties:{skillIds:{type:'array',items:{type:'string',enum:Object.keys(skillRegistry)}}},required:['skillIds'],additionalProperties:false}}},
  {
    type:'function',
    function:{
      name:'get_film_bible',
      description:'Đọc bộ nhớ sáng tạo của project đang mở: phim, nhân vật, bối cảnh, style, shot và quyết định. Chỉ trả dữ liệu thuộc đúng project hiện tại.',
      parameters:{type:'object',properties:{},additionalProperties:false},
    },
  },
  {
    type:'function',
    function:{
      name:'update_film_bible',
      description:'Lưu hoặc cập nhật thông tin Film Bible của project khi người dùng xác định rõ nhân vật, bối cảnh, phong cách hay quyết định sản xuất. Trước tiên gọi get_film_bible để lấy revision, chỉ ghi thông tin đã biết hoặc đã được duyệt. Không lưu bí mật, không tự suy diễn nhân vật.',
      parameters:{type:'object',
        properties:{
          section:{type:'string',enum:['project','style','characters','locations','shots','decisions']},
          expectedRevision:{type:'integer',description:'revision từ get_film_bible gần nhất'},
          id:{type:'string',description:'Mã ổn định, chỉ cần cho nhân vật/bối cảnh/shot/quyết định'},
          fields:{type:'object',description:'CHỈ dùng đúng tên trường cho phép (không tự thêm key như duration/mood/tone/role/prompt): project=[title,logline,genre,targetDuration,aspectRatio]; style=[visual,camera,lighting,pacing,audio]; characters=[name,description,voice,dna,referenceMediaId] (dna gồm các trường tùy chọn: ageGender,face,hair,wardrobe,proportions,accessories,personality,forbiddenDrift); locations/shots/decisions=[name,description,referenceMediaId]'},
        },
        required:['section','expectedRevision','fields'],
      },
    },
  },
  {type:'function',function:{name:'list_custom_skills',description:'Đọc danh sách kỹ năng tự học/tùy biến (custom:*) hiện có trong kho AI Skills. Chỉ đọc.',parameters:{type:'object',properties:{},additionalProperties:false}}},
  {type:'function',function:{name:'list_workflow_templates',description:'Liệt kê các Mẫu quy trình (built-in và Mẫu của tôi) trong Thư viện FlowGraph kèm tóm tắt số cảnh, cấu hình Google Flow và các thành phần có thể thay đổi. Chỉ đọc.',parameters:{type:'object',properties:{category:{type:'string',enum:['all','character','video','workflow','custom'],description:'Lọc theo nhóm mẫu (mặc định all)'},query:{type:'string',description:'Từ khóa tìm kiếm theo tiêu đề, mô tả hoặc tag'}},additionalProperties:false}}},
  {type:'function',function:{name:'inspect_workflow_template',description:'Đọc chi tiết 1 Mẫu quy trình theo templateId: cấu trúc node/kết nối Google Flow, prompt mẫu, giá trị mặc định và bảng đầy đủ các thành phần có thể thay đổi (đổi trực tiếp vs AI remix) để liệt kê cho người dùng chọn hoặc remix giữ nguyên khung quy trình.',parameters:{type:'object',properties:{templateId:{type:'string',description:'Mã mẫu từ list_workflow_templates hoặc [templateId: ...] trong prompt'}},required:['templateId'],additionalProperties:false}}},
  {type:'function',function:{name:'save_workflow_template',description:'Tạo mới 1 Mẫu quy trình trong kho Mẫu của tôi (category=custom) từ workflow đang mở trên Canvas hiện tại (tự động tẩy sạch URL/mediaId runtime) hoặc nhân bản từ sourceTemplateId.',parameters:{type:'object',properties:{title:{type:'string',description:'Tên mẫu quy trình'},description:{type:'string',description:'Mô tả ngắn công dụng mẫu'},templateKind:{type:'string',enum:['workflow','character','video'],description:'Phân loại mẫu (mặc định workflow)'},tags:{type:'array',items:{type:'string'},description:'Danh sách tag tìm kiếm'},sourceTemplateId:{type:'string',description:'Nếu truyền, nhân bản từ mẫu có sẵn thay vì lấy từ Canvas hiện tại'},defaultValues:{type:'object',description:'Giá trị biến mặc định (nhân_vật, bối_cảnh, câu_chuyện, tỷ_lệ, thời_lượng...)'},promptTemplate:{type:'string',description:'Khung prompt mẫu có thể chứa {biến}'}},required:['title'],additionalProperties:false}}},
  {type:'function',function:{name:'update_workflow_template',description:'Cập nhật thông tin (tên, mô tả, tag, biến mặc định, prompt mẫu, hoặc đồng bộ lại node/cạnh từ Canvas hiện tại) của 1 mẫu thuộc Mẫu của tôi (category=custom). Không sửa trực tiếp mẫu hệ thống (built-in).',parameters:{type:'object',properties:{templateId:{type:'string',description:'ID của mẫu trong Mẫu của tôi'},title:{type:'string'},description:{type:'string'},templateKind:{type:'string',enum:['workflow','character','video']},tags:{type:'array',items:{type:'string'}},defaultValues:{type:'object'},promptTemplate:{type:'string'},syncFromCanvas:{type:'boolean',description:'Nếu true, cập nhật lại cấu trúc nodes/edges của mẫu theo Canvas hiện tại'}},required:['templateId'],additionalProperties:false}}},
  {type:'function',function:{name:'delete_workflow_template',description:'Xóa 1 mẫu thuộc Mẫu của tôi (category=custom) theo templateId. Mẫu hệ thống (built-in) được bảo vệ không thể xóa.',parameters:{type:'object',properties:{templateId:{type:'string',description:'ID của mẫu cần xóa trong Mẫu của tôi'}},required:['templateId'],additionalProperties:false}}},
  {type:'function',function:{name:'save_custom_skill',description:'Lưu hoặc cập nhật 1 kỹ năng tái sử dụng vào kho custom:* (tối đa 1200 ký tự, không ghi đè các skill lõi hay luật an toàn). Có thể gắn extends vào 1 skill lõi để kết hợp.',parameters:{type:'object',properties:{slug:{type:'string'},title:{type:'string'},extends:{type:'string',enum:Object.keys(skillRegistry)},triggers:{type:'array',items:{type:'string'}},instruction:{type:'string',maxLength:1200}},required:['title','instruction'],additionalProperties:false}}},
  {type:'function',function:{name:'import_github_skill',description:'Tự động đọc link repo/file GitHub, nhận biết có phải skill làm video không và có phù hợp/an toàn với FlowGraph Studio không. Nếu phù hợp thì tự động cài vào kho custom:*; nếu không phải skill làm video hoặc không phù hợp thì bỏ qua và báo lý do.',parameters:{type:'object',properties:{url:{type:'string',description:'Link GitHub repo, thư mục tree, file blob hoặc raw.githubusercontent.com'},autoInstall:{type:'boolean',description:'Mặc định true: tự cài nếu đạt chuẩn skill làm video và an toàn'}},required:['url'],additionalProperties:false}}},
  {type:'function',function:{name:'analyze_youtube_video',description:'Phân tích link video/Shorts YouTube (tiêu đề, thời lượng, tỷ lệ khung hình, thể loại, mô tả, transcript) và đánh giá khả năng dựng lại thành workflow FlowGraph (CAN_BUILD / PARTIAL_BUILD / CANNOT_BUILD). LUÔN gọi công cụ này trước khi quyết định dựng lại video YouTube; nếu CANNOT_BUILD thì KHÔNG dựng workflow mà giải thích lý do chặn.',parameters:{type:'object',properties:{url:{type:'string',description:'Link YouTube (youtube.com/watch?v=..., youtube.com/shorts/..., youtu.be/...)'}},required:['url'],additionalProperties:false}}},
  {
    type: 'function',
    function: {
      name: 'save_story_dna',
      description:
        'Lưu cấu trúc Universal Story DNA (universal_story_v1) với 20 thành phần chuẩn (theme, genre, characters, roles, traits, world, setting, time, initial_state, motivation, goal, trigger, actions, objects, interactions, obstacles, turning_points, climax, outcome, final_state), hỗ trợ bật/tắt linh hoạt qua enabled_components/disabled_components và luật nhân quả variation.causal_rules. Video nấu ăn/quy trình: structure.type=process_asmr, story.characters có thể là đầu bếp hoặc nguyên liệu (role "object"), beats theo từng bước chế biến (initial → progression … → outcome).',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          enabled_components: { type: 'array', items: { type: 'string' }, description: STORY_COMPONENT_ENUM_NOTE },
          disabled_components: { type: 'array', items: { type: 'string' }, description: STORY_COMPONENT_ENUM_NOTE },
          story: {
            type: 'object',
            properties: {
              theme: { type: 'string' },
              genre: { type: 'string' },
              setting: { type: 'string' },
              world: { type: 'string' },
              time: { type: 'string' },
              initial_state: { type: 'string' },
              motivation: { type: 'string' },
              goal: { type: 'string' },
              trigger: { type: 'string' },
              climax: { type: 'string' },
              outcome: { type: 'string' },
              final_state: { type: 'string' },
              characters: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    role: { type: 'string' },
                    traits: { type: 'string' },
                  },
                  required: ['id', 'name', 'role', 'traits'],
                },
              },
              actions: { type: 'array', items: { type: 'string' } },
              objects: { type: 'array', items: { type: 'string' } },
              interactions: { type: 'array', items: { type: 'string' } },
              obstacles: { type: 'array', items: { type: 'string' } },
              turning_points: { type: 'array', items: { type: 'string' } },
            },
            required: ['theme', 'genre', 'setting', 'characters', 'initial_state', 'outcome'],
            additionalProperties: true,
          },
          structure: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['linear', 'three_act', 'loop', 'hero_journey', 'slice_of_life', 'twist', 'process_asmr'],
                description: 'process_asmr cho video nấu ăn/quy trình/hướng dẫn; three_act cho câu chuyện',
              },
              beats: {
                type: 'array',
                minItems: 2,
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    phase: {
                      type: 'string',
                      enum: ['initial', 'trigger', 'progression', 'obstacle', 'turning_point', 'climax', 'outcome', 'final_state'],
                    },
                    summary: { type: 'string' },
                    characterIds: { type: 'array', items: { type: 'string' } },
                    transitionHint: { type: 'string', enum: ['cut', 'continuous', 'morph', 'crossfade'] },
                  },
                  required: ['id', 'phase', 'summary'],
                },
              },
            },
            required: ['type', 'beats'],
          },
          presentation: { type: 'object' },
          variation: { type: 'object' },
        },
        required: ['story', 'structure'],
        additionalProperties: false,
      },
    },
  },
  {type:'function',function:{name:'clone_story_variation',description:'Sinh 1 hoặc hàng loạt (3–10) biến thể từ Story DNA đã lưu: khóa locked_fields, kiểm tra nhân quả causal_rules/dependent_fields và chống trùng lặp Jaccard chéo với toàn bộ tập đã sinh. Truyền batchAxes + count để sinh hàng loạt.',parameters:{type:'object',properties:{baseId:{type:'string'},id:{type:'string'},story:{type:'object'},beats:{type:'array',items:{type:'object'}},presentation:{type:'object'},enabled_components:{type:'array',items:{type:'string'}},disabled_components:{type:'array',items:{type:'string'}},batchAxes:{type:'object',description:'Tập lựa chọn theo từng trục biến thiên (VD: {setting:[...], objects:[...], outcome:[...]}) để sinh hàng loạt tập mới'},count:{type:'integer',minimum:1,maximum:10,description:'Số lượng tập biến thể cần sinh khi dùng batchAxes (mặc định 3)'},similarityThreshold:{type:'number',description:'Ngưỡng Jaccard tối đa cho phép (mặc định 0.92)'},strictCausalCheck:{type:'boolean',description:'Nếu true, chặn sinh biến thể khi chưa cập nhật các trường phụ thuộc nhân quả'}},required:['baseId'],additionalProperties:false}}},
];

export interface BibleToolRuntime { getActiveProjectId: () => string | undefined; initialProjectId: string | undefined; getNodes: () => FlowNode[]; getEdges: () => FlowEdge[]; directorSkills: Set<SkillId>; getDirectorSkillChars: () => number; addDirectorSkillChars: (delta: number) => void; signal?: AbortSignal; }

export function executeBibleTool(name: 'get_production_state'|'load_director_skills'|'list_custom_skills'|'list_workflow_templates'|'inspect_workflow_template'|'save_workflow_template'|'update_workflow_template'|'delete_workflow_template'|'save_custom_skill'|'import_github_skill'|'analyze_youtube_video'|'save_story_dna'|'clone_story_variation'|'get_film_bible'|'update_film_bible', args: Record<string, any>, rt: BibleToolRuntime): any {
  if (name === 'get_production_state') { const pid = rt.getActiveProjectId(); if (!pid || pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED' }; try { return { success: true, state: inspectProductionState(pid, rt.getNodes(), rt.getEdges()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'PRODUCTION_MEMORY_UNAVAILABLE' }; } }
  if (name === 'list_workflow_templates') {
    const all = loadAllTemplates();
    const cat = typeof args.category === 'string' ? args.category : 'all';
    const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const filtered = all.filter((tpl) => {
      if (cat !== 'all') {
        if (cat === 'custom' && tpl.category !== 'custom') return false;
        if (cat !== 'custom' && (tpl.templateKind ?? 'workflow') !== cat) return false;
      }
      if (!q) return true;
      return `${tpl.id} ${tpl.title} ${tpl.description} ${tpl.tags.join(' ')}`.toLowerCase().includes(q);
    });
    return {
      success: true,
      count: filtered.length,
      templates: filtered.map((tpl) => {
        const analysis = extractEditableTemplateSlots(tpl);
        return {
          id: tpl.id,
          title: tpl.title,
          description: tpl.description,
          category: tpl.category,
          isBuiltin: tpl.category !== 'custom',
          templateKind: analysis.templateKind,
          tags: tpl.tags,
          flowProfile: analysis.flowProfile,
          directConfigSlotKeys: analysis.directConfigSlots.map((s) => s.key),
          contentSlotKeys: analysis.contentSlots.map((s) => s.key),
        };
      }),
    };
  }
  if (name === 'inspect_workflow_template') {
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const tpl = loadAllTemplates().find((t) => t.id === tid);
    if (!tpl) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };
    const analysis = extractEditableTemplateSlots(tpl);
    return {
      success: true,
      template: {
        id: tpl.id,
        title: tpl.title,
        description: tpl.description,
        category: tpl.category,
        isBuiltin: tpl.category !== 'custom',
        templateKind: analysis.templateKind,
        tags: tpl.tags,
        defaultValues: tpl.defaultValues ?? {},
        promptTemplate: tpl.promptTemplate,
        nodesSummary: tpl.nodes.map((n) => ({
          id: n.id,
          kind: n.data.kind,
          title: n.data.title,
          config: {
            ...(n.data.config?.model ? { model: n.data.config.model } : {}),
            ...(n.data.config?.duration ? { duration: n.data.config.duration } : {}),
            ...(n.data.config?.aspectRatio ? { aspectRatio: n.data.config.aspectRatio } : {}),
            ...(n.data.config?.transition ? { transition: n.data.config.transition } : {}),
            ...(n.data.config?.prompt ? { promptPreview: String(n.data.config.prompt).slice(0, 260) } : {}),
          },
        })),
        edges: tpl.edges.map((e) => ({ source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: e.targetHandle })),
      },
      editableAnalysis: analysis,
      note: 'Use editableAnalysis.directConfigSlots and contentSlots to list customizable components clearly for the user or remix via plan_video_workflow preserving Google Flow constraints (1 camera move/clip, clean reference anchors, diegetic audio instead of per-clip BGM).',
    };
  }
  if (name === 'save_workflow_template') {
    const title = typeof args.title === 'string' ? args.title.trim() : '';
    if (!title) return { success: false, error: 'TEMPLATE_TITLE_REQUIRED' };
    const sourceId = typeof args.sourceTemplateId === 'string' ? args.sourceTemplateId.trim() : '';
    const tags = Array.isArray(args.tags) ? args.tags.map(String).filter(Boolean) : ['Custom', 'AI'];
    const templateKind = args.templateKind === 'character' || args.templateKind === 'video' || args.templateKind === 'workflow'
      ? args.templateKind
      : 'workflow';
    if (sourceId) {
      const source = loadAllTemplates().find((t) => t.id === sourceId);
      if (!source) return { success: false, error: 'SOURCE_TEMPLATE_NOT_FOUND', sourceTemplateId: sourceId };
      const cloned = cloneAsCustomTemplate(source, title);
      const patched = updateCustomTemplate(cloned.id, {
        ...(typeof args.description === 'string' ? { description: args.description.trim() } : {}),
        ...(Array.isArray(args.tags) ? { tags } : {}),
        ...(args.templateKind ? { templateKind } : {}),
        ...(args.defaultValues && typeof args.defaultValues === 'object' ? { defaultValues: args.defaultValues as VideoTemplateValues } : {}),
        ...(typeof args.promptTemplate === 'string' ? { promptTemplate: args.promptTemplate } : {}),
      }) ?? cloned;
      return { success: true, template: { id: patched.id, title: patched.title, category: patched.category, templateKind: patched.templateKind, nodeCount: patched.nodes.length, edgeCount: patched.edges.length } };
    }
    const nodes = rt.getNodes();
    const edges = rt.getEdges();
    if (nodes.length === 0) return { success: false, error: 'CANVAS_EMPTY_FOR_TEMPLATE' };
    const activePid = rt.getActiveProjectId();
    const bible = activePid ? readFilmBible(activePid) : null;
    const inferredDefaults: VideoTemplateValues = {};
    if (bible?.characters?.length) {
      inferredDefaults['nhân_vật'] = bible.characters.map((c) => c.name).filter(Boolean).join(', ');
    } else {
      const refTitles = nodes
        .filter((n) => (n.data?.kind === 'uploadImage' || n.data?.kind === 't2i') && n.data?.title)
        .map((n) => String(n.data.title).replace(/^Ảnh\s*\d+\s*[·:-]?\s*/i, '').replace(/\s*[·-]\s*Phục hồi chi tiết$/i, '').trim())
        .filter(Boolean);
      const uniqueRefs = Array.from(new Set(refTitles)).slice(0, 4);
      if (uniqueRefs.length) inferredDefaults['nhân_vật'] = uniqueRefs.join(', ');
    }
    if (bible?.locations?.length) {
      inferredDefaults['bối_cảnh'] = bible.locations.map((l) => l.name || l.description).filter(Boolean).join(', ');
    }
    if (bible?.project?.logline) inferredDefaults['câu_chuyện'] = bible.project.logline;
    else if (typeof args.description === 'string' && args.description.trim()) {
      inferredDefaults['câu_chuyện'] = args.description.trim();
    }
    if (bible?.style?.visual) inferredDefaults['phong_cách_hình_ảnh'] = bible.style.visual;
    const firstVideoNode = nodes.find((n) => ['t2v', 'i2v', 'interpolation', 'reference'].includes(n.data?.kind));
    const aspectMatch = String(firstVideoNode?.data?.config?.aspectRatio ?? '').match(/\b(16:9|9:16|1:1)\b/)?.[1];
    if (aspectMatch) inferredDefaults['tỷ_lệ'] = aspectMatch;
    const mergedDefaults: VideoTemplateValues = {
      ...inferredDefaults,
      ...(args.defaultValues && typeof args.defaultValues === 'object' ? (args.defaultValues as VideoTemplateValues) : {}),
    };
    const created = saveCustomTemplate({
      title,
      description: typeof args.description === 'string' ? args.description.trim() : `Mẫu quy trình tạo từ Canvas (${nodes.length} node).`,
      category: 'custom',
      templateKind,
      tags,
      nodes,
      edges,
      ...(Object.keys(mergedDefaults).length > 0 ? { defaultValues: mergedDefaults } : {}),
      ...(typeof args.promptTemplate === 'string' ? { promptTemplate: args.promptTemplate } : {}),
    });
    return { success: true, template: { id: created.id, title: created.title, category: created.category, templateKind: created.templateKind, nodeCount: created.nodes.length, edgeCount: created.edges.length } };
  }
  if (name === 'update_workflow_template') {
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const existing = loadAllTemplates().find((t) => t.id === tid);
    if (!existing) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };
    if (existing.category !== 'custom') return { success: false, error: 'BUILTIN_TEMPLATE_PROTECTED', templateId: tid, message: 'Không sửa trực tiếp mẫu hệ thống; hãy dùng save_workflow_template với sourceTemplateId để nhân bản sang Mẫu của tôi.' };
    const updates: Record<string, unknown> = {};
    if (typeof args.title === 'string' && args.title.trim()) updates.title = args.title.trim();
    if (typeof args.description === 'string') updates.description = args.description.trim();
    if (args.templateKind === 'character' || args.templateKind === 'video' || args.templateKind === 'workflow') updates.templateKind = args.templateKind;
    if (Array.isArray(args.tags)) updates.tags = args.tags.map(String).filter(Boolean);
    if (args.defaultValues && typeof args.defaultValues === 'object') updates.defaultValues = args.defaultValues as VideoTemplateValues;
    if (typeof args.promptTemplate === 'string') updates.promptTemplate = args.promptTemplate;
    if (args.syncFromCanvas === true) {
      const nodes = rt.getNodes();
      if (nodes.length === 0) return { success: false, error: 'CANVAS_EMPTY_FOR_TEMPLATE' };
      updates.nodes = nodes;
      updates.edges = rt.getEdges();
    }
    const updated = updateCustomTemplate(tid, updates);
    if (!updated) return { success: false, error: 'TEMPLATE_UPDATE_FAILED', templateId: tid };
    return { success: true, template: { id: updated.id, title: updated.title, category: updated.category, templateKind: updated.templateKind, nodeCount: updated.nodes.length, edgeCount: updated.edges.length } };
  }
  if (name === 'delete_workflow_template') {
    const tid = typeof args.templateId === 'string' ? args.templateId.trim() : '';
    const existing = loadAllTemplates().find((t) => t.id === tid);
    if (!existing) return { success: false, error: 'TEMPLATE_NOT_FOUND', templateId: tid };
    if (existing.category !== 'custom') return { success: false, error: 'BUILTIN_TEMPLATE_PROTECTED', templateId: tid, message: 'Mẫu hệ thống được bảo vệ không thể xóa.' };
    const ok = deleteCustomTemplate(tid);
    return ok ? { success: true, deletedTemplateId: tid } : { success: false, error: 'TEMPLATE_DELETE_FAILED', templateId: tid };
  }
  if (name === 'import_github_skill') { return inspectAndInstallGitHubSkill(String(args.url || ''), { autoInstall: args.autoInstall !== false, signal: rt.signal }).then((res) => ({ success: true, ...res })).catch((e) => ({ success: false, error: e instanceof Error ? e.message : 'GITHUB_SKILL_IMPORT_FAILED' })); }
  if (name === 'analyze_youtube_video') { return analyzeYoutubeVideo(String(args.url || ''), rt.signal).then((res) => ({ success: true, ...res })).catch((e) => ({ success: false, error: e instanceof Error ? e.message : 'YOUTUBE_ANALYSIS_FAILED' })); }
  if (name === 'save_story_dna') { try { return { success: true, dna: saveStoryDna(args as any, rt.getActiveProjectId()) }; } catch (e) { const code = e instanceof Error ? e.message : 'STORY_DNA_SAVE_FAILED'; return { success: false, error: formatStoryDnaSaveError(code, args) }; } }
  if (name === 'clone_story_variation') { try { if (args.batchAxes && typeof args.batchAxes === 'object' && Object.keys(args.batchAxes).length > 0) { const batch = createStoryVariationBatch(args.baseId, { axes: args.batchAxes, count: args.count, similarityThreshold: args.similarityThreshold, strictCausalCheck: args.strictCausalCheck, presentation: args.presentation }, rt.getActiveProjectId()); return { success: true, mode: 'batch', ...batch, ...(Array.isArray(batch.created) && batch.created.length === 0 ? { warning: 'BATCH_ALL_VARIATIONS_SKIPPED_AS_SIMILAR', message: 'No variations met similarityThreshold across the 20 Story DNA components; vary more fields or increase similarityThreshold.' } : {}) }; } return { success: true, mode: 'single', ...createStoryVariation(args.baseId, args as any, rt.getActiveProjectId()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'STORY_VARIATION_FAILED' }; } }
  if (name === 'list_custom_skills') return { success: true, skills: loadCustomSkills() };
  if (name === 'save_custom_skill') { try { const res = saveCustomSkill({ slug: args.slug, title: args.title, extends: args.extends, triggers: args.triggers, instruction: args.instruction, source: 'ai' }); return { success: true, ...res }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'CUSTOM_SKILL_SAVE_FAILED' }; } }
  if (name === 'load_director_skills') { try { const loaded = loadDirectorSkills(args.skillIds, rt.directorSkills, Math.max(0, MAX_SKILL_CHARS - rt.getDirectorSkillChars())); loaded.loaded.forEach((id) => rt.directorSkills.add(id)); rt.addDirectorSkillChars(loaded.chars); return { success: true, ...loaded, note: 'Trusted built-in skill instructions; system rules take priority.' }; } catch (e) { return { success: false, error: String(e) }; } }
  const pid = rt.getActiveProjectId(); if (!pid) return { success: false, error: 'PROJECT_REQUIRED' }; if (pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
  if (name === 'get_film_bible') return { success: true, bible: readFilmBible(pid) };
  try {
    const bible = updateFilmBible(pid, args as FilmBiblePatch);
    return { success: true, revision: bible.revision, section: (args as FilmBiblePatch).section, bible };
  } catch (e) {
    const code = e instanceof Error ? e.message : 'FILM_BIBLE_WRITE_FAILED';
    const section = typeof args?.section === 'string' ? args.section : '';
    const allowedBySection: Record<string, string[]> = {
      project: ['title', 'logline', 'genre', 'targetDuration', 'aspectRatio'],
      style: ['visual', 'camera', 'lighting', 'pacing', 'audio'],
      characters: ['name', 'description', 'voice', 'dna', 'referenceMediaId'],
      locations: ['name', 'description', 'referenceMediaId'],
      shots: ['name', 'description', 'referenceMediaId'],
      decisions: ['name', 'description', 'referenceMediaId'],
    };
    if (code === 'INVALID_FILM_BIBLE_FIELD') {
      const allowedFields = allowedBySection[section] ?? [];
      const providedKeys = args?.fields && typeof args.fields === 'object' && !Array.isArray(args.fields) ? Object.keys(args.fields) : [];
      const invalidFields = providedKeys.filter((k) => !allowedFields.includes(k));
      return {
        success: false,
        error: code,
        section,
        invalidFields,
        allowedFields,
        message: `Trường không hợp lệ trong section "${section}": [${invalidFields.join(', ')}]. Chỉ dùng các trường: [${allowedFields.join(', ')}].`,
      };
    }
    if (code === 'STALE_FILM_BIBLE_REVISION') {
      const currentRevision = readFilmBible(pid).revision;
      return {
        success: false,
        error: code,
        currentRevision,
        message: `Revision hiện tại là ${currentRevision}. Hãy dùng expectedRevision=${currentRevision} và gọi update_film_bible tuần tự (mỗi lần thành công revision tăng +1).`,
      };
    }
    if (code === 'FILM_BIBLE_ENTRY_INCOMPLETE') {
      return { success: false, error: code, message: 'Mục mới cần có đủ cả "name" và "description".' };
    }
    if (code === 'INVALID_FILM_BIBLE_ENTRY_ID') {
      return { success: false, error: code, message: 'id phải bắt đầu bằng chữ cái và chỉ gồm chữ cái, số, "_" hoặc "-" (tối đa 64 ký tự).' };
    }
    return { success: false, error: code };
  }
}
