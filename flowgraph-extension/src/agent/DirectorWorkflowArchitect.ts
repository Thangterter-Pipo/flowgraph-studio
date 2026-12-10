import type { NodeSpecForValidation, ValidationIssue, RuntimePlanEdge } from '../runtime/GraphValidator';
import { paletteSpecForKind, type FlowNode, type FlowEdge } from '../ui/studio/model';
import {
  checkNodeConnectionSemantics,
  checkTransitiveStoryboardUpscale,
  effectiveOutputPortType,
  nodePortCatalog,
  portTypesCompatible,
  type NodeLike,
} from '../ui/studio/ports';
import { buildRunModePlan, type RunReceipt } from '../ui/studio/workflowRunMode';
import { planGraph } from '../runtime/GraphPlanner';
import { runtimeCapabilityMatrix } from '../ui/studio/capabilities';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const aliasPattern=/^[A-Za-z][\w-]{0,63}$/;
const issue=(code:string,message:string,nodeIds:string[]=[]):ValidationIssue=>({severity:'ERROR',code,message,nodeIds});

/** Validate all definitions before node factory invocation; never commit a partial graph. */
export function validateWorkflowDefinitions(nodes:unknown[],edges:unknown[]):ValidationIssue[]{
 const issues:ValidationIssue[]=[],aliases=new Set<string>();
 for(const [index,value] of nodes.entries()){
  const label='node '+(index+1);
  if(!record(value)){issues.push(issue('INVALID_NODE_DEFINITION',label));continue;}
  const alias=typeof value.alias==='string'&&aliasPattern.test(value.alias)?value.alias:undefined;
  const ids=alias?[alias]:[];
  if(!alias||aliases.has(alias))issues.push(issue('INVALID_NODE_ALIAS',label,ids));else aliases.add(alias);
  const spec=typeof value.kind==='string'?paletteSpecForKind(value.kind):undefined;
  if(!spec||spec.paletteDisabled||!runtimeCapabilityMatrix.some(c=>c.kind===value.kind&&c.executor))issues.push(issue('UNSUPPORTED_NODE_KIND',label,ids));
  if(value.title!==undefined&&typeof value.title!=='string')issues.push(issue('INVALID_NODE_TITLE',label,ids));
  for(const key of ['x','y'] as const)if(value[key]!==undefined&&(typeof value[key]!=='number'||!Number.isFinite(value[key])))issues.push(issue('INVALID_NODE_POSITION',label,ids));
  if(value.config!==undefined){
   if(!record(value.config))issues.push(issue('INVALID_NODE_CONFIG',label,ids));
   else for(const [key,v] of Object.entries(value.config))if(['__proto__','constructor','prototype'].includes(key)||!(typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)))issues.push(issue('INVALID_CONFIG_VALUE',label,ids));
  }
 }
 for(const [index,value] of edges.entries()){
  if(!record(value)||!['source','target','sourceHandle','targetHandle'].every(k=>typeof value[k]==='string'&&(value[k] as string).trim().length>0))issues.push(issue('INVALID_EDGE_DEFINITION','edge '+(index+1)));
 }
 return issues;
}

/** Old output sinks must never hide missing sockets of a newly proposed node. */
export function validateNewRequiredInputs(nodes:NodeSpecForValidation[],edges:RuntimePlanEdge[]):ValidationIssue[]{
 const issues:ValidationIssue[]=[];
 for(const node of nodes){
  for(const input of node.inputs){
   if(!input.required)continue;
   const connected=edges.some(e=>e.target===node.id&&e.targetHandle===input.id);
   const configured=!!input.configKey&&typeof node.config[input.configKey]==='string'&&node.config[input.configKey].trim().length>0&&(input.configKey!=='customPrompt'||node.config.promptSource==='Custom');
   if(!connected&&!configured)issues.push(issue('MISSING_REQUIRED_INPUT',`Node requires "${input.label}" input but nothing is connected.`,[node.id]));
  }
  if(node.kind==='i2v'){
   const startCount=edges.filter(e=>e.target===node.id&&e.targetHandle==='image').length;
   const refCount=edges.filter(e=>e.target===node.id&&e.targetHandle==='references').length;
   if(startCount===0&&refCount===0)issues.push(issue('MISSING_REQUIRED_INPUT','Node requires "Start" or "Ref" input but nothing is connected.',[node.id]));
   else if(startCount>0&&refCount>0)issues.push(issue('CONFLICTING_IMAGE_INPUTS','Image to Video accepts either "Start" frame or "Ref" images, not both at once.',[node.id]));
  }
  if(node.kind==='prompt'&&!node.config.prompt?.trim())issues.push(issue('MISSING_CONFIG','Prompt node has an empty prompt.',[node.id]));
 }
 return issues;
}


