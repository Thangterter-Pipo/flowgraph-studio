import { node } from '../../src/ui/studio/model';
const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7';
const nodes=[
  node('live-ai-prompt','prompt',60,170,{title:'01 · Kịch bản chuyển động',config:{prompt:'Cinematic close-up of a steaming Vietnamese coffee cup on a wooden table at sunrise, slow smooth camera dolly in, warm golden morning light, realistic steam swirling gently, detailed textures, natural ambient sound, no text, no logo, single continuous shot.'}}),
  node('live-ai-t2v','t2v',410,170,{title:'02 · AI tạo video thật',config:{model:'Omni 1.2 Flash',serviceTier:'SERVICE_TIER_INTERMEDIATE',duration:'3 seconds',aspectRatio:'16:9 (Landscape)',resolution:'720p',frameRate:'24 fps',nativeAudio:'Enabled',estimatedCredits:'15 credits',batchCount:'1'}}),
  node('live-ai-preview','preview',795,130,{title:'03 · Xem trước video'}),
  node('live-ai-download','download',795,395,{title:'04 · Xuất video MP4',config:{format:'Original media',fileName:'flowgraph-real-ai-video-e2e'}}),
];
const edges=[
{id:'live-ai-e1',source:'live-ai-prompt',sourceHandle:'prompt',target:'live-ai-t2v',targetHandle:'prompt'},
{id:'live-ai-e2',source:'live-ai-t2v',sourceHandle:'video',target:'live-ai-preview',targetHandle:'media'},
{id:'live-ai-e3',source:'live-ai-t2v',sourceHandle:'video',target:'live-ai-download',targetHandle:'media'},
];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{id:'live-ai-video-e2e-20261111',title:'LIVE AI Video · Prompt → Generate → Preview → MP4',category:'standard',description:'Real Google Flow provider; one clip only',tags:['Live','AI Video'],nodes,edges}}}));
