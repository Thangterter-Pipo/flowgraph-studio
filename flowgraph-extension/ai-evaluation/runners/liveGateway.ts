import {AgentClient} from '../../src/agent/AgentClient';
import {createStreamingGateway} from './streamGateway';
import type {Gateway} from '../types';
export function liveGatewayFromEnvironment(env:NodeJS.ProcessEnv=process.env):{gateway:Gateway;secret:string}{
 if(env.EVAL_ALLOW_LIVE!=='1')throw Error('EVAL_LIVE_EXPLICIT_OPT_IN_REQUIRED');
 const baseUrl=env.EVAL_GATEWAY_URL?.trim(),token=env.EVAL_GATEWAY_TOKEN?.trim(),model=env.EVAL_MODEL?.trim();
 if(!baseUrl||!token||!model)throw Error('EVAL_LIVE_CONFIG_REQUIRED');
 const url=new URL(baseUrl);
 if(url.username||url.password||url.search||url.hash||!(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw Error('EVAL_LIVE_ENDPOINT_INVALID');
 // Bind before the evaluation runner installs its temporary spy.
 // Never consult real Studio settings from the isolated Node harness.
 if(typeof window!=='undefined'||typeof chrome!=='undefined')throw Error('EVAL_LIVE_REQUIRES_NODE');
 if(env.EVAL_GATEWAY_STREAM==='1')return {gateway:createStreamingGateway({baseUrl,token,model}),secret:token};
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 let client:AgentClient;
 try{
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null},configurable:true,writable:true});
  client=new AgentClient({baseUrl,token,model});
 }finally{
  if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);
  else Reflect.deleteProperty(globalThis,'localStorage');
 }
 return {gateway:client.chat.bind(client),secret:token};
}