/** Only recognize the legacy anchor batch or the same incomplete shot batch.
 * Never acknowledge unrelated manual work as already built. */
export function isLegacyPlanChunk(args:unknown,plan:{nodes:Array<{kind:string}>;descriptor:{shots:Array<{id:string;alias:string;method:string}>}},allowAnchors:boolean):boolean{
 if(!record(args)||!Array.isArray(args.nodes)||!Array.isArray(args.edges)||!args.nodes.length||validateWorkflowDefinitions(args.nodes,args.edges).length)return false;
 const nodes=args.nodes as Array<{alias:string;kind:string}>;
 const edges=args.edges as Array<{source:string;target:string;targetHandle:string}>;
 if(allowAnchors){
  const imageCount=plan.nodes.filter(n=>n.kind==='t2i').length;
  const images=nodes.filter(n=>n.kind==='t2i').length;
  if(imageCount>0&&images===imageCount&&nodes.length===images*2&&nodes.every(n=>n.kind==='prompt'||n.kind==='t2i'))return true;
 }
 const shots=plan.descriptor.shots;
 const refs=nodes.filter(n=>n.kind==='reference');
 if(refs.length!==shots.length||!refs.length||shots.some(s=>s.method!=='reference'))return false;
 if(nodes.some(n=>!['reference','videoConcat','download'].includes(n.kind)))return false;
 if(!shots.every(s=>refs.some(n=>n.alias===s.id||n.alias===s.alias)))return false;
 return refs.some(n=>!edges.some(e=>e.target===n.alias&&e.targetHandle==='references'));
}

export type ReferenceAnchor={id:string;sourceHandle:'image';kind:string;label:string;terms:ReadonlySet<string>;state:'pending'|'verified'};
export type ReferenceRepair={source:string;target:string;label:string;state:ReferenceAnchor['state']};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d');
const tokenSet=(s:string)=>new Set(normalize(s).match(/[a-z0-9_-]+/g)??[]);
function nodePrompt(n:FlowNode,nodes:FlowNode[],edges:FlowEdge[]):string{
 const incoming=edges.filter(e=>e.target===n.id&&e.targetHandle==='prompt');
 if(incoming.length===1&&incoming[0].sourceHandle==='prompt'){
  const src=nodes.find(x=>x.id===incoming[0].source&&x.data.kind==='prompt');
  return src?.data.config.prompt?.trim()??'';
 }
 if(incoming.length)return '';
 const cfg=n.data.config;
 return (n.data.kind==='t2i'?(cfg.promptSource==='Custom'?cfg.customPrompt:''):cfg.prompt)||'';
}
/** A reference registry is reconstructed from actual project graph, never from a global cache. */
export function collectReferenceAnchors(nodes:FlowNode[],edges:FlowEdge[],projectId:string):ReferenceAnchor[]{
 const registry:ReferenceAnchor[]=[];
 let reusable:Set<string>|undefined;
 for(const n of nodes){
  const d=n.data,c=d.config;
  if(!['t2i','imageInput'].includes(d.kind)||!nodePortCatalog[d.kind]?.outputs.some(p=>p.id==='image'&&p.type==='IMAGE'&&p.connectable!==false))continue;
  if(d.kind==='t2i'&&Number(String(c.batchCount??'1').replace(/^x/i,''))!==1)continue;
  const prompt=nodePrompt(n,nodes,edges);
  const title=String(d.title??'');
  // Restrict implicit candidates to explicit identity-anchor labels, not arbitrary images.
  const labelText=normalize(title+' '+prompt);
  if(!/\b(?:reference|anchor|keyframe|tham chieu)\b/.test(labelText))continue;
  if(c.projectId&&c.projectId!==projectId)continue;
  let state:ReferenceAnchor['state'];
  if(d.kind==='t2i'&&d.status==='idle'&&!d.result&&!d.runReceipt&&prompt.trim())state='pending';
  else {
   const r=d.result,receipt=d.runReceipt as RunReceipt|undefined;
   const output=receipt?.outputs.image;
   const media=!Array.isArray(output)&&output?.type==='image'?output.value as {mediaId?:string;projectId?:string;provider?:string;type?:string}:undefined;
   if(d.status!=='success'||r?.type!=='image'||r.projectId!==projectId||typeof r.mediaId!=='string'||!/^[a-zA-Z0-9_-]{8,150}$/.test(r.mediaId)||media?.mediaId!==r.mediaId||media?.projectId!==projectId||media?.provider!=='GOOGLE_FLOW'||media?.type!=='IMAGE')continue;
   reusable??=new Set(buildRunModePlan('continue',nodes,edges,projectId).reuse);
   if(!reusable.has(n.id))continue;
   state='verified';
  }
  registry.push({id:n.id,sourceHandle:'image',kind:d.kind,label:title,terms:tokenSet(title+' '+prompt),state});
 }
 return registry;
}
const genericReferenceTerms=new Set(['image','visual','the','same','previous','master','source','character','subject','scene','exact','each','a','an','this','that','provided','original']);
/** Only resolve explicit role phrases ("cat reference", "kitchen reference").
 * If no unique semantic match exists, retain the required-port error.
 * All proposed repairs are staged before any mutation; explicit edges are untouched. */
