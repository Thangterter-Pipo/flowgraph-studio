import React,{useEffect,useMemo,useState} from 'react';
import {Activity,AlertCircle,CheckCircle2,ChevronDown,Clock3,Crosshair,Loader2,RotateCcw,ShieldCheck,Square,Wrench} from 'lucide-react';
import type {AgentStreamTool} from '../../agent/streamTypes';
import type {AgentStatus,AgentStep} from '../../agent/types';
import {redactSensitiveText} from '../../shared/security';
import {getLocale,t as translate,useLanguage,type AppLanguage} from '../i18n';

const TOOL_LABELS:Record<string,readonly [string,string]>={
 get_available_nodes:['Đọc danh mục node','Read node catalog'],
 get_canvas:['Đọc canvas','Read canvas'],
 get_graph_state:['Đọc đồ thị','Read graph state'],
 get_current_graph:['Đọc canvas hiện tại','Read current canvas'],
 validate_graph:['Kiểm tra workflow','Validate workflow'],
 build_workflow:['Dựng workflow','Build workflow'],
 build_planned_video:['Dựng workflow theo kế hoạch','Build planned workflow'],
 plan_video_workflow:['Lập kế hoạch video','Plan video workflow'],
 load_director_skills:['Nạp kỹ năng đạo diễn','Load director skills'],
 get_production_handbook:['Tra cẩm nang sản xuất','Consult production handbook'],
 add_node:['Thêm node','Add node'],
 import_chat_image:['Nhập ảnh từ chat','Import chat image'],
 upload_media_to_canvas:['Nạp media từ MCP vào canvas','Upload media from MCP to canvas'],
 remove_node:['Xóa node','Remove node'],
 update_node_config:['Cập nhật node','Update node'],
 connect_nodes:['Nối node','Connect nodes'],
 disconnect_edge:['Ngắt dây nối','Disconnect edge'],
 auto_layout:['Tự sắp xếp bố cục','Auto-layout canvas'],
 clear_canvas:['Làm trống canvas','Clear canvas'],
 get_production_state:['Kiểm tra trạng thái sản xuất','Check production state'],
 get_film_bible:['Đọc Film Bible','Read Film Bible'],
 save_story_dna:['Lưu Story DNA','Save Story DNA'],
 update_film_bible:['Cập nhật Film Bible','Update Film Bible'],
 clone_story_variation:['Tạo biến thể kịch bản','Create script variation'],
 generate_reference_image:['Tạo ảnh tham chiếu','Generate reference image'],
 run_autonomous_qc:['Visual QC','Visual QC'],
 get_visual_qc_report:['Đọc kết quả QC','Read QC report'],
 get_quality_action_plan:['Đánh giá chất lượng','Evaluate quality plan'],
 get_qc_repair_plan:['Đọc phương án sửa QC','Read QC repair plan'],
 plan_selective_repair:['Lập phương án sửa','Plan selective repair'],
 apply_selective_repair:['Sửa cảnh chọn lọc','Apply selective repair'],
 trigger_render:['Khởi chạy render','Start render'],
 cancel_render:['Hủy render','Cancel render'],
 request_render_approval:['Yêu cầu duyệt render','Request render approval'],
 get_run_status:['Kiểm tra tiến độ','Check run status'],
 analyze_youtube_video:['Phân tích video YouTube','Analyze YouTube video'],
 save_custom_skill:['Lưu kỹ năng tùy chỉnh','Save custom skill'],
 list_custom_skills:['Đọc kỹ năng tùy chỉnh','List custom skills'],
 list_workflow_templates:['Đọc thư viện mẫu','List workflow templates'],
 inspect_workflow_template:['Xem chi tiết mẫu','Inspect workflow template'],
 apply_workflow_template:['Áp dụng mẫu lên canvas','Apply template to canvas'],
 save_workflow_template:['Lưu mẫu quy trình','Save workflow template'],
 update_workflow_template:['Cập nhật mẫu quy trình','Update workflow template'],
 delete_workflow_template:['Xóa mẫu quy trình','Delete workflow template'],
 get_master_sources:['Đọc nguồn master','Read master sources'],
 authorize_master_signoff:['Xác nhận nghiệm thu','Authorize master sign-off'],
 prepare_master:['Chuẩn bị master','Prepare master'],
 verify_master:['Xác minh master','Verify master'],
 download_master:['Tải master','Download master']
};
function traceToolLabel(name:string|undefined,lang:AppLanguage):string{
 if(!name)return '';
 const pair=TOOL_LABELS[name];
 return pair?(lang==='en'?pair[1]:pair[0]):'';
}
const safeIdentifier=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,96}$/.test(v)?v:undefined;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const fields=['nodeId','projectId','mediaId','masterId','downloadId','reviewedCount','totalShots','currentReviews','nodeCount','edgeCount','shotCount','entityCount','targetDurationSeconds','addedNodes','addedEdges','autoWiredRefCount','atomic','errorCount','warningCount','bytes','duration','width','height','fps','sampleGate','qualityDisposition','status','verdict','success','valid','downloadReady','loudnessTargetMet','fresh','limit','mode','cancelled','recovery','alreadyApplied','changed','validated','planId','buildable','sha256','integratedLufs','truePeakDbtp','expectedRevision','currentRevision','originalRevision','revision','section','entryId','canonicalId','idRecovery','argumentPath','expectedType','actualType','normalizedCount'] as const;
/** Keep only structured, bounded public execution metadata. Never display raw
 * arguments/results, URLs, prompts, blobs, credentials or hidden reasoning. */
