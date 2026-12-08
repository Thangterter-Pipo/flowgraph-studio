import {describe,it,expect} from 'vitest';
import {evaluateScript,type Screenplay} from '../../src/agent/screenplay/ScriptQualityGate';
import type {Intent} from '../../src/agent/planner/workflowIntentParser';
const intent:Intent={genre:'process',durationSeconds:8,aspectRatio:'16:9',entities:[],shots:[
{id:'a',action:'Chop ingredients',durationSeconds:4,entityIds:[],boundary:'initial'},
{id:'b',action:'Cook ingredients',durationSeconds:4,entityIds:[],boundary:'hard_cut'}]};
const script=():Screenplay=>({version:1,brief:'Cooking',audience:'General',message:'Show process',initialState:[{key:'food',value:'raw'}],finalState:[{key:'food',value:'cooked'}],shots:[
{shotId:'a',sceneId:'kitchen',beatIds:['a'],purpose:'Prepare',preconditions:[{key:'food',value:'raw'}],changes:[{key:'food',before:'raw',after:'chopped'}],acceptanceCriteria:['Food chopped']},
{shotId:'b',sceneId:'kitchen',beatIds:['b'],purpose:'Cook',preconditions:[{key:'food',value:'chopped'}],changes:[{key:'food',before:'chopped',after:'cooked'}],acceptanceCriteria:['Food cooked']}]});
describe('Script quality gate',()=>{
 it('validates declared state progression without claiming semantic quality',()=>{const r=evaluateScript(intent,script());expect(r.status).toBe('PASS');expect(r.coverage.stateChanges).toBe(2);expect(r.semanticQuality).toBe('UNVERIFIED')});
 it('blocks impossible preconditions and state transitions',()=>{const s=script();s.shots[1].changes[0].before='raw';s.shots[1].preconditions[0].value='raw';const r=evaluateScript(intent,s);expect(r.status).toBe('BLOCKED');expect(r.issues.map(i=>i.code)).toContain('STATE_TRANSITION_FAILED');expect(r.issues.map(i=>i.code)).toContain('STATE_PRECONDITION_FAILED')});
 it('does not clear unresolved warnings',()=>expect(evaluateScript(intent,script(),undefined,['warning']).status).toBe('REVIEW_REQUIRED'));
 it('does not claim legacy screenplay verification',()=>expect(evaluateScript(intent,undefined).status).toBe('UNVERIFIED'));
 it.each([undefined,'','none','continuous','no time jump',' NONE '])('allows explicitly absent time jump (%s) on continuous shots',(value)=>{const s=script();s.shots[0].timeJump='';s.shots[1].timeJump=value;const i:Intent={...intent,shots:[intent.shots[0],{...intent.shots[1],boundary:'continuous'}]};expect(evaluateScript(i,s).status).toBe('PASS')});
 it('rejects invalid time jump types even on a cut',()=>{const s=script();Object.assign(s.shots[1],{timeJump:42});expect(evaluateScript(intent,s).status).toBe('BLOCKED')});
 it('rejects continuous scene/time jumps',()=>{const s=script();s.shots[1].sceneId='elsewhere';s.shots[1].timeJump='next day';const i={...intent,shots:[intent.shots[0],{...intent.shots[1],boundary:'continuous'}]};expect(evaluateScript(i,s).issues.map(x=>x.code)).toEqual(expect.arrayContaining(['CONTINUOUS_SCENE_CHANGE','CONTINUOUS_TIME_JUMP']))});
 it('rejects missing specifications and malformed state',()=>{expect(evaluateScript(intent,{}).status).toBe('BLOCKED');const s=script();s.shots.pop();expect(evaluateScript(intent,s).status).toBe('BLOCKED')});
});
