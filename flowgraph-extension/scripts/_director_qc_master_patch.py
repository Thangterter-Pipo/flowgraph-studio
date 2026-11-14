from pathlib import Path
import shutil,datetime
backup=Path('evidence')/('director_qc_master_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(path,rs):
 p=Path(path);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in rs:
  assert s.count(a)==1,(path,a[:110],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/evaluation/AutonomousVisualQc.ts',[
 ("export type AutoQcItem={nodeId:string;status:", "export type AutoQcItem={nodeId:string;stage?:'capture'|'reference'|'vision'|'persist';status:"),
 ("  try{\n   const result=n.data.result!;","  let stage:AutoQcItem['stage']='capture';\n  try{\n   const result=n.data.result!;"),
 ("   const refs=relevantReferences(n,initial);","   stage='reference';\n   const refs=relevantReferences(n,initial);"),
 ("   const review=await dep.review(","   stage='vision';\n   const review=await dep.review("),
 ("   dep.save(evidence);","   stage='persist';\n   dep.save(evidence);"),
 ("   const stale=reason==='QC_SOURCE_CHANGED';","""   const stale=reason==='QC_SOURCE_CHANGED';
   const code=typeof e==='object'&&e!==null&&'code' in e?String(e.code):'';
   const safeCode=/^(QC|VISION)_[A-Z_]+$/.test(reason)?reason:
     /^(MEDIA_TIMEOUT|INVALID_DIMENSIONS|NO_CANVAS|CORS|FRAME_TOO_LARGE|IMAGE_LOAD_FAILED|VIDEO_LOAD_FAILED|INVALID_DURATION|SEEK_FAILED|TIMEOUT|MEDIA_FAILED|PROJECT_ISOLATION|CANCELLED|UI_NOT_READY)$/.test(code)?code:
     /NO_CAPTURE_BLOB|exact clip capture did not get an accessible Flow blob/i.test(reason)?'QC_NO_CAPTURE_BLOB':
     /timeout|timed out/i.test(reason)?'QC_STEP_TIMEOUT':
     /quota|429|rate limit/i.test(reason)?'QC_RATE_LIMIT':
     /401|403|token|unauthorized/i.test(reason)?'QC_AUTH_OR_TOKEN':
     /invalid json|invalid schema/i.test(reason)?'VISION_INVALID_RESPONSE':
     'QC_'+String(stage).toUpperCase()+'_FAILED';"""),
 ("    reason:/^QC_[A-Z_]+$|^VISION_[A-Z_]+$/.test(reason)?reason:'QC_CAPTURE_OR_VISION_FAILED'});","    stage,reason:safeCode});"),
])
edit('src/agent/evaluation/SelectiveRepairPlanner.ts',[
 ("import type { VisionReview } from '../visionQcReview';","import type { VisionReview } from '../visionQcReview';\nimport { FLOW_PROMPT_SAFE_LIMIT, normalizeComposerPrompt } from '../../shared/generationPreflight';"),
 ("reviews:VisionReview[]=readVisionReviews(s.projectId)){","reviews:VisionReview[]=readVisionReviews(s.projectId),revisedPrompt?:string){"),
 (" if(plan.proposedPrompt.length>1150)throw Error('REPAIR_PROMPT_BUDGET_EXCEEDED');\n if(rejectQcStyleDrift(plan.originalPrompt,plan.proposedPrompt))throw Error('QC_STYLE_DRIFT');",""" // Preview longer suggestions honestly: never silently truncate the original locks.
 const proposed=revisedPrompt===undefined?normalizeComposerPrompt(plan.proposedPrompt):normalizeComposerPrompt(revisedPrompt);
 if(revisedPrompt!==undefined&&(typeof revisedPrompt!=='string'||!proposed||proposed===normalizeComposerPrompt(plan.originalPrompt)||proposed.length>FLOW_PROMPT_SAFE_LIMIT))throw Error('REPAIR_INVALID_COMPACT_PROMPT');
 const promptBudgetOk=proposed.length<=FLOW_PROMPT_SAFE_LIMIT;
 if(rejectQcStyleDrift(plan.originalPrompt,proposed))throw Error('QC_STYLE_DRIFT');
 plan.proposedPrompt=proposed;"""),
 ("  canContinueSelectively:safety.allowed&&outsideGeneration.length===0,","""  promptBudgetOk,promptLength:proposed.length,revisedPrompt:revisedPrompt===undefined?undefined:proposed,
  blockers:[...(!promptBudgetOk?['REPAIR_PROMPT_BUDGET_EXCEEDED: compact the full original and QC findings together, preserving locks; submit revisedPrompt for explicit approval.']:[]),...(!safety.allowed||outsideGeneration.length?['SELECTIVE_CONTINUE_NOT_SAFE']:[])],
  canContinueSelectively:promptBudgetOk&&safety.allowed&&outsideGeneration.length===0,""")
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("Read-only repair proposal from fresh autonomous sampled-frame QC for one shot, with exact downstream invalidation and Continue simulation. No edit or render.',parameters:{type:'object',properties:{nodeId:{type:'string'}}","Read-only repair proposal from fresh autonomous sampled-frame QC for one shot, with exact downstream invalidation and Continue simulation. If promptBudgetOk is false, replan with a complete revisedPrompt of at most 1150 characters preserving all essential identity, prop, style, action and continuity requirements. Explicit approval is required. No edit or render.',parameters:{type:'object',properties:{nodeId:{type:'string'},revisedPrompt:{type:'string',maxLength:1150}}}"),
 ("const plan=planSelectiveRepair(snapshot,args.nodeId);","const plan=planSelectiveRepair(snapshot,args.nodeId,undefined,args.revisedPrompt);"),
 ("const current=planSelectiveRepair(snapshot,saved.plan.nodeId);","const current=planSelectiveRepair(snapshot,saved.plan.nodeId,undefined,saved.plan.revisedPrompt);"),
 ("scenes:[{index:1,title:'Node '+current.targetNodeId+' → '+current.nodeId,prompt:current.proposedPrompt}],","scenes:[{index:1,title:'Prompt gốc · '+current.targetNodeId,prompt:current.originalPrompt},{index:2,title:'Prompt đề xuất · '+current.nodeId,prompt:current.proposedPrompt}],"),
])
print('QC diagnostics, repair budget preview and approval diff:',backup)
