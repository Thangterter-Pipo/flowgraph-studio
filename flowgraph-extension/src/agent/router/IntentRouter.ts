import type { SkillId } from '../skills/registry';
export type DirectorRoute = 'chat' | 'production' | 'repair' | 'execute' | 'inspect';
export function isExplicitNoRenderPrompt(text: string): boolean {
 const normalized = (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
 return /\b(?:khong|khong can|chua|chua can|dung|no|without|don'?t|do not|skip)\s+(?:chay\s+|tu\s+|tu dong\s+|auto\s+|bam\s+|kich hoat\s+)?render(?:ing)?\b/.test(normalized)
  || /\bchi\s+(?:lap ke hoach|tao workflow|thiet ke|len y tuong|dung workflow|dung do thi)\b/.test(normalized)
  || /\b(?:plan only|build only|workflow only|only plan)\b/.test(normalized);
}
export function routeDirectorIntent(input: string, hasMedia = false): {route:DirectorRoute; skills:SkillId[]} {
 const t=(input || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
 const hit=(r:RegExp)=>r.test(t);
 const repair=hit(/no_capture_blob|prompt mismatch|sua loi|khac phuc|retry|regenerat|stitch fail|debug|loi.*(node|stitch|render)/);
 const multiSceneScript=/\b(?:canh|scene|shot|phan canh)\s*0?1\b[\s\S]*\b(?:canh|scene|shot|phan canh)\s*0?2\b/.test(t);
 const planning=multiSceneScript||hit(/\b(?:tao|dung|lam|quay|bien|chuyen|chuyen the|thiet ke|lap ke hoach|dan dung|build|create|make|produce|generate|plan|setup|shoot|animate|adapt|san xuat|kich ban|storyboard)\b/);
 const video=multiSceneScript||hit(/\b(?:video|phim|clip|tvc|trailer|teaser|mv|workflow|scenes?|shots?|canh|phan canh|phan doan|tap phim|episodes?|tiktok|reels|shorts|quang cao|commercial|hoat hinh|animation|anime|montage|i2v|t2v|r2v|keyframe)\b|youtube\.com|youtu\.be/);
 const graphEdit=hit(/\b(?:add_node|update_node_config|connect_nodes|disconnect_edge|remove_node|clear_canvas|auto_layout|plan_video_workflow|build_planned_video|build_workflow|validate_graph)\b/)
  ||hit(/\b(?:them|xoa|sua|cap nhat|doi|chinh|noi|ngat|dan trang|sap xep|lam trong|add|remove|delete|update|edit|change|modify|connect|disconnect|clear)\s+(?:cac\s+|lai\s+)?(?:\d+\s+)?(?:node|canh|shot|prompt|model|thoi luong|duration|ty le|aspect|goc quay|camera|canvas|bo cuc|layout|workflow)\b/)
  ||hit(/\bnode\b|sua node|cap nhat node|doi goc/);
 const memoryOrSkillWrite=hit(/\b(?:nho|ghi nho|luu|cap nhat|save|remember|record|update)\s+(?:nhan vat|boi canh|phong cach|film bible|story dna|ky nang|skill|custom skill|character|location|style)\b/)
  ||hit(/\b(?:sinh|tao|clone|nhan ban)\s+(?:them\s+)?(?:\d+\s+)?(?:bien the|tap|episodes?|variations?|story dna)\b/);
 const mediaToVideo=hasMedia&&hit(/\b(?:i2v|animate|chuyen dong|lam song dong|bien.*thanh.*(?:video|canh|phim|clip)|turn.*into.*(?:video|clip|shot)|bring.*to life)\b/);
 const youtubeUrl=hit(/youtube\.com|youtu\.be/);
 const characterOrTemplate=hit(/character\s*sheet|bang\s*(?:thiet\s*ke\s*)?nhan\s*vat|ho\s*so\s*nhan\s*vat|turnaround|thiet\s*ke\s*nhan\s*vat|mau\s*nhan\s*vat|video\s*template|mau\s*video/);
 const feasibilityQuestion=hit(/(?:co (?:the )?(?:dung|lam|tao)|dung duoc khong|lam duoc khong|can (?:it|you) (?:be )?rebuilt|is it buildable)/);
 const explain=hit(/^(?:tai sao|vi sao|giai thich|phan biet|khac nhau|what is|why|explain|how does|the nao|la gi)\b/)||hit(/khac nhau.*(the nao|gi)/);
 const executeInput=t.replace(/\b(?:khong|khong can|chua|chua can|dung|no|without|don'?t|do not|skip)\s+(?:chay\s+|tu\s+|tu dong\s+|auto\s+|bam\s+|kich hoat\s+)?render(?:ing)?\b/g,'');
 const execute=/\b(?:render|chay workflow|tiep tuc chay|xuat video|export|download)\b/.test(executeInput);
 const route:DirectorRoute=explain?'chat':repair?'repair':youtubeUrl&&feasibilityQuestion&&!hit(/dung lai|tao workflow|build workflow/)?'inspect':mediaToVideo||memoryOrSkillWrite||(planning&&(video||graphEdit||characterOrTemplate))||graphEdit?'production':execute?'execute':hasMedia||youtubeUrl||hit(/\b(?:kiem tra|danh gia|review|inspect|qc|phan tich)\b/)?'inspect':'chat';
 const ids=new Set<SkillId>();
 const add=(...v:SkillId[])=>v.forEach(x=>ids.add(x));
 if(route==='production'){
  add('intent-analysis','storytelling','screenwriting','shot-planning','cinematography','audio-design','workflow-planning','model-selection','prompt-engineering','graph-compilation','graph-validation','transition-planning');
  if(characterOrTemplate||hit(/\b(?:drama|sitcom|skits?|hai|nhan vat|co gai|chang trai|nguoi dan ong|nguoi phu nu|be trai|be gai|ong lao|ba lao|tham tu|chien binh|phi hanh gia|dau bep|stor(?:y|ies)|ke chuyen|mascots?|nguoi dan|presenters?|hosts?|cats?|meo|chu cho|con cho|dogs?|panda|gau|chu tho|con tho|bunn(?:y|ies)|chu cao|con cao|fox(?:es)?|characters?|protagonists?|heros?|heroines?|detectives?|warriors?|astronauts?|chefs?|girls?|boys?|men|women|bimo|naya|linh|minh|ho|tigers?|series)\b/))add('character-consistency');
  if(hit(/\b(?:san pham|product|mascot|logo|bien hinh|morph|transformation|cai tao|lien mach|seamless|continuous|one.shot|long take|zoom|dolly|tracking|whip pan|timelapse|time.lapse|tiep noi|ruot duoi|chase|hanh dong|action)\b/))add('motion-continuity');
 }else if(route==='repair')add('error-diagnosis','self-healing','quality-control','graph-validation');
 else if(route==='execute')add('graph-validation','master-delivery','quality-control','self-healing');
 else if(route==='inspect')add('quality-control');
 return {route,skills:[...ids]};
}
