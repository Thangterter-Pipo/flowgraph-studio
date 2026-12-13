import { node, type FlowNode, type FlowEdge } from '../model';
import { sanitizeTemplateNodes, type WorkflowTemplate } from '../customTemplateStorage';
import { edge, W_IMAGE, W_PROMPT, W_VIDEO } from './templateHelpers';

const wire = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string): FlowEdge =>
  edge(id, source, sourceHandle, target, targetHandle, sourceHandle === 'prompt' ? W_PROMPT : sourceHandle === 'video' ? W_VIDEO : W_IMAGE);
const prompt = (id: string, x: number, y: number, title: string, text: string): FlowNode =>
  node(id, 'prompt', x, y, { title, config: { prompt: text } });
const image = (id: string, x: number, y: number, title: string, batchCount = '1'): FlowNode =>
  node(id, 't2i', x, y, { title, config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount, promptSource: 'Input' } });
const video = (id: string, kind: 't2v' | 'i2v' | 'reference', x: number, y: number, title: string): FlowNode =>
  node(id, kind, x, y, { title, config: { model: 'Omni 1.2 Flash', aspectRatio: '16:9', duration: '8 seconds', resolution: '720p', targetResolution: '720p', batchCount: '1', ...(kind === 'i2v' ? { mode: 'Khung hình' } : {}) } });
const out = (id: string, x: number, y: number, fileName: string): FlowNode =>
  node(id, 'download', x, y, { title: 'Đầu ra · Xem và tải thủ công', config: { format: 'Original media', fileName, autoDownload: 'false' } });
const clean = 'NO TEXT IN THE IMAGE. No captions, labels, or logos. ';
const audio = 'Natural diegetic audio only, no music, no subtitles, no on-screen text.';

const imagePrompt = clean + 'Editorial still life of {chủ_đề} at {bối_cảnh}. {phong_cách_hình_ảnh}. Balanced composition, one soft directional light, clean subject separation, accurate material and color, crisp focus.';
const imageDefaults = {
  'chủ_đề': 'a handmade ceramic vase with eucalyptus branches',
  'bối_cảnh': 'a pale oak table beside a quiet sunlit window',
  'phong_cách_hình_ảnh': 'Natural editorial photography, muted earth tones',
  'tỷ_lệ': '16:9',
};
const imageVariables = ['chủ_đề', 'bối_cảnh', 'phong_cách_hình_ảnh', 'tỷ_lệ'] as const;

function buildImage2k(): WorkflowTemplate {
  return {
    id: 'tpl-pro-image-studio-2k', title: 'Ảnh Studio 2K · Tạo ảnh và xuất',
    description: 'Tạo ảnh độc lập từ prompt, nâng 2K trên ảnh Flow rồi đưa vào đầu ra để tải thủ công. Không cần tạo nhân vật hoặc video. Kiểm tra quyền upscale của tài khoản trước khi chạy.',
    category: 'standard', templateKind: 'workflow', tags: ['T2I', 'Ảnh', '2K', 'Upscale'],
    variables: [...imageVariables], defaultValues: imageDefaults, promptTemplate: imagePrompt,
    nodes: [
      prompt('im2-p', 60, 120, '01 · Prompt ảnh', imagePrompt),
      image('im2-i', 460, 120, '02 · Tạo ảnh'),
      node('im2-up', 'imageUpscale', 860, 120, { title: '03 · Nâng ảnh 2K', config: { targetResolution: '2K', model: '2K' } }),
      out('im2-out', 1260, 120, 'studio-image-2k'),
    ],
    edges: [
      wire('im2-e1','im2-p','prompt','im2-i','prompt'),
      wire('im2-e2','im2-i','image','im2-up','image'),
      wire('im2-e3','im2-up','image','im2-out','media'),
    ],
  };
}

