/**
 * Built-in professional templates: character design + single-clip (8s) shorts.
 *
 * Every graph here is a real, validator-clean Google Flow pipeline (no mock data):
 *   - Nhân vật : character bible sheet (4K) and a 3-scene identity-consistency set.
 *   - Video mẫu: product hero, cinematic establishing shot, before/after morph.
 *
 * Authoring rules baked into every prompt (see promptSkills/promptRules.ts):
 *   - First line declares the text policy (NO TEXT IN THE IMAGE) so refs stay clean.
 *   - One main action and at most one camera move per clip, constant lighting.
 *   - Diegetic audio only (no per-clip BGM), no hex codes / Kelvin values / em dashes.
 *   - No "the same X" backward references; identity is carried by reference edges.
 *
 * Imports are intentionally limited to ../model, ../customTemplateStorage and
 * ../videoTemplateVariables to keep the dependency graph acyclic.
 */
import { node, type FlowEdge, type FlowNode } from '../model';
import {
  attachSampleCharacterOutputToNodes,
  type SampleCharacterOutputSpec,
  type StandardFlowDurationSpec,
  type WorkflowTemplate,
} from '../customTemplateStorage';
import {
  CHARACTER_SHEET_BLUEPRINT_SECTIONS,
  STANDARD_FLOW_MAX_DURATION_SECONDS,
} from '../videoTemplateVariables';

// Edge palette: must match the wire colors used across the studio.
const W_PROMPT = { stroke: '#9a52f8' };
const W_IMAGE = { stroke: '#4e9fff' };
const W_VIDEO = { stroke: '#3ad39c' };

const edge = (
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  style: { stroke: string },
): FlowEdge => ({
  id,
  source,
  sourceHandle,
  target,
  targetHandle,
  type: 'default',
  animated: false,
  style,
});

const TEXT_POLICY = 'NO TEXT IN THE IMAGE. No captions, titles, labels, logos, signage text or watermarks anywhere in the frame.';
const NO_TEXT_VIDEO = 'No music, no voice-over, no on-screen text.';

// Built-ins deliberately ship WITHOUT `preview` (the UI renders a neutral placeholder).
// SampleCharacterOutputSpec.preview is a required field, so character samples carry an
// empty-src image descriptor that resolves to the same neutral placeholder.
const placeholderPreview = (alt: string): SampleCharacterOutputSpec['preview'] => ({
  kind: 'image',
  src: '',
  alt,
  aspect: '16/9',
});

const standardFlowDuration = (seconds: number): StandardFlowDurationSpec => ({
  seconds,
  maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
  extended: false,
  label: `Chuẩn Flow · ${seconds}s (1 clip, không extend/ghép)`,
});

// ---------------------------------------------------------------------------
// 1. Character Bible Sheet 4K
// ---------------------------------------------------------------------------

const CHARACTER_BIBLE_PROMPT = [
  'NO TEXT IN THE IMAGE. No labels, captions, logos or watermarks.',
  'Professional character design reference sheet, {phong_cách_hình_ảnh}, light-grey seamless studio backdrop, soft even diffuse light.',
  'Character: {nhân_vật}. Wardrobe and features: {ngoại_hình}. Personality in posture: {tính_cách}.',
  'Layout, left to right: one large head-and-shoulders hero portrait, calm confident expression; four full-body standing views in a relaxed A-pose at equal height: front, three-quarter left, left profile, back; a 2 by 3 grid of six head-and-shoulders expressions: smile, laugh, surprise, curiosity, determination, tiredness.',
  'Strict consistency: identical face, hairstyle, skin tone, outfit and proportions in every panel. Sharp focus, true-to-life skin texture.',
].join('\n');

