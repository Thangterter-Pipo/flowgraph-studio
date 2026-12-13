import type {ChatCompletionResponse} from './AgentClient';
import type {AgentStreamSnapshot} from './streamTypes';
import { redactSensitiveText } from '../shared/security';
type PartialCall={id:string;name:string;args:string;sortKey:number;order:number};
const MAX_BYTES=4*1024*1024;
const isRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
export async function parseChatSSE(
 body:ReadableStream<Uint8Array>,
 signal?:AbortSignal,
 onSnapshot?:(snapshot:AgentStreamSnapshot)=>void,
 onActivity?:()=>void,
):Promise<ChatCompletionResponse>{
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,buffer='',data:string[]=[],done=false,finish:string|undefined,content='';
 let usage:ChatCompletionResponse['usage'];
 const calls=new Map<number,PartialCall>();
 const indexToSlot=new Map<number,number>();
 const idToSlot=new Map<string,number>();
 let nextSlot=0,lastSlot=-1,maxSortKey=-1;
 function fail(code:string):never{throw Error('EVAL_SSE_'+code);}
 const event=()=>{
  if(!data.length)return;const raw=data.join('\n');data=[];
  if(done)fail('AFTER_DONE');
  if(raw.trim()==='[DONE]'){done=true;return;}
  let p:unknown;try{p=JSON.parse(raw);}catch{fail('INVALID_JSON');}
  if(isRecord(p)&&p.error){
   const detail=redactSensitiveText(isRecord(p.error)?String(p.error.message??p.error.code??''):String(p.error)).slice(0,400);
   throw Error(`EVAL_SSE_INVALID_EVENT: ${detail}`);
  }
  if(!isRecord(p)||!Array.isArray(p.choices))fail('INVALID_EVENT');
  const payload=p as Record<string,unknown>&{choices:unknown[]};
  if(isRecord(payload.usage)){const u=payload.usage;const hasAny=u.prompt_tokens!==undefined||u.completion_tokens!==undefined||u.total_tokens!==undefined;if(hasAny){const pt=u.prompt_tokens??0,ct=u.completion_tokens??0,tt=u.total_tokens??(Number(pt)+Number(ct));if(typeof pt==='number'&&typeof ct==='number'&&typeof tt==='number'&&[pt,ct,tt].every(n=>Number.isSafeInteger(n)&&n>=0))usage={promptTokens:pt,completionTokens:ct,totalTokens:tt};else fail('INVALID_USAGE');}}
  for(const choice of payload.choices){
   if(!isRecord(choice)||(choice.index!==undefined&&choice.index!==0))fail('UNSUPPORTED_CHOICE');
   const cObj=choice as Record<string,unknown>;
   const d:Record<string,unknown>=isRecord(cObj.delta)?cObj.delta:{};
   const finishStr=typeof cObj.finish_reason==='string'?cObj.finish_reason.trim().toLowerCase():'';
   const rawFinish=finishStr==='end_turn'?'stop':finishStr==='function_call'||finishStr==='tool_use'?'tool_calls':finishStr==='max_tokens'?'length':finishStr||undefined;
   const hasContent=d.content!=null&&d.content!=='';
   const hasTools=Array.isArray(d.tool_calls)&&d.tool_calls.length>0;
   if(finish){if(hasContent||hasTools||(rawFinish!=null&&rawFinish!==finish&&!(finish==='tool_calls'&&rawFinish==='stop')))fail('AFTER_FINISH');continue;}
   if(d.role!==undefined&&d.role!==null&&d.role!==''&&d.role!=='assistant')fail('ROLE');
   if(d.content!=null){if(typeof d.content!=='string')fail('CONTENT');content+=d.content;}
   if(d.tool_calls!==undefined&&d.tool_calls!==null){
    const toolCalls=d.tool_calls;
    if(!Array.isArray(toolCalls))return fail('TOOL_CALLS');
    for(const tc of toolCalls){
     if(!isRecord(tc))fail('TOOL_INDEX');
     if(tc.type!==undefined&&tc.type!==null&&tc.type!==''&&tc.type!=='function')fail('TOOL_INDEX');
     let explicitIdx:number|undefined;
     if(tc.index!==undefined&&tc.index!==null){
      const parsed=typeof tc.index==='string'&&/^-?\d+$/.test(tc.index.trim())?Number(tc.index.trim()):tc.index;
      if(!Number.isSafeInteger(parsed)||Number(parsed)<-1)fail('TOOL_INDEX');
      explicitIdx=Number(parsed)===-1?undefined:Number(parsed);
     }
     if(tc.function!==undefined&&tc.function!==null&&!isRecord(tc.function))fail('TOOL_FRAGMENT');
     const fn=isRecord(tc.function)?tc.function:undefined;
     const rawId=tc.id===undefined||tc.id===null?undefined:tc.id;
     if(rawId!==undefined&&typeof rawId!=='string')fail('TOOL_FRAGMENT');
     const rawName=fn?.name===undefined||fn?.name===null?undefined:fn.name;
     if(rawName!==undefined&&typeof rawName!=='string')fail('TOOL_FRAGMENT');
     let rawArgs:string|undefined;
     if(fn?.arguments!==undefined&&fn?.arguments!==null){
      if(typeof fn.arguments==='string')rawArgs=fn.arguments;
      else if(isRecord(fn.arguments))rawArgs=JSON.stringify(fn.arguments);
      else fail('TOOL_FRAGMENT');
     }
     const alloc=(sortKey:number)=>{if(calls.size>=40)fail('TOOL_INDEX');const s=nextSlot++;if(sortKey>maxSortKey)maxSortKey=sortKey;calls.set(s,{id:'',name:'',args:'',sortKey,order:s});return s;};
     const nextSort=()=>Math.max(nextSlot,maxSortKey+1);
     const startsNewCall=(existing:PartialCall|undefined)=>Boolean(
      existing&&(
       (rawId&&existing.id&&rawId!==existing.id&&(rawName||existing.name))
       ||(rawName&&existing.name&&existing.args.trim().endsWith('}')&&(rawName!==existing.name||Boolean(rawArgs?.trim().startsWith('{'))))
      )
     );
     let slot:number;
     if(rawId&&idToSlot.has(rawId)){
      slot=idToSlot.get(rawId)!;
     }else if(explicitIdx!==undefined){
      const existingSlot=indexToSlot.get(explicitIdx);
      const existing=existingSlot!==undefined?calls.get(existingSlot):undefined;
      if(existing!==undefined&&!startsNewCall(existing)){
       slot=existingSlot!;
      }else{
       slot=alloc(explicitIdx);
       indexToSlot.set(explicitIdx,slot);
      }
      if(rawId)idToSlot.set(rawId,slot);
     }else if(rawId){
      slot=alloc(nextSort());
      idToSlot.set(rawId,slot);
     }else{
      const prev=lastSlot>=0?calls.get(lastSlot):undefined;
      if(prev&&!startsNewCall(prev)){
       slot=lastSlot;
      }else{
       slot=alloc(nextSort());
      }
     }
     const x=calls.get(slot)!;
     const repeatedSameId=Boolean(rawId&&x.id===rawId);
     if(rawId&&!repeatedSameId){x.id+=rawId;idToSlot.set(x.id,slot);}
     if(rawName&&x.name!==rawName)x.name+=rawName;
     if(rawArgs!==undefined)x.args+=rawArgs;
     if(x.args.length>200000||x.id.length>160||x.name.length>96)fail('TOOL_LIMIT');
     lastSlot=slot;
    }
   }
   if(rawFinish!=null){if(!['stop','tool_calls','length'].includes(rawFinish))fail('FINISH_REASON');finish=rawFinish;}
  }
  const snapOrdered=[...calls.values()].sort((a,b)=>a.sortKey-b.sortKey||a.order-b.order);
  const prefix=content.trimStart().toLowerCase();
  const hidden=calls.size===0&&('[error]'.startsWith(prefix)||prefix.startsWith('[error]'));
  onSnapshot?.({text:hidden?'':content,tools:snapOrdered.map((x,index)=>({index,name:/^[a-zA-Z_][a-zA-Z0-9_]{0,95}$/.test(x.name)?x.name:'',argumentChars:x.args.length,fields:previewFields(x.args)}))});
 };
 const line=(s:string)=>{if(s===''){event();return;}if(s.startsWith(':'))return;const i=s.indexOf(':');const field=i<0?s:s.slice(0,i);let v=i<0?'':s.slice(i+1);if(v.startsWith(' '))v=v.slice(1);if(field==='data')data.push(v);};
 const flush=(eof=false)=>{for(;;){const m=/[\r\n]/.exec(buffer);if(!m)break;const i=m.index;if(!eof&&buffer[i]==='\r'&&i===buffer.length-1)break;const skip=buffer[i]==='\r'&&buffer[i+1]==='\n'?2:1;line(buffer.slice(0,i));buffer=buffer.slice(i+skip);}if(eof&&buffer){line(buffer);buffer='';}};
 let abortReject:(reason:Error)=>void=()=>{};
 const cancelled=new Promise<never>((_,reject)=>{abortReject=reject;});
 const abort=()=>abortReject(Error('EVAL_SSE_ABORTED'));
 signal?.addEventListener('abort',abort,{once:true});
 try{
  if(signal?.aborted)throw Error('EVAL_SSE_ABORTED');
  while(true){const next=await Promise.race([reader.read(),cancelled]);if(next.done)break;onActivity?.();bytes+=next.value.byteLength;if(bytes>MAX_BYTES)fail('BYTE_LIMIT');buffer+=decoder.decode(next.value,{stream:true});flush();}
  buffer+=decoder.decode();flush(true);if(data.length)event();
  // A valid terminal finish_reason is authoritative even when compatible
  // gateways omit [DONE]. [DONE] alone is also explicit termination.
  // Clean EOF without either marker is ambiguous: never execute a possibly
  // truncated tool sequence merely because its current arguments parse.
  if(signal?.aborted)fail('ABORTED');
  if(!finish){
   if(!done||(!content.trim()&&!calls.size))fail('INCOMPLETE');
   finish=calls.size?'tool_calls':'stop';
  }
  const ordered=[...calls.values()].sort((a,b)=>a.sortKey-b.sortKey||a.order-b.order);
  if(finish!=='length'){
   // Gemini OpenAI-compatible gateways often emit finish_reason="stop" with function calls.
   if(finish==='stop'&&ordered.length>0)finish='tool_calls';
   if((finish==='tool_calls')!==(ordered.length>0))fail('FINISH_MISMATCH');
   const ids=new Set<string>();
   for(const [i,x] of ordered.entries()){
    if(!x.id){let n=i;while(ids.has('call_'+n))n++;x.id='call_'+n;}
    if(!/^[\w.:/+=-]+$/.test(x.id)||ids.has(x.id)||!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(x.name))fail('TOOL_IDENTITY');
    ids.add(x.id);
    const argsText=x.args.trim()===''?'{}':x.args;
    x.args=argsText;
    try{const a=JSON.parse(argsText);if(!a||typeof a!=='object'||Array.isArray(a))fail('TOOL_ARGUMENTS');}catch{fail('TOOL_ARGUMENTS');}
   }
  }
  return {message:{role:'assistant',content:content||null,...(ordered.length?{tool_calls:ordered.map((x)=>({id:x.id,type:'function' as const,function:{name:x.name,arguments:x.args}}))}:{})},finishReason:finish,...(usage?{usage}:{})};
 }finally{signal?.removeEventListener('abort',abort);void reader.cancel().catch(()=>{});reader.releaseLock();}
}

