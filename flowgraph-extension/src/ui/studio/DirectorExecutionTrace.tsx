import React,{useEffect,useMemo,useState} from 'react';
import {Activity,AlertCircle,CheckCircle2,ChevronDown,Clock3,Crosshair,Loader2,RotateCcw,ShieldCheck,Square,Wrench} from 'lucide-react';
import type {AgentStreamTool} from '../../agent/streamTypes';
import type {AgentStatus,AgentStep} from '../../agent/types';

const labels:Record<string,string>={
 get_available_nodes:'Đọc danh mục node',get_canvas:'Đọc canvas',get_graph_state:'Đọc đồ thị',get_current_graph:'Đọc canvas hiện tại',
 validate_graph:'Kiểm tra workflow',build_workflow:'Dựng workflow',build_planned_video:'Dựng workflow theo kế hoạch',plan_video_workflow:'Lập kế hoạch video',load_director_skills:'Nạp kỹ năng đạo diễn',get_production_handbook:'Tra cẩm nang sản xuất',
 add_node:'Thêm node',import_chat_image:'Nhập ảnh từ chat',remove_node:'Xóa node',update_node_config:'Cập nhật node',connect_nodes:'Nối node',disconnect_edge:'Ngắt dây nối',auto_layout:'Tự sắp xếp bố cục',clear_canvas:'Làm trống canvas',
 get_production_state:'Kiểm tra trạng thái sản xuất',get_film_bible:'Đọc Film Bible',save_story_dna:'Lưu Story DNA',update_film_bible:'Cập nhật Film Bible',clone_story_variation:'Tạo biến thể kịch bản',
 run_autonomous_qc:'Visual QC',get_visual_qc_report:'Đọc kết quả QC',
 get_quality_action_plan:'Đánh giá chất lượng',get_qc_repair_plan:'Đọc phương án sửa QC',plan_selective_repair:'Lập phương án sửa',
 apply_selective_repair:'Sửa cảnh chọn lọc',trigger_render:'Khởi chạy render',cancel_render:'Hủy render',
 request_render_approval:'Yêu cầu duyệt render',get_run_status:'Kiểm tra tiến độ',analyze_youtube_video:'Phân tích video YouTube',
 save_custom_skill:'Lưu kỹ năng tùy chỉnh',list_custom_skills:'Đọc kỹ năng tùy chỉnh',
 list_workflow_templates:'Đọc thư viện mẫu',inspect_workflow_template:'Xem chi tiết mẫu',apply_workflow_template:'Áp dụng mẫu lên canvas',save_workflow_template:'Lưu mẫu quy trình',update_workflow_template:'Cập nhật mẫu quy trình',delete_workflow_template:'Xóa mẫu quy trình',
 get_master_sources:'Đọc nguồn master',authorize_master_signoff:'Xác nhận nghiệm thu',
 prepare_master:'Chuẩn bị master',verify_master:'Xác minh master',download_master:'Tải master'
};
const safeIdentifier=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,96}$/.test(v)?v:undefined;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const fields=['nodeId','projectId','mediaId','masterId','downloadId','reviewedCount','totalShots','currentReviews','nodeCount','edgeCount','shotCount','entityCount','targetDurationSeconds','addedNodes','addedEdges','autoWiredRefCount','atomic','errorCount','warningCount','bytes','duration','width','height','fps','sampleGate','qualityDisposition','status','verdict','success','valid','downloadReady','loudnessTargetMet','fresh','limit','mode','cancelled','recovery','alreadyApplied','changed','validated','planId','buildable','sha256','integratedLufs','truePeakDbtp'] as const;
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
 if(Array.isArray(p.errorCodes)){const codes=p.errorCodes.slice(0,20).filter(v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(v));if(codes.length)out.errorCodes=codes;}
 if(depth<2&&Array.isArray(p.items))out.items=p.items.slice(0,20).map(x=>publicToolFields(x,depth+1));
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
const elapsed=(ms:number)=>{const s=Math.max(0,Math.floor(ms/1000));return s<60?s+'s':Math.floor(s/60)+'m '+String(s%60).padStart(2,'0')+'s';};
function rowState(row:Row,busy:boolean,status:AgentStatus){
 if(row.event){
  if(row.event.type==='approval_required')return ['review','Yêu cầu duyệt'];
  if(row.event.type==='error')return ['error','Có lỗi'];
  if(row.event.type==='render_started')return ['neutral','Đã khởi chạy'];
  return ['done','Hoàn tất'];
 }
 if(!row.result)return busy?(status==='awaiting_approval'?['review','Chờ duyệt']:['running','Đang chạy']):['neutral',status==='aborted'?'Đã dừng':'Chưa có kết quả'];
 const v=object(row.result.toolResult);
 if(v.cancelled===true)return ['neutral','Đã hủy'];
 if(v.alreadyApplied===true)return ['neutral','Đã áp dụng trước đó'];
 if(v.success===false||v.valid===false||v.error)return ['error','Có lỗi'];
 if(v.buildable===false||v.scriptGate==='BLOCKED'||v.scriptGate==='REVIEW_REQUIRED'||['BLOCKED','REVIEW_REQUIRED'].includes(String(object(v.scriptReport).status)))return ['review','Kịch bản cần sửa'];
 if(v.sampleGate==='NOT_CLEARED'||v.downloadReady===false||v.qualityDisposition==='SIGN_OFF_OVERRIDE')return ['review','Cần xem xét'];
 return v.success===true||v.valid===true?['done','Hoàn thành']:['neutral','Đã trả kết quả'];
}
const NODE_MEDIA_RETRY_TOOLS = new Set(['run_autonomous_qc', 'trigger_render', 'plan_selective_repair', 'apply_selective_repair']);
export const DirectorExecutionTrace = React.memo(function DirectorExecutionTrace({steps,status,active,pendingTools=[],onFocusNode,onRetryNode,onRetryPrompt,retryPromptText,canRetryPrompt=true,fallbackNodeId}:{steps:AgentStep[];status:AgentStatus;active:boolean;pendingTools?:AgentStreamTool[];onFocusNode?:(nodeId:string)=>void;onRetryNode?:(nodeId:string)=>void;onRetryPrompt?:(promptText?:string)=>void;retryPromptText?:string;canRetryPrompt?:boolean;fallbackNodeId?:string}){
 const busy=active&&['running','rendering','awaiting_approval'].includes(status);
 const [now,setNow]=useState(Date.now);
 const [expanded,setExpanded]=useState(true);
 const [openPending,setOpenPending]=useState<Record<number,boolean>>({});
 useEffect(()=>{if(!busy)return;const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id)},[busy]);
 const prepared=useMemo(()=>pairDirectorSteps(steps).map(row=>{
  const input=publicToolFields(row.call?.toolArgs);
  const output=publicToolFields(row.result?.toolResult);
  return {
   row,
   input,
   output,
   inputText:Object.keys(input).length?JSON.stringify(input,null,2):'Không có metadata hiển thị.',
   outputText:Object.keys(output).length?JSON.stringify(output,null,2):'Đã nhận phản hồi từ công cụ.',
  };
 }),[steps]);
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
 return <section className="director-execution" aria-label="Hoạt động AI Director">
  <button type="button" className="director-execution-heading" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded}>
   <Activity size={14} aria-hidden="true"/><strong>Hoạt động của AI</strong><span className="director-execution-count">{returned}/{tools.length} tool đã phản hồi</span><ChevronDown size={14} aria-hidden="true" className={expanded?'is-open':''}/>
  </button>
  {expanded&&<div className="director-execution-list">
   {prepared.map(({row,input,output,inputText,outputText})=>{
    const [tone,label]=rowState(row,busy,status);
    const title=row.event?({approval_required:'Cổng phê duyệt',render_started:'Bắt đầu render',error:'Tác vụ gặp lỗi',success:'Tác vụ kết thúc'}[row.name]||row.name):(labels[row.name]||row.name);
    const duration=row.call&&(row.result||busy)?elapsed((row.result?.timestamp??now)-row.call.timestamp):null;
    const Icon=tone==='running'?Loader2:tone==='done'?CheckCircle2:tone==='error'?AlertCircle:tone==='review'?ShieldCheck:row.event?Square:Wrench;
    const isActionableIssue=tone==='error'||tone==='review';
    const isMediaNodeTool=!row.event&&NODE_MEDIA_RETRY_TOOLS.has(row.name);
    const targetNodeId=isActionableIssue?extractTraceNodeId(input,output,tone==='error'&&isMediaNodeTool?fallbackNodeId:undefined):undefined;
    const canRetrySingleNode=Boolean(targetNodeId&&isMediaNodeTool);
    const canRetryAiPrompt=Boolean(!canRetrySingleNode&&tone==='error'&&onRetryPrompt);
    return <div key={row.id} className={'director-tool-item tone-'+tone}>
      <details className={'director-tool-row tone-'+tone}>
        <summary><Icon size={14} aria-hidden="true" className={tone==='running'?'director-spin':''}/><span className="director-tool-name"><strong>{title}</strong>{!row.event&&<code>{row.name}</code>}</span><span className="director-tool-state">{label}</span>{duration&&<span className="director-tool-time"><Clock3 size={10} aria-hidden="true"/>{duration}</span>}<ChevronDown size={12} aria-hidden="true"/></summary>
        <div className="director-tool-detail">
         {row.call&&<><span>ĐẦU VÀO · thông tin an toàn</span><pre>{inputText}</pre></>}
         {row.result&&<><span>ĐẦU RA · thông tin an toàn</span><pre>{outputText}</pre></>}
         {row.event&&<span>{label}</span>}
         <time>{new Date((row.call||row.result||row.event)!.timestamp).toLocaleTimeString('vi-VN')}</time>
        </div>
      </details>
      {isActionableIssue&&(targetNodeId||canRetryAiPrompt)&&<div className="director-tool-actions">
        {targetNodeId&&<button type="button" className="director-tool-action-btn" onClick={()=>handleFocusNode(targetNodeId)} title={`Chọn và di chuyển tới node ${targetNodeId}`}>
          <Crosshair size={11} aria-hidden="true"/> Nhảy tới node
        </button>}
        {canRetrySingleNode&&targetNodeId&&<button type="button" className="director-tool-action-btn is-retry" onClick={()=>handleRetryNode(targetNodeId)} title={`Thử lại riêng node ${targetNodeId}`}>
          <RotateCcw size={11} aria-hidden="true"/> Thử lại
        </button>}
        {canRetryAiPrompt&&<button type="button" className="director-tool-action-btn is-retry" disabled={!canRetryPrompt} onClick={()=>onRetryPrompt?.(retryPromptText)} title="Gửi lại prompt cho AI Director (không chạy workflow)">
          <RotateCcw size={11} aria-hidden="true"/> Thử lại prompt
        </button>}
      </div>}
    </div>;
   })}
   {pendingTools.map(p=><details key={'partial-'+p.index} className="director-tool-row tone-running director-tool-partial" onToggle={(e)=>{const isOpen=e.currentTarget.open;setOpenPending(prev=>prev[p.index]===isOpen?prev:{...prev,[p.index]:isOpen});}}><summary><Loader2 size={14} aria-hidden="true" className="director-spin"/><span className="director-tool-name"><strong>{labels[p.name]||p.name||'Đang nhận tên công cụ'}</strong><code>{p.name||'tool'}</code></span><span className="director-tool-state">Đang nhận tham số · {p.argumentChars} ký tự</span><ChevronDown size={12} aria-hidden="true"/></summary>{openPending[p.index]&&<div className="director-tool-detail"><span>ĐẦU VÀO · bản xem trước, chưa thực thi</span><pre>{Object.keys(p.fields).length?JSON.stringify(p.fields,null,2):'Đang nhận JSON chưa hoàn chỉnh.'}</pre></div>}</details>)}
  </div>}
 </section>
});
