from pathlib import Path
import shutil
def read(p):return Path(p).read_text(encoding='utf-8')
def write(p,s):Path(p).parent.mkdir(parents=True,exist_ok=True);Path(p).write_text(s,encoding='utf-8')
def rep(s,a,b):
 assert s.count(a)==1,(a[:100],s.count(a));return s.replace(a,b,1)
# Split the planner's executable internals into separately testable modules.
p='src/agent/planner/WorkflowPlanner.ts';s=read(p)
start=s.index('type Entity=')
stop=s.index('const ratioCodes:')
parser=s[start:stop].replace('type Entity=','export type Entity=').replace('type Shot=','export type Shot=').replace('type Intent=','export type Intent=').replace('const requireOk=','export const requireOk=')
parser=rep(parser," const v=input as Intent;"," const v=input as Intent;\n requireOk(Object.keys(v).every(k=>['genre','durationSeconds','aspectRatio','fps','style','serviceTier','entities','shots','crossfadeSeconds'].includes(k)),'UNKNOWN_INTENT_FIELD');")
parser=rep(parser,"for(const e of v.entities){requireOk(record(e)","for(const e of v.entities){requireOk(record(e)&&Object.keys(e).every(k=>['id','description','consistency','referenceNodeId'].includes(k)),'UNKNOWN_ENTITY_FIELD');requireOk(record(e)")
parser=rep(parser,"  requireOk(record(s)&&string(s.id","  requireOk(record(s)&&Object.keys(s).every(k=>['id','action','camera','audio','durationSeconds','entityIds','boundary','startFrame','endFrame'].includes(k)),'UNKNOWN_SHOT_FIELD');\n  requireOk(record(s)&&string(s.id")
write('src/agent/planner/workflowIntentParser.ts',parser)
a=s.index('const ratioCodes:');z=s.index('function canonical(')
resolver=s[a:z].replace('function chooseConfig(','export function chooseConfig(')
write('src/agent/planner/CapabilityResolver.ts',"import { variantsForNode, deriveRegistryConfig } from '../../ui/studio/flowModelRegistry';\nexport type Config=Record<string,string>;\n"+resolver)
a=s.index('function canonical(');z=s.index('export function compileVideoIntent')
prompt=s[a:z].replace('function canonical(','export function canonical(')
write('src/agent/planner/PromptCompiler.ts',"import { requireOk } from './workflowIntentParser';\n"+prompt)
head="""import { palette } from '../../ui/studio/model';
import { runtimeCapabilityMatrix } from '../../ui/studio/capabilities';
import { nodePortCatalog, portTypesCompatible } from '../../ui/studio/ports';
import type { FlowNode, FlowEdge } from '../../ui/studio/model';
import { buildRunModePlan, type RunReceipt } from '../../ui/studio/workflowRunMode';
import { parseVideoIntent, requireOk } from './workflowIntentParser';
import { chooseConfig, type Config } from './CapabilityResolver';
import { canonical } from './PromptCompiler';
export { parseVideoIntent } from './workflowIntentParser';
type PlanNode={alias:string;kind:string;title:string;config:Config;x:number;y:number};
type PlanEdge={source:string;sourceHandle:string;target:string;targetHandle:string};
"""
s=head+s[z:]
s=rep(s,"existing:FlowNode[]=[]){","existing:FlowNode[]=[],existingEdges:FlowEdge[]=[]){")
s=rep(s," const methods:string[]=[],clips:string[]=[];"," const methods:string[]=[],clips:string[]=[],generationDurations:number[]=[];")
s=rep(s,"   requireOk(n?.data.status==='success'&&r?.type==='image'&&r.projectId===projectId&&typeof r.mediaId==='string'&&/^[a-zA-Z0-9_-]{8,150}$/.test(r.mediaId),'UNVERIFIED_REFERENCE:'+e.id);","""   const receipt=n?.data.runReceipt as RunReceipt|undefined;
   const output=receipt?.outputs.image;
   const media=!Array.isArray(output)&&output?.type==='image'?output.value as {mediaId?:string;projectId?:string;provider?:string;type?:string}:undefined;
   requireOk(n?.data.status==='success'&&r?.type==='image'&&r.projectId===projectId&&typeof r.mediaId==='string'&&/^[a-zA-Z0-9_-]{8,150}$/.test(r.mediaId)
     &&media?.mediaId===r.mediaId&&media?.projectId===projectId&&media?.provider==='GOOGLE_FLOW'&&media?.type==='IMAGE'
     &&buildRunModePlan('continue',existing,existingEdges,projectId).reuse.includes(n!.id),'UNVERIFIED_REFERENCE:'+e.id);""")
