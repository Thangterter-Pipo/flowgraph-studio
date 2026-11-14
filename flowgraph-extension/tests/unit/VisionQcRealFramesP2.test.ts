// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentClient } from '../../src/agent/AgentClient';
import { blankFilmBible } from '../../src/agent/filmBible';
import { FrameCaptureError, captureVisualFrames } from '../../src/agent/qcFrameCapture';
import { inspectMediaWithVision, parseVisionResponse } from '../../src/agent/visionQcReview';
import { currentVisionReview, readVisionReviews, saveVisionReview } from '../../src/agent/visionQcEvidence';
import { resolveQcMediaUrl } from '../../src/agent/qcMediaResolver';
import { qcPromptFingerprint } from '../../src/agent/qcPromptIdentity';

const frame={label:'Frame 1',dataUrl:'data:image/jpeg;base64,/9j/2Q=='};
const response=JSON.stringify({
 verdict:'needs_review',summary:'Trang phục không rõ ở frame giữa.',
 findings:[{category:'wardrobe',severity:'medium',
 observation:'Áo khoác khó nhận biết.',suggestion:'Dùng cận cảnh rõ trang phục.'}],
 limitations:['Chưa có ảnh gốc để đối chiếu đúng danh tính.'],
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();localStorage.clear();});
describe('P2 Vision QC real-frame transport and evidence',()=>{
 it('sends real image frames through the configured proxy with no render tool calls',async()=>{
  const calls:any[]=[];
  vi.stubGlobal('chrome',undefined);
  vi.stubGlobal('fetch',vi.fn(async (_url:string,opts:RequestInit)=>{
   const body=JSON.parse(String(opts.body));calls.push(body);
   return {ok:true,text:async()=>JSON.stringify({choices:[{message:{content:response}}]})};
  }));
  const model=new AgentClient({baseUrl:'https://gateway.example/v1',token:'test-token',model:'vision-test'});
  const result=await inspectMediaWithVision({
   projectId:'p1',nodeId:'clip-1',mediaId:'m1',mediaType:'video',bible:blankFilmBible('p1'),
   shotPrompt:'A red jacket in the rain',frames:[frame],client:model,
  });
  expect(result.verdict).toBe('needs_review');
  expect(result.frameCount).toBe(1);
  expect(calls).toHaveLength(1);
  expect(calls[0].messages[1].content[1].type).toBe('image_url');
  expect(calls[0].messages[1].content[1].image_url.url).toBe(frame.dataUrl);
  expect(calls[0].tools).toBeUndefined();
  expect(calls[0].tool_choice).toBeUndefined();
 });
 it('attaches a real Film Bible reference image only when supplied as evidence',async()=>{
  vi.stubGlobal('chrome',undefined);
  const bodies:any[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{
   bodies.push(JSON.parse(String(init.body)));
   return {ok:true,text:async()=>JSON.stringify({choices:[{message:{content:response}}]})};
  }));
  const client=new AgentClient({baseUrl:'https://gateway.example/v1',token:'test-token',model:'vision-test'});
  const reviewed=await inspectMediaWithVision({
   projectId:'p1',nodeId:'clip-2',mediaId:'m2',mediaType:'video',
   bible:blankFilmBible('p1'),shotPrompt:'Consistent character',
   frames:[frame],referenceFrames:[{label:'Reference image',dataUrl:frame.dataUrl}],client,
  });
  expect(reviewed.referenceFrameCount).toBe(1);
  expect(bodies[0].messages[1].content.filter((p:any)=>p.type==='image_url')).toHaveLength(2);
  expect(bodies[0].messages[1].content[0].text).toContain('reference image');
 });
 it('rejects unstructured model answers and invented media frames',async()=>{
  expect(()=>parseVisionResponse('The image is perfect')).toThrow('VISION_INVALID_JSON');
  expect(()=>parseVisionResponse(JSON.stringify({verdict:'pass',summary:'Perfect!',findings:[],limitations:[]}))).toThrow('VISION_INVALID_SCHEMA');
  const fake={...frame,dataUrl:'https://fake-provider/frame.jpg'};
  await expect(inspectMediaWithVision({
   projectId:'p1',nodeId:'n1',mediaId:'m1',mediaType:'image',bible:blankFilmBible('p1'),
   shotPrompt:'Something',frames:[fake],
  })).rejects.toThrow('VISION_EVIDENCE_INVALID');
 });
 it('stores only observations, scopes by project, invalidates on media and Film Bible revision change',()=>{
  const review={
   status:'reviewed' as const,projectId:'p1',nodeId:'v1',mediaId:'m1',mediaType:'video' as const,
   bibleRevision:2,model:'vision-test',frameCount:2,referenceFrameCount:0,promptFingerprint:qcPromptFingerprint('Shot still'),checkedAt:Date.now(),
   ...parseVisionResponse(response),
  };
  saveVisionReview(review);
  expect(currentVisionReview('p1','v1','m1',2)?.summary).toContain('Trang phục');
  expect(currentVisionReview('p1','v1','m2',2)).toBeUndefined();
  expect(currentVisionReview('p1','v1','m1',3)).toBeUndefined();
  expect(readVisionReviews('p2')).toEqual([]);
  const raw=localStorage.getItem('flowgraph.visionQcReviews.v1.p1')??'';
  expect(raw).not.toContain('data:image');
 });
 it('recovers missing provider preview using the exact project and media ID without generating',async()=>{
  const lookup=vi.fn(async()=> 'https://flow.google.com/signed-video.mp4');
  const url=await resolveQcMediaUrl({mediaId:'video-123',projectId:'project-123',type:'video',resolver:lookup});
  expect(url).toContain('signed-video.mp4');
  expect(lookup).toHaveBeenCalledWith('video-123','project-123','VIDEO');
  const direct=await resolveQcMediaUrl({mediaId:'video-123',projectId:'project-123',type:'video',
   previewUrl:'https://flow.google.com/ready.mp4',resolver:lookup});
  expect(direct).toContain('ready.mp4');
  expect(lookup).toHaveBeenCalledTimes(1);
 });
 it('fails honestly when the exact-ID media preview is unavailable',async()=>{
  await expect(resolveQcMediaUrl({mediaId:'x',projectId:'p1',type:'image',
   resolver:async()=>undefined})).rejects.toThrow('QC_MEDIA_PREVIEW_UNAVAILABLE');
 });
 it('rejects invalid media URLs without claiming visual analysis',async()=>{
  await expect(captureVisualFrames('file:///C:/secret.png','image')).rejects.toMatchObject({code:'UNSUPPORTED_URL'});
  await expect(captureVisualFrames('','video')).rejects.toBeInstanceOf(FrameCaptureError);
 });
 it('retains rich reviews above the previous 250k read limit without dropping scenes',()=>{
  const base={status:'reviewed' as const,projectId:'p1',nodeId:'v1',mediaId:'m1',mediaType:'video' as const,
   bibleRevision:2,model:'vision-test',frameCount:3,referenceFrameCount:0,promptFingerprint:qcPromptFingerprint('Shot still'),checkedAt:100,
   verdict:'needs_review' as const,summary:'s'.repeat(1200),findings:Array.from({length:12},()=>({category:'action' as const,severity:'high' as const,observation:'o'.repeat(500),suggestion:'s'.repeat(500)})),limitations:Array.from({length:12},()=> 'l'.repeat(400))};
  for(let i=0;i<22;i++)saveVisionReview({...base,nodeId:'v'+i,mediaId:'m'+i});
  expect(localStorage.getItem('flowgraph.visionQcReviews.v1.p1')!.length).toBeGreaterThan(250000);
  expect(readVisionReviews('p1')).toHaveLength(22);
  expect(currentVisionReview('p1','v0','m0',2)).toBeDefined();
 });
 it('refuses stale updates and failed persistence without silently replacing the journal',()=>{
  const r={status:'reviewed' as const,projectId:'p1',nodeId:'v1',mediaId:'m1',mediaType:'video' as const,
   bibleRevision:2,model:'vision-test',frameCount:2,referenceFrameCount:0,promptFingerprint:qcPromptFingerprint('Shot still'),checkedAt:100,...parseVisionResponse(response)};
  saveVisionReview(r);
  expect(()=>saveVisionReview({...r,checkedAt:90})).toThrow('QC_NEWER_REVIEW_EXISTS');
  expect(()=>saveVisionReview({...r,nodeId:'v2'},{getItem:()=>null,setItem:()=>{}})).toThrow('QC_PERSISTENCE_UNCONFIRMED');
  localStorage.setItem('flowgraph.visionQcReviews.v1.p1','{bad');
  expect(()=>saveVisionReview(r)).toThrow();
  expect(localStorage.getItem('flowgraph.visionQcReviews.v1.p1')).toBe('{bad');
 });

});