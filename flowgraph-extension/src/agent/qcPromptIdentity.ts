import type { FlowNode, FlowEdge } from '../ui/studio/model';
/** Same prompt serialization must be used when reviewing and when preparing a repair. */
export function qcShotPrompt(node:FlowNode,nodes:FlowNode[],edges:FlowEdge[]):string {
  const direct=[node.data.config.prompt,
    ...edges.filter(e=>e.target===node.id && e.targetHandle==='prompt')
      .map(e=>nodes.find(n=>n.id===e.source)?.data.config.prompt||'')]
    .filter(Boolean).join('\n');
  if(direct || (node.data.kind!=='videoWatermarkRemove' && node.data.kind!=='imageWatermarkRemove'))return direct;
  // QC the cleaned output against the source shot's *actual* prompt.
  // A local cleanup node has a VIDEO/IMAGE input, not a PROMPT input.
  const seen=new Set<string>([node.id]);
  let current=node;
  for(let i=0;i<8;i++){
    const sourceEdges=edges.filter(e=>e.target===current.id &&
      ['video','image','media'].includes(e.targetHandle||''));
    if(sourceEdges.length!==1)return '';
    const upstream=nodes.find(n=>n.id===sourceEdges[0].source);
    if(!upstream||seen.has(upstream.id))return '';
    seen.add(upstream.id);
    const resolved=qcShotPrompt(upstream,nodes,edges);
    if(resolved)return resolved;
    current=upstream;
  }
  return '';
}
/** Cache fingerprint, not a credential or cryptographic signature. */
export function qcPromptFingerprint(prompt:string):string {
  let h=2166136261;
  for(let i=0;i<prompt.length;i++){
    h^=prompt.charCodeAt(i);
    h=Math.imul(h,16777619);
  }
  return 'v1-'+prompt.length.toString(36)+'-'+(h>>>0).toString(16);
}