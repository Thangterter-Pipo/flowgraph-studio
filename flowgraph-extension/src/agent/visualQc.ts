import type { FlowNode, FlowEdge } from '../ui/studio/model';
import type { FilmBible } from './filmBible';

export type QcStatus = 'pass' | 'fail' | 'review' | 'pending';
export type QcIssue = {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  nodeId?: string;
};
export type QcShot = {
  nodeId: string; title: string; kind: string;
  execution: 'success' | 'failed' | 'running' | 'pending';
  technical: QcStatus;
  continuity: 'review' | 'pending';
  mediaType?: 'image' | 'video';
  mediaId?: string;
  issues: QcIssue[];
};
export type VisualQcReport = {
  version:1;
  projectId:string;
  filmBibleRevision:number;
  examinedAt:number;
  overall:QcStatus;
  technicalStatus:QcStatus;
  visualStatus:'unverified';
  counts:{shots:number;withMedia:number;failed:number;review:number;pending:number};
  shots:QcShot[];
  issues:QcIssue[];
  summary:string;
};
/** Metadata-level quality gate. It is NOT a computer-vision inspection. */
const MEDIA_NODE_KINDS = new Set([
  't2i','t2v','i2v','reference','interpolation','extend',
  'imageUpscale','videoUpscale','videoConcat','imageWatermarkRemove','videoWatermarkRemove','storyboardSplit',
  'imageInput','videoInput','mediaInput','uploadImage',
]);
const EXPECTED_TYPE: Record<string,'image'|'video'> = {
  t2i:'image',t2v:'video',i2v:'video',reference:'video',
  interpolation:'video',extend:'video',imageUpscale:'image',
  videoUpscale:'video',videoConcat:'video',imageWatermarkRemove:'image',videoWatermarkRemove:'video',imageInput:'image',
  videoInput:'video',uploadImage:'image',
};
const TOKEN_RE=/[\p{L}][\p{L}\p{N}_-]{2,}/gu;
function mentioned(prompt:string, text:string): boolean {
  const significant = text.toLowerCase().match(TOKEN_RE)?.filter(s=>s.length>=3).slice(0,4)??[];
  return significant.length>0 && significant.some(token=>prompt.toLowerCase().includes(token));
}
function findPrompt(node:FlowNode,nodes:FlowNode[],edges:FlowEdge[]):string {
  const incoming=edges.filter(e=>e.target===node.id && e.targetHandle==='prompt');
  const sources=incoming.map(e=>nodes.find(n=>n.id===e.source)).filter((n):n is FlowNode=>Boolean(n));
  return [node.data.config.prompt, ...sources.map(n=>n.data.config.prompt)].filter(Boolean).join(' ');
}
export function evaluateVisualQc(projectId:string, nodes:FlowNode[], edges:FlowEdge[], bible:FilmBible):VisualQcReport {
  if(!projectId || bible.projectId!==projectId) throw new Error('QC_PROJECT_MISMATCH');
  const candidates=nodes.filter(n=>MEDIA_NODE_KINDS.has(n.data.kind));
  const shots:QcShot[]=candidates.map(n=>{
    const issues:QcIssue[]=[];
    const add=(code:string,severity:QcIssue['severity'],message:string)=>
      issues.push({code,severity,message,nodeId:n.id});
    const result=n.data.result;
    const execution=n.data.status==='success'?'success'
      :n.data.status==='failed'?'failed'
      :n.data.status==='running'||n.data.status==='queued'?'running':'pending';
    if(execution==='failed')add('NODE_FAILED','error',n.data.errorMessage||'Node thực thi lỗi.');
    if(execution==='success'&&!result)add('MISSING_MEDIA','error','Node đã báo thành công nhưng không có kết quả media.');
    if(result?.projectId && result.projectId!==projectId)
      add('CROSS_PROJECT_MEDIA','error','Media thuộc một dự án khác.');
    if(result && EXPECTED_TYPE[n.data.kind] && result.type!==EXPECTED_TYPE[n.data.kind])
      add('WRONG_MEDIA_TYPE','error','Kiểu media đầu ra không phù hợp loại node.');
    if(result && !result.mediaId)
      add('MISSING_MEDIA_ID','warning','Chưa có media ID để đối chiếu chính xác nguồn.');
    if(result && result.mediaId && /^(?:local-|mock:|data:|blob:)/i.test(result.mediaId))
      add('UNVERIFIED_MEDIA_ID','warning','Media ID cục bộ hoặc giả lập; không xác minh là kết quả provider.');
    if(result && !result.projectId)
      add('MEDIA_PROJECT_UNVERIFIED','warning','Media chưa có project ID để xác minh nguồn.');
    if(result && !result.previewUrl)
      add('PREVIEW_UNAVAILABLE','warning','Chưa có URL preview; cần mở media để xác minh.');
    const prompt=findPrompt(n,nodes,edges);
    if(execution==='success' && bible.characters.length &&
      !bible.characters.some(character=>mentioned(prompt,character.name)))
      add('CHARACTER_PROMPT_UNVERIFIED','info','Prompt chưa thể đối chiếu tên nhân vật trong Film Bible.');
    if(execution==='success' && bible.locations.length &&
      !bible.locations.some(location=>mentioned(prompt,location.name)))
      add('LOCATION_PROMPT_UNVERIFIED','info','Prompt chưa thể đối chiếu tên bối cảnh trong Film Bible.');
    if(execution==='success' && (bible.characters.length||bible.locations.length||Object.values(bible.style).some(Boolean)))
      add('VISUAL_CONTINUITY_UNVERIFIED','info','Cần xem ảnh/khung video để xác minh nhân vật, trang phục, bối cảnh và phong cách.');
    let technical:QcStatus;
    if(issues.some(issue=>issue.severity==='error')) technical='fail';
    else if(execution!=='success') technical='pending';
    else if(!result?.mediaId || !result.previewUrl || issues.some(issue=>issue.severity==='warning')) technical='review';
    else technical='pass';
    return {nodeId:n.id,title:n.data.title,kind:n.data.kind,execution,technical,
      continuity:execution==='success'?'review':'pending',mediaType:result?.type,
      ...(result?.mediaId?{mediaId:result.mediaId}:{}),issues};
  });
  const issues=shots.flatMap(shot=>shot.issues);
  if(shots.length===0)issues.push({code:'NO_MEDIA_NODES',severity:'info',message:'Chưa có node ảnh/video để đánh giá.'});
  const technicalStatus:QcStatus=shots.some(s=>s.technical==='fail')?'fail'
    :shots.length===0||shots.some(s=>s.technical==='pending')?'pending'
    :shots.some(s=>s.technical==='review')?'review':'pass';
  const counts={shots:shots.length,withMedia:shots.filter(s=>s.mediaId).length,
    failed:shots.filter(s=>s.technical==='fail').length,
    review:shots.filter(s=>s.technical==='review'||s.continuity==='review').length,
    pending:shots.filter(s=>s.technical==='pending').length};
  return {
    version:1,projectId,filmBibleRevision:bible.revision,examinedAt:Date.now(),
    overall:technicalStatus==='fail'?'fail':technicalStatus==='pending'?'pending':'review',
    technicalStatus,visualStatus:'unverified',counts,shots,issues,
    summary:technicalStatus==='fail'
      ? 'Có lỗi kỹ thuật cần xử lý trước khi nghiệm thu.'
      :technicalStatus==='pending'
        ? 'Một số bước chưa có kết quả thực thi.'
        :'Dữ liệu kỹ thuật đã kiểm tra; chất lượng hình ảnh và continuity cần đánh giá trực quan.',
  };
}
