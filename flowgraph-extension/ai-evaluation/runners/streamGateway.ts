import {parseChatSSE} from '../../src/agent/directorStreaming';
export {parseChatSSE};
import type {Gateway} from '../types';
export function createStreamingGateway(config:{baseUrl:string;token:string;model:string}):Gateway{
 return async(messages,tools,signal)=>{
  const res=await fetch(config.baseUrl.replace(/\/$/,'')+'/chat/completions',{method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({model:config.model,messages,tools:tools.length?tools:undefined,tool_choice:tools.length?'auto':undefined,temperature:0.65,stream:true,stream_options:{include_usage:true}})});
  if(!res.ok||!res.body||!res.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')){void res.body?.cancel().catch(()=>{});throw Error('EVAL_SSE_HTTP_OR_CONTENT_TYPE');}
  return parseChatSSE(res.body,signal);
 };
}
