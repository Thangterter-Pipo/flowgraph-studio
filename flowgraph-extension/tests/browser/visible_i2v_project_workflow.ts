import { node } from '../../src/ui/studio/model';

const projectId = 'a555f645-eb74-4abc-b2e4-6ddeaebffb60';
const imageMediaId = '20be35f0-673e-4e43-a9cf-e02c3f2ab369';
const nodes = [
  node('visible-prompt', 'prompt', 80, 170, {
    config: { prompt: 'Slow cinematic dolly across a ceramic cup on a wooden table in soft morning light, subtle natural movement, photorealistic.' },
  }),
  node('visible-image-input', 'imageInput', 80, 400, {
    title: 'Ảnh thật · Image Input',
    config: { mediaId: imageMediaId, mediaType: 'IMAGE', projectId },
  }),
  node('visible-image-to-video', 'i2v', 460, 250, {
    title: 'Omni I2V · Chạy thật trên Studio',
    config: {
      model: 'Omni 1.2 Flash', duration: '3 seconds', resolution: '720p',
      aspectRatio: '16:9', serviceTier: 'SERVICE_TIER_INTERMEDIATE', batchCount: '1',
    },
  }),
  node('visible-video-output', 'download', 860, 260, {
    title: 'Video đầu ra · Xem / Tải xuống',
    config: { format: 'Original media', fileName: 'visible-live-i2v' },
  }),
];
const edges = [
  {id:'live-edge-prompt-i2v',source:'visible-prompt',sourceHandle:'prompt',target:'visible-image-to-video',targetHandle:'prompt',style:{stroke:'#64748b'}},
  {id:'live-edge-image-i2v',source:'visible-image-input',sourceHandle:'image',target:'visible-image-to-video',targetHandle:'image',style:{stroke:'#64748b'}},
  {id:'live-edge-i2v-out',source:'visible-image-to-video',sourceHandle:'video',target:'visible-video-output',targetHandle:'media',style:{stroke:'#64748b'}},
];
window.dispatchEvent(new CustomEvent('flowgraph:apply-workflow',{detail:{template:{
  id:'live-visible-i2v-verified-project',title:'E2E LIVE — Image Input → Omni I2V → Xuất video',
  category:'standard',description:'Studio canvas, real project media and live credit execution',
  tags:['Live E2E','Real Media'],nodes,edges,
}}}));