export function autoWireReferenceInputs(input:{existingNodes:FlowNode[];existingEdges:FlowEdge[];newNodes:FlowNode[];newEdges:FlowEdge[];projectId:string}):{edges:FlowEdge[];repairs:ReferenceRepair[];issues:ValidationIssue[]}{
 const {existingNodes,existingEdges,newNodes,newEdges,projectId}=input;
 const nodes=[...existingNodes,...newNodes],base=[...existingEdges,...newEdges];
 const registry=collectReferenceAnchors(nodes,base,projectId);
 const edges=[...newEdges],repairs:ReferenceRepair[]=[],issues:ValidationIssue[]=[];
 const usedIds=new Set(base.map(e=>e.id));
 for(const n of newNodes){
  const port=nodePortCatalog[n.data.kind]?.inputs.find(p=>p.id==='references'&&p.required&&p.type==='IMAGE'&&p.connectable!==false);
  if(!port||base.some(e=>e.target===n.id&&e.targetHandle===port.id))continue;
  const prompt=normalize(nodePrompt(n,nodes,base));
  const roles=[...new Set([...prompt.matchAll(/\b([a-z][a-z0-9_-]{1,39})\s+reference\b/g)].map(m=>m[1]).filter(t=>!genericReferenceTerms.has(t)))];
  if(!roles.length)continue;
  const selected:ReferenceAnchor[]=[];
  let ambiguous=false;
  for(const role of roles){
   const matches=registry.filter(a=>a.id!==n.id&&a.terms.has(role));
   if(matches.length!==1){ambiguous=true;issues.push(issue(matches.length?'AMBIGUOUS_REFERENCE_SOURCE':'REFERENCE_SOURCE_UNRESOLVED','Cannot uniquely resolve reference role '+role,[n.id]));continue;}
   if(!selected.some(a=>a.id===matches[0].id))selected.push(matches[0]);
  }
  if(ambiguous||!selected.length)continue;
  if(selected.length>3){issues.push(issue('REFERENCE_LIMIT_UNVERIFIED','More than three required image anchors',[n.id]));continue;}
  for(const anchor of selected){
   let id='auto_ref_'+anchor.id+'_'+n.id;let seq=0;
   while(usedIds.has(id))id='auto_ref_'+anchor.id+'_'+n.id+'_'+(++seq);
   usedIds.add(id);
   edges.push({id,source:anchor.id,target:n.id,sourceHandle:anchor.sourceHandle,targetHandle:port.id,type:'default'});
   repairs.push({source:anchor.id,target:n.id,label:anchor.label,state:anchor.state});
  }
 }
 return {edges,repairs,issues};
}
export type CompiledDagNode={alias:string;kind:string;config:Record<string,string>};
export type CompiledDagEdge={source:string;sourceHandle:string;target:string;targetHandle:string};

export type SourcePortConfigIssue =
  | { code: 'BATCH_OUTPUT_PORT_MISMATCH'; validHandle: 'image' | 'images'; batchCount: number }
  | { code: 'STORYBOARD_2X2_HANDLE_UNSUPPORTED' };

export function validateSourcePortForConfig(
  kind: string | undefined,
  config: Record<string, string> | undefined,
  sourceHandle: string,
): SourcePortConfigIssue | undefined {
  if (kind === 't2i' && (sourceHandle === 'image' || sourceHandle === 'images')) {
    const batch = Number(String(config?.batchCount ?? '1').trim().replace(/^x/i, ''));
    const validHandle = Number.isInteger(batch) && batch > 1 && batch <= 4 ? 'images' : 'image';
    if (sourceHandle !== validHandle) {
      return { code: 'BATCH_OUTPUT_PORT_MISMATCH', validHandle, batchCount: batch || 1 };
    }
  }
  if (kind === 'storyboardSplit' && config?.gridFormat === '2x2' && /^shot[5-9]$/.test(sourceHandle)) {
    return { code: 'STORYBOARD_2X2_HANDLE_UNSUPPORTED' };
  }
  return undefined;
}

