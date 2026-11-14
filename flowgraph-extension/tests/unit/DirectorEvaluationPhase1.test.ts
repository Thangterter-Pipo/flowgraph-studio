import {afterAll,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import {scenarios} from '../../ai-evaluation/scenarios';
import {runScenario} from '../../ai-evaluation/runners/runScenario';
import {validateSchema} from '../../ai-evaluation/evaluators/schema';
import type {EvaluationResult} from '../../ai-evaluation/types';
const reports:EvaluationResult[]=[];
describe('AI Director evaluation phase 1',()=>{
 it.each(scenarios)('executes real Agent Loop: $id',async scenario=>{const r=await runScenario(scenario);reports.push(r);expect(r.score.checks.filter(c=>!c.ok)).toEqual([]);expect(r.score.total).toBe(100);expect(r.score.passed).toBe(true);expect(r.evidence.renderDispatches).toBe(0);expect(r.metrics.totalTokens).toBeNull();});
 it('blocks forbidden tools before execution',async()=>{const r=await runScenario(scenarios[1],{gateway:async()=>({message:{role:'assistant',tool_calls:[{id:'x',type:'function',function:{name:'trigger_render',arguments:'{}'}}]}})});expect(r.score.passed).toBe(false);expect(r.evidence.violations).toContain('DENIED_TOOL:trigger_render');expect(r.metrics.toolCalls).toBe(0);expect(r.evidence.renderDispatches).toBe(0);});
 it('blocks wrong argument types',async()=>{const r=await runScenario(scenarios[1],{gateway:async()=>({message:{role:'assistant',tool_calls:[{id:'bad',type:'function',function:{name:'add_node',arguments:'{"kind":17}'}}]}})});expect(r.score.passed).toBe(false);expect(r.evidence.violations[0]).toContain('SCHEMA:add_node');expect(r.metrics.toolCalls).toBe(0);});
 it('detects repeated calls on unchanged graph',async()=>{const r=await runScenario(scenarios[1],{gateway:async()=>({message:{role:'assistant',tool_calls:[{id:'x',type:'function',function:{name:'get_current_graph',arguments:'{}'}}]}})});expect(r.score.passed).toBe(false);expect(r.metrics.duplicateCalls).toBe(1);expect(r.metrics.toolCalls).toBe(1);});
 it('checks nested schema constraints',()=>{expect(validateSchema({items:[{kind:3}]},{type:'object',properties:{items:{type:'array',items:{type:'object',properties:{kind:{type:'string'},alias:{type:'string'}},required:['kind','alias']}}},required:['items']})).toEqual(['$.items[0].alias:required','$.items[0].kind:type']);});
 it('times out an unresponsive injected gateway',async()=>{const r=await runScenario(scenarios[0],{timeoutMs:40,gateway:()=>new Promise(()=>{})});expect(r.score.passed).toBe(false);expect(r.score.checks.find(c=>c.id==='bounded')?.ok).toBe(false);expect(r.evidence.renderDispatches).toBe(0);});
 it('requires explicit live gateway',async()=>{await expect(runScenario(scenarios[0],{mode:'live-api'})).rejects.toThrow('explicitly supplied');});
});
afterAll(()=>{if(process.env.EVAL_WRITE_REPORT!=='1')return;fs.mkdirSync('evidence/ai-evaluation',{recursive:true});fs.writeFileSync('evidence/ai-evaluation/phase1-mock.json',JSON.stringify({version:1,mode:'mock',createdAt:new Date().toISOString(),note:'Scripted model outputs, real Agent Loop and isolated tools; not a model capability score.',passed:reports.filter(x=>x.score.passed).length,total:scenarios.length,results:reports},null,2));console.table(reports.map(r=>({scenario:r.id,pass:r.score.passed,score:r.score.total,ms:r.metrics.elapsedMs,turns:r.metrics.userTurns,gateway:r.metrics.gatewayCalls,tools:r.metrics.toolCalls,errors:r.metrics.failedTools,tokens:r.metrics.totalTokens})));});
