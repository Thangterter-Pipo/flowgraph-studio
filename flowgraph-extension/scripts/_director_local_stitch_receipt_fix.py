from pathlib import Path
p=Path('src/agent/DirectorMasterTools.ts')
s=p.read_text(encoding='utf-8')
a="import type {FlowEdge} from '../ui/studio/model';"
assert s.count(a)==1
s=s.replace(a,a+"\nimport {runNodeSignatures} from '../ui/studio/workflowRunMode';")
a="""  if(!safety.runtime.reuse.includes(n.id))throw Error('MASTER_STITCH_RECEIPT_NOT_REUSABLE');
  return n;"""
b="""  // Local Stitch outputs are intentionally not reusable provider media in
  // Continue. For master delivery validate the exact local result and its
  // execution receipt, then require every direct input to be reusable.
  const receipt=n.data.runReceipt;
  const output=receipt?.outputs?.video;
  const value=output&&!Array.isArray(output)?output.value:undefined;
  const incoming=s.edges.filter(e=>e.target===n.id);
  if(!safety.runtime.reuse.includes(n.id)&&(
    safety.allowed!==true||!incoming.length||
    receipt?.signature!==runNodeSignatures(s.nodes,s.edges,s.projectId).get(n.id)||
    !output||Array.isArray(output)||output.type!=='video'||!value||typeof value!=='object'||
    !('mediaId' in value)||value.mediaId!==n.data.result?.mediaId||
    !('projectId' in value)||value.projectId!==s.projectId||
    !('mimeType' in value)||value.mimeType!=='video/webm'||
    incoming.some(e=>!safety.runtime.reuse.includes(e.source))
  ))throw Error('MASTER_STITCH_RECEIPT_NOT_REUSABLE');
  return n;"""
assert s.count(a)==1;s=s.replace(a,b)
p.write_text(s,encoding='utf-8')