/** Assert the entire compiled plan is a closed, typed, acyclic graph before issuing a plan ID. */
export function validateCompiledDag(nodes:CompiledDagNode[],edges:CompiledDagEdge[],existing:FlowNode[]):ValidationIssue[]{
 const issues=validateWorkflowDefinitions(nodes,edges);
 if(issues.length)return issues;
 const byAlias=new Map(nodes.map(n=>[n.alias,n])), external=new Map(existing.map(n=>['existing:'+n.id,n]));
 const allIds=new Set<string>(),seen=new Set<string>();
 const incoming=new Map<string,number>();
 const nodesById=new Map<string,NodeLike>();
 for(const n of nodes){allIds.add(n.alias);nodesById.set(n.alias,{id:n.alias,kind:n.kind,config:n.config});}
 for(const [extKey,extNode] of external){nodesById.set(extKey,{id:extKey,kind:extNode.data.kind,config:extNode.data.config});}
 for(const e of edges){
  const src=byAlias.get(e.source),ext=external.get(e.source),dst=byAlias.get(e.target);
  const sourceKind=src?.kind??ext?.data.kind;
  const sourceCfg=src?.config??ext?.data.config;
  const portIssue=validateSourcePortForConfig(sourceKind,sourceCfg,e.sourceHandle);
  if(portIssue?.code==='BATCH_OUTPUT_PORT_MISMATCH'){
   issues.push(issue('BATCH_OUTPUT_PORT_MISMATCH',`T2I emits ${portIssue.validHandle}, not ${e.sourceHandle}`,[e.source,e.target]));continue;
  }
  if(portIssue?.code==='STORYBOARD_2X2_HANDLE_UNSUPPORTED'){
   issues.push(issue('INVALID_COMPILED_EDGE',`Storyboard 2x2 does not emit ${e.sourceHandle}`,[e.source,e.target]));continue;
  }
  const out=sourceKind&&nodePortCatalog[sourceKind]?.outputs.find(p=>p.id===e.sourceHandle&&p.connectable!==false);
  const inp=dst&&nodePortCatalog[dst.kind]?.inputs.find(p=>p.id===e.targetHandle&&p.connectable!==false);
  const effectiveOutType=out&&sourceKind?effectiveOutputPortType({kind:sourceKind,config:sourceCfg},out):undefined;
  if(!out||!inp||!effectiveOutType||!portTypesCompatible(effectiveOutType,inp.type)){issues.push(issue('INVALID_COMPILED_EDGE','Invalid compiled edge',[e.source,e.target]));continue;}
  if(sourceKind&&dst){
   const sem=checkNodeConnectionSemantics({kind:sourceKind,config:sourceCfg},{kind:dst.kind,config:dst.config});
   if(!sem.compatible){issues.push(issue(sem.code??'INCOMPATIBLE_NODE_CONNECTION',sem.reason??'Incompatible compiled connection',[e.source,e.target]));continue;}
   if(dst.kind==='storyboardSplit'){
    const trans=checkTransitiveStoryboardUpscale(e.source,dst.kind,nodesById,edges);
    if(!trans.compatible){issues.push(issue(trans.code??'STORYBOARD_REQUIRES_UPSCALE',trans.reason??'Image Upscale 2K/4K required before Storyboard Split',[e.source,e.target]));continue;}
   }
  }
  if(ext)allIds.add(e.source);
  const key=JSON.stringify([e.source,e.sourceHandle,e.target,e.targetHandle]);
  if(seen.has(key))issues.push(issue('DUPLICATE_EDGE','Duplicate compiled edge',[e.target]));
  seen.add(key);
  const sk=JSON.stringify([e.target,e.targetHandle]);const count=(incoming.get(sk)??0)+1;incoming.set(sk,count);
  if(count>1&&!inp.multiple)issues.push(issue('MULTIPLE_SOURCE','Compiled socket accepts a single source',[e.target]));
  if((dst?.kind==='reference'||dst?.kind==='i2v')&&e.targetHandle==='references'&&count>3)issues.push(issue('REFERENCE_LIMIT_EXCEEDED','At most three reference connections are supported',[e.target]));
 }
 const spec=nodes.map(n=>({id:n.alias,kind:n.kind,config:n.config,inputs:nodePortCatalog[n.kind]?.inputs??[],outputs:nodePortCatalog[n.kind]?.outputs??[]}));
 issues.push(...validateNewRequiredInputs(spec,edges.map((e,i)=>({...e,id:'compiled_'+i}))));
 const order=planGraph([...allIds].map(id=>({id,kind:byAlias.get(id)?.kind??external.get(id)?.data.kind??'external'})),edges.map((e,i)=>({...e,id:'compiled_'+i})));
 if(order.cycles.length)issues.push(issue('CYCLE_DETECTED','Compiled graph contains a cycle',order.cycles[0]));
 return issues;
}
