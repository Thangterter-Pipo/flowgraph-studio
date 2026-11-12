import {node} from '../../src/ui/studio/model';
const projectId='a555f645-eb74-4abc-b2e4-6ddeaebffb60';
const nodes=[
 node('lastframe-source','videoInput',80,170,{title:'Video thật · Nguồn 3 giây',config:{mediaId:'3af9635f-1b5d-444e-af63-0fdcb811ed53',mediaType:'VIDEO',projectId}}),
 node('lastframe-extract','videoLastFrame',460,170,{title:'Trích xuất khung hình cuối thật'}),
 node('lastframe-preview','preview',860,90,{title:'Xem ảnh khung cuối'}),
 node('lastframe-download','download',860,360,{title:'Tải ảnh khung cuối',config:{fileName:'last-frame-from-real-video'}}),
];
const edges=[
 {id:'frame-edge-a',source:'lastframe-source',sourceHandle:'video',target:'lastframe-extract',targetHandle:'video'},
 {id:'frame-edge-b',source:'lastframe-extract',sourceHandle:'image',target:'lastframe-preview',targetHandle:'media'},
 {id:'frame-edge-c',source:'lastframe-extract',sourceHandle:'image',target:'lastframe-download',targetHandle:'media'},
];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{
 id:'live-visible-last-frame',title:'E2E LIVE — Video Input → Last Frame → Preview/Download',
 category:'standard',description:'Decode the actual last frame from a generated video, upload real image and display it in Studio',
 tags:['Live E2E','No Generation'],nodes,edges
}}}));
