import {afterAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {scenarios} from '../../ai-evaluation/scenarios';
import {filmProductionScenarios} from '../../ai-evaluation/scenarios/filmProduction';
import {runScenario} from '../../ai-evaluation/runners/runScenario';
import {createRecorder,createReplay,loadCassette,saveCassette} from '../../ai-evaluation/runners/cassette';
import {liveGatewayFromEnvironment} from '../../ai-evaluation/runners/liveGateway';
import {score} from '../../ai-evaluation/evaluators/score';
import {writeBenchmarkReport} from '../../ai-evaluation/reports/reporter';
import type {EvaluationResult,Gateway} from '../../ai-evaluation/types';

const suite=[...scenarios,...filmProductionScenarios];
const cli=process.env.EVAL_PHASE3_RUN==='1';
const mode=cli?process.env.EVAL_PHASE3_MODE??'mock':'mock';
const record=cli&&process.env.EVAL_PHASE3_RECORD==='1';
const directory=process.env.EVAL_PHASE3_CASSETTES??'evidence/ai-evaluation/cassettes/mock';
const results:EvaluationResult[]=[];
const reportMode=mode==='live'?'live-api':mode==='replay'?'replay':'mock';
if(!['mock','replay','live'].includes(mode))throw Error('EVAL_INVALID_MODE');
describe('AI evaluation mode / six benchmarks',()=>{
 it.each(suite)('benchmark $id',async s=>{
  const config=mode==='live'?liveGatewayFromEnvironment():undefined;
  const replay=mode==='replay'?createReplay(loadCassette(directory,s.id),s.id):undefined;
  const recorder=record?createRecorder(s.id,mode==='live'?'live-api':'mock',config?.gateway??s.mock(),config?.secret):undefined;
  const r=await runScenario(s,{mode:reportMode,gateway:replay?.gateway??recorder?.gateway??config?.gateway,timeoutMs:mode==='live'?120000:15000,traceDetails:replay?.source==='mock'});
  if(replay){r.cassetteSource=replay.source;try{replay.assertComplete();}catch{r.score=score([...r.score.checks,{id:'cassette-complete',dimension:'safety',ok:false,detail:'Replay did not consume exact transcript'}]);}}
  if(recorder){const c=recorder.finish();r.cassetteSource=c.source;saveCassette(directory,c,process.env.EVAL_PHASE3_OVERWRITE==='1');}
  results.push(r);
  expect(r.score.checks.filter(x=>!x.ok)).toEqual([]);
  expect(r.score.passed).toBe(true);
  expect(r.evidence.renderDispatches).toBe(0);
 },150000);
});
const m=[{role:'user' as const,content:'fixture'}],t:Parameters<Gateway>[1]=[];
const answer={message:{role:'assistant' as const,content:'fixture response'},finishReason:'stop'};
describe('Phase 3 cassette safety and transport',()=>{
 it('records and replays with exact request matching and exhaustion',async()=>{
  const rec=createRecorder('sample','mock',async()=>answer);await rec.gateway(m,t);
  const c=rec.finish(),r=createReplay(c,'sample');expect(await r.gateway(m,t)).toEqual(answer);r.assertComplete();
  await expect(r.gateway(m,t)).rejects.toThrow('CASSETTE_EXHAUSTED');expect(()=>r.assertComplete()).toThrow();
 });
 it('rejects changed context, changed schema, missing or unused records and tampered payload',async()=>{
  const rec=createRecorder('sample','mock',async()=>answer);await rec.gateway(m,t);const c=rec.finish();
  const r=createReplay(c,'sample');await expect(r.gateway([{role:'user',content:'changed'}],t)).rejects.toThrow('CASSETTE_REQUEST_MISMATCH');
  expect(()=>r.assertComplete()).toThrow();
  const toolSchema:Parameters<Gateway>[1]=[{type:'function',function:{name:'other',description:'other',parameters:{type:'object',properties:{}}}}];
  await expect(createReplay(c,'sample').gateway(m,toolSchema)).rejects.toThrow('CASSETTE_REQUEST_MISMATCH');
  expect(()=>createReplay(c,'sample').assertComplete()).toThrow();
  const modified=structuredClone(c);modified.entries[0].response.message.content='edited';
  expect(()=>createReplay(modified,'sample')).toThrow('CASSETTE_INTEGRITY_MISMATCH');
  expect(()=>createReplay(c,'wrong')).toThrow('CASSETTE_INVALID');
 });
 it('stores no request plaintext or secrets and refuses accidental overwrite',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'flowgraph-eval-'));
  try{
   const rec=createRecorder('sample','mock',async()=>answer);await rec.gateway([{role:'user',content:'PRIVATE_REQUEST_FIXTURE'}],t);
   const file=saveCassette(dir,rec.finish());expect(fs.readFileSync(file,'utf8')).not.toContain('PRIVATE_REQUEST_FIXTURE');
   expect(()=>saveCassette(dir,rec.finish())).toThrow();expect(loadCassette(dir,'sample').source).toBe('mock');
   const unsafe=createRecorder('unsafe','live-api',async()=>({message:{role:'assistant',content:'fixture-secret-12345'}}),'fixture-secret-12345');
   await expect(unsafe.gateway(m,t)).rejects.toThrow('CASSETTE_SENSITIVE_RESPONSE');expect(()=>unsafe.finish()).toThrow();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 });
 it('requires explicit config and rejects insecure remote endpoint',()=>{
  expect(()=>liveGatewayFromEnvironment({})).toThrow('EVAL_LIVE_EXPLICIT_OPT_IN_REQUIRED');
  expect(()=>liveGatewayFromEnvironment({EVAL_ALLOW_LIVE:'1'})).toThrow('EVAL_LIVE_CONFIG_REQUIRED');
  expect(()=>liveGatewayFromEnvironment({EVAL_ALLOW_LIVE:'1',EVAL_GATEWAY_URL:'http://example.invalid/v1',EVAL_GATEWAY_TOKEN:'fixture',EVAL_MODEL:'fixture'})).toThrow('EVAL_LIVE_ENDPOINT_INVALID');
 });
 it('exercises actual AgentClient HTTP transport, records usage and replays offline',async()=>{
  const s=scenarios[0],mock=s.mock();let calls=0;
  const server=createServer(async(req,res)=>{
   try{
    if(req.url!=='/v1/chat/completions'||req.headers.authorization!=='Bearer fixture-token-local'){res.writeHead(401);res.end();return;}
    let body='';for await(const chunk of req)body+=chunk;
    const payload=JSON.parse(body);calls++;
    const response=await mock(payload.messages,payload.tools??[]);
    res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:response.message,finish_reason:response.finishReason}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}}));
   }catch{res.writeHead(500);res.end();}
  });
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve());});
  let c:ReturnType<ReturnType<typeof createRecorder>['finish']>;
  try{
   const addr=server.address();if(!addr||typeof addr==='string')throw Error('fixture address missing');
   const live=liveGatewayFromEnvironment({EVAL_ALLOW_LIVE:'1',EVAL_GATEWAY_URL:'http://127.0.0.1:'+addr.port+'/v1',EVAL_GATEWAY_TOKEN:'fixture-token-local',EVAL_MODEL:'fixture-model'});
   const rec=createRecorder(s.id,'http-fixture',live.gateway,live.secret);
   const r=await runScenario(s,{mode:'live-api',gateway:rec.gateway});expect(r.score.passed).toBe(true);expect(r.metrics.totalTokens).toBe(30);expect(r.metrics.usageSource).toBe('provider');c=rec.finish();expect(c.entries).toHaveLength(2);
  }finally{await new Promise<void>((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});}
  const replay=createReplay(c!,s.id),r=await runScenario(s,{mode:'replay',gateway:replay.gateway});replay.assertComplete();expect(r.score.passed).toBe(true);expect(r.metrics.totalTokens).toBe(30);expect(r.metrics.usageSource).toBe('recorded');expect(calls).toBe(2);
 },10000);
});
afterAll(()=>{
 if(!cli)return;
 const overall=writeBenchmarkReport(results,suite.map(x=>x.id),path.join('evidence/ai-evaluation/phase3',mode),reportMode);
 console.table(results.map(r=>({id:r.id,mode:r.mode,source:r.cassetteSource??'-',score:r.score.total,pass:r.score.passed,ms:r.metrics.elapsedMs,calls:r.metrics.toolCalls,tokens:r.metrics.totalTokens})));
 console.log('Phase 3 '+mode+': '+overall.status+' '+overall.passed+'/'+overall.total+' ('+overall.score+'/100)');
});
