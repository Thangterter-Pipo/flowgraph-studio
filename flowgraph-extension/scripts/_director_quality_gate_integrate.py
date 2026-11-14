from pathlib import Path
import shutil,datetime
backup=Path('evidence')/('director_quality_gate_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(name,rs):
 p=Path(name);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in rs:
  assert s.count(a)==1,(name,a[:120],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/FlowGraphAgentTools.ts',[
 ("import { planSelectiveRepair } from './evaluation/SelectiveRepairPlanner';","import { planSelectiveRepair } from './evaluation/SelectiveRepairPlanner';\nimport { inspectProductionQuality } from './evaluation/ProductionQualityGate';\nimport { assessRepairHistory,readRepairLedger,reserveRepairAttempt,confirmRepairAttempt } from './evaluation/RepairLedger';\nimport { readVisionReviews } from './visionQcEvidence';"),
 ("export const AGENT_TOOLS: AgentTool[] = [","""export const AGENT_TOOLS: AgentTool[] = [
  {type:'function',function:{name:'get_quality_action_plan',description:'Read-only film-level quality gate. Prioritizes missing/stale/partial QC evidence, conservative repair candidates, prompt budgets and previous repair attempts. Use after generation or when continuing QC/repair. Never dispatches render. Sampled acceptance is not final film acceptance.',parameters:{type:'object',properties:{},additionalProperties:false}}},"""),
 ("limit:{type:'integer',minimum:1,maximum:4}},additionalProperties:false}}},","limit:{type:'integer',minimum:1,maximum:4},fresh:{type:'boolean',description:'Rescan existing evidence when it is stale or lacks full brief.'}},additionalProperties:false}}},"),
 ("      case 'run_autonomous_qc': {","""      case 'get_quality_action_plan': {
        try{return {success:true,...inspectProductionQuality(this.qcSnapshot())};}
        catch(e){return {success:false,error:e instanceof Error?e.message:'QUALITY_PLAN_FAILED'};}
      }
      case 'run_autonomous_qc': {"""),
 ("nodeIds:args.nodeIds,limit,signal});","nodeIds:args.nodeIds,limit,signal,fresh:args.fresh===true});"),
 ("            if(!current.canContinueSelectively)throw Error('SELECTIVE_CONTINUE_NOT_SAFE');","""            if(!current.canContinueSelectively)throw Error('SELECTIVE_CONTINUE_NOT_SAFE');
            const review=readVisionReviews(snapshot.projectId).find(r=>r.nodeId===current.nodeId);
            const history=assessRepairHistory(snapshot,current.nodeId,review,readRepairLedger(snapshot.projectId));
            if(history.blocked)throw Error('REPAIR_ATTEMPT_LIMIT_OR_RECHECK_REQUIRED');
            if(review?.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)))throw Error('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');"""),
 ("          verify();\n          const applied=this.toolUpdateNodeConfig","""          const verified=verify();
          const attempt=reserveRepairAttempt(verified.snapshot,current,readVisionReviews(snapshot.projectId).find(r=>r.nodeId===current.nodeId));
          const applied=this.toolUpdateNodeConfig"""),
 ("          return {...applied,validated:applied.success===true&&this.toolValidateGraph().valid,renderDispatched:false,","""          let ledgerConfirmed=false;
          if(applied.success===true){try{confirmRepairAttempt(snapshot.projectId,attempt);ledgerConfirmed=true;}catch{/* reserved attempt remains; never repeat blind */}}
          return {...applied,ledgerConfirmed,validated:applied.success===true&&this.toolValidateGraph().valid,renderDispatched:false,""")
])
edit('src/agent/core/SYSTEM.ts',[
 ("Report planning, structural validation, render, visual QC and delivery separately.","For QC or repair continuation, call get_quality_action_plan first. Resolve missing evidence, stale or incomplete briefs before repair; use fresh:true when necessary. Propose one scoped repair, obtain separate edit and render approvals, then recheck actual new media before spending another attempt. Never bypass the repair ledger with generic edits. A sampled acceptance is not full film approval. Report planning, structural validation, render, visual QC and delivery separately.")
])
edit('src/agent/skills/engineering/self-healing/skill.ts',[
 ("Preserve valid receipts/media;","Call get_quality_action_plan to prioritize current evidence, recheck after repair and enforce attempt limits. Never auto-dispatch paid rendering. Preserve valid receipts/media;")
])
print('Integrated quality decisions and persistent repair-attempt guard:',backup)
