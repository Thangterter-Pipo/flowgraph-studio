import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {canonical} from '../evaluators/schema';
import type {Gateway} from '../types';
import type {ChatCompletionResponse} from '../../src/agent/AgentClient';
export type CassetteSource='mock'|'live-api'|'http-fixture';
type Entry={requestHash:string;response:ChatCompletionResponse};
type Payload={version:1;scenarioId:string;source:CassetteSource;entries:Entry[]};
export type Cassette=Payload&{sha256:string};
const hash=(v:unknown)=>createHash('sha256').update(canonical(JSON.parse(JSON.stringify(v)))).digest('hex');
const validId=(v:string)=>/^[a-z0-9-]{1,80}$/.test(v);
export const requestHash=(messages:Parameters<Gateway>[0],tools:Parameters<Gateway>[1])=>hash({messages,tools});
const MAX_BYTES=4*1024*1024;
function safeResponse(raw:ChatCompletionResponse,secret?:string):ChatCompletionResponse{
 if(raw?.message?.role!=='assistant')throw Error('CASSETTE_INVALID_RESPONSE');
 const m=raw.message;
 if(m.content!=null&&typeof m.content!=='string')throw Error('CASSETTE_TEXT_ONLY');
 if(m.tool_calls!==undefined&&(!Array.isArray(m.tool_calls)||m.tool_calls.length>40))throw Error('CASSETTE_INVALID_CALLS');
 const calls=m.tool_calls?.map(c=>{
  if(c.type!=='function'||typeof c.id!=='string'||c.id.length>160||!/^\w[\w.-]*$/.test(c.id)||typeof c.function?.name!=='string'||!/^[a-zA-Z_][a-zA-Z0-9_]{0,95}$/.test(c.function.name)||typeof c.function.arguments!=='string'||c.function.arguments.length>200000)throw Error('CASSETTE_INVALID_CALL');
  return {id:c.id,type:'function' as const,function:{name:c.function.name,arguments:c.function.arguments}};
 });
 const u=raw.usage,usage=u&&[u.promptTokens,u.completionTokens,u.totalTokens].every(n=>Number.isSafeInteger(n)&&Number(n)>=0)?{promptTokens:u.promptTokens,completionTokens:u.completionTokens,totalTokens:u.totalTokens}:undefined;
 const out:ChatCompletionResponse={message:{role:'assistant',content:m.content??null,...(calls?.length?{tool_calls:calls}:{})},...(typeof raw.finishReason==='string'?{finishReason:raw.finishReason}:{}),...(usage?{usage}:{})};
 const text=JSON.stringify(out);
 if(Buffer.byteLength(text)>512*1024)throw Error('CASSETTE_RESPONSE_TOO_LARGE');
 // Only synthetic benchmark conversations. Never serialize request messages,
 // headers, gateway credentials, arbitrary metadata or raw error payloads.
 if((secret&&text.includes(secret))||/Bearer\s|sk-[A-Za-z0-9_-]{12,}|data:(?:image|audio)\/|-----BEGIN [A-Z ]*PRIVATE KEY/i.test(text))throw Error('CASSETTE_SENSITIVE_RESPONSE');
 return JSON.parse(text);
}
export function createRecorder(scenarioId:string,source:CassetteSource,base:Gateway,secret?:string){
 if(!validId(scenarioId))throw Error('CASSETTE_INVALID_SCENARIO');
 const entries:Entry[]=[];
 const gateway:Gateway=async(messages,tools,signal)=>{
  if(signal?.aborted)throw Error('CASSETTE_ABORTED');
  if(entries.length>=300)throw Error('CASSETTE_LIMIT');
  const request=requestHash(messages,tools);
  const response=safeResponse(await base(messages,tools,signal),secret);
  if(signal?.aborted)throw Error('CASSETTE_ABORTED');
  entries.push({requestHash:request,response:structuredClone(response)});
  return structuredClone(response);
 };
 return {gateway,finish:():Cassette=>{const payload:Payload={version:1,scenarioId,source,entries:structuredClone(entries)};if(!entries.length)throw Error('CASSETTE_EMPTY');return {...payload,sha256:hash(payload)};}};
}
export function parseCassette(value:unknown,scenarioId:string):Cassette{
 const c=value as Cassette;
 if(!c||c.version!==1||c.scenarioId!==scenarioId||!validId(scenarioId)||!['mock','live-api','http-fixture'].includes(c.source)||!Array.isArray(c.entries)||c.entries.length<1||c.entries.length>300||!/^\w{64}$/.test(c.sha256))throw Error('CASSETTE_INVALID');
 const payload:Payload={version:1,scenarioId:c.scenarioId,source:c.source,entries:c.entries};
 if(hash(payload)!==c.sha256)throw Error('CASSETTE_INTEGRITY_MISMATCH');
 for(const entry of c.entries){if(!/^[0-9a-f]{64}$/.test(entry.requestHash))throw Error('CASSETTE_INVALID_REQUEST');if(canonical(safeResponse(entry.response))!==canonical(entry.response))throw Error('CASSETTE_UNSAFE_RESPONSE');}
 return structuredClone(c);
}
export function createReplay(value:unknown,scenarioId:string){
 const c=parseCassette(value,scenarioId);let cursor=0,mismatch=false;
 const gateway:Gateway=async(messages,tools,signal)=>{
  if(signal?.aborted)throw Error('CASSETTE_ABORTED');
  const entry=c.entries[cursor];
  if(!entry||entry.requestHash!==requestHash(messages,tools)){mismatch=true;throw Error(entry?'CASSETTE_REQUEST_MISMATCH':'CASSETTE_EXHAUSTED');}
  cursor++;return structuredClone(entry.response);
 };
 return {gateway,source:c.source,assertComplete(){if(mismatch||cursor!==c.entries.length)throw Error('CASSETTE_INCOMPLETE');},used:()=>cursor};
}
export function loadCassette(directory:string,id:string):Cassette{
 if(!validId(id))throw Error('CASSETTE_INVALID_SCENARIO');
 const file=path.join(directory,id+'.json');if(fs.statSync(file).size>MAX_BYTES)throw Error('CASSETTE_TOO_LARGE');
 return parseCassette(JSON.parse(fs.readFileSync(file,'utf8')),id);
}
export function saveCassette(directory:string,c:Cassette,overwrite=false){
 parseCassette(c,c.scenarioId);const serialized=JSON.stringify(c,null,2);
 if(Buffer.byteLength(serialized)>MAX_BYTES)throw Error('CASSETTE_TOO_LARGE');
 fs.mkdirSync(directory,{recursive:true});
 const filename=path.join(directory,c.scenarioId+'.json');
 fs.writeFileSync(filename,serialized,{flag:overwrite?'w':'wx',encoding:'utf8'});return filename;
}