export function publicToolFields(value:unknown,depth=0):Record<string,unknown>{
 const p=object(value),out:Record<string,unknown>={};
 for(const key of fields){
  const v=p[key];
  if(typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))out[key]=v;
  else if(safeIdentifier(v)!==undefined)out[key]=v;
 }
 if(Array.isArray(p.nodes))out.nodeCount=p.nodes.length;
 if(Array.isArray(p.edges))out.edgeCount=p.edges.length;
 if(Array.isArray(p.errors)){out.errorCount=p.errors.length;const codes=p.errors.slice(0,20).map(e=>object(e).code).filter(v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(v));if(codes.length)out.errorCodes=codes;}
 const script=object(p.scriptReport);
 if(Object.keys(script).length){
  const status=script.status;
  if(['PASS','BLOCKED','REVIEW_REQUIRED','UNVERIFIED'].includes(String(status)))out.scriptGate=status;
  if(Array.isArray(script.issues)){out.scriptIssueCount=script.issues.length;out.scriptIssueCodes=script.issues.slice(0,20).map(x=>object(x).code).filter(x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(x));}
 }
 // Preserve already-redacted metadata across history serialization.
 if(['PASS','BLOCKED','REVIEW_REQUIRED','UNVERIFIED'].includes(String(p.scriptGate)))out.scriptGate=p.scriptGate;
 if(typeof p.scriptIssueCount==='number'&&Number.isFinite(p.scriptIssueCount))out.scriptIssueCount=p.scriptIssueCount;
 if(Array.isArray(p.scriptIssueCodes))out.scriptIssueCodes=p.scriptIssueCodes.slice(0,20).filter(x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(x));
 const intent=object(p.intent);
 if(Array.isArray(intent.entities))out.entityCount=intent.entities.length;
 if(Array.isArray(intent.shots))out.shotCount=intent.shots.length;
 if(Array.isArray(p.warnings))out.warningCount=p.warnings.length;
 const nodes=p.nodeIds;
 if(Array.isArray(nodes))out.nodeIds=nodes.slice(0,20).map(safeIdentifier).filter(Boolean);
 const r=object(p.receipt);
 if(depth<2&&Object.keys(r).length)out.receipt=publicToolFields({...r,receipt:undefined,...object(r.encodedLoudness)},depth+1);
 if(p.error)out.error=typeof p.error==='string'?(p.error.match(/^[A-Z][A-Z0-9_]{1,95}(?=:|$)/)?.[0]??'TOOL_ERROR'):'TOOL_ERROR';
 // Never persist free-form diagnostic text: it can contain prompts or secrets.
 // Only retain known schema paths and coded blocker summaries.
 const diagnosticSources = [
  ...(typeof p.message==='string'?[p.message.slice(0,4000)]:[]),
  ...(Array.isArray(p.blockingIssues)?p.blockingIssues.slice(0,12).filter((x):x is string=>typeof x==='string').map(x=>x.slice(0,400)):[]),
  ...(Array.isArray(script.issues)?script.issues.slice(0,12).map(x=>object(x).detail).filter((x):x is string=>typeof x==='string').map(x=>x.slice(0,400)):[]),
  ...(Array.isArray(p.diagnosticPaths)?p.diagnosticPaths.slice(0,20).filter((x):x is string=>typeof x==='string').map(x=>x.slice(0,120)):[]),
 ];
 const diagnosticPaths=[...new Set(diagnosticSources.flatMap(s=>s.match(/\b(?:entities\[\d{1,2}\]\.dna(?:\.(?:ageGender|face|hair|wardrobe|proportions|accessories|personality|forbiddenDrift))?|shots\[\d{1,2}\](?:\.(?:id|action|strategy|boundary|durationSeconds|entityIds|speakerIds))?|screenplay(?:\.(?:version|brief|audience|message|shots|initialState|finalState|objectLedger|atomicActions)(?:\.(?:initialObjects|transitions|shots))?(?:\[\d{1,2}\](?:\.(?:key|value|objectId|container|quantity))?)?)?)\b/g)??[]))].slice(0,20);
 if(diagnosticPaths.length)out.diagnosticPaths=diagnosticPaths;
 const blockerCodes=[...new Set((Array.isArray(p.blockingIssues)?p.blockingIssues:[]).slice(0,12).flatMap(x=>typeof x==='string'?[x.match(/^[A-Z][A-Z0-9_]{1,95}(?=[:@]|$)/)?.[0]]:[]).filter(Boolean))];
 if(blockerCodes.length)out.blockingIssues=blockerCodes;
 if(out.error==='INVALID_ENTITY_DNA')out.message='DNA: object with allowed fields, each string <= 300 characters; omit unused fields.';
 if(out.error==='PROMPT_BUDGET_EXCEEDED')out.message='Compiled prompt exceeds budget; shorten descriptors without removing identity constraints.';
 if(out.error==='INVALID_BIBLE_TEXT')out.message='Film Bible: check text type, field length and control characters.';
 if(out.scriptIssueCodes instanceof Array && out.scriptIssueCodes.includes('INVALID_SCREENPLAY'))out.message='Screenplay: check listed fields, fact structure and intent shot count.';
 if(Array.isArray(p.errorCodes)){const codes=p.errorCodes.slice(0,20).filter(v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(v));if(codes.length)out.errorCodes=codes;}
 if(depth<2&&Array.isArray(p.items))out.items=p.items.slice(0,20).map(x=>publicToolFields(x,depth+1));
 return out;
}
// Live failure diagnostics only; keep the persisted history allowlist unchanged.
function liveFailureFields(value:unknown):Record<string,unknown>{
 const p=object(value),out:Record<string,unknown>={};
 if(p.success!==false&&p.buildable!==false)return out;
 for(const key of ['message','fixInstruction']){
  const v=p[key];
  if(typeof v==='string')out[key]=redactSensitiveText(v).slice(0,800);
 }
 for(const key of ['blockingIssues','problems']){
  const v=p[key];
  if(Array.isArray(v))out[key]=v.filter((x):x is string=>typeof x==='string').slice(0,12).map(x=>redactSensitiveText(x).slice(0,400));
 }
 return out;
}
function extractTraceNodeId(input:Record<string,unknown>,output:Record<string,unknown>,fallbackNodeId?:string):string|undefined{
 const direct=safeIdentifier(output.nodeId)||safeIdentifier(input.nodeId);
 if(direct)return direct;
 if(Array.isArray(output.nodeIds)){
  const first=output.nodeIds.map(safeIdentifier).find(Boolean);
  if(first)return first;
 }
 if(Array.isArray(input.nodeIds)){
  const first=input.nodeIds.map(safeIdentifier).find(Boolean);
  if(first)return first;
 }
 if(Array.isArray(output.items)){
  for(const item of output.items){
   const itemId=safeIdentifier(object(item).nodeId);
   if(itemId)return itemId;
  }
 }
 return safeIdentifier(fallbackNodeId);
}
type Row={id:string;name:string;call?:AgentStep;result?:AgentStep;event?:AgentStep};
export function pairDirectorSteps(steps:AgentStep[]):Row[]{
 const rows:Row[]=[];
 for(const step of steps){
  if(step.type==='tool_call')rows.push({id:step.id,name:safeIdentifier(step.toolName)||'tool',call:step});
  else if(step.type==='tool_result'){
   const pending=rows.find(r=>r.call&&!r.result&&r.name===step.toolName);
   if(pending)pending.result=step;
   else rows.push({id:step.id,name:safeIdentifier(step.toolName)||'tool',result:step});
  } else if(step.type==='approval_required'||step.type==='render_started'||step.type==='error'||step.type==='success')
   rows.push({id:step.id,name:step.type,event:step});
 }
 return rows;
}
const elapsed=(ms:number)=>{const clamped=Math.max(0,ms);if(clamped<1000)return '<1s';const s=Math.floor(clamped/1000);return s<60?s+'s':Math.floor(s/60)+'m '+String(s%60).padStart(2,'0')+'s';};
function rowState(row:Row,busy:boolean,status:AgentStatus,lang:AppLanguage){
 if(row.event){
  if(row.event.type==='approval_required')return ['review',translate('Yêu cầu duyệt','Approval required',undefined,lang)];
  if(row.event.type==='error')return ['error',translate('Có lỗi','Error',undefined,lang)];
  if(row.event.type==='render_started')return ['neutral',translate('Đã khởi chạy','Started',undefined,lang)];
  return ['done',translate('Hoàn tất','Done',undefined,lang)];
 }
 if(!row.result)return busy?(status==='awaiting_approval'?['review',translate('Chờ duyệt','Awaiting approval',undefined,lang)]:['running',translate('Đang chạy','Running',undefined,lang)]):['neutral',status==='aborted'?translate('Đã dừng','Stopped',undefined,lang):translate('Chưa có kết quả','No result yet',undefined,lang)];
 const v=object(row.result.toolResult);
 if(v.cancelled===true)return ['neutral',translate('Đã hủy','Cancelled',undefined,lang)];
 if(v.alreadyApplied===true)return ['neutral',translate('Đã áp dụng trước đó','Already applied',undefined,lang)];
 if(v.success===false||v.valid===false||v.error)return ['error',translate('Có lỗi','Error',undefined,lang)];
 if(v.buildable===false||v.scriptGate==='BLOCKED'||v.scriptGate==='REVIEW_REQUIRED'||['BLOCKED','REVIEW_REQUIRED'].includes(String(object(v.scriptReport).status)))return ['review',translate('Kịch bản cần sửa','Script needs fixes',undefined,lang)];
 if(v.sampleGate==='NOT_CLEARED'||v.downloadReady===false||v.qualityDisposition==='SIGN_OFF_OVERRIDE')return ['review',translate('Cần xem xét','Needs review',undefined,lang)];
 return v.success===true||v.valid===true?['done',translate('Hoàn thành','Completed',undefined,lang)]:['neutral',translate('Đã trả kết quả','Returned',undefined,lang)];
}
const NODE_MEDIA_RETRY_TOOLS = new Set(['run_autonomous_qc', 'trigger_render', 'plan_selective_repair', 'apply_selective_repair']);
export const DirectorExecutionTrace = React.memo(function DirectorExecutionTrace({steps,status,active,pendingTools=[],onFocusNode,onRetryNode,onRetryPrompt,retryPromptText,canRetryPrompt=true,fallbackNodeId}:{steps:AgentStep[];status:AgentStatus;active:boolean;pendingTools?:AgentStreamTool[];onFocusNode?:(nodeId:string)=>void;onRetryNode?:(nodeId:string)=>void;onRetryPrompt?:(promptText?:string)=>void;retryPromptText?:string;canRetryPrompt?:boolean;fallbackNodeId?:string}){
 const {lang,t}=useLanguage();
 const locale=getLocale(lang);
 const busy=active&&['running','rendering','awaiting_approval'].includes(status);
 const [now,setNow]=useState(Date.now);
 const [expanded,setExpanded]=useState(true);
 const [openPending,setOpenPending]=useState<Record<number,boolean>>({});
 useEffect(()=>{if(!busy)return;const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id)},[busy]);
 const prepared=useMemo(()=>pairDirectorSteps(steps).map(row=>{
  const input=publicToolFields(row.call?.toolArgs);
  const output={...publicToolFields(row.result?.toolResult),...liveFailureFields(row.result?.toolResult)};
  return {
   row,
   input,
   output,
   inputText:Object.keys(input).length?JSON.stringify(input,null,2):t('Không có metadata hiển thị.','No displayable metadata.'),
   outputText:Object.keys(output).length?JSON.stringify(output,null,2):t('Đã nhận phản hồi từ công cụ.','Tool response received.'),
  };
 }),[steps,t]);
 const tools=prepared.filter(item=>item.row.call||item.row.result),returned=tools.filter(item=>item.row.result).length;
 const hasMeaningfulActivity=tools.length>0||pendingTools.length>0||prepared.some(item=>item.row.event&&item.row.event.type!=='success');
 if(!hasMeaningfulActivity)return null;
 const handleFocusNode=(nodeId:string)=>{
  if(onFocusNode){onFocusNode(nodeId);return;}
  window.dispatchEvent(new CustomEvent('flowgraph:focus-node',{detail:{nodeId}}));
 };
 const handleRetryNode=(nodeId:string)=>{
  if(onRetryNode){onRetryNode(nodeId);return;}
  window.dispatchEvent(new CustomEvent('flowgraph:retry-node',{detail:{nodeId}}));
 };
 const eventTitles:Record<string,string>={
  approval_required:t('Cổng phê duyệt','Approval gate'),
  render_started:t('Bắt đầu render','Render started'),
  error:t('Tác vụ gặp lỗi','Task failed'),
  success:t('Tác vụ kết thúc','Task finished'),
 };
 return <section className="director-execution" aria-label={t('Hoạt động AI Director','AI Director activity')}>
  <button type="button" className="director-execution-heading" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded}>
   <Activity size={14} aria-hidden="true"/><strong>{t('Hoạt động của AI','AI Activity')}</strong><span className="director-execution-count">{t('{returned}/{total} tool đã phản hồi','{returned}/{total} tools responded',{returned,total:tools.length})}</span><ChevronDown size={14} aria-hidden="true" className={expanded?'is-open':''}/>
  </button>
  {expanded&&<div className="director-execution-list">
   {prepared.map(({row,input,output,inputText,outputText},rowIdx)=>{
    const [rawTone,rawLabel]=rowState(row,busy,status,lang);
    const recoveredLater=rawTone==='error'&&!row.event&&prepared.slice(rowIdx+1).some(later=>!later.row.event&&later.row.name===row.name&&rowState(later.row,busy,status,lang)[0]==='done');
    const tone=recoveredLater?'neutral':rawTone;
    const label=recoveredLater?t('Đã tự sửa','Auto-recovered'):rawLabel;
    const title=row.event?(eventTitles[row.name]||row.name):(traceToolLabel(row.name,lang)||row.name);
    const duration=row.call&&(row.result||busy)?elapsed((row.result?.timestamp??now)-row.call.timestamp):null;
    const Icon=tone==='running'?Loader2:tone==='done'?CheckCircle2:tone==='error'?AlertCircle:tone==='review'?ShieldCheck:row.event?Square:Wrench;
    const isActionableIssue=tone==='error'||tone==='review';
    const isMediaNodeTool=!row.event&&NODE_MEDIA_RETRY_TOOLS.has(row.name);
    const targetNodeId=isActionableIssue?extractTraceNodeId(input,output,tone==='error'&&isMediaNodeTool?fallbackNodeId:undefined):undefined;
    const canRetrySingleNode=Boolean(targetNodeId&&isMediaNodeTool);
    const canRetryAiPrompt=Boolean(!canRetrySingleNode&&tone==='error'&&status!=='success'&&onRetryPrompt);
    return <div key={row.id} className={'director-tool-item tone-'+tone}>
      <details className={'director-tool-row tone-'+tone}>
        <summary><Icon size={14} aria-hidden="true" className={tone==='running'?'director-spin':''}/><span className="director-tool-name"><strong>{title}</strong>{!row.event&&<code>{row.name}</code>}</span><span className="director-tool-state">{label}</span>{duration&&<span className="director-tool-time"><Clock3 size={10} aria-hidden="true"/>{duration}</span>}<ChevronDown size={12} aria-hidden="true"/></summary>
        <div className="director-tool-detail">
         {row.call&&<><span>{t('ĐẦU VÀO · thông tin an toàn','INPUT · safe metadata')}</span><pre>{inputText}</pre></>}
         {row.result&&<><span>{t('ĐẦU RA · thông tin an toàn','OUTPUT · safe metadata')}</span><pre>{outputText}</pre></>}
         {row.event&&<span>{label}</span>}
         <time>{new Date((row.call||row.result||row.event)!.timestamp).toLocaleTimeString(locale)}</time>
        </div>
      </details>
      {isActionableIssue&&(targetNodeId||canRetryAiPrompt)&&<div className="director-tool-actions">
        {targetNodeId&&<button type="button" className="director-tool-action-btn" onClick={()=>handleFocusNode(targetNodeId)} title={t('Chọn và di chuyển tới node {nodeId}','Select and jump to node {nodeId}',{nodeId:targetNodeId})}>
          <Crosshair size={11} aria-hidden="true"/> {t('Nhảy tới node','Jump to node')}
        </button>}
        {canRetrySingleNode&&targetNodeId&&<button type="button" className="director-tool-action-btn is-retry" onClick={()=>handleRetryNode(targetNodeId)} title={t('Thử lại riêng node {nodeId}','Retry node {nodeId} only',{nodeId:targetNodeId})}>
          <RotateCcw size={11} aria-hidden="true"/> {t('Thử lại','Retry')}
        </button>}
        {canRetryAiPrompt&&<button type="button" className="director-tool-action-btn is-retry" disabled={!canRetryPrompt} onClick={()=>onRetryPrompt?.(retryPromptText)} title={t('Gửi lại prompt cho AI Director (không chạy workflow)','Resend prompt to AI Director (without running workflow)')}>
          <RotateCcw size={11} aria-hidden="true"/> {t('Thử lại prompt','Retry prompt')}
        </button>}
      </div>}
    </div>;
   })}
   {pendingTools.map(p=><details key={'partial-'+p.index} className="director-tool-row tone-running director-tool-partial" onToggle={(e)=>{const isOpen=e.currentTarget.open;setOpenPending(prev=>prev[p.index]===isOpen?prev:{...prev,[p.index]:isOpen});}}><summary><Loader2 size={14} aria-hidden="true" className="director-spin"/><span className="director-tool-name"><strong>{traceToolLabel(p.name,lang)||p.name||t('Đang nhận tên công cụ','Receiving tool name')}</strong><code>{p.name||'tool'}</code></span><span className="director-tool-state">{t('Đang nhận tham số · {count} ký tự','Receiving arguments · {count} chars',{count:p.argumentChars})}</span><ChevronDown size={12} aria-hidden="true"/></summary>{openPending[p.index]&&<div className="director-tool-detail"><span>{t('ĐẦU VÀO · bản xem trước, chưa thực thi','INPUT · preview, not yet executed')}</span><pre>{Object.keys(p.fields).length?JSON.stringify(p.fields,null,2):t('Đang nhận JSON chưa hoàn chỉnh.','Receiving incomplete JSON.')}</pre></div>}</details>)}
  </div>}
 </section>
});
