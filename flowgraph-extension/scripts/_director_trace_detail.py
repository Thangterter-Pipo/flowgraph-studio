from pathlib import Path
p=Path('scripts/_director_completion_trace.mjs')
s=p.read_text(encoding='utf-8')
s=s.replace("title:x.title,error:x.type","title:x.title,args:x.toolArgs&&{nodeId:x.toolArgs.nodeId,nodeIds:x.toolArgs.nodeIds,limit:x.toolArgs.limit,fresh:x.toolArgs.fresh},error:x.type")
s=s.replace("masterId:x.toolResult.masterId","masterId:x.toolResult.masterId,items:x.toolResult.items?.map(i=>({nodeId:i.nodeId,status:i.status,stage:i.stage,reason:i.reason,verdict:i.review?.verdict})),remainingNodeIds:x.toolResult.remainingNodeIds,shots:x.toolResult.shots?.map(i=>({nodeId:i.nodeId,action:i.action,verdict:i.verdict,evidence:i.evidence})),plan:x.toolResult.plan&&{nodeId:x.toolResult.plan.nodeId,canContinueSelectively:x.toolResult.plan.canContinueSelectively,promptLength:x.toolResult.plan.promptLength,blockers:x.toolResult.plan.blockers,regenerateNodeIds:x.toolResult.plan.regenerateNodeIds}")
p.write_text(s,encoding='utf-8')