const buildCharacterBibleSheet = (): WorkflowTemplate => {
  const sample: SampleCharacterOutputSpec = {
    characterName: 'Lan Anh · Chủ quán cà phê (29 tuổi)',
    roleSummary: 'Nhân vật chính đời thường · Điềm tĩnh, tinh tế, ấm áp với khách quen',
    visualAppearance:
      'Tóc đen ngang vai rẽ lệch, da ngăm ấm, nốt ruồi nhỏ dưới mắt trái, tạp dề linen kem ngoài sơ mi xanh xô thơm, quần jean, giày da trắng',
    colorPalette: ['#7A9E7E', '#F3EAD7', '#2F3E55', '#C9A24B', '#C69C79'],
    outputFormat: 'Character Bible Sheet 16:9 · nâng 4K (PNG)',
    preview: placeholderPreview('Character Bible Sheet · Lan Anh'),
    outputNodeId: 'cbs-out',
    highlights: ['Hero + Turnaround 4 góc', '6 biểu cảm chuẩn', 'Khóa DNA khuôn mặt & trang phục', 'Nâng 4K sẵn dùng làm Ref'],
  };
  const rawNodes: FlowNode[] = [
    node('cbs-p', 'prompt', 60, 120, {
      title: '01 · Prompt Character Bible',
      config: { prompt: CHARACTER_BIBLE_PROMPT },
    }),
    node('cbs-sheet-img', 't2i', 440, 120, {
      title: '02 · Bảng nhân vật 16:9 (Nano Banana Pro)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('cbs-up', 'imageUpscale', 840, 120, {
      title: '03 · Nâng 4K bảng nhân vật',
      config: { targetResolution: '4K' },
    }),
    node('cbs-out', 'download', 1240, 120, {
      title: '04 · Xuất Character Bible 4K (nhân vật mẫu)',
      config: { format: 'Original media', fileName: 'character-bible-sheet-4k.png' },
    }),
  ];
  return {
    id: 'tpl-pro-character-bible-sheet',
    title: 'Character Bible Sheet 4K (Hero + Turnaround + Biểu cảm)',
    description:
      'Một lần tạo ra bảng thiết kế nhân vật chuẩn studio 16:9: chân dung hero, turnaround 4 góc (Trước, 3/4, Nghiêng, Sau) và 6 biểu cảm, rồi nâng 4K. Dùng làm ảnh tham chiếu khóa khuôn mặt, tóc và trang phục cho mọi cảnh sau. Cần gói tài khoản Flow hỗ trợ Upscale 4K.',
    category: 'cinematic',
    templateKind: 'character',
    tags: ['CharacterSheet', 'Turnaround', 'Biểu cảm', 'Ref khóa nhân vật', '4K'],
    variables: ['nhân_vật', 'ngoại_hình', 'tính_cách', 'phong_cách_hình_ảnh'],
    defaultValues: {
      'nhân_vật': 'Lan Anh, a 29-year-old Vietnamese woman, boutique café owner, 163 cm, slim athletic build',
      'ngoại_hình':
        'shoulder-length black hair with side-swept fringe, warm olive skin, small mole under the left eye, cream linen apron over a sage-green shirt, dark denim jeans, white leather sneakers, thin gold hoop earrings',
      'tính_cách': 'calm, observant and warm, quietly confident with regular customers',
      'phong_cách_hình_ảnh': 'Cinematic realistic, soft natural window light',
    },
    promptTemplate: CHARACTER_BIBLE_PROMPT,
    blueprintSections: CHARACTER_SHEET_BLUEPRINT_SECTIONS,
    sampleCharacterOutput: sample,
    nodes: attachSampleCharacterOutputToNodes(rawNodes, sample),
    edges: [
      edge('cbs-e1', 'cbs-p', 'prompt', 'cbs-sheet-img', 'prompt', W_PROMPT),
      edge('cbs-e2', 'cbs-sheet-img', 'image', 'cbs-up', 'image', W_IMAGE),
      edge('cbs-e3', 'cbs-up', 'image', 'cbs-out', 'media', W_IMAGE),
    ],
  };
};

// ---------------------------------------------------------------------------
// 2. Character consistency: hero reference -> 3 coverage scenes
// ---------------------------------------------------------------------------

const IDENTITY_LOCK =
  'Use the attached reference image as the strict identity guide: identical face, hairstyle, skin tone, body proportions, outfit and accessories.';

const CONSISTENCY_HERO_PROMPT = [
  TEXT_POLICY,
  'Character identity reference portrait, {phong_cách_hình_ảnh}. Subject: {nhân_vật}. Wardrobe and features: {ngoại_hình}. Personality visible in posture: {tính_cách}.',
  'Three-quarter-length framing from head to mid-thigh, facing the camera with a relaxed neutral expression, eyes to lens, arms relaxed. Plain light-grey seamless backdrop, soft even diffuse light from the front left, sharp focus on the face, true-to-life skin texture, every outfit color and accessory clearly visible.',
].join('\n');