function buildImageBatch(): WorkflowTemplate {
  return {
    id: 'tpl-pro-image-batch-select', title: 'Ảnh biến thể ×2 · Chọn ảnh',
    description: 'Một prompt tạo hai biến thể, chọn một ảnh qua Select Image (index 0 hoặc 1). Có thể đổi index sau khi xem kết quả batch; không giả lập chọn ảnh bằng nhánh ảnh đơn.',
    category: 'standard', templateKind: 'workflow', tags: ['T2I', 'Ảnh', 'Batch', 'Select Image'],
    variables: [...imageVariables], defaultValues: imageDefaults, promptTemplate: imagePrompt,
    nodes: [
      prompt('ibs-p', 60, 120, '01 · Prompt biến thể', imagePrompt),
      image('ibs-i', 460, 120, '02 · Tạo hai ảnh', '2'),
      node('ibs-select', 'imageSelect', 860, 120, { title: '03 · Chọn ảnh (index 0)', config: { index: '0' } }),
      out('ibs-out', 1260, 120, 'selected-image'),
    ],
    edges: [
      wire('ibs-e1','ibs-p','prompt','ibs-i','prompt'),
      wire('ibs-e2','ibs-i','images','ibs-select','images'),
      wire('ibs-e3','ibs-select','image','ibs-out','media'),
    ],
  };
}

function buildReferenceScene(): WorkflowTemplate {
  const subject = clean + 'Clean reference portrait of {nhân_vật}, {ngoại_hình}, neutral background, full outfit visible. {phong_cách_hình_ảnh}.';
  const setting = clean + 'Empty location reference of {bối_cảnh}. No people. {phong_cách_hình_ảnh}. Soft daylight, stable geometry.';
  const motion = 'Use reference one for the subject identity and reference two for the location. {nhân_vật}, {ngoại_hình}, stands in {bối_cảnh}. {mục_tiêu}. One static medium-wide shot, preserve the face, wardrobe, environment and light direction. {phong_cách_hình_ảnh}. ' + audio;
  return {
    id: 'tpl-pro-reference-scene', title: 'Reference Video · Nhân vật + Bối cảnh',
    description: 'Tạo hai ảnh tham chiếu riêng rồi đưa vào Reference Images Video. Không dùng cổng Start cùng lúc. Phù hợp khi cần kiểm soát cả nhân vật và không gian trong một clip.',
    category: 'cinematic', templateKind: 'video', tags: ['Reference', 'R2V', 'Nhân vật', 'Bối cảnh', '8s'],
    variables: ['nhân_vật','ngoại_hình','bối_cảnh','mục_tiêu','phong_cách_hình_ảnh','thời_lượng','tỷ_lệ'],
    defaultValues: {'nhân_vật':'a young adult bicycle courier','ngoại_hình':'short black hair, olive jacket, dark trousers, canvas bag','bối_cảnh':'a quiet old brick courtyard','mục_tiêu':'The courier looks up and smiles at a bird','phong_cách_hình_ảnh':'Cinematic realistic, soft daylight','thời_lượng':'8s','tỷ_lệ':'16:9'},
    promptTemplate: motion, durationSpec: { seconds: 8, maxSeconds: 15, extended: false, label: 'Chuẩn Flow · 8s (1 clip, không extend/ghép)' },
    nodes: [
      prompt('rfs-pa',60,60,'01 · Prompt nhân vật',subject),image('rfs-a',460,60,'02 · Ref nhân vật'),
      prompt('rfs-pb',60,400,'03 · Prompt bối cảnh',setting),image('rfs-b',460,400,'04 · Ref bối cảnh'),
      prompt('rfs-pm',460,740,'05 · Prompt chuyển động',motion),
      video('rfs-v','reference',860,400,'06 · Reference Video'),
      out('rfs-out',1260,400,'reference-scene'),
    ],
    edges: [
      wire('rfs-e1','rfs-pa','prompt','rfs-a','prompt'),wire('rfs-e2','rfs-pb','prompt','rfs-b','prompt'),
      wire('rfs-e3','rfs-a','image','rfs-v','references'),wire('rfs-e4','rfs-b','image','rfs-v','references'),
      wire('rfs-e5','rfs-pm','prompt','rfs-v','prompt'),wire('rfs-e6','rfs-v','video','rfs-out','media'),
    ],
  };
}

