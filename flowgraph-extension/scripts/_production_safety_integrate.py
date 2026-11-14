from pathlib import Path
import shutil
p=Path('src/agent/policies/RecoveryPolicy.ts');p.parent.mkdir(parents=True,exist_ok=True)
p.write_text("import type { FlowNode, FlowEdge } from '../../ui/studio/model';\nimport { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';\n\n/** Advisory and execution preflight share the same actual Continue planner. */\nexport const PAID_MEDIA_KINDS = new Set(['t2i','t2v','i2v','reference','interpolation','extend','imageUpscale','videoUpscale']);\nexport function evaluateContinueSafety(projectId:string,nodes:FlowNode[],edges:FlowEdge[]){\n const runtime=buildRunModePlan('continue',nodes,edges,projectId);\n const reuse=new Set(runtime.reuse);\n const successfulPaid=nodes.filter(n=>PAID_MEDIA_KINDS.has(n.data.kind)&&n.data.status==='success');\n const risk=successfulPaid.filter(n=>{\n  if(!reuse.has(n.id))return true;\n  // If UI has an observed output, it must not contradict the receipt.\n  const result=n.data.result;\n  if(!result?.mediaId)return false;\n  if(result.projectId!==projectId)return true;\n  const receipt=n.data.runReceipt as RunReceipt|undefined;\n  const flat=Object.values(receipt?.outputs??{}).flatMap(v=>Array.isArray(v)?v:v?[v]:[]);\n  return !flat.some(v=>{\n   const m=v.value;\n   return m!==null&&typeof m==='object'&&'mediaId' in m&&m.mediaId===result.mediaId\n    &&'projectId' in m&&m.projectId===projectId;\n  });\n }).map(n=>n.id);\n const busy=nodes.filter(n=>n.data.status==='running'||n.data.status==='queued').map(n=>n.id);\n const reason=busy.length?'RUN_ALREADY_ACTIVE':risk.length?'SUCCESSFUL_MEDIA_REUSE_UNVERIFIED':runtime.blocked.length?'CONTINUE_PLAN_BLOCKED':undefined;\n return {runtime,protectedPaidNodeIds:successfulPaid.map(n=>n.id),successfulPaidAtRisk:risk,busyNodeIds:busy,reason,allowed:!reason};\n}\n",encoding='utf-8')
def edit(path,replacements):
 p=Path(path);s=p.read_text(encoding='utf-8')
 for a,b in replacements:
  assert s.count(a)==1,(path,a[:120],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/memory/ProductionStateStore.ts',[
 ("import { buildRunModePlan, runNodeSignatures } from '../../ui/studio/workflowRunMode';","import { runNodeSignatures } from '../../ui/studio/workflowRunMode';\nimport { evaluateContinueSafety } from '../policies/RecoveryPolicy';"),
 ("const paid=new Set(['t2i','t2v','i2v','reference','interpolation','extend','imageUpscale','videoUpscale']);\n",""),
 (" const runtime=buildRunModePlan('continue',nodes,edges,projectId);\n const reuse=new Set(runtime.reuse),blocked=new Set(runtime.blocked);"," const safety=evaluateContinueSafety(projectId,nodes,edges);\n const runtime=safety.runtime;\n const reuse=new Set(runtime.reuse);"),
 (" const protectedPaid=nodes.filter(n=>paid.has(n.data.kind)&&n.data.status==='success').map(n=>n.id);\n // Do not imply a retry is safe merely because an upstream node failed.\n const risk=protectedPaid.filter(id=>!reuse.has(id)||affected.has(id));"," const protectedPaid=safety.protectedPaidNodeIds;\n // A successful paid node affected by an upstream failure is also unsafe to retry blindly.\n const risk=protectedPaid.filter(id=>safety.successfulPaidAtRisk.includes(id)||affected.has(id));"),
 ("mayRequestContinue:risk.length===0&&blocked.size===0&&!nodes.some(n=>n.data.status==='running'||n.data.status==='queued')","mayRequestContinue:safety.allowed&&risk.length===0"),
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("import { inspectProductionState, productionContext, saveProductionCheckpoint, type ProductionDescriptor } from './memory/ProductionStateStore';","import { inspectProductionState, productionContext, saveProductionCheckpoint, type ProductionDescriptor } from './memory/ProductionStateStore';\nimport { evaluateContinueSafety } from './policies/RecoveryPolicy';"),
 ("  private async toolRequestRenderApproval(args: {","""  private renderPreflight(mode:'continue'|'restart'): {success:false;error:string;message:string;nodeIds?:string[]}|undefined {
    const projectId=this.getActiveProjectId();
    if(!projectId||projectId!==this.initialProjectId)
      return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED',message:'Project changed; reopen the director for the active project.'};
    const nodes=this.ctx.getNodes();
    if(this.renderDispatchInFlight||this.ctx.getRunStatus?.()==='running'||nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))
      return {success:false,error:'RUN_ALREADY_ACTIVE',message:'A runtime execution is already running or queued; inspect it first.'};
    if(mode==='continue'){
      const safety=evaluateContinueSafety(projectId,nodes,this.ctx.getEdges());
      if(!safety.allowed) return {success:false,error:safety.reason||'CONTINUE_PLAN_BLOCKED',
        nodeIds:[...new Set([...safety.successfulPaidAtRisk,...safety.runtime.blocked])],
        message:'Continue blocked: successful media or graph evidence cannot be reused safely. Inspect get_production_state; reconcile receipts or explicitly request restart with separate approval.'};
    }
    return undefined;
  }

  private async toolRequestRenderApproval(args: {"""),
 ("    const graphAtRequest = this.graphIdentity();","    const safety=this.renderPreflight(mode);\n    if(safety)return {...safety,approvalCompleted:false,approved:false};\n    const graphAtRequest = this.planEvidenceIdentity();"),
 ("    const graphUnchanged = graphAtRequest === this.graphIdentity();","    const graphUnchanged = graphAtRequest === this.planEvidenceIdentity() && !this.renderPreflight(mode);"),
 ("    const identity = this.graphIdentity();\n    if (this.renderDispatchInFlight)","    const identity = this.planEvidenceIdentity();\n    if (this.renderDispatchInFlight)"),
 ("    // Consume BEFORE dispatch so retries or repeated tool calls cannot reuse approval.\n    this.approvedRender = null;\n    const report = this.toolValidateGraph();","    // Consume BEFORE dispatch so retries or repeated tool calls cannot reuse approval.\n    this.approvedRender = null;\n    const safety=this.renderPreflight(mode);\n    if(safety)return safety;\n    const report = this.toolValidateGraph();"),
])
print('Shared Continue safety and evidence-bound render approvals applied.')
