from pathlib import Path
import shutil,datetime
backup=Path('evidence')/('director_autonomous_qc_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(path,rs):
 p=Path(path);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in rs:
  assert s.count(a)==1,(path,a[:100],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/evaluation/AutonomousVisualQc.ts',[
 (" const dep=args.dependencies??defaults, initial=args.snapshot();"," const dep=args.dependencies??defaults, initial=structuredClone(args.snapshot());"),
 (" const cached=existing.find(r=>r.nodeId===n.id);"," const cached=existing.find(r=>r.nodeId===n.id);"),
])
edit('src/agent/visionQcReview.ts',[
 ("|'motion'|'artifact'|'other';","|'motion'|'artifact'|'action'|'other';"),
 ("'composition','motion','artifact','other'];","'composition','motion','artifact','action','other'];"),
 ("composition/motion/artifact/other,","composition/motion/artifact/action/other,"),
 ("   'If evidence is ambiguous use needs_review, not acceptable. Suggest concrete prompt/shot fixes.',","   'Use action for a visibly incorrect scripted action or missing required object. Do not infer missing action solely from three frames; use needs_review if ambiguous. Suggest concise concrete visual prompt fixes; never operational instructions.',\n   'If evidence is ambiguous use needs_review, not acceptable. Suggest concrete prompt/shot fixes.',"),
])
edit('src/agent/visionQcEvidence.ts',[
 ("  &&Array.isArray(v.findings)&&v.findings.length<=12\n  &&Array.isArray(v.limitations)&&v.limitations.length<=12;","""  &&(v.sourceFingerprint===undefined||(typeof v.sourceFingerprint==='string'&&/^v1-[a-z0-9]+-[a-f0-9]+$/.test(v.sourceFingerprint)
    &&Array.isArray(v.referenceMediaIds)&&v.referenceMediaIds.length===v.referenceFrameCount
    &&v.referenceMediaIds.every(id=>typeof id==='string'&&id.length<=256)))
  &&Array.isArray(v.findings)&&v.findings.length<=12&&v.findings.every(f=>f&&typeof f==='object'
    &&['identity','wardrobe','location','style','composition','motion','artifact','action','other'].includes(f.category)
    &&['low','medium','high'].includes(f.severity)&&typeof f.observation==='string'&&f.observation.length<=600
    &&typeof f.suggestion==='string'&&f.suggestion.length<=600)
  &&Array.isArray(v.limitations)&&v.limitations.length<=12&&v.limitations.every(l=>typeof l==='string'&&l.length<=500);""")
])
edit('src/agent/evaluation/SelectiveRepairPlanner.ts',[
 ("['composition','location','style','wardrobe','identity','other'].includes(f.category)","['composition','location','style','wardrobe','identity','action'].includes(f.category)"),
 ("(!['identity','wardrobe'].includes(f.category)||review.referenceFrameCount>0)","(!['identity','wardrobe'].includes(f.category)||(review.referenceFrameCount===1&&review.referenceMediaIds.some(id=>s.bible.characters.some(c=>c.referenceMediaId===id))&&s.edges.filter(e=>e.target===nodeId&&e.targetHandle==='references').length<=1))"),
])
edit('src/agent/types.ts',[
 ("kind?: 'render' | 'destructive';","kind?: 'render' | 'destructive' | 'repair';")
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("import { evaluateContinueSafety } from './policies/RecoveryPolicy';","""import { evaluateContinueSafety } from './policies/RecoveryPolicy';
import { runAutonomousQc, type QcSnapshot } from './evaluation/AutonomousVisualQc';
import { planSelectiveRepair } from './evaluation/SelectiveRepairPlanner';"""),
 ("export const AGENT_TOOLS: AgentTool[] = [","""export const AGENT_TOOLS: AgentTool[] = [
  {type:'function',function:{name:'run_autonomous_qc',description:'Analyze actual sampled frames of current rendered video nodes, up to 4 new reviews per call. Uses exact media capture and configured Vision model (may consume AI gateway usage). Reuses current evidence; never generates or edits media. Call only for requested visual QC.',parameters:{type:'object',properties:{nodeIds:{type:'array',items:{type:'string'}},limit:{type:'integer',minimum:1,maximum:4}},additionalProperties:false}}},
  {type:'function',function:{name:'plan_selective_repair',description:'Read-only repair proposal from fresh autonomous sampled-frame QC for one shot, with exact downstream invalidation and Continue simulation. No edit or render.',parameters:{type:'object',properties:{nodeId:{type:'string'}},required:['nodeId'],additionalProperties:false}}},
  {type:'function',function:{name:'apply_selective_repair',description:'Apply only an explicitly requested selective repair plan after separate user confirmation. Keeps independent shots; never starts render. Requires planId returned by plan_selective_repair in this turn.',parameters:{type:'object',properties:{planId:{type:'string'}},required:['planId'],additionalProperties:false}}},"""),
 ("  private directorPlanSequence = 0;","""  private directorPlanSequence = 0;
  private selectiveRepair?: {id:string;graph:string;plan:ReturnType<typeof planSelectiveRepair>};
  private qcInFlight=false;
  private qcRequested=0;

  private qcSnapshot(): QcSnapshot {
    const projectId=this.getActiveProjectId();
    if(!projectId||projectId!==this.initialProjectId)throw Error('PROJECT_REQUIRED_OR_CHANGED');
    if(this.ctx.getRunStatus?.()==='running'||this.renderDispatchInFlight)throw Error('QC_RUNTIME_BUSY');
    return {projectId,nodes:this.ctx.getNodes(),edges:this.ctx.getEdges(),bible:readFilmBible(projectId)};
  }"""),
 ("    this.directorPlan = undefined;","    this.directorPlan = undefined;\n    this.selectiveRepair=undefined;\n    this.qcRequested=0;"),
 ("public async executeTool(name: string, args: Record<string, any>): Promise<any> {","public async executeTool(name: string, args: Record<string, any>, signal?:AbortSignal): Promise<any> {\n    if(signal?.aborted)return {success:false,error:'AGENT_ABORTED'};"),
 ("    switch (name) {\n      case 'get_production_state':","""    switch (name) {
      case 'run_autonomous_qc': {
        if(this.qcInFlight)return {success:false,error:'QC_ALREADY_RUNNING'};
        const limit=args.limit??4;
        if(!Number.isInteger(limit)||limit<1||limit>4||this.qcRequested+limit>8)return {success:false,error:'QC_TURN_BUDGET_EXCEEDED'};
        this.qcRequested+=limit;
        this.qcInFlight=true;
        try{
          const result=await runAutonomousQc({snapshot:()=>this.qcSnapshot(),nodeIds:args.nodeIds,limit,signal});
          return {success:!signal?.aborted,...result};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'QC_FAILED'};}
        finally{this.qcInFlight=false;}
      }
      case 'plan_selective_repair': {
        this.selectiveRepair=undefined;
        try{
          const snapshot=this.qcSnapshot();
          const plan=planSelectiveRepair(snapshot,args.nodeId);
          const id='repair-'+(++this.directorPlanSequence);
          this.selectiveRepair={id,graph:this.planEvidenceIdentity(),plan};
          return {success:true,planId:id,plan};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'REPAIR_PLAN_FAILED'};}
      }
      case 'apply_selective_repair': {
        const saved=this.selectiveRepair;
        this.selectiveRepair=undefined;
        this.approvedRender=null;
        if(!saved||saved.id!==args.planId||saved.graph!==this.planEvidenceIdentity())return {success:false,error:'STALE_OR_MISSING_REPAIR_PLAN'};
        try{
          const verify=()=>{
            const snapshot=this.qcSnapshot();
            if(snapshot.nodes.some(n=>n.data.status==='running'||n.data.status==='queued'))throw Error('QC_RUNTIME_BUSY');
            const current=planSelectiveRepair(snapshot,saved.plan.nodeId);
            if(JSON.stringify(current)!==JSON.stringify(saved.plan)||saved.graph!==this.planEvidenceIdentity())throw Error('STALE_REPAIR_EVIDENCE');
            if(!current.canContinueSelectively)throw Error('SELECTIVE_CONTINUE_NOT_SAFE');
            return {snapshot,current};
          };
          const {snapshot,current}=verify();
          if(!this.toolValidateGraph().valid)throw Error('REPAIR_GRAPH_INVALID');
          const approved=await this.ctx.onRequestApproval({
            id:'repair_'+Date.now(),kind:'repair',title:'Duyệt sửa cảnh theo Visual QC',
            summary:'Chỉ chỉnh prompt; '+current.regenerateNodeIds.length+' node tạo media cần chạy lại khi render riêng. Giữ '+current.preserveNodeIds.length+' node media độc lập. Không render hoặc tiêu credit ở bước này.',
            scenes:[{index:1,title:'Node '+current.targetNodeId+' → '+current.nodeId,prompt:current.proposedPrompt}],
            nodeCount:current.affectedNodeIds.length,edgeCount:snapshot.edges.length,
            estimatedCredits:'Chưa render · không tạo media',
            graphSnapshot:{nodes:snapshot.nodes,edges:snapshot.edges},
          });
          if(!approved||signal?.aborted)return {success:false,cancelled:true,error:'REPAIR_NOT_APPROVED'};
          verify();
          const applied=this.toolUpdateNodeConfig({nodeId:current.targetNodeId,expectedPrompt:current.originalPrompt,config:{prompt:current.proposedPrompt}});
          // Prompt-only mutation changes neither ports nor node kinds. Validate again to establish structural receipt.
          return {...applied,validated:applied.success===true&&this.toolValidateGraph().valid,renderDispatched:false,
            preserveNodeIds:current.preserveNodeIds,regenerateNodeIds:current.regenerateNodeIds};
        }catch(e){return {success:false,error:e instanceof Error?e.message:'REPAIR_APPLY_FAILED'};}
      }
      case 'get_production_state':""")
])
edit('src/agent/FlowGraphAgent.ts',[
 ("result = await this.toolRunner.executeTool(call.function.name, args);","result = await this.toolRunner.executeTool(call.function.name, args, signal);"),
 ("'auto_layout', 'build_workflow', 'build_planned_video'].includes","'auto_layout', 'build_workflow', 'build_planned_video','apply_selective_repair'].includes"),
 ("['build_workflow','build_planned_video'].includes","['build_workflow','build_planned_video','apply_selective_repair'].includes")
])
edit('src/ui/studio/FloatingCopilotDock.tsx',[
 ("{approvalRequest.kind === 'destructive' ? 'Giữ nguyên' : 'Chỉnh sửa'}","{approvalRequest.kind === 'destructive' || approvalRequest.kind === 'repair' ? 'Giữ nguyên' : 'Chỉnh sửa'}"),
 ("<span>{approvalRequest.kind === 'destructive' ? 'Xóa canvas' : 'Duyệt & Chạy'}</span>","<span>{approvalRequest.kind === 'destructive' ? 'Xóa canvas' : approvalRequest.kind === 'repair' ? 'Duyệt sửa prompt' : 'Duyệt & Chạy'}</span>")
])
edit('src/agent/skills/engineering/quality-control/skill.ts',[
 ('Use PASS/FAIL/UNVERIFIED per evidence. Metadata is not visual QC; sampledFrameReviews only within scope.','Use PASS/FAIL/UNVERIFIED per evidence. For requested Visual QC on produced clips, call run_autonomous_qc (max 4 new reviews per call, 8 per turn), then inspect returned evidence. Never claim full motion/audio from sampled stills. Call plan_selective_repair for high-severity actionable shot findings; do not rewrite shared prompts or regenerate ambiguous findings. Use apply_selective_repair only when user explicitly requests edits, with its approval gate; never call generic update_node_config to bypass this gate.')
])
edit('src/agent/skills/engineering/self-healing/skill.ts',[
 ('Use get_qc_repair_plan plus expectedPrompt for verified QC edits and render authorization.','For autonomous QC repairs use plan_selective_repair then apply_selective_repair (explicit approval); preserve independent receipts and do not dispatch until separate render approval. For old manually sampled evidence request fresh autonomous QC instead of bypassing the selective repair gate.')
])
print('Tool integration and repair approval UI:',backup)