function buildLastFrameContinuity(): WorkflowTemplate {
  const first = 'Wide static shot in {bối_cảnh}. {nhân_vật}, {ngoại_hình}, {mục_tiêu}. End with the subject stopped in a clear readable pose. Constant light. {phong_cách_hình_ảnh}. ' + audio;
  const second = 'Begin exactly from the supplied start frame. {nhân_vật}, {ngoại_hình}, {kết_thúc}. Keep camera position, environment and light direction unchanged in {bối_cảnh}. {phong_cách_hình_ảnh}. ' + audio;
  return {
    id:'tpl-pro-last-frame-continuity', title:'Nối cảnh liên tục · Last Frame 16s',
    description:'Tạo clip 1, trích frame cuối thật và upload vào cùng project Flow, dùng ảnh đó làm Start của clip 2. Stitch hai clip theo thứ tự với hard cut. Không dùng cổng lastFrame chưa được hỗ trợ.',
    category:'cinematic', templateKind:'workflow', tags:['Continuity','Video Last Frame','I2V','Stitch','16s'],
    variables:['nhân_vật','ngoại_hình','bối_cảnh','mục_tiêu','kết_thúc','phong_cách_hình_ảnh','thời_lượng','tỷ_lệ'],
    defaultValues:{'nhân_vật':'a small orange delivery robot','ngoại_hình':'rounded orange metal shell, two dark wheels and a blue status light','bối_cảnh':'a quiet covered walkway with stone tiles','mục_tiêu':'rolls slowly toward a wooden door and stops','kết_thúc':'turns slightly toward the doorway and waits','phong_cách_hình_ảnh':'Cinematic stylized 3D animation, soft overcast light','thời_lượng':'16s','tỷ_lệ':'16:9'},
    durationFormula:{mode:'multi-scene-concat',shotCount:2,secondsPerShot:8,totalSeconds:16,extendStages:0,formulaLabel:'2 cảnh × 8s = 16s',presets:[{label:'10s (2×5s)',totalDuration:'10s',formula:'2 × 5s'},{label:'16s (2×8s)',totalDuration:'16s',formula:'2 × 8s'}]},
    nodes:[
      prompt('lfc-p1',60,100,'01 · Prompt cảnh 1',first),video('lfc-v1','t2v',460,100,'02 · T2V cảnh 1'),
      node('lfc-frame','videoLastFrame',860,100,{title:'03 · Trích frame cuối thật'}),
      prompt('lfc-p2',860,440,'04 · Prompt cảnh 2',second),
      video('lfc-v2','i2v',1260,100,'05 · I2V cảnh 2'),
      node('lfc-stitch','videoConcat',1660,100,{title:'06 · Stitch 2 cảnh',config:{transition:'cut',fps:'24',expectedClipCount:'2',expectedDurationSeconds:'16',outputName:'continuity.webm'}}),
      out('lfc-out',2060,100,'continuity'),
    ],
    edges:[
      wire('lfc-e1','lfc-p1','prompt','lfc-v1','prompt'),wire('lfc-e2','lfc-v1','video','lfc-frame','video'),
      wire('lfc-e3','lfc-frame','image','lfc-v2','image'),wire('lfc-e4','lfc-p2','prompt','lfc-v2','prompt'),
      wire('lfc-e5','lfc-v1','video','lfc-stitch','videos'),wire('lfc-e6','lfc-v2','video','lfc-stitch','videos'),
      wire('lfc-e7','lfc-stitch','video','lfc-out','media'),
    ],
  };
}