// Partial JSON is not executable. Only preview safe structural keys from a
// complete object, never raw prompts, credentials, URLs or arbitrary strings.
function previewFields(args:string):Record<string,unknown>{
 try{
  const o:unknown=JSON.parse(args);if(!isRecord(o))return {};
  const out:Record<string,unknown>={};
  const cfg=isRecord(o.config)?o.config:undefined;
  for(const k of ['kind','mode','nodeId','sourceNodeId','targetNodeId','sourceHandle','targetHandle','resolution','duration','aspectRatio','model','batchCount','estimatedCredits']){
   const v=o[k]??cfg?.[k];
   if(typeof v==='number'&&Number.isFinite(v)||typeof v==='boolean')out[k]=v;
   else if(typeof v==='string'&&/^[\w .:-]{1,80}$/.test(v)&&!/(?:sk-|bearer|token|secret|password|api.?key)/i.test(v)&&!['model','nodeId','sourceNodeId','targetNodeId'].includes(k))out[k]=v;
  }
  if(Array.isArray(o.nodes))out.nodeCount=o.nodes.length;
  if(Array.isArray(o.edges))out.edgeCount=o.edges.length;
  return out;
 }catch{return {};}
}

export function assertSafeGatewayEndpoint(url:string,errorCode='AI_STREAM_ENDPOINT_INVALID'):void{
 let endpoint:URL;
 try{endpoint=new URL(url);}catch{throw Error(errorCode);}
 const isLocalHttp=endpoint.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
 if(endpoint.username||endpoint.password||endpoint.hash||endpoint.search||!(endpoint.protocol==='https:'||isLocalHttp)){
  throw Error(errorCode);
 }
}

