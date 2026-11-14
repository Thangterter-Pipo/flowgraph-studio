import type {AgentStep} from '../../src/agent/types';
import type {Graph,EvaluationTrace} from '../types';
import {createHash} from 'node:crypto';
import {canonical} from '../evaluators/schema';
const sensitive=/token|api.?key|secret|authorization|password|cookie|credential|url|mediaId/i;
function scrub(v:unknown,depth=0):unknown{
 if(depth>6)return '[depth limit]';
 if(typeof v==='string')return /Bearer\s|sk-[\w-]{12,}|data:(image|audio)\/|https?:\/\//i.test(v)?'[redacted]':v.slice(0,2000);
 if(Array.isArray(v))return v.slice(0,100).map(x=>scrub(x,depth+1));
 if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).slice(0,100).map(([k,x])=>[k,sensitive.test(k)?'[redacted]':scrub(x,depth+1)]));
 return v;
}
export function publicGraph(g:Graph,details:boolean){
 return {nodes:g.nodes.map(n=>({id:n.id,kind:n.data.kind,config:details?scrub(n.data.config):Object.fromEntries(Object.keys(n.data.config).map(k=>[k,'[withheld]']))})),edges:g.edges.map(e=>({source:e.source,target:e.target,sourceHandle:e.sourceHandle,targetHandle:e.targetHandle}))};
}
export function traceStep(step:AgentStep,ms:number,turn:number,details:boolean):EvaluationTrace['steps'][number]|undefined{
 if(!['tool_call','tool_result','error','success','approval_required','render_started'].includes(step.type))return;
 const r=step.toolResult as Record<string,unknown>|undefined;
 const result=r&&Object.fromEntries(Object.entries(r).filter(([k])=>['success','valid','approved','approvalCompleted','error','requiresApproval','nodeCount','edgeCount','totalKinds','errors','warnings'].includes(k)).map(([k,v])=>[k,k==='errors'||k==='warnings'?Array.isArray(v)?v.length:undefined:typeof v==='boolean'||typeof v==='number'?v:details?scrub(v):'[withheld]']));
 return {turn,ms:Math.round(ms*100)/100,type:step.type,tool:step.toolName??null,...(step.type==='tool_call'?{args:details?scrub(step.toolArgs):'[withheld for live-origin evidence]'}:{}),...(result?{result}:{}),...(step.type==='error'?{error:true}:{})};
}
export function responseDigest(value:import('../../src/agent/AgentClient').ChatCompletionResponse){
 const m=value.message,u=value.usage;
 const normalized={message:{role:m.role,content:m.content??null,...(m.tool_calls?.length?{tool_calls:m.tool_calls.map(c=>({id:c.id,type:c.type,function:{name:c.function.name,arguments:c.function.arguments}}))}:{})},...(typeof value.finishReason==='string'?{finishReason:value.finishReason}:{}),...(u&&[u.promptTokens,u.completionTokens,u.totalTokens].every(n=>Number.isSafeInteger(n)&&Number(n)>=0)?{usage:{promptTokens:u.promptTokens,completionTokens:u.completionTokens,totalTokens:u.totalTokens}}:{})};
 return createHash('sha256').update(canonical(JSON.parse(JSON.stringify(normalized)))).digest('hex');
}
