import { validateGraph, type NodeSpecForValidation, type RuntimePlanEdge, type ValidationIssue } from '../runtime/GraphValidator';
import { effectiveOutputPortType, portTypesCompatible } from '../ui/studio/ports';
import { planGraph } from '../runtime/GraphPlanner';
import { registryModelResolver } from '../runtime/registryModelResolver';
import { VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT } from '../runtime/executionPolicy';
import { runtimeCapabilityMatrix } from '../ui/studio/capabilities';
import { modeForNode, variantsForNode, videoResolutionOptions, serviceTierOptions, type ServiceTier } from '../ui/studio/flowModelRegistry';
import { normalizeFlowUiModelLabel } from '../shared/sync/SyncCapabilityRegistry';
import { checkDocumentedNodeCapability } from '../agent/knowledge/flowCapabilitySnapshot';

export type Node = NodeSpecForValidation;
export type Edge = RuntimePlanEdge;
/** A materialized DAG, with actual canvas IDs and runtime port contracts. */
export interface CompiledDagPlan { nodes: Node[]; edges: Edge[] }
export interface ProviderSnapshot {
  accountState: string;
  flowState: string;
  projectId?: string | null;
  credits?: number;
  serviceTier?: string;
}
export interface PreflightContext {
  projectId: string;
  probeProvider?: () => Promise<ProviderSnapshot>;
  provider?: ProviderSnapshot;
  /** Only verified completed receipts supplied by the run-mode planner. */
  completedNodeIds?: ReadonlySet<string>;
  maxCredits?: number;
  requireKnownBudget?: boolean;
  /** When true (live Run), unconfigured imageInput/videoInput/mediaInput nodes block preflight before Stage-0 starts. */
  requireConfiguredInputs?: boolean;
  signal?: AbortSignal;
}
export interface ModelValidationResult { valid: boolean; issues: ValidationIssue[]; checkedNodeIds: string[]; availability: 'NOT_REQUIRED'|'REGISTRY_ONLY'|'PROVIDER_CONNECTED'|'UNAVAILABLE' }
export interface SocketValidationResult { valid: boolean; issues: ValidationIssue[] }
export interface CreditEstimateResult { knownCredits: number; estimatedCredits: number|null; unknownNodeIds: string[]; lines: Array<{nodeId:string;credits:number|null;source:'registry'|'local'|'unknown'}> }
export interface TopologyValidationResult { valid:boolean; issues:ValidationIssue[]; order:string[]; layers:string[][]; disconnected:string[]; providerConcurrency:number }
export interface PreflightReport {
  status: 'PASS'|'FAILED';
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  models: ModelValidationResult;
  sockets: SocketValidationResult;
  topology: TopologyValidationResult;
  credit: CreditEstimateResult;
  availableCredits: number|null;
  executionPlan: { order:string[]; layers:string[][]; providerConcurrency:number }|null;
}
const generation = new Set(['t2i','t2v','i2v','reference','extend','interpolation']);
const upscale = new Set(['imageUpscale','videoUpscale']);
const local = new Set(['prompt','mediaInput','videoInput','imageSelect','videoConcat','imageWatermarkRemove','videoWatermarkRemove']);
const zeroCreditKinds = new Set(['prompt','mediaInput','imageInput','videoInput','imageSelect','videoConcat','imageWatermarkRemove','videoWatermarkRemove','storyboardSplit','download','uploadImage','videoLastFrame','gemini']);
const supported = new Set(runtimeCapabilityMatrix.filter(x=>x.executor).map(x=>x.kind));
const providerDependent = (n:Node) => !local.has(n.kind) && n.kind!=='gemini' && !(n.kind==='imageInput' && n.config.localOnly==='true');
const issue = (code:string,message:string,nodeIds:string[]=[],severity:ValidationIssue['severity']='ERROR'):ValidationIssue=>({code,message,nodeIds,severity});
const validNumber=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const batch=(c:Record<string,string>)=>/^x?[1-4]$/i.test(c.batchCount??'1')?Number((c.batchCount??'1').replace(/^x/i,'')):NaN;
const ratioCodes:Record<string,string>={'16:9':'LANDSCAPE','9:16':'PORTRAIT','1:1':'SQUARE','3:4':'PORTRAIT_3_4','4:3':'LANDSCAPE_4_3'};
function exactVariants(n:Node){
  const c=n.config;
  const seconds=c.duration?.match(/^([1-9]\d*)\s*(?:seconds?|s)?$/i)?.[1];
  const ratio=ratioCodes[c.aspectRatio?.match(/\d+:\d+/)?.[0]??''];
  const matches = variantsForNode(n.kind,c).filter(v=>
    !!c.model && normalizeFlowUiModelLabel(v.familyName)===normalizeFlowUiModelLabel(c.model) &&
    (!c.usageKey||v.usageKey===c.usageKey) &&
    (v.durationSeconds===null||!!seconds&&v.durationSeconds===Number(seconds)) &&
    (!ratio||!v.aspectRatios.length||v.aspectRatios.includes(ratio)));
  if (!c.usageKey && c.model) {
    const targetRaw = normalizeFlowUiModelLabel(c.model);
    const exactRawMatches = matches.filter(v => normalizeFlowUiModelLabel(v.rawFamilyName ?? v.familyName) === targetRaw);
    if (exactRawMatches.length) return exactRawMatches;
  }
  return matches;
}
export async function validateModelAvailability(nodes:Node[],provider?:ProviderSnapshot,projectId?:string):Promise<ModelValidationResult>{
  const issues:ValidationIssue[]=[],checkedNodeIds:string[]=[];
  for(const n of nodes){
    if(!supported.has(n.kind)){issues.push(issue('UNSUPPORTED_NODE','No executor for this node.',[n.id]));continue;}
    if(n.kind==='gemini'){issues.push(issue('GATEWAY_QUOTA_UNVERIFIED','Gateway model entitlement and quota are not exposed by the Flow registry.',[n.id],'WARNING'));continue;}
    if(!generation.has(n.kind)&&!upscale.has(n.kind))continue;
    checkedNodeIds.push(n.id);
    const c=n.config;
    if(c.provider&&!['google_flow','google flow','flow'].includes(c.provider.toLowerCase()))issues.push(issue('UNSUPPORTED_PROVIDER','No runtime adapter for configured provider.',[n.id]));
    if(c.serviceTier&&!serviceTierOptions.includes(c.serviceTier as ServiceTier))issues.push(issue('INVALID_SERVICE_TIER','Invalid service tier.',[n.id]));
    if(!Number.isInteger(batch(c)))issues.push(issue('INVALID_BATCH_COUNT','Batch count must be 1–4.',[n.id]));
    if(generation.has(n.kind)){
      const capabilityBlock=checkDocumentedNodeCapability(n);
      if(capabilityBlock)issues.push(issue(capabilityBlock.code,capabilityBlock.message,[n.id]));
      const resolved=registryModelResolver(n);
      if(!resolved.valid||!exactVariants(n).length)issues.push(issue('INVALID_MODEL',resolved.reason??'No exact registered variant.',[n.id]));
      if(!ratioCodes[c.aspectRatio?.match(/\d+:\d+/)?.[0]??''])issues.push(issue('INVALID_ASPECT_RATIO','Missing or unsupported aspect ratio.',[n.id]));
      if(n.kind!=='t2i'&&modeForNode(n.kind,c)!=='edit'&&!/^[1-9]\d*\s*(?:seconds?|s)?$/i.test(c.duration??''))issues.push(issue('INVALID_DURATION','Missing or invalid generation duration.',[n.id]));
      const resolution=c.targetResolution??c.resolution;
      if(n.kind!=='t2i'&&resolution&&!videoResolutionOptions(n.kind,c).includes(resolution))issues.push(issue('INVALID_RESOLUTION','Unsupported video generation resolution.',[n.id]));
    }else{
      const resolution=c.targetResolution??c.resolution??(n.kind==='imageUpscale'?'2K':'1080p');
      if(!(n.kind==='imageUpscale'?['1K','2K','4K']:['720p','1080p','4K']).includes(resolution))issues.push(issue('INVALID_RESOLUTION','Unsupported upscale resolution.',[n.id]));
      // Upscale is an editor route, not a generation-family selection.
      issues.push(issue('UPSCALE_ENTITLEMENT_UNVERIFIED','Actual editor upscale entitlement must be verified by provider.',[n.id],'WARNING'));
    }
  }
  const needs=nodes.filter(providerDependent);
  let availability:ModelValidationResult['availability']=needs.length?'REGISTRY_ONLY':'NOT_REQUIRED';
  if(needs.length){
    const ids=needs.map(n=>n.id);
    if(!provider){issues.push(issue('PROVIDER_HEALTH_UNVERIFIED','No current provider health evidence.',ids));availability='UNAVAILABLE';}
    else if(provider.accountState!=='CONNECTED'||!['READY','CONNECTED'].includes(provider.flowState)){issues.push(issue('PROVIDER_OFFLINE','Google Flow account or tab is not ready.',ids));availability='UNAVAILABLE';}
    else if(!projectId||provider.projectId!==projectId){issues.push(issue('PROVIDER_PROJECT_MISMATCH','Provider is not on this project.',ids));availability='UNAVAILABLE';}
    else{
      availability='PROVIDER_CONNECTED';
      if(checkedNodeIds.length)issues.push(issue('MODEL_ENTITLEMENT_UNVERIFIED','Registry compatibility and connection are checked; provider does not expose a per-model live entitlement check.',checkedNodeIds,'WARNING'));
      if(provider.serviceTier&&serviceTierOptions.includes(provider.serviceTier as ServiceTier)){
        for(const n of nodes.filter(n=>generation.has(n.kind)||upscale.has(n.kind))){
          if((n.config.serviceTier??'SERVICE_TIER_INTERMEDIATE')!==provider.serviceTier)issues.push(issue('SERVICE_TIER_MISMATCH','Configured tier differs from the live account tier.',[n.id]));
        }
      }
    }
  }
  return {valid:!issues.some(x=>x.severity==='ERROR'),issues,checkedNodeIds,availability};
}
const PASSIVE_PREFLIGHT_LEAVES = new Set(['note', 'prompt', 'imageInput', 'videoInput', 'mediaInput', 'uploadImage', 'imageSelect']);
export function validateRequiredSockets(nodes:Node[],edges:Edge[]):SocketValidationResult{
  // The engine operates on real runtime port definitions. The caller builds them
  // from the registry, not from untrusted AI-provided port metadata.
  const report=validateGraph(nodes,edges,{activeProject:{projectId:'preflight-socket-check'},supportedKinds:supported});
  const plan=planGraph(nodes.map(n=>({id:n.id,kind:n.kind})),edges.map(e=>({...e,sourceHandle:e.sourceHandle??undefined,targetHandle:e.targetHandle??undefined})));
  const disconnected=new Set(plan.disconnected);
  const issues=[...report.errors.filter(x=>x.code!=='CYCLE_DETECTED'),...report.warnings];
  const ids=new Set<string>(),edgeIds=new Set<string>(),bindings=new Set<string>();
  const nodeById=new Map<string,Node>();
  for(const n of nodes){
    if(!nodeById.has(n.id))nodeById.set(n.id,n);
    if((!n.id||ids.has(n.id))&&!issues.some(x=>x.code==='DUPLICATE_NODE_ID'&&(!n.id||x.nodeIds.includes(n.id))))issues.push(issue('DUPLICATE_NODE_ID','Missing or duplicate node ID.',n.id?[n.id]:[]));
    ids.add(n.id);
    const isPassiveDisconnected=disconnected.has(n.id)&&PASSIVE_PREFLIGHT_LEAVES.has(n.kind);
    if(isPassiveDisconnected)continue;
    for(const p of n.inputs.filter(p=>p.required)){
      const incoming=edges.filter(e=>e.target===n.id&&e.targetHandle===p.id);
      const config=!!p.configKey&&!!n.config[p.configKey]?.trim()&&(p.configKey!=='customPrompt'||n.config.promptSource==='Custom');
      if(!incoming.length&&!config&&!issues.some(x=>x.code==='MISSING_REQUIRED_INPUT'&&x.nodeIds.includes(n.id)&&x.message.includes('"'+p.label+'"')))issues.push(issue('MISSING_REQUIRED_INPUT','Node requires "'+p.label+'" input but nothing is connected.',[n.id]));
    }
    if(n.kind==='prompt'&&!n.config.prompt?.trim()&&!issues.some(x=>x.code==='MISSING_CONFIG'&&x.nodeIds.includes(n.id)))issues.push(issue('MISSING_CONFIG','Empty prompt.',[n.id]));
    if((n.kind==='reference'||n.kind==='i2v')&&edges.filter(e=>e.target===n.id&&e.targetHandle==='references').length>3&&!issues.some(x=>x.code==='REFERENCE_LIMIT_EXCEEDED'&&x.nodeIds.includes(n.id)))issues.push(issue('REFERENCE_LIMIT_EXCEEDED','At most three reference connections are supported.',[n.id]));
  }
  for(const e of edges){
    if(!e.id||edgeIds.has(e.id))issues.push(issue('DUPLICATE_EDGE_ID','Missing or duplicate edge ID.',[e.source,e.target]));
    edgeIds.add(e.id);
    const srcNode=nodeById.get(e.source);
    const out=srcNode?.outputs.find(p=>p.id===e.sourceHandle);
    const inp=nodeById.get(e.target)?.inputs.find(p=>p.id===e.targetHandle);
    const effectiveType=srcNode&&out?effectiveOutputPortType(srcNode,out):out?.type;
    if(out&&inp&&effectiveType&&!portTypesCompatible(effectiveType,inp.type)&&!issues.some(i=>i.code==='TYPE_MISMATCH'&&i.message.includes('Edge "'+e.id+'"')))issues.push(issue('TYPE_MISMATCH','Edge "'+e.id+'" connects incompatible socket types.',[e.source,e.target]));
    const key=JSON.stringify([e.source,e.sourceHandle,e.target,e.targetHandle]);
    if(bindings.has(key)&&!issues.some(x=>x.code==='DUPLICATE_EDGE'&&x.nodeIds.includes(e.source)&&x.nodeIds.includes(e.target)))issues.push(issue('DUPLICATE_EDGE','Duplicate socket binding.',[e.source,e.target]));
    bindings.add(key);
  }
  return {valid:!issues.some(x=>x.severity==='ERROR'),issues};
}
export function estimateCreditConsumption(nodes:Node[]):CreditEstimateResult{
  const lines:CreditEstimateResult['lines']=[];
  for(const n of nodes){
    if(local.has(n.kind)||zeroCreditKinds.has(n.kind)){lines.push({nodeId:n.id,credits:0,source:'local'});continue;}
    const c=n.config,tier=(c.serviceTier??'SERVICE_TIER_INTERMEDIATE') as ServiceTier;
    const variants=generation.has(n.kind)?exactVariants(n):[];
    // Prices are per registered operation/duration/tier; resolution-specific
    // pricing is not exposed. Never invent a per-pixel multiplier or use UI cost strings.
    const costs=variants.map(v=>v.creditMapping[tier]);
    const numericCosts=costs.filter(validNumber);
    const count=batch(c);
    const credits=costs.length&&numericCosts.length===costs.length&&Number.isInteger(count)
      ?Math.max(...numericCosts)*count:null;
    lines.push({nodeId:n.id,credits,source:credits===null?'unknown':'registry'});
  }
  const knownCredits=lines.reduce((sum,l)=>sum+(l.credits??0),0);
  const unknownNodeIds=lines.filter(l=>l.credits===null).map(l=>l.nodeId);
  return {knownCredits,estimatedCredits:unknownNodeIds.length?null:knownCredits,unknownNodeIds,lines};
}
export function validateTopologicalExecutionOrder(nodes:Node[],edges:Edge[]):TopologyValidationResult{
  const issues:ValidationIssue[]=[];
  const ids=new Set(nodes.map(n=>n.id));
  if(ids.size!==nodes.length)issues.push(issue('DUPLICATE_NODE_ID','Duplicate node IDs.'));
  if(!nodes.length)issues.push(issue('EMPTY_DAG','Workflow is empty.'));
  for(const e of edges)if(!ids.has(e.source)||!ids.has(e.target))issues.push(issue('DANGLING_EDGE','Missing dependency endpoint.',[e.source,e.target]));
  const plan=planGraph(nodes,edges.map(e=>({...e,sourceHandle:e.sourceHandle??undefined,targetHandle:e.targetHandle??undefined})));
  if(plan.cycles.length)issues.push(issue('CYCLE_DETECTED','Dependency cycle prevents execution.',plan.cycles.flat()));
  const layers:string[][]=[];
  if(!issues.length){
    const levels=new Map<string,number>();
    for(const id of plan.order){
      let level=0;
      for(const e of edges){
        if(e.target!==id)continue;
        const srcLevel=levels.get(e.source);
        if(srcLevel!==undefined)level=Math.max(level,srcLevel+1);
      }
      levels.set(id,level);
      (layers[level]??=[]).push(id);
    }
  }
  return {valid:!issues.length,issues,order:issues.length?[]:plan.order,layers,disconnected:plan.disconnected,providerConcurrency:VERIFIED_GOOGLE_FLOW_CONCURRENCY_LIMIT};
}
async function probeBounded(probe:()=>Promise<ProviderSnapshot>,signal?:AbortSignal):Promise<ProviderSnapshot>{
  if(signal?.aborted)throw Error('PREFLIGHT_CANCELLED');
  let timer:ReturnType<typeof setTimeout>|undefined;
  let onAbort:(()=>void)|undefined;
  try{
    return await Promise.race([
      Promise.resolve().then(probe),
      new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(Error('PREFLIGHT_PROVIDER_TIMEOUT')),15000);
        if(signal){
          onAbort=()=>reject(Error('PREFLIGHT_CANCELLED'));
          signal.addEventListener('abort',onAbort,{once:true});
        }
      }),
    ]);
  }finally{
    if(timer)clearTimeout(timer);
    if(onAbort)signal?.removeEventListener('abort',onAbort);
  }
}
export async function runPreflightCheck(dag:CompiledDagPlan,context:PreflightContext):Promise<PreflightReport>{
  const sockets=validateRequiredSockets(dag.nodes,dag.edges);
  const topology=validateTopologicalExecutionOrder(dag.nodes,dag.edges);
  const scoped=new Set(topology.order);
  const pending=dag.nodes.filter(n=>scoped.has(n.id)&&!context.completedNodeIds?.has(n.id));
  const pendingIds=new Set(pending.map(n=>n.id));
  const issues=[...sockets.issues,...topology.issues];
  if(!context.projectId)issues.push(issue('PROJECT_REQUIRED','Select a project before running.'));
  if(context.requireConfiguredInputs){
    for(const n of pending){
      if(n.kind==='imageInput'||n.kind==='videoInput'||n.kind==='mediaInput'){
        if(!String(n.config.mediaId??'').trim()){
          issues.push(issue('MISSING_MEDIA_INPUT',`Node "${n.kind}" chưa chọn hoặc thả tệp media trước khi chạy.`,[n.id]));
        }
      }
    }
  }
  let provider=context.provider;
  if(sockets.valid&&topology.valid&&context.projectId&&pending.some(providerDependent)&&context.probeProvider&&!context.signal?.aborted){
    try{provider=await probeBounded(context.probeProvider,context.signal);}
    catch{provider=undefined;if(!context.signal?.aborted)issues.push(issue('PROVIDER_PROBE_FAILED','Read-only provider health probe failed or timed out.'));}
  }
  // Validate configuration even on reused nodes, but require live health only
  // for nodes scheduled to make a provider call.
  const models=await validateModelAvailability(pending,provider,context.projectId);
  const reused=dag.nodes.filter(n=>!pendingIds.has(n.id));
  for(const n of reused.filter(n=>generation.has(n.kind))){
    if(!registryModelResolver(n).valid||!exactVariants(n).length)models.issues.push(issue('INVALID_MODEL','Saved node has an invalid model variant.',[n.id]));
  }
  models.valid=!models.issues.some(x=>x.severity==='ERROR');
  issues.push(...models.issues);
  const credit=estimateCreditConsumption(pending);
  const availableCredits=validNumber(provider?.credits)?provider.credits:null;
  if(credit.unknownNodeIds.length)issues.push(issue('CREDIT_ESTIMATE_INCOMPLETE','Some costs or separate quota are not published in the current registry.',credit.unknownNodeIds,context.requireKnownBudget||context.maxCredits!==undefined?'ERROR':'WARNING'));
  if(pending.some(providerDependent)&&availableCredits===null)issues.push(issue('CREDIT_BALANCE_UNVERIFIED','Provider balance could not be verified.',[],context.requireKnownBudget?'ERROR':'WARNING'));
  if(availableCredits!==null&&credit.knownCredits>availableCredits)issues.push(issue('INSUFFICIENT_CREDITS','Known credit estimate exceeds available balance.'));
  if(context.maxCredits!==undefined&&(!validNumber(context.maxCredits)||credit.knownCredits>context.maxCredits))issues.push(issue('CREDIT_BUDGET_EXCEEDED','Credit estimate exceeds configured budget.'));
  if(context.signal?.aborted)issues.push(issue('PREFLIGHT_CANCELLED','Preflight was cancelled.'));
  const unique=[...new Map(issues.map(x=>[JSON.stringify([x.code,x.nodeIds,x.message]),x])).values()];
  const errors=unique.filter(x=>x.severity==='ERROR'),warnings=unique.filter(x=>x.severity==='WARNING');
  const valid=!errors.length;
  return {status:valid?'PASS':'FAILED',valid,errors,warnings,models,sockets,topology,credit,availableCredits,executionPlan:valid?{order:topology.order,layers:topology.layers,providerConcurrency:topology.providerConcurrency}:null};
}
