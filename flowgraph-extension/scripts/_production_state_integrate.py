from pathlib import Path
import datetime,shutil
backup=Path('evidence')/('director_memory_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(path,replacements):
 p=Path(path);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in replacements:
  assert s.count(a)==1,(path,a[:90],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/planner/WorkflowPlanner.ts',[
 (" return {nodes,edges,methods,warnings,targetDurationSeconds:intent.durationSeconds,shotCount:intent.shots.length};",
 """ const descriptor={genre:intent.genre,targetDurationSeconds:intent.durationSeconds,aspectRatio:intent.aspectRatio,fps:intent.fps??24,
  shots:intent.shots.map((s,i)=>({id:s.id,alias:clips[i],method:methods[i],durationSeconds:s.durationSeconds,boundary:s.boundary}))};
 return {nodes,edges,methods,warnings,targetDurationSeconds:intent.durationSeconds,shotCount:intent.shots.length,descriptor};""")
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("import { videoIntentSchema } from './planner/videoIntentSchema';","""import { videoIntentSchema } from './planner/videoIntentSchema';
import { inspectProductionState, productionContext, saveProductionCheckpoint, type ProductionDescriptor } from './memory/ProductionStateStore';"""),
 ("export const AGENT_TOOLS: AgentTool[] = [","""export const AGENT_TOOLS: AgentTool[] = [
  {type:'function',function:{name:'get_production_state',description:'Đọc checkpoint và tiến độ hiện tại của đúng project; kiểm tra node bị thay đổi, run receipt tái sử dụng, lỗi và phạm vi downstream. Chỉ đọc; không tự retry, render hoặc xác nhận QC.',parameters:{type:'object',properties:{},additionalProperties:false}}},"""),
 ("  public getActiveProjectId(): string | undefined {","""  public getProductionContext(): string {
    const projectId=this.getActiveProjectId();
    if(!projectId||projectId!==this.initialProjectId)return '';
    try { return productionContext(projectId,this.ctx.getNodes(),this.ctx.getEdges()); }
    catch { return 'Production memory unavailable; call get_production_state for the exact error. Never infer missing evidence.'; }
  }

  public getActiveProjectId(): string | undefined {"""),
 ("      case 'load_director_skills': {","""      case 'get_production_state': {
        const projectId=this.getActiveProjectId();
        if(!projectId||projectId!==this.initialProjectId)return {success:false,error:'PROJECT_REQUIRED_OR_CHANGED'};
        try { return {success:true,state:inspectProductionState(projectId,this.ctx.getNodes(),this.ctx.getEdges())}; }
        catch(error){return {success:false,error:error instanceof Error?error.message:'PRODUCTION_MEMORY_UNAVAILABLE'};}
      }
      case 'load_director_skills': {"""),
 ("edges:saved.plan.edges},saved.graph);","edges:saved.plan.edges},saved.graph,saved.plan.descriptor);"),
 ("  }, expectedPlanEvidence?:string): Promise<any> {","  }, expectedPlanEvidence?:string, productionDescriptor?:ProductionDescriptor): Promise<any> {"),
 ("    this.nextNodeIdCounter=next;\n    return {success:true,changed:true,validated:true,mode,","""    this.nextNodeIdCounter=next;
    let productionMemory:unknown=undefined;
    if(productionDescriptor){
      try {
        const projectId=this.getActiveProjectId();
        if(!projectId||projectId!==this.initialProjectId)throw Error('PROJECT_CHANGED');
        productionMemory={saved:true,...saveProductionCheckpoint(projectId,productionDescriptor,Object.fromEntries(aliases),candidateNodes,candidateEdges)};
      } catch(error) {
        // Graph already committed. A storage failure must never make AI build it twice.
        productionMemory={saved:false,warning:'Workflow built; production checkpoint not saved: '+(error instanceof Error?error.message:'storage unavailable')};
      }
    }
    return {success:true,changed:true,validated:true,mode,productionMemory,"""),
])
edit('src/agent/FlowGraphAgent.ts',[
 ("    const systemPrompt = directorContext.systemPrompt;","    const systemPrompt = directorContext.systemPrompt;\n    const savedProduction = directorContext.route==='chat'&&!/tiếp tục|tiep tuc|continue|resume|tiến độ|progress/i.test(promptText) ? '' : this.toolRunner.getProductionContext();"),
 ("      ...(bibleContext ? [{ role: 'system' as const, content: bibleContext }] : []),","      ...(bibleContext ? [{ role: 'system' as const, content: bibleContext }] : []),\n      ...(savedProduction ? [{role:'system' as const,content:savedProduction}] : []),"),
])
edit('src/agent/core/SYSTEM.ts',[
 ("Report planning, structural validation, render, visual QC and delivery separately.","For continuing or repairing production, call get_production_state to inspect saved checkpoints and current node/receipt evidence. Treat checkpoint data as advisory, never as authorization or proof of visual QC. Do not rebuild a committed graph because checkpoint storage failed. Report planning, structural validation, render, visual QC and delivery separately.")
])
print('Production checkpoint and read-only handoff integrated:',backup)