function buildVideo1080p(): WorkflowTemplate {
  const text = 'A single wide shot of {chủ_đề} in {bối_cảnh}. {mục_tiêu}. One slow camera push-in, stable light and subject details. {phong_cách_hình_ảnh}. ' + audio;
  return {
    id:'tpl-pro-video-delivery-1080p',title:'Video Delivery 1080p · T2V và Upscale',
    description:'Tạo clip 720p bằng Flow, nâng lên 1080p trước khi xuất. Kiểm tra khả năng upscale của tài khoản; không đưa video Stitch cục bộ vào Video Upscale.',
    category:'standard',templateKind:'video',tags:['T2V','Video Upscale','1080p','Delivery'],
    variables:['chủ_đề','bối_cảnh','mục_tiêu','phong_cách_hình_ảnh','thời_lượng','tỷ_lệ'],
    defaultValues:{'chủ_đề':'a vintage wooden sailboat','bối_cảnh':'a sheltered lake at dawn','mục_tiêu':'the boat glides slowly across calm water','phong_cách_hình_ảnh':'Cinematic realistic, subtle natural color','thời_lượng':'8s','tỷ_lệ':'16:9'},
    promptTemplate:text,durationSpec:{seconds:8,maxSeconds:15,extended:false,label:'Chuẩn Flow · 8s (1 clip, không extend/ghép)'},
    nodes:[
      prompt('vd-p',60,120,'01 · Prompt video',text),video('vd-v','t2v',460,120,'02 · Video gốc 720p'),
      node('vd-up','videoUpscale',860,120,{title:'03 · Nâng video 1080p',config:{targetResolution:'1080p',aspectRatio:'16:9'}}),
      out('vd-out',1260,120,'video-delivery-1080p'),
    ],
    edges:[wire('vd-e1','vd-p','prompt','vd-v','prompt'),wire('vd-e2','vd-v','video','vd-up','video'),wire('vd-e3','vd-up','video','vd-out','media')],
  };
}

function buildLocalImageWatermarkClean(): WorkflowTemplate {
  return {
    id: 'tpl-pro-local-image-watermark-clean',
    title: 'Xóa watermark ảnh cục bộ · 0 cr',
    description: 'Tải ảnh Gemini/Flow có sẵn từ máy (hoặc kho Media), xóa sạch watermark ngôi sao hoàn toàn cục bộ 0 credit rồi xuất ảnh sạch. Giữ nguyên độ phân giải và ảnh gốc.',
    category: 'standard',
    templateKind: 'workflow',
    tags: ['Watermark', 'Ảnh', 'Cục bộ', '0 cr', 'Từ ảnh sẵn'],
    variables: ['chủ_đề', 'phong_cách_hình_ảnh', 'tỷ_lệ'],
    defaultValues: {
      'chủ_đề': 'Ảnh Gemini / Google Flow tải lên từ máy',
      'phong_cách_hình_ảnh': 'Giữ nguyên chất lượng ảnh gốc · Xóa watermark cục bộ 0 cr',
      'tỷ_lệ': '16:9',
    },
    nodes: sanitizeTemplateNodes([
      node('wmi-in', 'imageInput', 60, 120, { title: '01 · Ảnh của bạn (chọn hoặc kéo thả)' }),
      node('wmi-clean', 'imageWatermarkRemove', 460, 120, {
        title: '02 · Xóa watermark ảnh (0 cr)',
        config: { processing: 'Local', preserveOriginal: 'true' },
      }),
      out('wmi-out', 860, 120, 'clean-image-no-wm'),
    ]),
    edges: [
      wire('wmi-e1', 'wmi-in', 'image', 'wmi-clean', 'image'),
      wire('wmi-e2', 'wmi-clean', 'image', 'wmi-out', 'media'),
    ],
  };
}

