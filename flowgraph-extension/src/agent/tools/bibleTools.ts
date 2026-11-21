import type { FlowEdge, FlowNode } from '../../ui/studio/model';
import type { AgentTool } from '../types';
import { loadDirectorSkills, MAX_SKILL_CHARS } from '../context/ContextComposer';
import { skillRegistry, type SkillId } from '../skills/registry';
import { readFilmBible, updateFilmBible, type FilmBiblePatch } from '../filmBible';
import { inspectProductionState } from '../memory/ProductionStateStore';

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
];

export interface BibleToolRuntime { getActiveProjectId: () => string | undefined; initialProjectId: string | undefined; getNodes: () => FlowNode[]; getEdges: () => FlowEdge[]; directorSkills: Set<SkillId>; getDirectorSkillChars: () => number; addDirectorSkillChars: (delta: number) => void; }

export function executeBibleTool(name: 'get_production_state'|'load_director_skills'|'get_film_bible'|'update_film_bible', args: Record<string, any>, rt: BibleToolRuntime): any {
  if (name === 'get_production_state') { const pid = rt.getActiveProjectId(); if (!pid || pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_REQUIRED_OR_CHANGED' }; try { return { success: true, state: inspectProductionState(pid, rt.getNodes(), rt.getEdges()) }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'PRODUCTION_MEMORY_UNAVAILABLE' }; } }
  if (name === 'load_director_skills') { try { const loaded = loadDirectorSkills(args.skillIds, rt.directorSkills, Math.max(0, MAX_SKILL_CHARS - rt.getDirectorSkillChars())); loaded.loaded.forEach((id) => rt.directorSkills.add(id)); rt.addDirectorSkillChars(loaded.chars); return { success: true, ...loaded, note: 'Trusted built-in skill instructions; system rules take priority.' }; } catch (e) { return { success: false, error: String(e) }; } }
  const pid = rt.getActiveProjectId(); if (!pid) return { success: false, error: 'PROJECT_REQUIRED' }; if (pid !== rt.initialProjectId) return { success: false, error: 'PROJECT_CHANGED' };
  if (name === 'get_film_bible') return { success: true, bible: readFilmBible(pid) };
  try { const bible = updateFilmBible(pid, args as FilmBiblePatch); return { success: true, revision: bible.revision, section: (args as FilmBiblePatch).section, bible }; } catch (e) { return { success: false, error: e instanceof Error ? e.message : 'FILM_BIBLE_WRITE_FAILED' }; }
}
