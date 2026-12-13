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
 it('blocks declared action timing that exceeds the available shot',()=>{const s=script();s.shots[0].actionBeats=[{action:'Pick up knife',minimumSeconds:1},{action:'Chop ingredients',minimumSeconds:4},{action:'Show result',minimumSeconds:1}];const r=evaluateScript(intent,s);expect(r.status).toBe('BLOCKED');expect(r.issues).toContainEqual(expect.objectContaining({code:'SHOT_ACTION_BUDGET_EXCEEDED',shotId:'a'}))});
 it('accepts a feasible declared action budget without claiming semantic quality',()=>{const s=script();s.shots[0].actionBeats=[{action:'Chop',minimumSeconds:3},{action:'Hold result',minimumSeconds:1}];const r=evaluateScript(intent,s);expect(r.status).toBe('PASS');expect(r.semanticQuality).toBe('UNVERIFIED')});
 it.each([0,-1,NaN,Infinity,'3',16])('rejects invalid action timing %s',minimumSeconds=>{const s=script();Object.assign(s.shots[0],{actionBeats:[{action:'Chop',minimumSeconds}]});expect(evaluateScript(intent,s).issues).toContainEqual(expect.objectContaining({code:'INVALID_ACTION_BEATS'}))});
 it('blocks underestimated repeated physical operations plus handling and result hold',()=>{const s=script();s.shots[0].actionBeats=[{action:'Set knife',minimumSeconds:.5},{action:'Cut slices',minimumSeconds:1,repetitions:8,secondsPerRepetition:.5},{action:'Hold',minimumSeconds:.5}];const r=evaluateScript(intent,s);expect(r.status).toBe('BLOCKED');expect(r.issues).toContainEqual(expect.objectContaining({code:'SHOT_ACTION_BUDGET_EXCEEDED',shotId:'a'}))});
 it('accepts an explicit repeat budget that fits',()=>{const s=script();s.shots[0].actionBeats=[{action:'Cut',minimumSeconds:1,repetitions:4,secondsPerRepetition:.5},{action:'Hold',minimumSeconds:1}];expect(evaluateScript(intent,s).status).toBe('PASS')});
 it.each([{repetitions:5},{secondsPerRepetition:.5},{repetitions:1.5,secondsPerRepetition:.5},{repetitions:3,secondsPerRepetition:.1}])('rejects malformed repetition metadata %j',extra=>{const s=script();s.shots[0].actionBeats=[{action:'Cut',minimumSeconds:1,...extra}];expect(evaluateScript(intent,s).issues).toContainEqual(expect.objectContaining({code:'INVALID_ACTION_BEATS'}))});
 it('reports exact malformed screenplay fields without accepting the payload',()=>{
  const s={...script(),version:2,brief:' ',audience:'x'.repeat(601),initialState:[{key:'bad key',value:'',quantity:-1}],shots:[],unknown:true};
  const r=evaluateScript(intent,s);
  expect(r.status).toBe('BLOCKED');
  expect(r.issues.every(i=>i.code==='INVALID_SCREENPLAY')).toBe(true);
  for(const path of ['screenplay.version','screenplay.brief','screenplay.audience','screenplay.initialState[0].key','screenplay.initialState[0].value','screenplay.initialState[0].quantity','screenplay.shots','unknown'])expect(r.issues.some(i=>i.detail.includes(path))).toBe(true);
 });
 it('identifies invalid object ledger entries and array shape without weakening the gate',()=>{
  const invalidArray=evaluateScript(intent,{...script(),objectLedger:[]});
  expect(invalidArray.issues).toContainEqual(expect.objectContaining({code:'INVALID_OBJECT_LEDGER',detail:expect.stringContaining('not an array')}));
  const invalidEntry=evaluateScript(intent,{...script(),objectLedger:{initialObjects:[{id:'fish'}]}});
  expect(invalidEntry.status).toBe('BLOCKED');
  expect(invalidEntry.issues).toContainEqual(expect.objectContaining({code:'INVALID_OBJECT_LEDGER',detail:expect.stringContaining('screenplay.objectLedger.initialObjects[0]')}));
   // Optional null/empty strings emitted by LLMs in a valid ObjectStateLedger must not falsely block buildability.
  const nullableOptLedger=evaluateScript(intent,{
   ...script(),
   objectLedger:{
    initialObjects:[{id:'fish',label:'Whole fish',identity:'Fresh fish',location:'counter',container:null,unit:'',shape:null,material:'',processingState:'raw',quantity:1,visibility:null,monotonic:null}],
    transitions:[{shotId:'a',objectId:'fish',fromState:'raw',toState:'plated',sourceContainer:null,destinationContainer:'plate',transformationReason:'',observedSourceRemaining:null}],
   },
  });
  expect(nullableOptLedger.issues.some(i=>i.code==='INVALID_OBJECT_LEDGER')).toBe(false);

  // Nullable/blank optional fields across screenplay, facts, changes and shots must not trigger false INVALID_SCREENPLAY/INVALID_SHOT_SPEC.
  const baseScript=script();
  const nullableScreenplay=evaluateScript(intent,{
   ...baseScript,
   atomicActions:null,
   objectLedger:null,
   genrePolicy:null,
   stitchTrimSeconds:null,
   initialState:[{key:'food',value:'raw',objectId:null,container:'',quantity:null}],
   finalState:[{key:'food',value:'cooked',objectId:'',container:null,quantity:null}],
   shots:baseScript.shots.map((sh)=>({
    ...sh,
    timeJump:null,
    emotionalPurpose:null,
    visualStart:'',
    visualEnd:null,
    initialContainment:'',
    cinematography:{scale:'medium_shot',movement:'static',angle:null,framing:'',focus:null,lighting:''},
    actionBeats:null,
    atomicActions:null,
    objectTransitions:null,
    preconditions:sh.preconditions.map((f)=>({...f,objectId:null,container:'',quantity:null})),
    changes:sh.changes.map((c)=>({...c,objectId:null,sourceContainer:'',destinationContainer:null,quantityDelta:null})),
   })),
  });
  expect(nullableScreenplay.status).toBe('PASS');
  expect(evaluateScript(intent,null).status).toBe('UNVERIFIED');
 });
 it('rejects missing specifications and malformed state',()=>{expect(evaluateScript(intent,{}).status).toBe('BLOCKED');const s=script();s.shots.pop();expect(evaluateScript(intent,s).status).toBe('BLOCKED')});
});