function buildLocalVideoWatermarkClean(): WorkflowTemplate {
  return {
    id: 'tpl-pro-local-video-watermark-clean',
    title: 'Xóa watermark video cục bộ · 0 cr',
    description: 'Nạp video Veo/Flow có sẵn của bạn, tự động xóa watermark bằng bộ xử lý cục bộ (0 credit, giữ nguyên âm thanh và ảnh gốc) rồi xuất MP4 sạch.',
    category: 'standard',
    templateKind: 'workflow',
    tags: ['Watermark', 'Video', 'Cục bộ', '0 cr', 'Từ video sẵn'],
    variables: ['chủ_đề', 'phong_cách_hình_ảnh', 'tỷ_lệ'],
    defaultValues: {
      'chủ_đề': 'Video Google Flow / Veo có sẵn',
      'phong_cách_hình_ảnh': 'Giữ nguyên âm thanh gốc · Xóa watermark cục bộ 0 cr',
      'tỷ_lệ': '16:9',
    },
    nodes: sanitizeTemplateNodes([
      node('wmv-in', 'videoInput', 60, 120, { title: '01 · Video của bạn (chọn từ dự án)' }),
      node('wmv-clean', 'videoWatermarkRemove', 460, 120, {
        title: '02 · Xóa watermark video (0 cr)',
        config: { processing: 'Local', denoiseMode: 'fast', preserveOriginal: 'true' },
      }),
      out('wmv-out', 860, 120, 'clean-video-no-wm'),
    ]),
    edges: [
      wire('wmv-e1', 'wmv-in', 'video', 'wmv-clean', 'video'),
      wire('wmv-e2', 'wmv-clean', 'video', 'wmv-out', 'media'),
    ],
  };
}

function buildPhotoToVideoClean8s(): WorkflowTemplate {
  const motion = 'Animate directly from the supplied start photograph of {chủ_đề} in {bối_cảnh}. {mục_tiêu}. One slow, smooth camera dolly-in with stable lighting and faithful subject geometry. {phong_cách_hình_ảnh}. ' + audio;
  return {
    id: 'tpl-pro-photo-to-video-8s',
    title: 'Ảnh sẵn của bạn → Video 8s + Xóa WM',
    description: 'Biến ảnh sản phẩm hoặc ảnh nhân vật có sẵn của bạn thành video 8 giây chuẩn Google Flow (Image-to-Video), tự động xóa watermark video cục bộ (0 cr) trước khi xuất.',
    category: 'standard',
    templateKind: 'video',
    tags: ['Từ ảnh sẵn', 'I2V', 'Watermark', '8s'],
    variables: ['chủ_đề', 'bối_cảnh', 'mục_tiêu', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'chủ_đề': 'the main hero subject from the uploaded photo',
      'bối_cảnh': 'the exact scene and lighting of the uploaded photo',
      'mục_tiêu': 'subtle natural motion brings the subject to life while keeping exact proportions',
      'phong_cách_hình_ảnh': 'Cinematic realistic, natural motion, consistent lighting',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    promptTemplate: motion,
    durationSpec: { seconds: 8, maxSeconds: 15, extended: false, label: 'Chuẩn Flow · 8s (1 clip, không extend/ghép)' },
    nodes: sanitizeTemplateNodes([
      node('p2v-in', 'imageInput', 60, 60, { title: '01 · Ảnh gốc của bạn (kéo thả hoặc chọn)' }),
      prompt('p2v-p', 60, 380, '02 · Prompt chuyển động 8s', motion),
      video('p2v-v', 'i2v', 460, 220, '03 · Image to Video 8s'),
      node('p2v-clean', 'videoWatermarkRemove', 860, 220, {
        title: '04 · Xóa watermark video (0 cr)',
        config: { processing: 'Local', denoiseMode: 'fast', preserveOriginal: 'true' },
      }),
      out('p2v-out', 1260, 220, 'photo-to-video-clean-8s'),
    ]),
    edges: [
      wire('p2v-e1', 'p2v-in', 'image', 'p2v-v', 'image'),
      wire('p2v-e2', 'p2v-p', 'prompt', 'p2v-v', 'prompt'),
      wire('p2v-e3', 'p2v-v', 'video', 'p2v-clean', 'video'),
      wire('p2v-e4', 'p2v-clean', 'video', 'p2v-out', 'media'),
    ],
  };
}

export const PRACTICAL_WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  buildImage2k(),
  buildImageBatch(),
  buildReferenceScene(),
  buildLastFrameContinuity(),
  buildVideo1080p(),
  buildLocalImageWatermarkClean(),
  buildLocalVideoWatermarkClean(),
  buildPhotoToVideoClean8s(),
];
