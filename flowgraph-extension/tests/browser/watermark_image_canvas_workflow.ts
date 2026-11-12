import { node } from '../../src/ui/studio/model';
const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7';
const sourceId='image-idb:c9f9ad66-c845-436f-88cf-5b688d35c7dc';
if(!sourceId?.startsWith('image-idb:'))throw Error('Verified local IMAGE artifact is missing.');
const nodes=[
node('wm-image-source','imageInput',70,200,{title:'01 · Ảnh Gemini gốc',config:{mediaId:sourceId,mediaType:'IMAGE',projectId}}),
node('wm-image-clean','imageWatermarkRemove',410,200,{title:'02 · Xóa watermark ảnh (Local)',config:{processing:'Local',preserveOriginal:'true'}}),
node('wm-image-preview','preview',800,130,{title:'03 · Ảnh sau xử lý'}),
node('wm-image-download','download',800,395,{title:'04 · Tải PNG đã xử lý',config:{fileName:'flowgraph-gemini-watermark-clean'}}),
];
const edges=[
{id:'wm-img-1',source:'wm-image-source',sourceHandle:'image',target:'wm-image-clean',targetHandle:'image'},
{id:'wm-img-2',source:'wm-image-clean',sourceHandle:'image',target:'wm-image-preview',targetHandle:'media'},
{id:'wm-img-3',source:'wm-image-clean',sourceHandle:'image',target:'wm-image-download',targetHandle:'media'},
];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{
 id:'wm-image-local-e2e',title:'LIVE · Xóa watermark ảnh → Preview → PNG',
 category:'standard',description:'Gemini reference image, processed locally without provider API',nodes,edges}}}));