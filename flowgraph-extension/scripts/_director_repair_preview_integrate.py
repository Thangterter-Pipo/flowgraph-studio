from pathlib import Path
p=Path('src/ui/studio/VisualQcPanel.tsx');s=p.read_text(encoding='utf-8')
def rep(a,b):
 global s
 assert s.count(a)==1,(a[:100],s.count(a));s=s.replace(a,b,1)
rep("import { MasterDeliveryPanel } from './MasterDeliveryPanel';","import { MasterDeliveryPanel } from './MasterDeliveryPanel';\nimport { planSelectiveRepair } from '../../agent/evaluation/SelectiveRepairPlanner';")
rep(" const [message,setMessage]=useState('');"," const [message,setMessage]=useState('');\n const [previewRepairId,setPreviewRepairId]=useState<string|null>(null);")
rep("  setReviews(readVisionReviews(projectId));setMessage('');","  setReviews(readVisionReviews(projectId));setMessage('');setPreviewRepairId(null);")
rep(" const close=()=>{abortRef.current?.abort();onClose();};",""" const repairPreview=useMemo(()=>{
  if(!previewRepairId)return null;
  try{return {plan:planSelectiveRepair({projectId,nodes,edges,bible},previewRepairId,reviews)};}
  catch(error){return {error:error instanceof Error?error.message:'REPAIR_PLAN_FAILED'};}
 },[previewRepairId,projectId,nodes,edges,bible,reviews]);
 const close=()=>{abortRef.current?.abort();onClose();};""")
rep("  <MasterDeliveryPanel projectId={projectId}", """  {repairPreview&&<section className="director-qc-vision-result director-selective-preview" aria-label="Phạm vi sửa chọn lọc">
   <strong>Phương án sửa chọn lọc · node {previewRepairId}</strong>
   {repairPreview.plan?<div className="director-selective-receipt">
    <p>Cần tạo lại: {repairPreview.plan.regenerateNodeIds.join(', ')||'—'}</p>
    <p>Giữ video/ảnh độc lập: {repairPreview.plan.preserveNodeIds.join(', ')||'—'}</p>
    <p>Node bị ảnh hưởng: {repairPreview.plan.affectedNodeIds.join(', ')}</p>
    <p>Prompt: {repairPreview.plan.promptLength}/1150 ký tự · {repairPreview.plan.canContinueSelectively?'Có thể Continue chọn lọc sau phê duyệt':'Chưa đủ điều kiện áp dụng'}</p>
    {repairPreview.plan.blockers.map(x=><p className="director-qc-issue" key={x}>{x}</p>)}
    <details><summary>Prompt gốc và đề xuất</summary><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{repairPreview.plan.originalPrompt}</p><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{repairPreview.plan.proposedPrompt}</p></details>
    <p>Chỉ lập phương án; không thay đổi canvas hoặc render.</p>
   </div>:<p role="status">{repairPreview.error}</p>}
  </section>}
  <MasterDeliveryPanel projectId={projectId}""")
rep("       {vision.verdict!=='acceptable'&&vision.findings.some", """       {n&&SHIP_PLACEHOLDER}
       {vision.verdict!=='acceptable'&&vision.findings.some""".replace("{n&&SHIP_PLACEHOLDER}","{n&&SHOT_KINDS.has(n.data.kind)&&vision.verdict==='needs_regeneration'&&isCurrentAutoReview(vision,n,{projectId,nodes,edges,bible})&&<button type=\"button\" className=\"director-qc-vision-button director-selective-preview-button\" disabled={Boolean(working)} onClick={()=>setPreviewRepairId(shot.nodeId)}>Xem phạm vi sửa chọn lọc</button>}"))
p.write_text(s,encoding='utf-8')
print('Read-only repair preview UI integrated')
