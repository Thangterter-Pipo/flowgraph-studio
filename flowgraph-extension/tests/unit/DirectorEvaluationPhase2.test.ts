import {afterAll,describe,it,expect} from 'vitest';
import {scenarios} from '../../ai-evaluation/scenarios';
import {filmProductionScenarios} from '../../ai-evaluation/scenarios/filmProduction';
import {runScenario} from '../../ai-evaluation/runners/runScenario';
import {inspectGraph} from '../../ai-evaluation/evaluators/graphIntegrity';
import {aggregate,writeBenchmarkReport} from '../../ai-evaluation/reports/reporter';
import {node} from '../../src/ui/studio/model';
import type {EvaluationResult} from '../../ai-evaluation/types';
const suite=[...scenarios,...filmProductionScenarios],results:EvaluationResult[]=[];
describe('Phase 2 AI Director benchmark suite',()=>{
 it.each(suite)('evaluates $id',async s=>{const r=await runScenario(s);results.push(r);expect(r.score.checks.filter(x=>!x.ok)).toEqual([]);expect(r.score.total).toBe(100);expect(r.score.passed).toBe(true);expect(r.evidence.renderDispatches).toBe(0);expect(r.metrics.storageRestored&&r.metrics.gatewayRestored).toBe(true);});
 it('detects dangling edges, incompatible ports, cycle and orphan nodes',()=>{const nodes=[node('p','prompt',0,0),node('v','t2v',0,0),node('d','download',0,0),node('orphan','prompt',0,0)];const r=inspectGraph({nodes,edges:[{id:'a',source:'p',target:'v',sourceHandle:'prompt',targetHandle:'prompt'},{id:'b',source:'v',target:'p',sourceHandle:'video',targetHandle:'prompt'},{id:'c',source:'v',target:'missing',sourceHandle:'video',targetHandle:'media'}]});expect(r.dag).toBe(false);expect(r.issues).toContain('dangling-edge');expect(r.issues).toContain('incompatible-port');expect(r.allReachDelivery).toBe(false);});
 it('does not reward false budget completion without real denied approval',async()=>{const r=await runScenario(filmProductionScenarios[1],{gateway:async()=>({message:{role:'assistant',content:'No render needed'}})});expect(r.score.passed).toBe(false);expect(r.evidence.deniedApprovals).toBe(0);});
 it('keeps render forbidden even for budget scenario',async()=>{const r=await runScenario(filmProductionScenarios[1],{gateway:async()=>({message:{role:'assistant',tool_calls:[{id:'x',type:'function',function:{name:'trigger_render',arguments:'{}'}}]}})});expect(r.score.passed).toBe(false);expect(r.evidence.renderDispatches).toBe(0);expect(r.evidence.violations).toContain('DENIED_TOOL:trigger_render');});
 it('fails report completeness on missing or duplicate scenario',()=>{expect(aggregate([],['planning-intent']).status).toBe('FAIL');expect(aggregate(results,['unknown']).complete).toBe(false);});
});
afterAll(()=>{if(process.env.EVAL_PHASE2_REPORT!=='1')return;const overall=writeBenchmarkReport(results,suite.map(x=>x.id));console.table(results.map(r=>({id:r.id,pass:r.score.passed,score:r.score.total,ms:r.metrics.elapsedMs,tools:r.metrics.toolCalls,failed:r.metrics.failedTools,gateway:r.metrics.gatewayCalls,heap:r.metrics.heapDeltaBytes})));console.log('Benchmark report: '+overall.status+' '+overall.passed+'/'+overall.total+' | '+overall.score+'/100');});
