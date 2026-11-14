from pathlib import Path
import datetime,shutil
backup=Path('evidence')/('qc_persistence_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(name,rs):
 p=Path(name);s=p.read_text(encoding='utf-8');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in rs:
  assert s.count(a)==1,(name,a[:100],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/visionQcEvidence.ts',[
 ("const MAX_REVIEWS=40;","const MAX_REVIEWS=40;\n// A valid legacy journal can exceed 250k with 40 rich reviews. Use a common read/write bound.\nconst MAX_REVIEW_CHARS=1_000_000;"),
 ("  const raw=storage.getItem(safeKey(projectId));\n  if(!raw||raw.length>250000)return [];\n  const value:unknown=JSON.parse(raw);\n  return Array.isArray(value)?value.filter(item=>matches(item,projectId)).slice(-MAX_REVIEWS):[];","  return readStoredReviews(projectId,storage);"),
 ("/** Stores only human-readable review results, never frame bytes, signed media URLs or tokens. */","""function readStoredReviews(projectId:string,storage:Pick<Storage,'getItem'>):VisionReview[]{
 const raw=storage.getItem(safeKey(projectId));
 if(!raw)return [];
 if(raw.length>MAX_REVIEW_CHARS)throw Error('QC_JOURNAL_SIZE_LIMIT');
 const value:unknown=JSON.parse(raw);
 if(!Array.isArray(value)||value.length>MAX_REVIEWS||!value.every(item=>matches(item,projectId)))throw Error('QC_JOURNAL_INVALID');
 return value;
}
/** Stores only human-readable review results, never frame bytes, signed media URLs or tokens. */"""),
 (" const existing=readVisionReviews(report.projectId,storage).filter(v=>v.nodeId!==report.nodeId);\n const next=[...existing,report].slice(-MAX_REVIEWS);\n storage.setItem(safeKey(report.projectId),JSON.stringify(next));",""" const previous=readStoredReviews(report.projectId,storage);
 if(previous.some(v=>v.nodeId===report.nodeId&&v.checkedAt>report.checkedAt))throw Error('QC_NEWER_REVIEW_EXISTS');
 const existing=previous.filter(v=>v.nodeId!==report.nodeId);
 if(existing.length>=MAX_REVIEWS)throw Error('QC_JOURNAL_CAPACITY');
 const next=JSON.stringify([...existing,report]);
 if(next.length>MAX_REVIEW_CHARS)throw Error('QC_JOURNAL_SIZE_LIMIT');
 const key=safeKey(report.projectId);
 storage.setItem(key,next);
 if(storage.getItem(key)!==next)throw Error('QC_PERSISTENCE_UNCONFIRMED');""")
])
edit('src/agent/evaluation/AutonomousVisualQc.ts',[
 ("export async function runAutonomousQc(args:{","const activeQcRuns=new Set<string>();\nexport async function runAutonomousQc(args:{"),
 (" const dep=args.dependencies??defaults, initial=structuredClone(args.snapshot());"," const dep=args.dependencies??defaults, initial=structuredClone(args.snapshot());\n if(activeQcRuns.size)throw Error('QC_ALREADY_RUNNING');\n activeQcRuns.add(initial.projectId);\n try{"),
 ("  if(!args.fresh&&isCurrentAutoReview(cached,n,initial)){","  if(!args.fresh&&isCurrentAutoReview(cached,n,initial)&&(n.data.kind==='videoConcat'||cached.briefCoverage==='complete_input')){"),
 ("   dep.save(evidence);\n   items.push({nodeId:n.id,status:'reviewed',review:evidence});","   dep.save(evidence);\n   const saved=dep.read(initial.projectId).find(r=>r.nodeId===n.id);\n   if(!isCurrentAutoReview(saved,n,initial)||saved.checkedAt!==evidence.checkedAt||saved.briefCoverage!==evidence.briefCoverage)throw Error('QC_PERSISTENCE_UNCONFIRMED');\n   items.push({nodeId:n.id,status:'reviewed',review:evidence});"),
 (" note:'Only actual sampled video frames; no full motion, audio or final delivery PASS. No media generation.'};\n}"," note:'Only actual sampled video frames; no full motion, audio or final delivery PASS. No media generation.'};\n }finally{activeQcRuns.delete(initial.projectId);}\n}")
])
print('QC evidence retention / read-back / stale brief / single-flight guard:',backup)