const CONSISTENCY_SCENE_A_PROMPT = [
  TEXT_POLICY,
  IDENTITY_LOCK,
  'Scene 1 of 3, wide establishing frame: {nhân_vật} in {bối_cảnh}, {thời_gian}. Action: {mục_tiêu}.',
  'Full body visible with the subject in the left third, environment readable around them, natural light consistent with the time of day. {phong_cách_hình_ảnh}, shallow depth of field on the background, film-still composition.',
].join('\n');

const CONSISTENCY_SCENE_B_PROMPT = [
  TEXT_POLICY,
  IDENTITY_LOCK,
  'Scene 2 of 3, medium shot waist-up: {nhân_vật} in {bối_cảnh}, {thời_gian}. Moment: {xung_đột}.',
  'Eye-level lens, subject slightly off-center, natural expression that matches {tính_cách}, light direction and color consistent with the time of day. {phong_cách_hình_ảnh}, shallow depth of field, film-still composition.',
].join('\n');

const CONSISTENCY_SCENE_C_PROMPT = [
  TEXT_POLICY,
  IDENTITY_LOCK,
  'Scene 3 of 3, close-up on face and shoulders: {nhân_vật} in {bối_cảnh}, {thời_gian}. Moment: {kết_thúc}.',
  'Eyes slightly off-lens, subtle emotional reaction, background softly out of focus, skin and fabric detail preserved, light direction and color consistent with the time of day. {phong_cách_hình_ảnh}, film-still composition.',
].join('\n');

