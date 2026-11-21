import type { SkillId } from '../skills/registry';
export type DirectorRoute = 'chat' | 'production' | 'repair' | 'execute' | 'inspect';
export function routeDirectorIntent(input: string, hasMedia = false): {route:DirectorRoute; skills:SkillId[]} {
 const t=input.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
 const hit=(r:RegExp)=>r.test(t);
 const repair=hit(/no_capture_blob|prompt mismatch|sua loi|khac phuc|retry|regenerat|stitch fail|debug|loi.*(node|stitch|render)/);
 const planning=hit(/tao|dung|lam|thiet ke|lap ke hoach|build|create|make|produce|generate|plan|setup|san xuat|kich ban|storyboard/);
 const video=hit(/video|phim|clip|workflow|scene|shot|canh|tiktok|reels|shorts|quang cao|hoat hinh|montage/);
 const explain=hit(/^(tai sao|vi sao|giai thich|phan biet|khac nhau|what is|why|explain|the nao|la gi)/)||hit(/khac nhau.*(the nao|gi)/);
 const execute=hit(/render|chay workflow|tiep tuc chay|xuat video|export|download/);
 const route:DirectorRoute=explain?'chat':repair?'repair':planning&&video?'production':execute?'execute':hasMedia||hit(/kiem tra|danh gia|review|inspect|qc/)?'inspect':'chat';
 const ids=new Set<SkillId>();
 const add=(...v:SkillId[])=>v.forEach(x=>ids.add(x));
 if(route==='production'){
 add('intent-analysis','storytelling','screenwriting','shot-planning','workflow-planning','model-selection','prompt-engineering','graph-compilation','graph-validation','transition-planning');
 if(hit(/drama|sitcom|skit|hai|nhan vat|co gai|chang trai|story|ke chuyen|mascot|nguoi dan|cat |meo|character|bimo|naya|ho |tiger|nau an|cooking|series/))add('character-consistency');
 if(hit(/san pham|product|mascot|logo|bien hinh|morph|transformation|cai tao/))add('subject-consistency','visual-development');
 if(hit(/lien mach|seamless|continuous|one.shot|long take|zoom|whip pan|timelapse|time.lapse|bien hinh|morph|transformation|tiep noi/))add('motion-continuity','cinematography');
 if(hit(/nhac|music|audio|am thanh|loi thoai|beat|voice/))add('audio-design');
 if(hit(/phong canh|landscape|b.roll|montage|travel|du lich/))add('visual-development','cinematography');
 }else if(route==='repair')add('error-diagnosis','self-healing','quality-control','graph-validation');
 else if(route==='execute')add('graph-validation','master-delivery','quality-control','self-healing');
 else if(route==='inspect')add('quality-control');
 return {route,skills:[...ids]};
}
