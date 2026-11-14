from pathlib import Path
def edit(path,rs):
 p=Path(path);s=p.read_text(encoding='utf-8')
 for a,b in rs:
  assert s.count(a)==1,(path,a[:110],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/core/SYSTEM.ts',[
 ("For a shot with sampled-frame QC concerns, call get_qc_repair_plan(nodeId) before proposing edits. When applying QC repair, call update_node_config with expectedPrompt = plan.originalPrompt; stop if stale.","For requested video visual review, call run_autonomous_qc, then plan_selective_repair for high-severity actionable findings. Do not bypass selective approval using generic update_node_config. Apply only via apply_selective_repair for an explicitly requested correction; separate render approval is required. Legacy manual image review can propose get_qc_repair_plan but do not edit without explicit user request. Never claim full-motion or audio QC from samples.")
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("summary:'Chỉ chỉnh prompt; '+current.regenerateNodeIds.length+' node tạo media cần chạy lại khi render riêng. Giữ '+current.preserveNodeIds.length+' node media độc lập. Không render hoặc tiêu credit ở bước này.',","summary:'Chỉ chỉnh prompt; node tạo media cần chạy lại khi render riêng: '+current.regenerateNodeIds.join(', ')+'. Giữ node media độc lập: '+(current.preserveNodeIds.join(', ')||'không có')+'. Không render hoặc tiêu credit ở bước này.',")
])
edit('src/ui/studio/VisualQcPanel.tsx',[
 ("import { qcPromptFingerprint, qcShotPrompt } from '../../agent/qcPromptIdentity';","""import { qcPromptFingerprint, qcShotPrompt } from '../../agent/qcPromptIdentity';
import { runAutonomousQc, isCurrentAutoReview, SHOT_KINDS } from '../../agent/evaluation/AutonomousVisualQc';"""),
 (" const prepareRepair=(nodeId:string,vision:VisionReview)=>{",""" const scanVideos=async(nodeIds?:string[])=>{
  if(working||abortRef.current)return;
  const controller=new AbortController();abortRef.current=controller;
  setWorking('batch');setMessage('Đang quét video bằng nguồn media thật; không tạo video mới.');
  try{
   const result=await runAutonomousQc({
    snapshot:()=>{const latest=latestRef.current;return {...latest,bible:readFilmBible(latest.projectId)};},
    nodeIds,signal:controller.signal,limit:4,
    onProgress:(done,total,id)=>setMessage('QC '+(done+1)+'/'+total+' · node '+id),
   });
   if(controller.signal.aborted||latestRef.current.projectId!==projectId)return;
   setReviews(readVisionReviews(projectId));
   const failed=result.items.filter(i=>i.status==='unverified'||i.status==='stale').length;
   const actionable=result.items.filter(i=>i.review?.verdict==='needs_regeneration').length;
   setMessage('QC: '+result.reviewedCount+' đánh giá mới, '+result.items.filter(i=>i.status==='reused').length+
    ' tái sử dụng, '+actionable+' đề xuất xem xét sửa, '+failed+' chưa xác minh. '+result.remainingNodeIds.length+' node còn chờ. Chỉ đánh giá frame mẫu.'+
    (failed?' '+result.items.filter(i=>i.reason).map(i=>i.nodeId+': '+i.reason).slice(0,4).join('; '):''));
  }catch(error){if(!controller.signal.aborted)setMessage('Chưa thể quét: '+(error instanceof Error?error.message:'QC_FAILED'));}
  finally{if(abortRef.current===controller){abortRef.current=null;setWorking(null);}}
 };
 const prepareRepair=(nodeId:string,vision:VisionReview)=>{"""),
 ("   const plan=prepareQcRepairPlan({projectId,nodeId,nodes,edges,bible,review:vision});","""   const target=nodes.find(n=>n.id===nodeId);
   if(target&&SHOT_KINDS.has(target.data.kind)){
    if(!onPrepareRepair){setMessage('AI Director chưa sẵn sàng nhận kế hoạch sửa.');return;}
    onPrepareRepair('Lập phương án sửa chọn lọc cho node '+nodeId+' dựa trên Autonomous Visual QC hiện tại. Dùng plan_selective_repair; nếu chưa có bằng chứng hiện hành, chạy run_autonomous_qc cho node này trước. Chỉ lập phương án: liệt kê node phải tạo lại, node được bảo toàn, rủi ro và prompt. Không chỉnh canvas, không render.');
    close();return;
   }
   const plan=prepareQcRepairPlan({projectId,nodeId,nodes,edges,bible,review:vision});"""),
 ("  const controller=new AbortController();\n  abortRef.current=controller;setWorking(nodeId);setMessage('');","""  if(result.type==='video'&&(SHOT_KINDS.has(node.data.kind)||node.data.kind==='videoConcat')){
   await scanVideos([nodeId]);return;
  }
  const controller=new AbortController();
  abortRef.current=controller;setWorking(nodeId);setMessage('');"""),
 ("  <div className=\"director-qc-list\">","""  <div className="director-bible-actions">
   <button type="button" className="director-qc-vision-button" disabled={Boolean(working)||nodes.some(n=>n.data.status==='running'||n.data.status==='queued')}
     onClick={()=>void scanVideos()}><ScanEye size={13}/> {working==='batch'?'Đang quét...':'Quét video tự động (tối đa 4)'}</button>
  </div>
  <div className="director-qc-list">"""),
 ("      &&r.promptFingerprint===qcPromptFingerprint(qcShotPrompt(n!,nodes,edges)));","""      &&r.promptFingerprint===qcPromptFingerprint(qcShotPrompt(n!,nodes,edges))
      &&(!('sourceFingerprint' in r)||isCurrentAutoReview(r,n!,{projectId,nodes,edges,bible})));"""),
 ("          Chuẩn bị sửa với AI Director","          Lập phương án sửa với AI Director")
])
print('QC batch button and core policy integrated')