const buildCharacterConsistencyScenes = (): WorkflowTemplate => {
  const sample: SampleCharacterOutputSpec = {
    characterName: 'Quân · Nhiếp ảnh gia du lịch (34 tuổi)',
    roleSummary: 'Nhân vật xuyên suốt 3 cảnh · Lặng lẽ, kiên nhẫn, nhạy với ánh sáng',
    visualAppearance:
      'Tóc nâu đen gợn sóng ngắn, râu lún phún, kính gọng đồi mồi tròn, áo khoác sáp màu vàng mù tạt ngoài áo thun navy, quần cargo olive, dây đeo máy ảnh da nâu',
    colorPalette: ['#D9A520', '#1F2A44', '#6B7442', '#8A5A3B', '#E6D9C3'],
    outputFormat: 'Ảnh hero 16:9 + 3 cảnh đồng nhất (Wide / Medium / Close-up, PNG)',
    preview: placeholderPreview('Bộ 3 cảnh nhân vật đồng nhất · Quân'),
    outputNodeId: 'ccs-hero-out',
    highlights: ['1 ảnh hero khóa danh tính', '3 cỡ cảnh Wide / Medium / Close-up', 'Cùng khuôn mặt & trang phục qua Ref'],
  };
  const rawNodes: FlowNode[] = [
    // Hero reference row
    node('ccs-hero-p', 'prompt', 60, 60, {
      title: '01 · Prompt Ảnh Hero (Ref danh tính)',
      config: { prompt: CONSISTENCY_HERO_PROMPT },
    }),
    node('ccs-hero-img', 't2i', 440, 60, {
      title: '02 · Ảnh Hero khóa nhân vật (Nano Banana Pro)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('ccs-hero-out', 'download', 840, 60, {
      title: '03 · Xuất ảnh Hero (nhân vật mẫu)',
      config: { format: 'Original media', fileName: 'character-hero-reference.png' },
    }),
    // Scene A: wide
    node('ccs-a-p', 'prompt', 440, 380, {
      title: '04 · Prompt Cảnh 1 · Wide',
      config: { prompt: CONSISTENCY_SCENE_A_PROMPT },
    }),
    node('ccs-a-img', 't2i', 840, 380, {
      title: '05 · Cảnh 1 · Wide (Ref hero)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('ccs-a-out', 'download', 1240, 380, {
      title: '06 · Xuất Cảnh 1',
      config: { format: 'Original media', fileName: 'character-scene-1-wide.png' },
    }),
    // Scene B: medium
    node('ccs-b-p', 'prompt', 440, 720, {
      title: '07 · Prompt Cảnh 2 · Medium',
      config: { prompt: CONSISTENCY_SCENE_B_PROMPT },
    }),
    node('ccs-b-img', 't2i', 840, 720, {
      title: '08 · Cảnh 2 · Medium (Ref hero)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('ccs-b-out', 'download', 1240, 720, {
      title: '09 · Xuất Cảnh 2',
      config: { format: 'Original media', fileName: 'character-scene-2-medium.png' },
    }),
    // Scene C: close-up
    node('ccs-c-p', 'prompt', 440, 1060, {
      title: '10 · Prompt Cảnh 3 · Close-up',
      config: { prompt: CONSISTENCY_SCENE_C_PROMPT },
    }),
    node('ccs-c-img', 't2i', 840, 1060, {
      title: '11 · Cảnh 3 · Close-up (Ref hero)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('ccs-c-out', 'download', 1240, 1060, {
      title: '12 · Xuất Cảnh 3',
      config: { format: 'Original media', fileName: 'character-scene-3-closeup.png' },
    }),
  ];
  return {
    id: 'tpl-pro-character-consistency-scenes',
    title: 'Nhân vật đồng nhất qua 3 cảnh (Hero Ref → Wide / Medium / Close-up)',
    description:
      'Tạo 1 ảnh hero làm tham chiếu danh tính, rồi dựng 3 cảnh phủ cỡ (toàn, trung, cận) bằng đầu vào Ref để giữ nguyên khuôn mặt, tóc và trang phục. Ba cảnh đi theo mạch Mục tiêu → Xung đột → Kết thúc, sẵn sàng làm keyframe cho video.',
    category: 'cinematic',
    templateKind: 'character',
    tags: ['NhânVậtĐồngNhất', 'Ref', 'Coverage', 'Keyframe'],
    variables: [
      'nhân_vật',
      'ngoại_hình',
      'tính_cách',
      'bối_cảnh',
      'thời_gian',
      'mục_tiêu',
      'xung_đột',
      'kết_thúc',
      'phong_cách_hình_ảnh',
      'tỷ_lệ',
    ],
    defaultValues: {
      'nhân_vật': 'Quân, a 34-year-old Vietnamese travel photographer, 178 cm, lean build',
      'ngoại_hình':
        'short wavy dark-brown hair, light stubble, round tortoiseshell glasses, mustard-yellow waxed-cotton jacket over a navy t-shirt, olive cargo trousers, brown leather camera strap across the chest',
      'tính_cách': 'patient, quiet and attentive to light',
      'bối_cảnh': 'a riverside street in the old town of Hội An with yellow walls and wooden shutters',
      'thời_gian': 'early morning under soft overcast light',
      'mục_tiêu': 'he sets up his camera on the embankment to capture the first light on the yellow walls',
      'xung_đột': 'a sudden light drizzle starts and he shields the camera under his jacket',
      'kết_thúc': 'the drizzle fades and he smiles at the photo he just took',
      'phong_cách_hình_ảnh': 'Cinematic realistic, natural color grading, true-to-life skin texture',
      'tỷ_lệ': '16:9',
    },
    promptTemplate: CONSISTENCY_HERO_PROMPT,
    sampleCharacterOutput: sample,
    nodes: attachSampleCharacterOutputToNodes(rawNodes, sample),
    edges: [
      edge('ccs-e-hp', 'ccs-hero-p', 'prompt', 'ccs-hero-img', 'prompt', W_PROMPT),
      edge('ccs-e-hout', 'ccs-hero-img', 'image', 'ccs-hero-out', 'media', W_IMAGE),
      edge('ccs-e-ap', 'ccs-a-p', 'prompt', 'ccs-a-img', 'prompt', W_PROMPT),
      edge('ccs-e-aref', 'ccs-hero-img', 'image', 'ccs-a-img', 'references', W_IMAGE),
      edge('ccs-e-aout', 'ccs-a-img', 'image', 'ccs-a-out', 'media', W_IMAGE),
      edge('ccs-e-bp', 'ccs-b-p', 'prompt', 'ccs-b-img', 'prompt', W_PROMPT),
      edge('ccs-e-bref', 'ccs-hero-img', 'image', 'ccs-b-img', 'references', W_IMAGE),
      edge('ccs-e-bout', 'ccs-b-img', 'image', 'ccs-b-out', 'media', W_IMAGE),
      edge('ccs-e-cp', 'ccs-c-p', 'prompt', 'ccs-c-img', 'prompt', W_PROMPT),
      edge('ccs-e-cref', 'ccs-hero-img', 'image', 'ccs-c-img', 'references', W_IMAGE),
      edge('ccs-e-cout', 'ccs-c-img', 'image', 'ccs-c-out', 'media', W_IMAGE),
    ],
  };
};

// ---------------------------------------------------------------------------
// 3. Product hero 8s: packshot -> slow dolly-in (i2v, Start frame)
// ---------------------------------------------------------------------------

