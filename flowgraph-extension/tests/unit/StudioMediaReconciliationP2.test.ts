import { describe,expect,it } from 'vitest';
import { node } from '../../src/ui/studio/model';
import { reconcileRuntimeNodeEvent } from '../../src/ui/studio/nodeMediaReconciliation';
import { createRunReceipt } from '../../src/ui/studio/workflowRunMode';
import type { RuntimeNodeEvent } from '../../src/runtime/WorkflowRuntime';

const project='9952965e-0f72-465c-be42-1bdf0a383bb7';
const id='c087f857-332d-4fb8-bf24-31dc059bcee9';
const output={video:{type:'video' as const,value:{
 provider:'GOOGLE_FLOW' as const,type:'VIDEO' as const,mediaId:id,projectId:project,
}}};
const event=(options:Partial<RuntimeNodeEvent>={}):RuntimeNodeEvent=>({
 type:'node',nodeId:'video-node',runId:'run-1',state:'success',outputs:output,
 result:{type:'video',mediaId:id,projectId:project,previewUrl:'',mimeType:'video/mp4'},
 ...options,
});
describe('P2 atomic media receipt and canvas reconciliation',()=>{
 it('commits status, verified provider media, run receipt in one node state',()=>{
  const n=node('video-node','t2v',0,0);n.data.status='running';
  const receipt=createRunReceipt('signature',output);
  const out=reconcileRuntimeNodeEvent(n,event(),project,receipt);
  expect(out.error).toBeUndefined();
  expect(out.node.data.status).toBe('success');
  expect(out.node.data.result?.mediaId).toBe(id);
  expect(out.node.data.runReceipt).toEqual(receipt);
  expect(JSON.stringify(receipt)).not.toContain('previewUrl');
 });
 it('recovers a missing result from exactly one project-bound media output',()=>{
  const n=node('video-node','t2v',0,0);
  const out=reconcileRuntimeNodeEvent(n,event({result:undefined}),project,createRunReceipt('signature',output));
  expect(out.error).toBeUndefined();
  expect(out.node.data.result?.mediaId).toBe(id);
  expect(out.node.data.result?.projectId).toBe(project);
 });
 it('prefers verified provider receipt over a legacy unbound lossy UI result',()=>{
  const n=node('video-node','t2v',0,0);
  const e=event({result:{type:'video',mediaId:'lossy-legacy',previewUrl:''}});
  const out=reconcileRuntimeNodeEvent(n,e,project,createRunReceipt('signature',output));
  expect(out.error).toBeUndefined();
  expect(out.node.data.status).toBe('success');
  expect(out.node.data.result?.mediaId).toBe(id);
  expect(out.node.data.result?.projectId).toBe(project);
 });
 it('rejects unbound media that has no verified provider output',()=>{
  const n=node('video-node','t2v',0,0);
  const out=reconcileRuntimeNodeEvent(n,event({
   result:{type:'video',mediaId:'untrusted-media-id',previewUrl:''},outputs:undefined,
  }),project);
  expect(out.error?.code).toBe('MEDIA_MAPPING_MISSING');
  expect(out.node.data.status).toBe('failed');
  expect(out.node.data.result).toBeUndefined();
 });
 it('fails closed if provider result media ID disagrees with receipt',()=>{
  const n=node('video-node','t2v',0,0);
  const out=reconcileRuntimeNodeEvent(n,event({
   result:{type:'video',mediaId:'not-the-same',projectId:project,previewUrl:''},
  }),project);
  expect(out.error?.code).toBe('MEDIA_MAPPING_ID_MISMATCH');
  expect(out.node.data.status).toBe('failed');
  expect(out.node.data.result).toBeUndefined();
 });
 it('rejects cross-project result and never attributes another project clip',()=>{
  const n=node('video-node','t2v',0,0);
  const out=reconcileRuntimeNodeEvent(n,event({
   result:{type:'video',mediaId:id,projectId:'different',previewUrl:''},
  }),project);
  expect(out.error?.code).toBe('MEDIA_MAPPING_PROJECT_MISMATCH');
  expect(out.node.data.status).toBe('failed');
 });
 it('a media generator cannot turn green without a result or output',()=>{
  const n=node('video-node','t2v',0,0);
  const out=reconcileRuntimeNodeEvent(n,event({result:undefined,outputs:undefined}),project);
  expect(out.error?.code).toBe('MEDIA_MAPPING_MISSING');
  expect(out.node.data.status).toBe('failed');
 });
 it('prompt-only text success needs no media; download file receipt retains media result',()=>{
  const prompt=node('video-node','prompt',0,0);
  const plain=reconcileRuntimeNodeEvent(prompt,event({
   result:undefined,outputs:{prompt:{type:'text',value:'Camera shot'}},
  }),project);
  expect(plain.node.data.status).toBe('success');
  const download=node('video-node','download',0,0);
  const completed=reconcileRuntimeNodeEvent(download,event({
   outputs:{file:{type:'file',value:'test.mp4'}},
  }),project);
  expect(completed.error).toBeUndefined();
  expect(completed.node.data.result?.mediaId).toBe(id);
 });
 it('clears previous failure only when verified media has been acknowledged',()=>{
  const n=node('video-node','t2v',0,0);n.data.status='failed';n.data.errorMessage='OLD_PROVIDER_ERROR';
  const out=reconcileRuntimeNodeEvent(n,event(),project);
  expect(out.node.data.errorMessage).toBeUndefined();
  expect(out.node.data.status).toBe('success');
 });
});
