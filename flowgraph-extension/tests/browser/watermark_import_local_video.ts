import { saveStitchArtifact } from '../../src/runtime/stitch/StitchArtifactStore';
import { node } from '../../src/ui/studio/model';
(window as any).__wmFixturePromise = (async () => {
const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7';
const response=await fetch('http://127.0.0.1:3081/verified-flow-video.mp4');
if(!response.ok) throw Error('Local test video fetch failed: '+response.status);
const blob=new Blob([await response.arrayBuffer()],{type:'video/mp4'});
if(blob.size!==2027549)throw Error('Wrong original media bytes: '+blob.size);
const mediaId=await saveStitchArtifact(projectId,{blob,duration:3.029333,width:1280,height:720});
const nodes=[
  node('wm-source-video','videoInput',80,200,{title:'01 · MP4 thật đã tải từ Flow',config:{mediaId,mediaType:'VIDEO',projectId}}),
  node('wm-clean-video','videoWatermarkRemove',420,200,{title:'02 · Xóa watermark video · Local',config:{processing:'Local',preserveOriginal:'true'}}),
  node('wm-preview','preview',800,150,{title:'03 · Xem video đã làm sạch'}),
  node('wm-download','download',800,420,{title:'04 · Tải MP4 sạch',config:{fileName:'flowgraph-video-watermark-clean'}}),
];
const edges=[
{id:'wm-e1',source:'wm-source-video',sourceHandle:'video',target:'wm-clean-video',targetHandle:'video'},
{id:'wm-e2',source:'wm-clean-video',sourceHandle:'video',target:'wm-preview',targetHandle:'media'},
{id:'wm-e3',source:'wm-clean-video',sourceHandle:'video',target:'wm-download',targetHandle:'media'}];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{
  id:'wm-live-video-e2e-local',title:'LIVE · Local Flow MP4 → Xóa watermark → Preview → Download',
  category:'standard',description:'File gốc từ Google Flow; postprocess ngay trên Studio; không phát sinh lượt tạo AI',nodes,edges}}}));
(window as any).__wmFixtureMediaId=mediaId;
return {mediaId, sourceBytes: blob.size, at: new Date().toISOString()};
})();