const PRODUCT_PACKSHOT_PROMPT = [
  TEXT_POLICY + ' No engraving, packaging text or brand marks on the product.',
  'Premium commercial packshot of {chủ_đề}. Finish and materials: {ngoại_hình}. Placed on {bối_cảnh}. {phong_cách_hình_ảnh}.',
  'Three-quarter front view at eye level, product centered with generous negative space on all sides, one large soft key light from the upper left with a gentle rim light on the right edge, subtle natural reflection on the surface, crisp edges, accurate material rendering. No hands, no people, no other props.',
].join('\n');

const PRODUCT_DOLLY_PROMPT = [
  'NO TEXT IN THE IMAGE.',
  'A slow, steady dolly-in toward {chủ_đề}: the shot starts at a medium-wide framing and ends on a tight three-quarter close-up of the product. The product stays completely still on {bối_cảnh} and the background stays static.',
  'Constant soft studio light from the upper left; highlights glide gently across the {ngoại_hình} finish only because of the camera parallax. No cuts, no zoom, no rotation of the product.',
  'Audio: a faint low room tone with a barely audible air hum. ' + NO_TEXT_VIDEO,
].join('\n');

const buildProductHero8s = (): WorkflowTemplate => {
  const rawNodes: FlowNode[] = [
    node('phr-img-p', 'prompt', 60, 60, {
      title: '01 · Prompt Packshot sản phẩm',
      config: { prompt: PRODUCT_PACKSHOT_PROMPT },
    }),
    node('phr-img', 't2i', 440, 60, {
      title: '02 · Packshot khung đầu (Nano Banana Pro)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('phr-mo-p', 'prompt', 440, 360, {
      title: '03 · Prompt Dolly-in 8s',
      config: { prompt: PRODUCT_DOLLY_PROMPT },
    }),
    node('phr-vid', 'i2v', 840, 200, {
      title: '04 · Video Hero 8s (Omni 1.2 Flash · Start frame)',
      config: {
        model: 'Omni 1.2 Flash',
        mode: 'Khung hình',
        duration: '8 seconds',
        aspectRatio: '16:9',
        resolution: '720p',
        targetResolution: '720p',
        batchCount: '1',
      },
    }),
    node('phr-out', 'download', 1240, 200, {
      title: '05 · Xuất Product Hero 8s',
      config: { format: 'Original media', fileName: 'product-hero-8s.mp4' },
    }),
  ];
  return {
    id: 'tpl-pro-product-hero-8s',
    title: 'Product Hero 8s · Dolly-in thương mại',
    description:
      'Quảng cáo sản phẩm 1 clip 8 giây chuẩn TVC: tạo ảnh packshot sạch (không chữ, không logo) làm khung đầu, rồi Image-to-Video với một chuyển động duy nhất là slow dolly-in, ánh sáng cố định, âm thanh hiện trường nhẹ. Không extend, không ghép.',
    category: 'standard',
    templateKind: 'video',
    tags: ['Sản phẩm', 'TVC', 'Packshot', 'Dolly-in', '8s'],
    variables: ['chủ_đề', 'ngoại_hình', 'bối_cảnh', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'chủ_đề': 'a matte charcoal stainless-steel insulated water bottle with a flat black cap',
      'ngoại_hình': 'brushed steel body with a fine matte powder coating and a soft satin sheen',
      'bối_cảnh': 'a polished dark concrete plinth against a seamless warm-grey studio backdrop',
      'phong_cách_hình_ảnh': 'Commercial product photography, clean realistic rendering, neutral color grading',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    promptTemplate: PRODUCT_DOLLY_PROMPT,
    durationSpec: standardFlowDuration(8),
    nodes: rawNodes,
    edges: [
      edge('phr-e1', 'phr-img-p', 'prompt', 'phr-img', 'prompt', W_PROMPT),
      edge('phr-e2', 'phr-img', 'image', 'phr-vid', 'image', W_IMAGE),
      edge('phr-e3', 'phr-mo-p', 'prompt', 'phr-vid', 'prompt', W_PROMPT),
      edge('phr-e4', 'phr-vid', 'video', 'phr-out', 'media', W_VIDEO),
    ],
  };
};

// ---------------------------------------------------------------------------
// 4. Cinematic establishing shot 8s (t2v)
// ---------------------------------------------------------------------------

const ESTABLISHING_PROMPT = [
  'NO TEXT IN THE IMAGE. No captions, titles, signage text or watermarks.',
  'Cinematic establishing shot of {bối_cảnh}, {thời_gian}. Atmosphere: {thế_giới}. Genre mood: {thể_loại}. Visual style: {phong_cách_hình_ảnh}.',
  'One continuous 8-second shot with a single slow crane-up that rises smoothly from low level to reveal the wider scene. The only motion in the frame is natural ambient movement: mist drifts slowly across the scene. No people in the foreground. Lighting from a single natural source that stays constant for the whole shot.',
  'Audio: diegetic ambience only, gentle water lapping, distant birds and a soft rope creak. ' + NO_TEXT_VIDEO,
].join('\n');

const buildCinematicEstablishing8s = (): WorkflowTemplate => {
  const rawNodes: FlowNode[] = [
    node('ces-p', 'prompt', 60, 140, {
      title: '01 · Prompt Establishing Shot',
      config: { prompt: ESTABLISHING_PROMPT },
    }),
    node('ces-vid', 't2v', 440, 140, {
      title: '02 · Establishing 8s (Omni 1.2 Flash)',
      config: {
        model: 'Omni 1.2 Flash',
        duration: '8 seconds',
        aspectRatio: '16:9',
        resolution: '720p',
        targetResolution: '720p',
      },
    }),
    node('ces-out', 'download', 840, 140, {
      title: '03 · Xuất Establishing 8s',
      config: { format: 'Original media', fileName: 'establishing-shot-8s.mp4' },
    }),
  ];
  return {
    id: 'tpl-pro-cinematic-establishing-8s',
    title: 'Cinematic Establishing Shot 8s',
    description:
      'Cảnh mở đầu điện ảnh 8 giây từ một prompt: bối cảnh, thời điểm trong ngày và không khí rõ ràng, đúng một chuyển động camera (slow crane-up), một nguồn sáng duy nhất và âm thanh hiện trường tự nhiên, không nhạc nền. Phù hợp làm shot mở đầu cho phim ngắn hoặc intro kênh.',
    category: 'cinematic',
    templateKind: 'video',
    tags: ['Establishing', 'Điện ảnh', 'T2V', 'Ambience', '8s'],
    variables: ['thể_loại', 'thế_giới', 'bối_cảnh', 'thời_gian', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'thể_loại': 'contemplative drama',
      'thế_giới': 'a tranquil, lived-in working coastal community',
      'bối_cảnh':
        'a fishing village on a Vietnamese coastal bay, wooden boats moored along a stone jetty with tile-roofed houses climbing the hillside behind',
      'thời_gian': 'first light at dawn, low warm sun breaking through thin sea mist, calm weather',
      'phong_cách_hình_ảnh': 'Cinematic realistic, natural color grading, soft atmospheric depth',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    promptTemplate: ESTABLISHING_PROMPT,
    durationSpec: standardFlowDuration(8),
    nodes: rawNodes,
    edges: [
      edge('ces-e1', 'ces-p', 'prompt', 'ces-vid', 'prompt', W_PROMPT),
      edge('ces-e2', 'ces-vid', 'video', 'ces-out', 'media', W_VIDEO),
    ],
  };
};

// ---------------------------------------------------------------------------
// 5. Before/After morph 8s (Start + End frame interpolation)
// ---------------------------------------------------------------------------

const MORPH_START_PROMPT = [
  TEXT_POLICY,
  'BEFORE state of {chủ_đề}, interior of {bối_cảnh}. Condition: {xung_đột}.',
  'Locked wide eye-level frame from the doorway, centered composition, window on the left side of the frame, soft overcast daylight coming only from that window. {phong_cách_hình_ảnh}, sharp focus, natural color.',
].join('\n');

const MORPH_END_PROMPT = [
  TEXT_POLICY,
  'AFTER state of {chủ_đề}, interior of {bối_cảnh}. Condition: {kết_thúc}.',
  'Identical camera position, lens, framing and window placement as the first frame: locked wide eye-level frame from the doorway, centered composition, window on the left side of the frame, soft overcast daylight coming only from that window. {phong_cách_hình_ảnh}, sharp focus, natural color.',
].join('\n');

const MORPH_MOTION_PROMPT = [
  'NO TEXT IN THE IMAGE.',
  'A smooth transformation reveal from the first frame to the last frame: the surfaces and furnishings of {bối_cảnh} gradually restore and rearrange in place, from "{xung_đột}" to "{kết_thúc}". The camera holds a locked wide framing with no camera movement. Daylight from the window on the left stays constant throughout.',
  'Audio: soft room tone with subtle natural sounds of wood and fabric settling. ' + NO_TEXT_VIDEO,
].join('\n');

const buildBeforeAfterMorph8s = (): WorkflowTemplate => {
  const rawNodes: FlowNode[] = [
    node('bam-s-p', 'prompt', 60, 60, {
      title: '01 · Prompt Khung ĐẦU (Before)',
      config: { prompt: MORPH_START_PROMPT },
    }),
    node('bam-s-img', 't2i', 440, 60, {
      title: '02 · Ảnh Before (Nano Banana Pro)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('bam-e-p', 'prompt', 60, 400, {
      title: '03 · Prompt Khung CUỐI (After)',
      config: { prompt: MORPH_END_PROMPT },
    }),
    node('bam-e-img', 't2i', 440, 400, {
      title: '04 · Ảnh After (Nano Banana Pro)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('bam-mo-p', 'prompt', 840, 640, {
      title: '05 · Prompt Chuyển hóa 8s',
      config: { prompt: MORPH_MOTION_PROMPT },
    }),
    node('bam-vid', 'interpolation', 1240, 230, {
      title: '06 · Morph Start → End 8s (Omni 1.2 Flash)',
      config: {
        model: 'Omni 1.2 Flash',
        mode: 'Khung hình',
        duration: '8 seconds',
        aspectRatio: '16:9',
        resolution: '720p',
        targetResolution: '720p',
        batchCount: '1',
      },
    }),
    node('bam-out', 'download', 1640, 230, {
      title: '07 · Xuất Before/After 8s',
      config: { format: 'Original media', fileName: 'before-after-morph-8s.mp4' },
    }),
  ];
  return {
    id: 'tpl-pro-before-after-morph-8s',
    title: 'Before/After Morph 8s (Start → End Frame)',
    description:
      'Video biến đổi Trước/Sau 8 giây: tạo hai khung hình cùng góc máy (khung đầu = hiện trạng, khung cuối = kết quả), sau đó nội suy Start → End thành một cú reveal mượt. Camera khóa cố định, ánh sáng không đổi, nên chuyển hóa sạch và dễ tin. Phù hợp cải tạo nhà, makeover, phục chế.',
    category: 'cinematic',
    templateKind: 'video',
    tags: ['BeforeAfter', 'Morph', 'Interpolation', 'Reveal', '8s'],
    variables: ['chủ_đề', 'bối_cảnh', 'xung_đột', 'kết_thúc', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'chủ_đề': 'a small Hanoi tube-house living room renovation',
      'bối_cảnh': 'a narrow tube-house living room with a high ceiling and one tall window',
      'xung_đột': 'peeling pale paint, bare cracked concrete floor, dusty dated wooden furniture, cluttered corners',
      'kết_thúc': 'freshly painted warm-white walls, herringbone oak floor, a linen sofa, a low walnut table and a green plant by the window, clean and uncluttered',
      'phong_cách_hình_ảnh': 'Architectural interior photography, realistic, neutral color grading',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    promptTemplate: MORPH_MOTION_PROMPT,
    durationSpec: standardFlowDuration(8),
    nodes: rawNodes,
    edges: [
      edge('bam-e1', 'bam-s-p', 'prompt', 'bam-s-img', 'prompt', W_PROMPT),
      edge('bam-e2', 'bam-e-p', 'prompt', 'bam-e-img', 'prompt', W_PROMPT),
      edge('bam-e3', 'bam-s-img', 'image', 'bam-vid', 'startImage', W_IMAGE),
      edge('bam-e4', 'bam-e-img', 'image', 'bam-vid', 'endImage', W_IMAGE),
      edge('bam-e5', 'bam-mo-p', 'prompt', 'bam-vid', 'prompt', W_PROMPT),
      edge('bam-e6', 'bam-vid', 'video', 'bam-out', 'media', W_VIDEO),
    ],
  };
};

export const CHARACTER_AND_SHORT_TEMPLATES: WorkflowTemplate[] = [
  buildCharacterBibleSheet(),
  buildCharacterConsistencyScenes(),
  buildProductHero8s(),
  buildCinematicEstablishing8s(),
  buildBeforeAfterMorph8s(),
];
