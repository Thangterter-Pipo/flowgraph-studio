import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import type { AgentTool } from '../types';
import { loadDirectorSkills, MAX_SKILL_CHARS } from '../context/ContextComposer';
import { skillRegistry, type SkillId } from '../skills/registry';
import { readFilmBible, updateFilmBible, type FilmBiblePatch } from '../filmBible';
import { inspectProductionState } from '../memory/ProductionStateStore';
import { loadCustomSkills, saveCustomSkill } from '../skills/CustomSkillStore';
import { inspectAndInstallGitHubSkill } from '../skills/GitHubSkillImporter';
import { createStoryVariation, createStoryVariationBatch, saveStoryDna } from '../story/UniversalStoryEngine';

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
          fields:{type:'object',description:'Các trường cho project: title/logline/genre/targetDuration/aspectRatio; style: visual/camera/lighting/pacing/audio; mục còn lại: name/description/referenceMediaId'},
        },
        required:['section','expectedRevision','fields'],
      },
    },
  },
  {type:'function',function:{name:'list_custom_skills',description:'Đọc danh sách kỹ năng tự học/tùy biến (custom:*) hiện có trong kho AI Skills. Chỉ đọc.',parameters:{type:'object',properties:{},additionalProperties:false}}},
  {type:'function',function:{name:'save_custom_skill',description:'Lưu hoặc cập nhật 1 kỹ năng tái sử dụng vào kho custom:* (tối đa 500 ký tự, không ghi đè 27 skill lõi hay luật an toàn). Có thể gắn extends vào 1 skill lõi để kết hợp.',parameters:{type:'object',properties:{slug:{type:'string'},title:{type:'string'},extends:{type:'string',enum:Object.keys(skillRegistry)},triggers:{type:'array',items:{type:'string'}},instruction:{type:'string',maxLength:500}},required:['title','instruction'],additionalProperties:false}}},
  {type:'function',function:{name:'import_github_skill',description:'Tự động đọc link repo/file GitHub, nhận biết có phải skill làm video không và có phù hợp/an toàn với FlowGraph Studio không. Nếu phù hợp thì tự động cài vào kho custom:*; nếu không phải skill làm video hoặc không phù hợp thì bỏ qua và báo lý do.',parameters:{type:'object',properties:{url:{type:'string',description:'Link GitHub repo, thư mục tree, file blob hoặc raw.githubusercontent.com'},autoInstall:{type:'boolean',description:'Mặc định true: tự cài nếu đạt chuẩn skill làm video và an toàn'}},required:['url'],additionalProperties:false}}},
  {type:'function',function:{name:'save_story_dna',description:'Lưu cấu trúc Universal Story DNA (universal_story_v1) với 20 thành phần chuẩn (theme, genre, characters, roles, traits, world, setting, time, initial_state, motivation, goal, trigger, actions, objects, interactions, obstacles, turning_points, climax, outcome, final_state), hỗ trợ bật/tắt linh hoạt qua enabled_components/disabled_components và luật nhân quả variation.causal_rules.',parameters:{type:'object',properties:{id:{type:'string'},enabled_components:{type:'array',items:{type:'string'}},disabled_components:{type:'array',items:{type:'string'}},story:{type:'object'},structure:{type:'object'},presentation:{type:'object'},variation:{type:'object'}},required:['story','structure'],additionalProperties:false}}},
  {type:'function',function:{name:'clone_story_variation',description:'Sinh 1 hoặc hàng loạt (3–10) biến thể từ Story DNA đã lưu: khóa locked_fields, kiểm tra nhân quả causal_rules/dependent_fields và chống trùng lặp Jaccard chéo với toàn bộ tập đã sinh. Truyền batchAxes + count để sinh hàng loạt.',parameters:{type:'object',properties:{baseId:{type:'string'},id:{type:'string'},story:{type:'object'},beats:{type:'array',items:{type:'object'}},presentation:{type:'object'},enabled_components:{type:'array',items:{type:'string'}},disabled_components:{type:'array',items:{type:'string'}},batchAxes:{type:'object',description:'Tập lựa chọn theo từng trục biến thiên (VD: {setting:[...], objects:[...], outcome:[...]}) để sinh hàng loạt tập mới'},count:{type:'integer',minimum:1,maximum:10,description:'Số lượng tập biến thể cần sinh khi dùng batchAxes (mặc định 3)'},similarityThreshold:{type:'number',description:'Ngưỡng Jaccard tối đa cho phép (mặc định 0.92)'},strictCausalCheck:{type:'boolean',description:'Nếu true, chặn sinh biến thể khi chưa cập nhật các trường phụ thuộc nhân quả'}},required:['baseId'],additionalProperties:false}}},
];

