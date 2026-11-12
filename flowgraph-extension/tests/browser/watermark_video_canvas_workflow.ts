import { node } from '../../src/ui/studio/model';
const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7';
const mediaId='a3210d89-267b-4790-88a5-02b6b48b7fe1';
const nodes=[
 node('wm-source-video','videoInput',80,200,{title:'01 · Video gốc (Google Flow)',config:{mediaId,mediaType:'VIDEO',projectId}}),
 node('wm-clean-video','videoWatermarkRemove',420,200,{title:'02 · Xóa watermark video (AI FDnCNN)',config:{processing:'Local',preserveOriginal:'true'}}),
 node('wm-preview','preview',800,150,{title:'03 · Xem video đã làm sạch'}),
 node('wm-download','download',800,420,{title:'04 · Tải MP4 sạch',config:{fileName:'flowgraph-video-watermark-clean'}}),
];
const edges=[
{id:'wm-e1',source:'wm-source-video',sourceHandle:'video',target:'wm-clean-video',targetHandle:'video'},
{id:'wm-e2',source:'wm-clean-video',sourceHandle:'video',target:'wm-preview',targetHandle:'media'},
{id:'wm-e3',source:'wm-clean-video',sourceHandle:'video',target:'wm-download',targetHandle:'media'}
];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{
id:'wm-live-video-e2e',title:'LIVE · Xóa watermark video → Preview → MP4',
category:'standard',description:'Real video source; local FDnCNN frame postprocess, no new generation',nodes,edges}}}));
