import {describe,it,expect} from 'vitest';
import {createServer} from 'node:http';
import {createStreamingGateway,parseChatSSE} from '../../ai-evaluation/runners/streamGateway';
import {liveGatewayFromEnvironment} from '../../ai-evaluation/runners/liveGateway';
import {scenarios} from '../../ai-evaluation/scenarios';
import {runScenario} from '../../ai-evaluation/runners/runScenario';
import type {ChatCompletionResponse} from '../../src/agent/AgentClient';
import {createReplay,createRecorder} from '../../ai-evaluation/runners/cassette';
const enc=new TextEncoder();
const event=(delta:unknown,finish_reason:unknown=null)=>'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\r\n\r\n';
const usage='data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":7,"total_tokens":18}}\r\n\r\n';
const done='data: [DONE]\r\n\r\n';
function stream(s:string){const bytes=enc.encode(s);return new ReadableStream<Uint8Array>({start(c){for(let i=0;i<bytes.length;i++)c.enqueue(bytes.slice(i,i+1));c.close();}});}
function wire(response:ChatCompletionResponse){
 let out=': heartbeat\r\n\r\n'+event({role:'assistant'});
 if(response.message.content){for(const c of Array.from(String(response.message.content)))out+=event({content:c});}
 for(const [index,c] of (response.message.tool_calls??[]).entries()){
  out+=event({tool_calls:[{index,id:c.id,type:'function',function:{name:c.function.name.slice(0,3),arguments:''}}]});
  out+=event({tool_calls:[{index,function:{name:c.function.name.slice(3)}}]});
  for(let i=0;i<c.function.arguments.length;i+=3)out+=event({tool_calls:[{index,function:{arguments:c.function.arguments.slice(i,i+3)}}]});
 }
 return out+event({},response.finishReason??'stop')+usage+done;
}
describe('Evaluation SSE gateway integration',()=>{
 it('assembles interleaved calls and UTF-8 across byte-split CRLF frames',async()=>{
  const input=event({content:'Tiếng Việt'})+event({tool_calls:[{index:1,id:'b',type:'function',function:{name:'validate_',arguments:'{'}},{index:0,id:'a',type:'function',function:{name:'get_',arguments:'{'}}]})+event({tool_calls:[{index:0,function:{name:'current_graph',arguments:'}'}},{index:1,function:{name:'graph',arguments:'}'}}]})+event({},'tool_calls')+usage+done;
  const r=await parseChatSSE(stream(input));expect(r.message.content).toBe('Tiếng Việt');expect(r.message.tool_calls?.map(x=>[x.id,x.function.name,x.function.arguments])).toEqual([['a','get_current_graph','{}'],['b','validate_graph','{}']]);expect(r.usage?.totalTokens).toBe(18);
 });
 it.each([['missing terminal marker',event({content:'truncated'}),'INCOMPLETE'],['malformed JSON','data: {broken}\n\n'+done,'INVALID_JSON'],['incomplete args',event({tool_calls:[{index:0,id:'a',function:{name:'add_node',arguments:'{"kind":'}}]})+event({},'tool_calls')+done,'TOOL_ARGUMENTS'],['after done',event({},'stop')+done+event({content:'late'}),'AFTER_DONE']])('fails closed: %s',async(_,payload,error)=>{await expect(parseChatSSE(stream(payload))).rejects.toThrow(error);});
 it('accepts explicit finish_reason with clean EOF and missing DONE',async()=>{
  const r=await parseChatSSE(stream(event({content:'Complete'})+event({},'stop')+usage));
  expect(r.message.content).toBe('Complete');expect(r.finishReason).toBe('stop');expect(r.usage?.totalTokens).toBe(18);
  const tool=await parseChatSSE(stream(event({tool_calls:[{index:0,id:'a',function:{name:'get_current_graph',arguments:'{}'}}]})+event({},'tool_calls')));
  expect(tool.finishReason).toBe('tool_calls');expect(tool.message.tool_calls?.[0].function.arguments).toBe('{}');
 });
 it('accepts DONE-only with complete text or validated tool calls',async()=>{
  expect((await parseChatSSE(stream(event({content:'Complete'})+done))).finishReason).toBe('stop');
  expect((await parseChatSSE(stream(event({tool_calls:[{index:0,id:'a',function:{name:'get_current_graph',arguments:'{}'}}]})+done))).finishReason).toBe('tool_calls');
 });
 it.each([
  ['unmarked EOF with valid args',event({tool_calls:[{index:0,id:'a',function:{name:'get_current_graph',arguments:'{}'}}]}),'INCOMPLETE'],
  ['DONE-only with unfinished args',event({tool_calls:[{index:0,id:'a',function:{name:'get_current_graph',arguments:'{'}}]})+done,'TOOL_ARGUMENTS'],
  ['finish-only with unfinished args',event({tool_calls:[{index:0,id:'a',function:{name:'get_current_graph',arguments:'{'}}]})+event({},'tool_calls'),'TOOL_ARGUMENTS'],
  ['empty DONE',done,'INCOMPLETE'],
  ['after finish',event({content:'complete'},'stop')+event({content:'late'}),'AFTER_FINISH']
 ])('rejects %s',async(_,payload,error)=>{await expect(parseChatSSE(stream(payload))).rejects.toThrow(error);});
 it('aborts a stalled stream',async()=>{const controller=new AbortController();const pending=parseChatSSE(new ReadableStream<Uint8Array>({start(c){c.enqueue(enc.encode('data: '));}}),controller.signal);controller.abort();await expect(pending).rejects.toThrow('ABORTED');});
 it('runs actual tool loop over fragmented local HTTP SSE, records and replays without extra HTTP',async()=>{
  const scenario=scenarios[1],fixture=scenario.mock();let requests=0;
  const server=createServer(async(req,res)=>{try{let text='';for await(const x of req)text+=x;const p=JSON.parse(text);if(req.url!=='/v1/chat/completions'||req.headers.authorization!=='Bearer sse-local-fixture'||p.stream!==true){res.writeHead(400);res.end();return;}requests++;const r=await fixture(p.messages,p.tools??[]);res.writeHead(200,{'Content-Type':'text/event-stream'});const bytes=enc.encode(wire(r));for(let i=0;i<bytes.length;i+=11)res.write(bytes.slice(i,i+11));res.end();}catch{res.destroy();}});
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve());});
  let cassette:ReturnType<ReturnType<typeof createRecorder>['finish']>;
  try{
   const addr=server.address();if(!addr||typeof addr==='string')throw Error('no fixture address');
   const live=liveGatewayFromEnvironment({EVAL_ALLOW_LIVE:'1',EVAL_GATEWAY_STREAM:'1',EVAL_GATEWAY_URL:'http://127.0.0.1:'+addr.port+'/v1',EVAL_GATEWAY_TOKEN:'sse-local-fixture',EVAL_MODEL:'fixture'});
   const rec=createRecorder(scenario.id,'http-fixture',live.gateway,live.secret);
   const r=await runScenario(scenario,{mode:'live-api',gateway:rec.gateway});expect(r.score.checks.filter(x=>!x.ok)).toEqual([]);expect(r.metrics.toolCalls).toBe(5);expect(r.metrics.totalTokens).toBe(108);expect(r.evidence.renderDispatches).toBe(0);expect(r.trace?.steps.some(x=>x.type==='tool_call')).toBe(true);cassette=rec.finish();
  }finally{await new Promise<void>((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});}
  const replay=createReplay(cassette!,scenario.id),r=await runScenario(scenario,{mode:'replay',gateway:replay.gateway});replay.assertComplete();expect(r.score.passed).toBe(true);expect(r.metrics.totalTokens).toBe(108);expect(r.metrics.usageSource).toBe('recorded');expect(requests).toBe(6);
 },15000);
 it('never dispatches a truncated tool call (finish length)',async()=>{
  const s=scenarios[0];const invalid=await parseChatSSE(stream(event({tool_calls:[{index:0,id:'a',function:{name:'add_node',arguments:'{"kind":'}}]})+event({},'length')+done));
  const r=await runScenario(s,{mode:'live-api',gateway:async()=>invalid});expect(r.score.passed).toBe(false);expect(r.metrics.toolCalls).toBe(0);
 });
 it('rejects a non-SSE gateway response',async()=>{
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{const addr=server.address();if(!addr||typeof addr==='string')throw Error('no address');await expect(createStreamingGateway({baseUrl:'http://127.0.0.1:'+addr.port,token:'fixture',model:'fixture'})([],[])).rejects.toThrow('HTTP_OR_CONTENT_TYPE');}
  finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});}
 });
});