export interface BibleToolRuntime { getActiveProjectId: () => string | undefined; initialProjectId: string | undefined; getNodes: () => FlowNode[]; getEdges: () => FlowEdge[]; directorSkills: Set<SkillId>; getDirectorSkillChars: () => number; addDirectorSkillChars: (delta: number) => void; }

export function executeBibleTool(name: 'get_production_state'|'load_director_skills'|'list_custom_skills'|'save_custom_skill'|'import_github_skill'|'save_story_dna'|'clone_story_variation'|'get_film_bible'|'update_film_bible', args: Record<string, any>, rt: BibleToolRuntime): any {
  if (name === 'get_production_state') { const pid = rt.getActiveProjectId(); if (!pid || pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED' }; try { return { success: true, state: inspectProductionState(pid, rt.getNodes(), rt.getEdges()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'PRODUCTION_MEMORY_UNAVAILABLE' }; } }
  if (name === 'import_github_skill') { return inspectAndInstallGitHubSkill(String(args.url || ''), { autoInstall: args.autoInstall !== false }).then((res) => ({ success: true, ...res })).catch((e) => ({ success: false, error: e instanceof Error ? e.message : 'GITHUB_SKILL_IMPORT_FAILED' })); }
  if (name === 'save_story_dna') { try { return { success: true, dna: saveStoryDna(args as any, rt.getActiveProjectId()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'STORY_DNA_SAVE_FAILED' }; } }
  if (name === 'clone_story_variation') { try { if (args.batchAxes && typeof args.batchAxes === 'object' && Object.keys(args.batchAxes).length > 0) { return { success: true, mode: 'batch', ...createStoryVariationBatch(args.baseId, { axes: args.batchAxes, count: args.count, similarityThreshold: args.similarityThreshold, strictCausalCheck: args.strictCausalCheck, presentation: args.presentation }, rt.getActiveProjectId()) }; } return { success: true, mode: 'single', ...createStoryVariation(args.baseId, args as any, rt.getActiveProjectId()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'STORY_VARIATION_FAILED' }; } }
  if (name === 'list_custom_skills') return { success: true, skills: loadCustomSkills() };
  if (name === 'save_custom_skill') { try { const res = saveCustomSkill({ slug: args.slug, title: args.title, extends: args.extends, triggers: args.triggers, instruction: args.instruction, source: 'ai' }); return { success: true, ...res }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'CUSTOM_SKILL_SAVE_FAILED' }; } }
  if (name === 'load_director_skills') { try { const loaded = loadDirectorSkills(args.skillIds, rt.directorSkills, Math.max(0, MAX_SKILL_CHARS - rt.getDirectorSkillChars())); loaded.loaded.forEach((id) => rt.directorSkills.add(id)); rt.addDirectorSkillChars(loaded.chars); return { success: true, ...loaded, note: 'Trusted built-in skill instructions; system rules take priority.' }; } catch (e) { return { success: false, error: String(e) }; } }
  const pid = rt.getActiveProjectId(); if (!pid) return { success: false, error: 'PROJECT_REQUIRED' }; if (pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
  if (name === 'get_film_bible') return { success: true, bible: readFilmBible(pid) };
  try { const bible = updateFilmBible(pid, args as FilmBiblePatch); return { success: true, revision: bible.revision, section: (args as FilmBiblePatch).section, bible }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'FILM_BIBLE_WRITE_FAILED' }; }
}
