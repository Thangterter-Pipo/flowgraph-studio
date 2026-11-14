// @vitest-environment happy-dom
import {describe,it,expect,vi} from 'vitest';
import {node} from '../../src/ui/studio/model';
import {blankFilmBible} from '../../src/agent/filmBible';
import {evaluateVisualQc} from '../../src/agent/visualQc';
import {qcShotPrompt} from '../../src/agent/qcPromptIdentity';
import {resolveQcMediaUrl} from '../../src/agent/qcMediaResolver';

describe('P2 local watermark artifact vision QC',()=>{
 it('recognizes local cleaned VIDEO as separate reviewable media while preserving source',()=>{
  const project='test-project';
  const prompt=node('p','prompt',0,0,{config:{prompt:'Photorealistic car, no visible exhaust.'}});
  const generated=node('v','t2v',250,0);
  generated.data.status='success';
  generated.data.result={type:'video',mediaId:'provider-media',projectId:project,previewUrl:''};
  const cleaned=node('c','videoWatermarkRemove',530,0);
  cleaned.data.status='success';
  cleaned.data.result={type:'video',mediaId:'stitch-idb:cleaned-media',projectId:project,previewUrl:''};
  const edges=[
   {id:'1',source:'p',target:'v',sourceHandle:'prompt',targetHandle:'prompt'},
   {id:'2',source:'v',target:'c',sourceHandle:'video',targetHandle:'video'},
  ] as any[];
  const report=evaluateVisualQc(project,[prompt,generated,cleaned],edges,blankFilmBible(project));
  expect(report.counts.shots).toBe(2);
  expect(report.counts.withMedia).toBe(2);
  expect(report.shots.map(x=>x.nodeId)).toEqual(['v','c']);
  expect(qcShotPrompt(cleaned,[prompt,generated,cleaned],edges))
    .toContain('Photorealistic car, no visible exhaust.');
 });
 it('rejects direct provider lookup for nonexistent local media and does not call provider resolver',async()=>{
  const provider=vi.fn();
  await expect(resolveQcMediaUrl({
   mediaId:'stitch-idb:missing-media',projectId:'test-project',type:'image',resolver:provider,
  })).rejects.toThrow('QC_MEDIA_TYPE_MISMATCH');
  expect(provider).not.toHaveBeenCalled();
 });
});