s=rep(s,"   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');","""   requireOk(clips.length>0,'PREVIOUS_CLIP_REQUIRED');
   const prev=intent.shots[index-1];
   requireOk(generationDurations[index-1]===prev.durationSeconds,'CONTINUATION_AFTER_TRIM_UNSUPPORTED');
   requireOk(entities.filter(e=>e.consistency==='strict').every(e=>prev.entityIds.includes(e.id)),'CONTINUATION_NEW_STRICT_ENTITY_UNSUPPORTED');""")
s=rep(s,"  clips.push(a);methods.push(method);","  clips.push(a);methods.push(method);generationDurations.push(actual);")
s=rep(s," const names=new Set<string>(), refs=new Map<string,string>();"," const names=new Set<string>(), refs=new Map<string,string>();\n if(intent.shots.length===1)warnings.push('Single clip bypasses Stitch; output FPS and exact duration must be measured after generation.');")
write(p,s)
# Separate provider knowledge from the legacy compatibility function; live agent already uses modular context.
p='src/agent/directorKnowledge.ts';s=read(p)
s=s[:s.index("  return [\n    'You")]+"""  return [
    'CURRENT EXECUTABLE NODE CATALOG ('+nodes.length+' kinds, read from actual runtime):',
    ...nodes,
    'MODEL PROFILES FROM INSTALLED REGISTRY:', ...modelSummary,
    'Model availability and entitlement must be verified; never invent costs.',
  ].join('\\n');
}

/** Compatibility for callers that explicitly request the complete catalog. Not used in the live agent context. */
export function buildDirectorSystemPrompt(): string {
  return [composeDirectorContext('Tạo workflow video').systemPrompt, buildProviderKnowledge(),
    'Describe consistency constraints; never claim 100% perfect fidelity.'].join('\\n\\n');
}
"""
s=s.replace("export function buildDirectorSystemPrompt(): string {","export function buildProviderKnowledge(): string {",1)
s="import { composeDirectorContext } from './context/ContextComposer';\n"+s
write(p,s)
# Plan evidence includes current output identities and receipt, not transient preview URLs.
p='src/agent/FlowGraphAgentTools.ts';s=read(p)
s=rep(s,"  private graphIdentity(): string {","""  private planEvidenceIdentity(): string {
    return JSON.stringify({graph:this.graphIdentity(),evidence:this.ctx.getNodes().map(n=>({
      id:n.id,status:n.data.status,mediaId:n.data.result?.mediaId,projectId:n.data.result?.projectId,
      mediaType:n.data.result?.type,receipt:n.data.runReceipt,
    }))});
  }

  private graphIdentity(): string {""")
s=rep(s,"compileVideoIntent(args.intent,projectId,this.ctx.getNodes())","compileVideoIntent(args.intent,projectId,this.ctx.getNodes(),this.ctx.getEdges())")
s=rep(s,"this.directorPlan={id,graph:this.graphIdentity(),plan};","this.directorPlan={id,graph:this.planEvidenceIdentity(),plan};")
s=rep(s,"saved.graph!==this.graphIdentity()","saved.graph!==this.planEvidenceIdentity()")
s=rep(s,"return this.toolBuildWorkflow({mode:args.mode??'append',nodes:saved.plan.nodes,edges:saved.plan.edges});","""const mode=args.mode??'append';
        const old=this.ctx.getNodes();
        const offsetY=mode==='append'&&old.length?Math.max(...old.map(n=>n.position.y))+600:0;
        return this.toolBuildWorkflow({mode,nodes:saved.plan.nodes.map(n=>({...n,y:n.y+offsetY})),edges:saved.plan.edges},saved.graph);""")
s=rep(s,"  }): Promise<any> {\n    const inputNodes = args?.nodes;","  }, expectedPlanEvidence?:string): Promise<any> {\n    const inputNodes = args?.nodes;")
s=rep(s,"    const previousNodes = this.ctx.getNodes();\n    const previousEdges = this.ctx.getEdges();","    const previousNodes = this.ctx.getNodes();\n    const previousEdges = this.ctx.getEdges();\n    const originalIdentity=this.graphIdentity();")
s=rep(s,"      if(latestNodes.length!==previousNodes.length || latestEdges.length!==previousEdges.length","      if(this.graphIdentity()!==originalIdentity || latestNodes.length!==previousNodes.length || latestEdges.length!==previousEdges.length")
s=rep(s,"    this.ctx.onBeforeGraphMutation?.('build_workflow');","""    if(expectedPlanEvidence!==undefined&&expectedPlanEvidence!==this.planEvidenceIdentity())
      return {success:false,reason:'STALE_PLAN_EVIDENCE',message:'Media or graph changed before commit; replan.'};
    this.ctx.onBeforeGraphMutation?.('build_workflow');""")
write(p,s)
print('Split parser, capability resolver, prompt compiler; replaced legacy monolith; hardened plan evidence and continuation.')
