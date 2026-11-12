import {node} from '../../src/ui/studio/model';
const projectId='a555f645-eb74-4abc-b2e4-6ddeaebffb60';
const nodes=[
  node('stitch-source-i2v','videoInput',80,90,{title:'Video 1 · I2V đã sinh',config:{mediaId:'3af9635f-1b5d-444e-af63-0fdcb811ed53',mediaType:'VIDEO',projectId}}),
  node('stitch-source-t2v','videoInput',80,430,{title:'Video 2 · T2V đã sinh',config:{mediaId:'6c11edb1-b3ee-4b4b-85e2-2ea48683d7c1',mediaType:'VIDEO',projectId}}),
  node('stitch-timeline','videoConcat',480,230,{title:'Stitch / Timeline · Ghép 2 video',config:{fps:'24',transition:'cut',expectedClipCount:'2'}}),
  node('stitch-preview','preview',880,160,{title:'Xem phim đã ghép'}),
  node('stitch-download','download',880,420,{title:'Tải phim đã ghép',config:{format:'Original media',fileName:'live-stitch-two-clips'}}),
];
const edges=[
 {id:'e-stitch-a',source:'stitch-source-i2v',sourceHandle:'video',target:'stitch-timeline',targetHandle:'videos'},
 {id:'e-stitch-b',source:'stitch-source-t2v',sourceHandle:'video',target:'stitch-timeline',targetHandle:'videos'},
 {id:'e-stitch-preview',source:'stitch-timeline',sourceHandle:'video',target:'stitch-preview',targetHandle:'media'},
 {id:'e-stitch-download',source:'stitch-timeline',sourceHandle:'video',target:'stitch-download',targetHandle:'media'},
];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{
 id:'live-visible-stitch-two',title:'E2E LIVE — 2 Video Input → Stitch → Preview/Download',
 description:'Two real videos from the same Google Flow project, stitch and preview inside Studio',
 category:'standard',tags:['Live E2E','Stitch'],nodes,edges
}}}));
