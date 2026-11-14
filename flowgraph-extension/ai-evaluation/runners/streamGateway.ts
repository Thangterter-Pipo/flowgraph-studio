import type {ChatCompletionResponse} from '../../src/agent/AgentClient';
import type {Gateway} from '../types';
type PartialCall={id:string;name:string;args:string};
const MAX_BYTES=4*1024*1024;
export async function parseChatSSE(body:ReadableStream<Uint8Array>,signal?:AbortSignal):Promise<ChatCompletionResponse>{
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,buffer='',data:string[]=[],done=false,finish:string|undefined,content='';
 let usage:ChatCompletionResponse['usage'];
 const calls=new Map<number,PartialCall>();
 const fail=(code:string):never=>{throw Error('EVAL_SSE_'+code);};
 const event=()=>{
  if(!data.length)return;const raw=data.join('\n');data=[];
  if(done)fail('AFTER_DONE');
  if(raw.trim()==='[DONE]'){done=true;return;}
  let p:any;try{p=JSON.parse(raw);}catch{fail('INVALID_JSON');}
  if(!p||typeof p!=='object'||p.error||!Array.isArray(p.choices))fail('INVALID_EVENT');
  if(p.usage){const u=p.usage;const v=[u.prompt_tokens,u.completion_tokens,u.total_tokens];if(v.every(n=>Number.isSafeInteger(n)&&n>=0))usage={promptTokens:v[0],completionTokens:v[1],totalTokens:v[2]};else fail('INVALID_USAGE');}
  for(const choice of p.choices){
   if(choice.index!==0)fail('UNSUPPORTED_CHOICE');
   if(finish)fail('AFTER_FINISH');
   const d=choice.delta??{};
   if(d.role!==undefined&&d.role!=='assistant')fail('ROLE');
   if(d.content!=null){if(typeof d.content!=='string')fail('CONTENT');content+=d.content;}
   if(d.tool_calls!==undefined){
    if(!Array.isArray(d.tool_calls))fail('TOOL_CALLS');
    for(const c of d.tool_calls){
     if(!Number.isSafeInteger(c.index)||c.index<0||c.index>=40||(c.type!==undefined&&c.type!=='function'))fail('TOOL_INDEX');
     const x=calls.get(c.index)??{id:'',name:'',args:''};
     for(const [key,v] of [['id',c.id],['name',c.function?.name],['args',c.function?.arguments]] as const){if(v!==undefined){if(typeof v!=='string')fail('TOOL_FRAGMENT');x[key]+=v;}}
     if(x.args.length>200000||x.id.length>160||x.name.length>96)fail('TOOL_LIMIT');
     calls.set(c.index,x);
    }
   }
   if(choice.finish_reason!=null){if(!['stop','tool_calls','length'].includes(choice.finish_reason))fail('FINISH_REASON');finish=choice.finish_reason;}
  }
 };
 const line=(s:string)=>{if(s===''){event();return;}if(s.startsWith(':'))return;const i=s.indexOf(':');const field=i<0?s:s.slice(0,i);let v=i<0?'':s.slice(i+1);if(v.startsWith(' '))v=v.slice(1);if(field==='data')data.push(v);};
 const flush=(eof=false)=>{for(;;){const m=/[\r\n]/.exec(buffer);if(!m)break;const i=m.index;if(!eof&&buffer[i]==='\r'&&i===buffer.length-1)break;const skip=buffer[i]==='\r'&&buffer[i+1]==='\n'?2:1;line(buffer.slice(0,i));buffer=buffer.slice(i+skip);}if(eof&&buffer){line(buffer);buffer='';}};
 let abortReject:(reason:Error)=>void=()=>{};
 const cancelled=new Promise<never>((_,reject)=>{abortReject=reject;});
 const abort=()=>abortReject(Error('EVAL_SSE_ABORTED'));
 signal?.addEventListener('abort',abort,{once:true});
 try{
  if(signal?.aborted)throw Error('EVAL_SSE_ABORTED');
  while(true){const next=await Promise.race([reader.read(),cancelled]);if(next.done)break;bytes+=next.value.byteLength;if(bytes>MAX_BYTES)fail('BYTE_LIMIT');buffer+=decoder.decode(next.value,{stream:true});flush();}
  buffer+=decoder.decode();flush(true);if(data.length)event();
  if(!done||!finish)fail('INCOMPLETE');
  const ordered=[...calls].sort(([a],[b])=>a-b);
  if(finish!=='length'){
   if((finish==='tool_calls')!==(ordered.length>0))fail('FINISH_MISMATCH');
   const ids=new Set<string>();
   for(const [i,x] of ordered){if(i!==ids.size||!/^[\w.-]+$/.test(x.id)||ids.has(x.id)||!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(x.name))fail('TOOL_IDENTITY');ids.add(x.id);try{const a=JSON.parse(x.args);if(!a||typeof a!=='object'||Array.isArray(a))fail('TOOL_ARGUMENTS');}catch{fail('TOOL_ARGUMENTS');}}
  }
  return {message:{role:'assistant',content:content||null,...(ordered.length?{tool_calls:ordered.map(([,x])=>({id:x.id,type:'function' as const,function:{name:x.name,arguments:x.args}}))}:{})},finishReason:finish,...(usage?{usage}:{})};
 }finally{signal?.removeEventListener('abort',abort);void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function createStreamingGateway(config:{baseUrl:string;token:string;model:string}):Gateway{
 return async(messages,tools,signal)=>{
  const res=await fetch(config.baseUrl.replace(/\/$/,'')+'/chat/completions',{method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({model:config.model,messages,tools:tools.length?tools:undefined,tool_choice:tools.length?'auto':undefined,temperature:0.65,stream:true,stream_options:{include_usage:true}})});
  if(!res.ok||!res.body||!res.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')){void res.body?.cancel().catch(()=>{});throw Error('EVAL_SSE_HTTP_OR_CONTENT_TYPE');}
  return parseChatSSE(res.body,signal);
 };
}