export const DIRECTOR_STREAM_IDLE_TIMEOUT_MS = 180_000;
export const DIRECTOR_STREAM_MAX_TOTAL_MS = 600_000;

/** A Studio extension page already has gateway host permission. Fetch directly
 * so abort cancels the HTTP body itself (not only a message bridge callback).
 * No automatic retry after any response has been accepted. */
export async function fetchDirectorStream(
 url:string,
 headers:Record<string,string>,
 payload:Record<string,unknown>,
 signal:AbortSignal|undefined,
 onSnapshot:(snapshot:AgentStreamSnapshot)=>void,
 timeouts?:{idleMs?:number;maxTotalMs?:number},
):Promise<string>{
 assertSafeGatewayEndpoint(url,'AI_STREAM_ENDPOINT_INVALID');
 const idleMs = timeouts?.idleMs ?? DIRECTOR_STREAM_IDLE_TIMEOUT_MS;
 const maxTotalMs = timeouts?.maxTotalMs ?? DIRECTOR_STREAM_MAX_TOTAL_MS;
 const controller=new AbortController();
 let timeoutReason:'idle'|'total'|null=null;
 const abort=()=>controller.abort();
 signal?.addEventListener('abort',abort,{once:true});
 if(signal?.aborted)abort();
 let idleTimer:ReturnType<typeof setTimeout>|undefined;
 const resetIdle=()=>{
  if(idleTimer!==undefined)clearTimeout(idleTimer);
  idleTimer=setTimeout(()=>{timeoutReason='idle';abort();},idleMs);
 };
 resetIdle();
 const totalTimer=setTimeout(()=>{timeoutReason='total';abort();},maxTotalMs);
 try{
  const res=await fetch(url,{method:'POST',redirect:'error',headers:{...headers,Accept:'text/event-stream, application/json'},body:JSON.stringify({...payload,stream:true,stream_options:{include_usage:true}}),signal:controller.signal});
  resetIdle();
  if(!res.ok){
   const rawErr=redactSensitiveText(await res.text().catch(()=>''));
   const safeBody=rawErr.slice(0,1200);
   const isQuota=/429|rate.?limit|quota|resource_exhausted/i.test(safeBody);
   const resetMatch=safeBody.match(/reset\s+after\s+(\d+\s*[smh])/i);
   const hint=isQuota?` (chạm giới hạn tốc độ/quota${resetMatch?`, thử lại sau ${resetMatch[1]}`:''})`:'';
   const e=Error(`AI Gateway error HTTP ${res.status}${hint}`) as Error&{status?:number;responseText?:string;retryAfterMs?:number};
   const retryAfter=res.headers.get('Retry-After');
   if(retryAfter&&/^\d+(?:\.\d+)?$/.test(retryAfter))e.retryAfterMs=Math.min(40_000,Number(retryAfter)*1000);
   e.status=res.status;e.responseText=safeBody;throw e;
  }
  const ct=res.headers.get('content-type')?.toLowerCase()??'';
  if(ct.includes('text/event-stream')){
   if(!res.body)throw Error('AI_STREAM_EMPTY_BODY');
   const result=await parseChatSSE(res.body,controller.signal,onSnapshot,resetIdle);
   return JSON.stringify({choices:[{message:result.message,finish_reason:result.finishReason}],usage:result.usage?{prompt_tokens:result.usage.promptTokens,completion_tokens:result.usage.completionTokens,total_tokens:result.usage.totalTokens}:undefined});
  }
  // Some compatible gateways ignore stream=true and send a single JSON body.
  if(!ct.includes('application/json'))throw Error('AI_STREAM_UNSUPPORTED_CONTENT_TYPE');
  return await res.text();
 }catch(err){
  if(timeoutReason==='idle'&&!signal?.aborted){
   const secs=Math.max(1,Math.round(idleMs/1000));
   throw Error(`AI_STREAM_TIMEOUT: AI Gateway không phản hồi thêm dữ liệu trong ${secs} giây. Hãy thử gửi lại hoặc chọn model nhanh hơn.`);
  }
  if(timeoutReason==='total'&&!signal?.aborted){
   const mins=Math.max(1,Math.round(maxTotalMs/60000));
   throw Error(`AI_STREAM_TIMEOUT: Phản hồi AI vượt quá giới hạn tối đa ${mins} phút. Hãy chia nhỏ yêu cầu hoặc thử lại.`);
  }
  throw err;
 }finally{
  if(idleTimer!==undefined)clearTimeout(idleTimer);
  clearTimeout(totalTimer);
  signal?.removeEventListener('abort',abort);
 }
}
