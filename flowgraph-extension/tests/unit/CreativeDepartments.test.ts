import {describe,it,expect} from 'vitest';
import {reviewCreativeDepartments} from '../../src/agent/screenplay/CreativeDepartments';
import {evaluateScript,type Screenplay} from '../../src/agent/screenplay/ScriptQualityGate';
import type {Intent} from '../../src/agent/planner/workflowIntentParser';
const intent:Intent={genre:'process',durationSeconds:4,aspectRatio:'16:9',entities:[],shots:[{id:'a',action:'Fold paper',durationSeconds:4,entityIds:[],boundary:'initial'}]};
const script:Screenplay={version:1,brief:'Fold paper',audience:'General',message:'Show how',initialState:[{key:'paper',value:'flat'}],finalState:[{key:'paper',value:'folded'}],shots:[{shotId:'a',sceneId:'desk',beatIds:[],purpose:'Fold',preconditions:[{key:'paper',value:'flat'}],changes:[{key:'paper',before:'flat',after:'folded'}],acceptanceCriteria:['Fold visible'],cinematography:{scale:'close-up',movement:'static'}}]};
describe('Creative department receipts',()=>{
 it('returns distinct receipts without implying artistic or audio verification',()=>{const r=reviewCreativeDepartments(intent,script,evaluateScript(intent,script));expect(r.departments).toHaveLength(8);expect(r.semanticReview).toBe('UNVERIFIED');expect(r.departments.find(d=>d.department==='audio-editorial')?.status).toBe('UNVERIFIED');expect(r.departments.find(d=>d.department==='cinematography')?.status).toBe('PASS');});
 it('reports missing camera contract and preserves unverified legacy status',()=>{const s=structuredClone(script);delete s.shots[0].cinematography;expect(reviewCreativeDepartments(intent,s,evaluateScript(intent,s)).departments.find(d=>d.department==='cinematography')?.status).toBe('REVIEW_REQUIRED');expect(reviewCreativeDepartments(intent,undefined,evaluateScript(intent,undefined)).departments.every(d=>d.status==='UNVERIFIED')).toBe(true);});
 it('reports causal failure without falsely certifying continuity',()=>{const s=structuredClone(script);s.shots[0].changes[0].before='missing';expect(reviewCreativeDepartments(intent,s,evaluateScript(intent,s)).departments.find(d=>d.department==='continuity')?.status).toBe('BLOCKED');});
});
