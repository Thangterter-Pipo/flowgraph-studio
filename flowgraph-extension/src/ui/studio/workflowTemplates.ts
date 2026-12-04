import { cloneInitialNodes, initialEdges, node, type FlowEdge, type FlowNode } from './model';
import { buildProfessionalFilm60 } from './ProfessionalFilmWorkflow';
import { buildCookingShortsWorkflow, LEMONGRASS_CHILI_CHICKEN_SHORTS } from './CookingShortsWorkflow';
import {
  CHARACTER_SHEET_BLUEPRINT_SECTIONS,
  STANDARD_FLOW_MAX_DURATION_SECONDS,
  STANDARD_FLOW_RECOMMENDED_SECONDS,
  VIDEO_TEMPLATE_VARIABLES,
  type VideoTemplateValues,
  type VideoTemplateVarKey,
} from './videoTemplateVariables';
import { defaultPreviewForTemplate } from './templatePreviewMedia';
import {
  TEMPLATE_STORAGE_KEY,
  attachSampleCharacterOutputToNodes,
  deleteCustomTemplate,
  ensureSampleCharacterOutput,
  sanitizeTemplateNodes,
  saveCustomTemplate,
  updateCustomTemplate,
  type SampleCharacterOutputSpec,
  type StandardFlowDurationSpec,
  type TemplatePreviewMedia,
  type WorkflowDurationFormulaSpec,
  type WorkflowTemplate,
} from './customTemplateStorage';

export {
  TEMPLATE_STORAGE_KEY,
  attachSampleCharacterOutputToNodes,
  deleteCustomTemplate,
  ensureSampleCharacterOutput,
  sanitizeTemplateNodes,
  saveCustomTemplate,
  updateCustomTemplate,
  type SampleCharacterOutputSpec,
  type StandardFlowDurationSpec,
  type TemplatePreviewMedia,
  type WorkflowDurationFormulaSpec,
  type WorkflowTemplate,
};

// Edge palette — must match wire colors used across the studio.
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

const ALL_VIDEO_VAR_KEYS: VideoTemplateVarKey[] = VIDEO_TEMPLATE_VARIABLES.map((v) => v.key);

const STORY_3ACT_DEFAULTS: VideoTemplateValues = {
  'chủ_đề': 'Lòng dũng cảm bảo vệ đồng đội',
  'thể_loại': 'Hành động viễn tưởng',
  'nhân_vật': 'Kael, chiến binh trinh sát 25 tuổi',
  'nhân_vật_phụ': 'Robot bay Tiko nhỏ bằng lòng bàn tay',
  'ngoại_hình': 'Áo giáp vải dã chiến màu xám tro, khăn choàng đỏ sờn, kính ngắm xanh ở mắt phải',
  'tính_cách': 'Bình tĩnh, gan dạ và trung thành',
  'thế_giới': 'Thành phố nổi trên mây vận hành bằng năng lượng pha lê',
  'bối_cảnh': 'Cây cầu treo giữa hai tháp cổ trong màn sương',
  'thời_gian': 'Hoàng hôn tím sang rạng đông rực sáng',
  'câu_chuyện':
    'Kael cùng Tiko vượt qua cây cầu cổ để mang lõi pha lê về trạm phát điện, bất ngờ chạm trán đội tuần tra tự động và phải liều mình phá vòng vây.',
  'mục_tiêu': 'Đưa lõi pha lê vượt cầu trước khi nguồn năng lượng cạn',
  'xung_đột': 'Đội drone tuần tra chặn hai đầu cầu bằng lưới laser',
  'cao_trào': 'Kael tung người bám dây cáp kéo Tiko thoát khỏi tia quét ngay mép vực mây',
  'kết_thúc': 'Lõi pha lê bừng sáng, đẩy lùi drone và thắp sáng cả thành phố lúc bình minh',
  'phong_cách_hình_ảnh': 'Cinematic, lighting 8K, shallow depth of field',
  'thời_lượng': '30s',
  'tỷ_lệ': '9:16',
};

const CHARACTER_SHEET_DEFAULTS: VideoTemplateValues = {
  'nhân_vật': 'Bimo, nam 27 tuổi, cao 175cm, dáng mảnh thể thao',
  'ngoại_hình': 'Tóc đen xoăn rối tự nhiên, áo thun cotton màu vàng mù tạt, quần short xanh navy, dép kẹp đen',
  'tính_cách': 'Vui vẻ, dễ phân tâm, hơi hậu đậu nhưng luôn tự tin và tốt bụng',
  'thế_giới': 'Đời sống đô thị hiện đại ấm áp',
  'bối_cảnh': 'Siêu thị, phòng bếp, đường phố nắng chiều',
  'thời_gian': 'Ban ngày ánh sáng tự nhiên ấm áp',
  'câu_chuyện': 'Khoảnh khắc đời thường hài hước của nhân vật chính với biểu cảm sinh động',
  'phong_cách_hình_ảnh': '3D Pixar, ánh sáng ấm tự nhiên, render chi tiết cao',
  'thời_lượng': '10s',
  'tỷ_lệ': '16:9',
};

function buildCharacterSheetPromptText(): string {
  return [
    'Production-ready Studio Character Design Sheet & Reference Board in {phong_cách_hình_ảnh} style for character: {nhân_vật}.',
    'Appearance & Wardrobe: {ngoại_hình}. Personality: {tính_cách}. World/Setting context: {thế_giới}, {bối_cảnh}.',
    'Clean multi-section studio layout on light neutral background with labeled English/Vietnamese callouts:',
    '1) TOP HEADER: Character title card, short bio, age/height/build/color tone + HERO close-up portrait + FULL-BODY 4-VIEW TURNAROUND (Front, 3/4, Side Profile, Back) + 5-swatch COLOR PALETTE.',
    '2) FACIAL EXPRESSIONS row (8 consistent bust shots): Smile, Laugh, Surprised, Awkward, Thinking, Curious, Panic, Confident.',
    '3) COMMON POSES & GESTURES row (8 waist-up poses): Thumbs up, Confused, Holding bag, Eating/Cooking, Idea bulb, Checking phone, Apologetic, Relaxed.',
    '4) CHARACTER DETAILS row (5 macro crop callouts): Eyes texture, Hair volume, Facial feature/accessory, Fabric & collar detail, Footwear/sandals.',
    '5) SCENE USAGE EXAMPLES row (5 grounded film-still frames placing the exact same character in {bối_cảnh} with natural lighting).',
    'Lock exact facial geometry, hairstyle, skin tone, clothing colors, and proportions identically across every single panel.',
  ].join('\n');
}

function buildCharacterSheetStudioTemplate(): WorkflowTemplate {
  const preview: TemplatePreviewMedia = {
    kind: 'image',
    src: 'template-previews/tpl-character-sheet-studio.jpg',
    alt: 'Bảng thiết kế nhân vật chuẩn Studio (Bimo & Naya 6 khu vực)',
    aspect: '16/9',
  };
  const sampleCharacterOutput: SampleCharacterOutputSpec = {
    characterName: 'Bimo (27 tuổi · 3D Pixar)',
    roleSummary: 'Nhân vật chính đời thường · Vui vẻ, hậu đậu nhưng tự tin',
    visualAppearance: 'Tóc đen xoăn rối tự nhiên, áo thun cotton vàng mù tạt, quần short xanh navy, dép kẹp đen',
    colorPalette: ['#EAB308', '#1E3A5F', '#1F2937', '#F5D0A9', '#F8FAFC'],
    outputFormat: 'Bảng Character Sheet 6 khu vực (16:9 PNG)',
    preview,
    outputNodeId: 'cs-out',
    highlights: ['Turnaround 4 góc', '8 Biểu cảm chuẩn', '8 Pose cử chỉ', 'Bảng 5 màu khóa DNA'],
  };
  const rawNodes: FlowNode[] = [
    node('cs-p', 'prompt', 80, 140, {
      title: '01 · Master Character Sheet Prompt',
      config: { prompt: buildCharacterSheetPromptText() },
    }),
    node('cs-img', 't2i', 460, 140, {
      title: '02 · Tạo Bảng Nhân Vật (Nano Banana Pro)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('cs-out', 'download', 860, 140, {
      title: '03 · Xuất Character Sheet (Nhân vật mẫu)',
      config: { format: 'Original media', fileName: 'character-sheet-master.png' },
    }),
  ];
  return {
    id: 'tpl-character-sheet-studio',
    title: 'Character Sheet Chuẩn Studio (Bimo/Naya)',
    description:
      'Bảng thiết kế nhân vật 6 khu vực (Hồ sơ, Hero + Turnaround 4 góc + Bảng màu, 8 Biểu cảm, 8 Pose, 5 Chi tiết cận, 5 Cảnh ứng dụng) kèm đầu ra nhân vật mẫu giúp AI khóa 100% tạo hình.',
    category: 'cinematic',
    templateKind: 'character',
    tags: ['CharacterSheet', 'NhânVật', 'Turnaround', 'Reference'],
    preview,
    sampleCharacterOutput,
    variables: ['nhân_vật', 'ngoại_hình', 'tính_cách', 'thế_giới', 'bối_cảnh', 'phong_cách_hình_ảnh', 'tỷ_lệ'],
    defaultValues: { ...CHARACTER_SHEET_DEFAULTS, 'tỷ_lệ': '16:9' },
    blueprintSections: CHARACTER_SHEET_BLUEPRINT_SECTIONS,
    promptTemplate: buildCharacterSheetPromptText(),
    nodes: attachSampleCharacterOutputToNodes(rawNodes, sampleCharacterOutput),
    edges: [
      edge('cs-e1', 'cs-p', 'prompt', 'cs-img', 'prompt', W_PROMPT),
      edge('cs-e2', 'cs-img', 'image', 'cs-out', 'media', W_IMAGE),
    ],
  };
}

function buildCharacterSheetToVideoTemplate(): WorkflowTemplate {
  const preview: TemplatePreviewMedia = {
    kind: 'video',
    src: 'template-previews/tpl-character-sheet-to-video.mp4',
    poster: 'template-previews/tpl-character-sheet-to-video.jpg',
    alt: 'Video mẫu Character Sheet khóa nhân vật 3D Pixar',
    aspect: '16/9',
  };
  const sampleCharacterOutput: SampleCharacterOutputSpec = {
    characterName: 'Bimo & Naya (3D Pixar · Sheet + Clip thử)',
    roleSummary: 'Nhân vật mẫu khóa tạo hình sang khung cảnh chuyển động I2V',
    visualAppearance: 'Áo thun vàng mù tạt / coral, tóc đen xoăn rối, ánh sáng phim hoạt hình 3D ấm áp',
    colorPalette: ['#EAB308', '#FB7185', '#1E3A5F', '#FEF3C7', '#334155'],
    outputFormat: 'Bảng Ref 16:9 + Clip thử chuyển động đồng nhất (9:16)',
    preview,
    outputNodeId: 'csv-sheet-img',
    highlights: ['Bảng Ref 6 khu vực', 'Khóa khuôn mặt khi đổi cảnh', 'Kiểm thử chuyển động I2V'],
  };
  const rawNodes: FlowNode[] = [
    node('csv-sheet-p', 'prompt', 60, 60, {
      title: '01 · Prompt Character Sheet 6 Phần',
      config: { prompt: buildCharacterSheetPromptText() },
    }),
    node('csv-sheet-img', 't2i', 420, 60, {
      title: '02 · Bảng Nhân Vật Gốc (Ref mẫu)',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
    }),
    node('csv-scene-p', 'prompt', 60, 320, {
      title: '03 · Prompt Khung Hình Cảnh',
      config: {
        prompt:
          '{phong_cách_hình_ảnh}, {thời_gian}. Exact same character {nhân_vật} ({ngoại_hình}, {tính_cách}) inside {thế_giới}, {bối_cảnh}. Story beat: {câu_chuyện}. Lock exact face, hair, and outfit from attached Character Sheet reference.',
      },
    }),
    node('csv-scene-img', 't2i', 420, 320, {
      title: '04 · Ảnh Cảnh Khóa Nhân Vật (T2I + Ref)',
      config: { model: 'Nano Banana Pro', aspectRatio: '9:16', batchCount: '1', promptSource: 'Input' },
    }),
    node('csv-motion-p', 'prompt', 780, 220, {
      title: '05 · Prompt Chuyển Động I2V',
      config: {
        prompt:
          'Natural {phong_cách_hình_ảnh} motion preserving exact character identity of {nhân_vật}: {câu_chuyện} at {bối_cảnh}. Smooth camera framing, expressive natural acting, clean audio, {tỷ_lệ}.',
      },
    }),
    node('csv-vid', 'i2v', 1140, 320, {
      title: '06 · Video Đồng Nhất Nhân Vật (Omni I2V)',
      config: { model: 'Omni 1.2 Flash', duration: '10 seconds', aspectRatio: '9:16', targetResolution: '720p' },
    }),
    node('csv-out', 'download', 1520, 320, {
      title: '07 · Xuất Video Nhân Vật',
      config: { format: 'Original media', fileName: 'character-sheet-video.mp4' },
    }),
  ];
  return {
    id: 'tpl-character-sheet-to-video',
    title: 'Character Sheet → Video Đồng Nhất Nhân Vật',
    description:
      'Sinh bảng Character Sheet 6 phần trước (kèm đầu ra nhân vật mẫu) → nối trực tiếp làm ảnh tham chiếu (Ref) dựng cảnh mới và chuyển thành video I2V giữ nguyên khuôn mặt & trang phục.',
    category: 'cinematic',
    templateKind: 'character',
    tags: ['CharacterSheet', 'NhânVật', 'Ref→I2V', 'ĐồngNhất'],
    preview,
    sampleCharacterOutput,
    variables: [
      'nhân_vật',
      'ngoại_hình',
      'tính_cách',
      'thế_giới',
      'bối_cảnh',
      'thời_gian',
      'câu_chuyện',
      'phong_cách_hình_ảnh',
      'thời_lượng',
      'tỷ_lệ',
    ],
    defaultValues: { ...CHARACTER_SHEET_DEFAULTS, 'thời_lượng': '10s', 'tỷ_lệ': '9:16' },
    blueprintSections: CHARACTER_SHEET_BLUEPRINT_SECTIONS,
    promptTemplate: buildCharacterSheetPromptText(),
    nodes: attachSampleCharacterOutputToNodes(rawNodes, sampleCharacterOutput),
    edges: [
      edge('csv-e1', 'csv-sheet-p', 'prompt', 'csv-sheet-img', 'prompt', W_PROMPT),
      edge('csv-e2', 'csv-scene-p', 'prompt', 'csv-scene-img', 'prompt', W_PROMPT),
      edge('csv-e3', 'csv-sheet-img', 'image', 'csv-scene-img', 'references', W_IMAGE),
      edge('csv-e4', 'csv-scene-img', 'image', 'csv-vid', 'image', W_IMAGE),
      edge('csv-e5', 'csv-motion-p', 'prompt', 'csv-vid', 'prompt', W_PROMPT),
      edge('csv-e6', 'csv-vid', 'video', 'csv-out', 'media', W_VIDEO),
    ],
  };
}

function buildParameterizedStory3ActTemplate(): WorkflowTemplate {
  return {
    id: 'tpl-video-template-story-3act',
    title: 'Phim Ngắn 3 Hồi · Kịch Bản 17 Biến',
    description:
      'Quy trình phim ngắn hoàn chỉnh có thể đổi nhanh Nhân vật, Bối cảnh, Câu chuyện và Công thức thời lượng: Tạo ảnh nhân vật nhất quán → 3 hồi Mở đầu / Cao trào / Kết thúc (I2V) → Ghép thành phim hoàn chỉnh.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['PhimNgắn', '17-Biến', '3-Hồi', 'T2I', 'I2V'],
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-video-template-story-3act.mp4',
      poster: 'template-previews/tpl-video-template-story-3act.jpg',
      alt: 'Video mẫu kịch bản 3 hồi viễn tưởng',
      aspect: '16/9',
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: 3,
      secondsPerShot: 10,
      totalSeconds: 30,
      extendStages: 0,
      formulaLabel: '3 hồi × 10s = 30s (Ghép liền mạch)',
      presets: [
        { label: '15s (3×5s)', totalDuration: '15s', formula: '3 hồi × 5s = 15s' },
        { label: '24s (3×8s)', totalDuration: '24s', formula: '3 hồi × 8s = 24s' },
        { label: '30s (3×10s)', totalDuration: '30s', formula: '3 hồi × 10s = 30s' },
      ],
    },
    variables: ALL_VIDEO_VAR_KEYS,
    defaultValues: STORY_3ACT_DEFAULTS,
    promptTemplate: [
      '[{thể_loại} · {phong_cách_hình_ảnh} · {thời_lượng} · {tỷ_lệ}] Chủ đề: {chủ_đề}.',
      'Thế giới & Bối cảnh: {thế_giới}, tại {bối_cảnh} ({thời_gian}).',
      'Nhân vật: {nhân_vật} ({ngoại_hình}; {tính_cách}) đồng hành {nhân_vật_phụ}.',
      'Hồi 1 (Mục tiêu): {câu_chuyện} — {mục_tiêu}.',
      'Hồi 2 (Xung đột & Cao trào): {xung_đột} → {cao_trào}.',
      'Hồi 3 (Kết thúc): {kết_thúc}.',
    ].join('\n'),
    nodes: [
      node('vt3-char-p', 'prompt', 60, 60, {
        title: '00 · Hồ sơ Nhân vật & Thế giới',
        config: {
          prompt:
            '{phong_cách_hình_ảnh}, {thể_loại}. Character portrait sheet of {nhân_vật} ({ngoại_hình}, personality: {tính_cách}) inside {thế_giới}, consistent face and outfit, clean reference framing.',
        },
      }),
      node('vt3-char-img', 't2i', 420, 60, {
        title: '00 · Ảnh gốc Nhân vật',
        config: { model: 'Nano Banana Pro', aspectRatio: '9:16', batchCount: '1', promptSource: 'Input' },
      }),
      node('vt3-s1-p', 'prompt', 60, 320, {
        title: '01 · Mở đầu (Keyframe)',
        config: {
          prompt:
            'Act 1 Opening, {phong_cách_hình_ảnh}, {thể_loại}, theme: {chủ_đề}. Setting: {thế_giới}, {bối_cảnh}, {thời_gian}. Same character {nhân_vật} ({ngoại_hình}) pursuing goal: {mục_tiêu}.',
        },
      }),
      node('vt3-s1-img', 't2i', 420, 320, {
        title: '01 · Khung hình Mở đầu',
        config: { model: 'Nano Banana Pro', aspectRatio: '9:16', batchCount: '1', promptSource: 'Input' },
      }),
      node('vt3-s1-mp', 'prompt', 780, 260, {
        title: '01 · Chuyển động Mở đầu',
        config: {
          prompt:
            'Establishing tracking shot of {nhân_vật} ({tính_cách}) beginning the journey: {câu_chuyện}, driven by {mục_tiêu}. Natural camera motion and atmospheric sound.',
        },
      }),
      node('vt3-s1-vid', 'i2v', 1140, 320, {
        title: '01 · Video Mở đầu',
        config: { model: 'Omni 1.2 Flash', duration: '10 seconds', aspectRatio: '9:16', targetResolution: '720p' },
      }),
      node('vt3-s2-p', 'prompt', 60, 620, {
        title: '02 · Xung đột & Cao trào (Keyframe)',
        config: {
          prompt:
            'Act 2 Climax, {phong_cách_hình_ảnh}, {thể_loại}. Same character {nhân_vật} with {nhân_vật_phụ} at {bối_cảnh}. Conflict: {xung_đột}. Climax moment: {cao_trào}.',
        },
      }),
      node('vt3-s2-img', 't2i', 420, 620, {
        title: '02 · Khung hình Cao trào',
        config: { model: 'Nano Banana Pro', aspectRatio: '9:16', batchCount: '1', promptSource: 'Input' },
      }),
      node('vt3-s2-mp', 'prompt', 780, 560, {
        title: '02 · Chuyển động Cao trào',
        config: {
          prompt:
            'Dynamic {thể_loại} camera push: {xung_đột} escalates into dramatic climax: {cao_trào}. Preserve character identity and costume continuity.',
        },
      }),
      node('vt3-s2-vid', 'i2v', 1140, 620, {
        title: '02 · Video Cao trào',
        config: { model: 'Omni 1.2 Flash', duration: '10 seconds', aspectRatio: '9:16', targetResolution: '720p' },
      }),
      node('vt3-s3-p', 'prompt', 60, 920, {
        title: '03 · Kết thúc (Keyframe)',
        config: {
          prompt:
            'Act 3 Resolution, {phong_cách_hình_ảnh}, theme: {chủ_đề}. Same {nhân_vật} and {nhân_vật_phụ} at {bối_cảnh}, {thời_gian}. Ending: {kết_thúc}.',
        },
      }),
      node('vt3-s3-img', 't2i', 420, 920, {
        title: '03 · Khung hình Kết thúc',
        config: { model: 'Nano Banana Pro', aspectRatio: '9:16', batchCount: '1', promptSource: 'Input' },
      }),
      node('vt3-s3-mp', 'prompt', 780, 860, {
        title: '03 · Chuyển động Kết thúc',
        config: {
          prompt:
            'Graceful crane pull-back resolving {chủ_đề}: {kết_thúc}. Paced cleanly within {thời_lượng} total story ({tỷ_lệ}), no text or watermarks.',
        },
      }),
      node('vt3-s3-vid', 'i2v', 1140, 920, {
        title: '03 · Video Kết thúc',
        config: { model: 'Omni 1.2 Flash', duration: '10 seconds', aspectRatio: '9:16', targetResolution: '720p' },
      }),
      node('vt3-concat', 'videoConcat', 1540, 620, {
        title: '04 · Ghép 3 Hồi Hoàn Chỉnh',
        config: { transition: 'cut', fps: '24', expectedClipCount: '3', expectedDurationSeconds: '30' },
      }),
      node('vt3-out', 'download', 1920, 620, {
        title: '05 · Xuất Video Thành Phẩm',
        config: { format: 'Original media', fileName: 'video-template-3act.mp4' },
      }),
    ],
    edges: [
      edge('vt3-e-char', 'vt3-char-p', 'prompt', 'vt3-char-img', 'prompt', W_PROMPT),
      edge('vt3-e-s1-p', 'vt3-s1-p', 'prompt', 'vt3-s1-img', 'prompt', W_PROMPT),
      edge('vt3-e-s1-ref', 'vt3-char-img', 'image', 'vt3-s1-img', 'references', W_IMAGE),
      edge('vt3-e-s1-iv', 'vt3-s1-img', 'image', 'vt3-s1-vid', 'image', W_IMAGE),
      edge('vt3-e-s1-mp', 'vt3-s1-mp', 'prompt', 'vt3-s1-vid', 'prompt', W_PROMPT),
      edge('vt3-e-s2-p', 'vt3-s2-p', 'prompt', 'vt3-s2-img', 'prompt', W_PROMPT),
      edge('vt3-e-s2-ref', 'vt3-char-img', 'image', 'vt3-s2-img', 'references', W_IMAGE),
      edge('vt3-e-s2-iv', 'vt3-s2-img', 'image', 'vt3-s2-vid', 'image', W_IMAGE),
      edge('vt3-e-s2-mp', 'vt3-s2-mp', 'prompt', 'vt3-s2-vid', 'prompt', W_PROMPT),
      edge('vt3-e-s3-p', 'vt3-s3-p', 'prompt', 'vt3-s3-img', 'prompt', W_PROMPT),
      edge('vt3-e-s3-ref', 'vt3-char-img', 'image', 'vt3-s3-img', 'references', W_IMAGE),
      edge('vt3-e-s3-iv', 'vt3-s3-img', 'image', 'vt3-s3-vid', 'image', W_IMAGE),
      edge('vt3-e-s3-mp', 'vt3-s3-mp', 'prompt', 'vt3-s3-vid', 'prompt', W_PROMPT),
      edge('vt3-e-c1', 'vt3-s1-vid', 'video', 'vt3-concat', 'videos', W_VIDEO),
      edge('vt3-e-c2', 'vt3-s2-vid', 'video', 'vt3-concat', 'videos', W_VIDEO),
      edge('vt3-e-c3', 'vt3-s3-vid', 'video', 'vt3-concat', 'videos', W_VIDEO),
      edge('vt3-e-dl', 'vt3-concat', 'video', 'vt3-out', 'media', W_VIDEO),
    ],
  };
}

function buildParameterizedShortT2vTemplate(): WorkflowTemplate {
  return {
    id: 'tpl-video-template-short-t2v',
    title: 'Clip Nhanh T2V · Chuẩn Flow 8s (17 Biến)',
    description:
      'Video ngắn 1 lần tạo chuẩn Google Flow (8s, không extend) theo khung 17 biến: Prompt thay thế trực tiếp → Text-to-Video (Omni 1.2 Flash) → Tải về.',
    category: 'standard',
    templateKind: 'video',
    tags: ['ChuẩnFlow', 'T2V', '17-Biến', 'KhôngExtend'],
    durationSpec: {
      seconds: STANDARD_FLOW_RECOMMENDED_SECONDS,
      maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
      extended: false,
      label: `Chuẩn Flow (${STANDARD_FLOW_RECOMMENDED_SECONDS}s)`,
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-video-template-short-t2v.mp4',
      poster: 'template-previews/tpl-video-template-short-t2v.jpg',
      alt: 'Video mẫu clip ngắn hành động parkour',
      aspect: '16/9',
    },
    variables: ALL_VIDEO_VAR_KEYS,
    defaultValues: { ...STORY_3ACT_DEFAULTS, 'thời_lượng': '8s', 'tỷ_lệ': '9:16' },
    promptTemplate:
      '{phong_cách_hình_ảnh}, {thể_loại}, theme {chủ_đề}, {thời_lượng}, aspect {tỷ_lệ}. World: {thế_giới}, setting: {bối_cảnh}, {thời_gian}. Main character {nhân_vật} ({ngoại_hình}, {tính_cách}) with {nhân_vật_phụ}. Plot: {câu_chuyện}. Goal: {mục_tiêu}; conflict: {xung_đột}; climax: {cao_trào}; ending: {kết_thúc}.',
    nodes: [
      node('vt1-p', 'prompt', 80, 160, {
        title: '01 · Master Prompt (17 Biến)',
        config: {
          prompt:
            '{phong_cách_hình_ảnh}, {thể_loại}, theme: {chủ_đề}, {thời_lượng}, aspect {tỷ_lệ}. World: {thế_giới}, setting: {bối_cảnh} during {thời_gian}. Main character {nhân_vật} ({ngoại_hình}, {tính_cách}) with {nhân_vật_phụ}. Story: {câu_chuyện}. Goal: {mục_tiêu}; conflict: {xung_đột}; climax: {cao_trào}; ending: {kết_thúc}.',
        },
      }),
      node('vt1-v', 't2v', 460, 160, {
        title: '02 · Text to Video (Chuẩn Flow 8s)',
        config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '9:16' },
      }),
      node('vt1-out', 'download', 860, 160, {
        title: '03 · Xuất Video',
        config: { format: 'Original media', fileName: 'video-template-short' },
      }),
    ],
    edges: [
      edge('vt1-e1', 'vt1-p', 'prompt', 'vt1-v', 'prompt', W_PROMPT),
      edge('vt1-e2', 'vt1-v', 'video', 'vt1-out', 'media', W_VIDEO),
    ],
  };
}

export function buildTemplateNodesFromPromptTemplate(
  promptTemplate: string,
  defaults?: VideoTemplateValues,
  templateKind?: WorkflowTemplate['templateKind'],
  sampleCharacterOutput?: SampleCharacterOutputSpec,
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const aspectMatch = defaults?.['tỷ_lệ']?.match(/\b(16:9|9:16|1:1)\b/)?.[1] || '16:9';

  if (templateKind === 'character') {
    const rawNodes: FlowNode[] = [
      node('ctpl-char-p', 'prompt', 80, 160, {
        title: '01 · Công thức Nhân vật',
        config: { prompt: promptTemplate.trim() },
      }),
      node('ctpl-char-img', 't2i', 460, 160, {
        title: '02 · Tạo Nhân vật mẫu (Nano Banana Pro)',
        config: {
          model: 'Nano Banana Pro',
          aspectRatio: aspectMatch,
          batchCount: '1',
          promptSource: 'Input',
        },
      }),
      node('ctpl-char-out', 'download', 860, 160, {
        title: '03 · Xuất Nhân vật mẫu',
        config: { format: 'Original media', fileName: 'custom-character-sample.png' },
      }),
    ];
    const resolvedNodes = sampleCharacterOutput
      ? attachSampleCharacterOutputToNodes(rawNodes, { ...sampleCharacterOutput, outputNodeId: 'ctpl-char-out' })
      : rawNodes;
    return {
      nodes: resolvedNodes,
      edges: [
        edge('ctpl-char-e1', 'ctpl-char-p', 'prompt', 'ctpl-char-img', 'prompt', W_PROMPT),
        edge('ctpl-char-e2', 'ctpl-char-img', 'image', 'ctpl-char-out', 'media', W_IMAGE),
      ],
    };
  }

  const defaultSec = templateKind === 'video' ? STANDARD_FLOW_RECOMMENDED_SECONDS : 10;
  const secRaw = Number.parseInt(defaults?.['thời_lượng']?.match(/(\d+)/)?.[1] || String(defaultSec), 10);
  const clampedSec = Number.isFinite(secRaw)
    ? Math.max(3, Math.min(STANDARD_FLOW_MAX_DURATION_SECONDS, secRaw))
    : defaultSec;
  return {
    nodes: [
      node('ctpl-p', 'prompt', 80, 160, {
        title: 'Prompt Mẫu (Biến)',
        config: { prompt: promptTemplate.trim() },
      }),
      node('ctpl-v', 't2v', 460, 160, {
        title: templateKind === 'video' ? `Text to Video (Chuẩn Flow ${clampedSec}s)` : 'Text to Video',
        config: {
          model: 'Omni 1.2 Flash',
          duration: `${clampedSec} seconds`,
          targetResolution: '720p',
          aspectRatio: aspectMatch === '1:1' ? '16:9' : aspectMatch,
        },
      }),
      node('ctpl-out', 'download', 860, 160, {
        title: 'Xuất Video',
        config: { format: 'Original media', fileName: 'custom-video-template' },
      }),
    ],
    edges: [
      edge('ctpl-e1', 'ctpl-p', 'prompt', 'ctpl-v', 'prompt', W_PROMPT),
      edge('ctpl-e2', 'ctpl-v', 'video', 'ctpl-out', 'media', W_VIDEO),
    ],
  };
}

function buildCharacterConsistencyTemplate(): WorkflowTemplate {
  const preview: TemplatePreviewMedia = {
    kind: 'image',
    src: 'template-previews/tpl-character-consistency.jpg',
    alt: 'Ảnh mẫu giữ nhất quán nhân vật thám tử qua nhiều cảnh',
    aspect: '16/9',
  };
  const sampleCharacterOutput: SampleCharacterOutputSpec = {
    characterName: 'Thám tử Cyberpunk (Tóc bạc · Mắt điện tử)',
    roleSummary: 'Nhân vật mẫu khóa khuôn mặt từ chân dung 1:1 sang khung cảnh mới',
    visualAppearance: 'Đường hàm sắc nét, tóc bạc ngắn, mắt phải điện tử phát sáng xanh, áo khoác dài cầm ô dưới mưa neon',
    colorPalette: ['#38BDF8', '#94A3B8', '#0F172A', '#EC4899', '#1E293B'],
    outputFormat: 'Chân dung gốc 1:1 + Ảnh cảnh khóa nhận diện (16:9 PNG)',
    preview,
    outputNodeId: 'char-out',
    highlights: ['Chân dung gốc 1:1', 'Tham chiếu khóa khuôn mặt', 'Chuyển cảnh giữ nguyên tạo hình'],
  };
  // Keep exact 5 nodes, 4 edges, and default prompt wording per CharacterSimpleTemplate.test.ts.
  const rawNodes: FlowNode[] = [
    node('char-init-p', 'prompt', 60, 80, {
      title: 'Character Concept Prompt',
      config: { prompt: 'Portrait of a futuristic cyberpunk detective, sharp jawline, silver hair, cybernetic eye, neutral background.' },
    }),
    node('char-init-img', 't2i', 420, 80, {
      title: 'Origin Face (T2I)',
      config: { model: 'Nano Banana Pro', aspectRatio: '1:1' },
    }),
    node('char-prompt', 'prompt', 60, 360, {
      title: 'New Scene Action Prompt',
      config: { prompt: 'The same futuristic cyberpunk detective with sharp jawline, silver hair and cybernetic eye, standing on a rain-slicked neon rooftop at night, holding an umbrella, cinematic rim lighting. Preserve the face and identity from the reference image.' },
    }),
    node('char-t2i', 't2i', 780, 280, {
      title: 'Consistent Scene T2I',
      config: { model: 'Nano Banana Pro', aspectRatio: '16:9' },
    }),
    node('char-out', 'download', 1140, 280, {
      title: 'Consistency Result',
      config: { format: 'Original media', fileName: 'hero-detective-scene' },
    }),
  ];
  return {
    id: 'tpl-character-consistency',
    title: 'Character Consistency (Reference → T2I)',
    description: 'Tạo ảnh nhân vật gốc (kèm đầu ra nhân vật mẫu) → dùng ảnh đó trực tiếp làm tham chiếu khi tạo cảnh mới → tải ảnh cuối. Không yêu cầu Character Creation.',
    category: 'cinematic',
    templateKind: 'character',
    tags: ['Character', 'Reference', 'Consistency', 'T2I', 'LiveTest'],
    preview,
    sampleCharacterOutput,
    blueprintSections: CHARACTER_SHEET_BLUEPRINT_SECTIONS,
    variables: ['nhân_vật', 'ngoại_hình', 'bối_cảnh', 'phong_cách_hình_ảnh', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Thám tử cyberpunk tương lai',
      'ngoại_hình': 'Đường hàm sắc nét, tóc bạc, mắt điện tử phát sáng',
      'bối_cảnh': 'Sân thượng đèn neon ướt mưa ban đêm',
      'phong_cách_hình_ảnh': 'Cinematic, rim lighting, photoreal',
      'tỷ_lệ': '16:9',
    },
    nodes: attachSampleCharacterOutputToNodes(rawNodes, sampleCharacterOutput),
    edges: [
      edge('char-e1', 'char-init-p', 'prompt', 'char-init-img', 'prompt', W_PROMPT),
      edge('char-e2', 'char-init-img', 'image', 'char-t2i', 'references', W_IMAGE),
      edge('char-e4', 'char-prompt', 'prompt', 'char-t2i', 'prompt', W_PROMPT),
      edge('char-e5', 'char-t2i', 'image', 'char-out', 'media', W_IMAGE),
    ],
  };
}

/**
 * BỘ TEMPLATE CHUẨN HOÁ 100% PHỤC VỤ LIVE TEST, BIẾN THAY THẾ & UI TEST
 */
export const BUILTIN_TEMPLATES: WorkflowTemplate[] = [
  buildCharacterSheetStudioTemplate(),
  buildCharacterSheetToVideoTemplate(),
  buildCharacterConsistencyTemplate(),
  buildParameterizedShortT2vTemplate(),
  // 1. LIVE TEST 01: Standard T2I -> I2V (Un-extended single-gen standard Google Flow 8s)
  {
    id: 'tpl-standard-t2i-i2v',
    title: 'Standard T2I → I2V Pipeline',
    description: 'Video ngắn 1 lần tạo chuẩn Google Flow (8s, không extend): Prompt → Text-to-Image (Nano Banana Pro) → Image-to-Video (Omni 1.2 Flash 8s) → Final Video.',
    category: 'standard',
    templateKind: 'video',
    tags: ['ChuẩnFlow', 'T2I', 'I2V', 'KhôngExtend'],
    durationSpec: {
      seconds: 8,
      maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
      extended: false,
      label: 'Chuẩn Flow (8s)',
    },
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Siêu xe thể thao tương lai',
      'bối_cảnh': 'Đường phố đêm mưa phản chiếu ánh đèn neon',
      'câu_chuyện': 'Lướt nhanh qua phố đêm đầy ánh sáng phản chiếu điện ảnh',
      'phong_cách_hình_ảnh': 'Cinematic, ultra realistic',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-standard-t2i-i2v.mp4',
      poster: 'template-previews/tpl-standard-t2i-i2v.jpg',
      alt: 'Video mẫu T2I sang I2V tàu vũ trụ trên hồ núi',
      aspect: '16/9',
    },
    nodes: cloneInitialNodes(),
    edges: initialEdges,
  },

  // 2. LIVE TEST 02: Pure Text to Video (Direct T2V — Un-extended standard Google Flow 8s)
  {
    id: 'tpl-pure-t2v',
    title: 'Pure Text → Video (Direct T2V)',
    description: 'Sinh video ngắn trực tiếp 1 lần tạo chuẩn Google Flow (8s, không extend): Prompt → Text-to-Video (Omni 1.2 Flash) → Output Preview / Download.',
    category: 'standard',
    templateKind: 'video',
    tags: ['ChuẩnFlow', 'T2V', 'Direct', 'KhôngExtend'],
    durationSpec: {
      seconds: 8,
      maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
      extended: false,
      label: 'Chuẩn Flow (8s)',
    },
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'A sleek cybernetic sports car',
      'bối_cảnh': 'a wet neon-lit street at night',
      'câu_chuyện': 'driving smoothly through glowing rain reflections',
      'phong_cách_hình_ảnh': 'Cinematic, ultra realistic 8k',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-pure-t2v.mp4',
      poster: 'template-previews/tpl-pure-t2v.jpg',
      alt: 'Video mẫu Text-to-Video siêu xe đêm mưa neon',
      aspect: '16/9',
    },
    nodes: [
      node('t2v-1', 'prompt', 80, 160, {
        config: {
          prompt: '{nhân_vật} {câu_chuyện} on {bối_cảnh}, {phong_cách_hình_ảnh}.',
        },
      }),
      node('t2v-2', 't2v', 460, 160, {
        config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' },
      }),
      node('t2v-3', 'download', 860, 160, { config: { format: 'Original media', fileName: 't2v-direct-live' } }),
    ],
    edges: [
      edge('t2v-e1-2', 't2v-1', 'prompt', 't2v-2', 'prompt', W_PROMPT),
      edge('t2v-e2-3', 't2v-2', 'video', 't2v-3', 'media', W_VIDEO),
    ],
  },

  // 3. LIVE TEST 04: Keyframe Scene Interpolation (Start - End Frame — Un-extended 8s)
  {
    id: 'tpl-keyframe-interpolation',
    title: 'Keyframe Scene Interpolation (Start - End Frame)',
    description: 'Video ngắn nội suy 1 lần tạo chuẩn Google Flow (8s, không extend): 2 ảnh khung Đầu/Cuối + Prompt chuyển động → Start-End Interpolation → Final Video.',
    category: 'cinematic',
    templateKind: 'video',
    tags: ['ChuẩnFlow', 'Interpolation', 'Keyframe', 'KhôngExtend'],
    durationSpec: {
      seconds: 8,
      maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
      extended: false,
      label: 'Chuẩn Flow (8s)',
    },
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'cyberpunk street racer',
      'bối_cảnh': 'glowing sports car exterior to neon cockpit at dusk',
      'câu_chuyện': 'Camera pans smoothly forward from exterior into the glowing vehicle cockpit',
      'phong_cách_hình_ảnh': 'Cinematic neon dusk',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-keyframe-interpolation.mp4',
      poster: 'template-previews/tpl-keyframe-interpolation.jpg',
      alt: 'Video mẫu nội suy khung hình đầu và cuối',
      aspect: '16/9',
    },
    nodes: [
      node('kf-1', 'prompt', 60, 60, { title: 'Prompt (Start Frame)', config: { prompt: 'Wide shot of {nhân_vật} standing near {bối_cảnh}, {phong_cách_hình_ảnh}.' } }),
      node('kf-2', 't2i', 420, 60, { title: 'Start Frame T2I', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('kf-3', 'prompt', 60, 360, { title: 'Prompt (End Frame)', config: { prompt: 'Close up of the same {nhân_vật} inside {bối_cảnh}, neon reflections on helmet visor, {phong_cách_hình_ảnh}.' } }),
      node('kf-4', 't2i', 420, 360, { title: 'End Frame T2I', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('kf-5', 'prompt', 60, 620, { title: 'Motion Prompt', config: { prompt: '{câu_chuyện}, {phong_cách_hình_ảnh}.' } }),
      node('kf-6', 'interpolation', 800, 220, { title: 'Start - End Frame (8s)', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('kf-7', 'download', 1180, 220, { title: 'Final Video', config: { format: 'Original media', fileName: 'interpolation-scene' } }),
    ],
    edges: [
      edge('kf-e1-2', 'kf-1', 'prompt', 'kf-2', 'prompt', W_PROMPT),
      edge('kf-e3-4', 'kf-3', 'prompt', 'kf-4', 'prompt', W_PROMPT),
      edge('kf-e2-6', 'kf-2', 'image', 'kf-6', 'startImage', W_IMAGE),
      edge('kf-e4-6', 'kf-4', 'image', 'kf-6', 'endImage', W_IMAGE),
      edge('kf-e5-6', 'kf-5', 'prompt', 'kf-6', 'prompt', W_PROMPT),
      edge('kf-e6-7', 'kf-6', 'video', 'kf-7', 'media', W_VIDEO),
    ],
  },

  // 4. LIVE TEST 05: Reference Images to Video (R2V Multi-Reference — Un-extended 8s)
  {
    id: 'tpl-reference-video',
    title: 'Multi-Reference Images to Video (R2V)',
    description: 'Video ngắn R2V 1 lần tạo chuẩn Google Flow (8s, không extend): 2 ảnh tham chiếu chủ thể/phong cách + Prompt chuyển động → Reference Images Video → Final Video.',
    category: 'cinematic',
    templateKind: 'video',
    tags: ['ChuẩnFlow', 'R2V', 'MultiReference', 'KhôngExtend'],
    durationSpec: {
      seconds: 8,
      maxSeconds: STANDARD_FLOW_MAX_DURATION_SECONDS,
      extended: false,
      label: 'Chuẩn Flow (8s)',
    },
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'A mystical glowing deer',
      'bối_cảnh': 'an enchanted bioluminescent forest and crystal ruins under aurora borealis',
      'câu_chuyện': 'Drone shot circling smoothly around the subject with dramatic sunset rim lighting',
      'phong_cách_hình_ảnh': 'Surreal fantasy cinematic',
      'thời_lượng': '8s',
      'tỷ_lệ': '16:9',
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-reference-video.mp4',
      poster: 'template-previews/tpl-reference-video.jpg',
      alt: 'Video mẫu ghép nhiều ảnh tham chiếu R2V',
      aspect: '16/9',
    },
    nodes: [
      node('r2v-p1', 'prompt', 60, 60, { title: 'Style Reference 1 Prompt', config: { prompt: '{nhân_vật} standing in {bối_cảnh}, magical particles, {phong_cách_hình_ảnh}.' } }),
      node('r2v-ref-img1', 't2i', 420, 60, { title: 'Reference Image 1', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('r2v-p2', 'prompt', 60, 300, { title: 'Style Reference 2 Prompt', config: { prompt: '{bối_cảnh} illuminated by aurora borealis, {phong_cách_hình_ảnh}.' } }),
      node('r2v-ref-img2', 't2i', 420, 300, { title: 'Reference Image 2', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('r2v-p3', 'prompt', 60, 540, { title: 'Motion & Camera Prompt', config: { prompt: '{câu_chuyện} featuring {nhân_vật} in {bối_cảnh}.' } }),
      node('r2v-gen', 'reference', 800, 200, { title: 'Reference Images Video (8s)', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('r2v-out', 'download', 1180, 200, { title: 'Final Video', config: { format: 'Original media', fileName: 'ref-video-live' } }),
    ],
    edges: [
      edge('r2v-e1', 'r2v-p1', 'prompt', 'r2v-ref-img1', 'prompt', W_PROMPT),
      edge('r2v-e2', 'r2v-ref-img1', 'image', 'r2v-gen', 'references', W_IMAGE),
      edge('r2v-e3', 'r2v-p2', 'prompt', 'r2v-ref-img2', 'prompt', W_PROMPT),
      edge('r2v-e4', 'r2v-ref-img2', 'image', 'r2v-gen', 'references', W_IMAGE),
      edge('r2v-e5', 'r2v-p3', 'prompt', 'r2v-gen', 'prompt', W_PROMPT),
      edge('r2v-e6', 'r2v-gen', 'video', 'r2v-out', 'media', W_VIDEO),
    ],
  },

  // === QUY TRÌNH: COMPLETE EDITABLE & REUSABLE SHORT-FILM WORKFLOWS ===
  buildParameterizedStory3ActTemplate(),
  // 60-second narrative filmmaking workflow with one shared character identity.
  buildProfessionalFilm60(),
  // Dynamic vertical food tutorial: step-specific cuts and 10s Omni source clips.
  buildCookingShortsWorkflow(),
  // 10-shot pro Vietnamese cooking workflow with Kitchen Anchor & VideoLastFrame->I2V clusters.
  buildCookingShortsWorkflow(LEMONGRASS_CHILI_CHICKEN_SHORTS),

  // 5. LIVE TEST 06: Two-Shot Continuity & Concat (Stitch Timeline)
  {
    id: 'tpl-extend-sequence',
    title: 'Two-Shot Continuity & Concat (Stitch Timeline)',
    description: 'Quy trình phim ngắn 2 cảnh ghép nối liền mạch (Crossfade): thay đổi nhanh Nhân vật, Bối cảnh, Câu chuyện và công thức thời lượng trước khi nạp.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['PhimNgắn', 'Timeline', 'Stitch', 'Concat', 'Continuity'],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Siêu xe thể thao đỏ',
      'bối_cảnh': 'Cao tốc sa mạc mở rộng lúc hoàng hôn',
      'câu_chuyện': 'Cảnh 1 tăng tốc toàn cảnh trên cao tốc, cảnh 2 đặc tả bánh xe bốc khói và tia lửa',
      'phong_cách_hình_ảnh': 'Wide angle cinematic sunset',
      'thời_lượng': '16s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: 2,
      secondsPerShot: 8,
      totalSeconds: 16,
      extendStages: 0,
      formulaLabel: '2 cảnh × 8s = 16s (Crossfade)',
      presets: [
        { label: '10s (2×5s)', totalDuration: '10s', formula: '2 cảnh × 5s = 10s' },
        { label: '16s (2×8s)', totalDuration: '16s', formula: '2 cảnh × 8s = 16s' },
        { label: '20s (2×10s)', totalDuration: '20s', formula: '2 cảnh × 10s = 20s' },
      ],
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-extend-sequence.mp4',
      poster: 'template-previews/tpl-extend-sequence.jpg',
      alt: 'Video mẫu nối liền mạch 2 phân cảnh xe đua',
      aspect: '16/9',
    },
    nodes: [
      node('st-p1', 'prompt', 60, 80, { title: 'Shot 1 Prompt', config: { prompt: 'Shot 1 wide angle: {nhân_vật} at {bối_cảnh}. {câu_chuyện}. {phong_cách_hình_ảnh}.' } }),
      node('st-v1', 't2v', 420, 80, { title: 'Shot 1 (T2V · 8s)', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('st-p2', 'prompt', 60, 340, { title: 'Shot 2 Prompt', config: { prompt: 'Shot 2 dynamic close-up continuing {nhân_vật} at {bối_cảnh}: {câu_chuyện}. {phong_cách_hình_ảnh}.' } }),
      node('st-v2', 't2v', 420, 340, { title: 'Shot 2 (T2V · 8s)', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('st-concat', 'videoConcat', 800, 200, { title: 'Stitch / Timeline', config: { transition: 'crossfade', expectedClipCount: '2', expectedDurationSeconds: '16' } }),
      node('st-out', 'download', 1140, 200, { title: 'Final Movie', config: { format: 'Original media', fileName: 'stitched-two-shots' } }),
    ],
    edges: [
      edge('st-e1', 'st-p1', 'prompt', 'st-v1', 'prompt', W_PROMPT),
      edge('st-e2', 'st-p2', 'prompt', 'st-v2', 'prompt', W_PROMPT),
      edge('st-e3', 'st-v1', 'video', 'st-concat', 'videos', W_VIDEO),
      edge('st-e4', 'st-v2', 'video', 'st-concat', 'videos', W_VIDEO),
      edge('st-e5', 'st-concat', 'video', 'st-out', 'media', W_VIDEO),
    ],
  },

  // 6. LIVE TEST 07: Multi-Stage Video Extension (Extend Sequence)
  {
    id: 'tpl-multi-extend-sequence',
    title: 'Multi-Stage Video Extension (Extend Sequence)',
    description: 'Quy trình phim nối dài liên tiếp bằng Extend: Clip gốc 8s → Extend chặng 1 (+8s) → Extend chặng 2 (+8s) = 24s, dễ dàng đổi Nhân vật, Bối cảnh và Câu chuyện.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['PhimNgắn', 'Extend', 'Sequence', 'Continuity'],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Phi hành gia đơn độc mặc bộ đồ thám hiểm trắng',
      'bối_cảnh': 'Bề mặt sao Hỏa bão bụi đỏ và khối đá cổ ngoài hành tinh',
      'câu_chuyện': 'Bước tới khối đá cổ, chạm vào ký tự phát sáng và mở ra cổng không gian vũ trụ',
      'phong_cách_hình_ảnh': 'Cinematic sci-fi epic',
      'thời_lượng': '24s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'extend-chain',
      shotCount: 3,
      secondsPerShot: 8,
      totalSeconds: 24,
      extendStages: 2,
      formulaLabel: '1 gốc 8s + 2 extend × 8s = 24s',
      presets: [
        { label: '21s (5s + 2×8s)', totalDuration: '21s', formula: '1 gốc 5s + 2 extend × 8s = 21s' },
        { label: '24s (8s + 2×8s)', totalDuration: '24s', formula: '1 gốc 8s + 2 extend × 8s = 24s' },
        { label: '26s (10s + 2×8s)', totalDuration: '26s', formula: '1 gốc 10s + 2 extend × 8s = 26s' },
      ],
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-multi-extend-sequence.mp4',
      poster: 'template-previews/tpl-multi-extend-sequence.jpg',
      alt: 'Video mẫu kéo dài chuỗi cảnh phi hành gia trên sao Hỏa',
      aspect: '16/9',
    },
    nodes: [
      node('ext-p0', 'prompt', 60, 80, { title: 'Initial Scene Prompt', config: { prompt: 'Opening beat: {nhân_vật} in {bối_cảnh}. {câu_chuyện}. {phong_cách_hình_ảnh}.' } }),
      node('ext-v0', 't2v', 420, 80, { title: 'Base Video (T2V · 8s)', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('ext-p1', 'prompt', 60, 320, { title: 'Extension 1 Prompt', config: { prompt: 'Continuation stage 1 of {nhân_vật} at {bối_cảnh}: {câu_chuyện}, glowing reaction, {phong_cách_hình_ảnh}.' } }),
      node('ext-v1', 'extend', 800, 160, { title: 'Extend Stage 1 (+8s)', config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward', prompt: 'Touching glowing glyphs' } }),
      node('ext-p2', 'prompt', 420, 480, { title: 'Extension 2 Prompt', config: { prompt: 'Final climax continuation of {nhân_vật} at {bối_cảnh}: {câu_chuyện}, dramatic finale, {phong_cách_hình_ảnh}.' } }),
      node('ext-v2', 'extend', 1160, 240, { title: 'Extend Stage 2 (+8s)', config: { model: 'Veo 3.1 - Lite', mode: 'Extend Forward', prompt: 'Monolith opens into wormhole' } }),
      node('ext-out', 'download', 1520, 240, { title: 'Final Extended Video', config: { format: 'Original media', fileName: 'extended-mars-sequence' } }),
    ],
    edges: [
      edge('ext-e0', 'ext-p0', 'prompt', 'ext-v0', 'prompt', W_PROMPT),
      edge('ext-e1', 'ext-v0', 'video', 'ext-v1', 'video', W_VIDEO),
      edge('ext-e2', 'ext-p1', 'prompt', 'ext-v1', 'prompt', W_PROMPT),
      edge('ext-e3', 'ext-v1', 'video', 'ext-v2', 'video', W_VIDEO),
      edge('ext-e4', 'ext-p2', 'prompt', 'ext-v2', 'prompt', W_PROMPT),
      edge('ext-e5', 'ext-v2', 'video', 'ext-out', 'media', W_VIDEO),
    ],
  },

  // 7. STORYBOARD 9-GRID PIPELINE (Theo phong cách LibTV)
  {
    id: 'tpl-libtv-storyboard-grid',
    title: 'Storyboard 9-Grid Pipeline (LibTV Style)',
    description: 'Quy trình điện ảnh chuẩn LibTV có thể chỉnh sửa Nhân vật, Bối cảnh, Câu chuyện & Công thức thời lượng: Prompt Grid 3×3 → T2I → Storyboard Splitter → I2V → Final Concat.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['Storyboard', 'LibTV', '9-Grid', 'I2V', 'Continuity'],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'An, người phụ nữ 27 tuổi mặc áo khoác dạ màu than',
      'bối_cảnh': 'Bưu điện số 17 đêm mưa ánh đèn tungsten ấm',
      'câu_chuyện': 'An bước vào bưu điện đêm mưa và run nhẹ tay cầm tấm bưu thiếp cũ',
      'phong_cách_hình_ảnh': 'Cinematic warm tungsten rainy night film still',
      'thời_lượng': '16s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'storyboard-grid',
      shotCount: 2,
      secondsPerShot: 8,
      totalSeconds: 16,
      extendStages: 0,
      formulaLabel: 'Lưới 3×3 → 2 cảnh I2V × 8s = 16s',
      presets: [
        { label: '10s (2×5s)', totalDuration: '10s', formula: 'Lưới 3×3 → 2 cảnh × 5s = 10s' },
        { label: '16s (2×8s)', totalDuration: '16s', formula: 'Lưới 3×3 → 2 cảnh × 8s = 16s' },
        { label: '20s (2×10s)', totalDuration: '20s', formula: 'Lưới 3×3 → 2 cảnh × 10s = 20s' },
      ],
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-libtv-storyboard-grid.mp4',
      poster: 'template-previews/tpl-libtv-storyboard-grid.jpg',
      alt: 'Video mẫu lưới storyboard 9 ô tách thành phân cảnh I2V',
      aspect: '16/9',
    },
    nodes: [
      node('sb-p1', 'prompt', 420, 260, {
        title: 'Master Storyboard Grid Prompt',
        config: { prompt: '3x3 cinematic storyboard grid, 9 sequential panels of {nhân_vật} inside {bối_cảnh}, story: {câu_chuyện}, from establishing wide shot, medium profile, to dramatic macro close-up, {phong_cách_hình_ảnh}.' },
      }),
      node('sb-t2i', 't2i', 820, 260, {
        title: 'T2I Master 9-Grid',
        config: { model: '🍌 Nano Banana Pro', aspectRatio: '16:9' },
      }),
      node('sb-split', 'storyboardSplit', 1240, 180, {
        title: 'Storyboard 9-Grid Splitter',
        config: { gridFormat: '3x3', cleanBorders: 'true' },
      }),
      node('sb-i2v-1', 'i2v', 1720, 80, {
        title: 'Shot 1: Toàn Cảnh Mưa',
        config: { model: 'Omni 1.2 Flash', duration: '8 seconds', prompt: 'Cinematic slow dolly forward establishing {nhân_vật} at {bối_cảnh}: {câu_chuyện}.' },
      }),
      node('sb-i2v-2', 'i2v', 1720, 460, {
        title: 'Shot 2: Cận Cảnh Thư',
        config: { model: 'Omni 1.2 Flash', duration: '8 seconds', prompt: 'Close up on {nhân_vật} in {bối_cảnh}: {câu_chuyện}.' },
      }),
      node('sb-concat', 'videoConcat', 2140, 260, {
        title: 'Stitch / Timeline',
        config: { transition: 'crossfade', expectedClipCount: '2', expectedDurationSeconds: '16' },
      }),
      node('sb-dl', 'download', 2500, 260, {
        title: 'Export Master Film',
        config: { format: 'Original media', fileName: 'storyboard-grid-master-film' },
      }),
    ],
    edges: [
      edge('sb-e-p-t2i', 'sb-p1', 'prompt', 'sb-t2i', 'prompt', W_PROMPT),
      edge('sb-e-t2i-split', 'sb-t2i', 'image', 'sb-split', 'image', W_IMAGE),
      edge('sb-e-split-i2v1', 'sb-split', 'shot1', 'sb-i2v-1', 'image', W_IMAGE),
      edge('sb-e-split-i2v2', 'sb-split', 'shot2', 'sb-i2v-2', 'image', W_IMAGE),
      edge('sb-e-i2v1-concat', 'sb-i2v-1', 'video', 'sb-concat', 'videos', W_VIDEO),
      edge('sb-e-i2v2-concat', 'sb-i2v-2', 'video', 'sb-concat', 'videos', W_VIDEO),
      edge('sb-e-concat-dl', 'sb-concat', 'video', 'sb-dl', 'media', W_VIDEO),
    ],
  },

  // 8. LIVE TEST 03: Gemini AI Enhance -> Text to Image (Concept Keyframe Workflow)
  {
    id: 'tpl-gemini-enhance-t2i',
    title: 'Gemini Enhance → Text to Image',
    description: 'Quy trình phát triển concept tiền kỳ: Prompt thô (Nhân vật, Bối cảnh, Câu chuyện) → Gemini AI Enhance trau chuốt kịch bản → Text-to-Image (Nano Banana Pro) → Final Image.',
    category: 'standard',
    templateKind: 'workflow',
    tags: ['AI', 'Gemini', 'T2I', 'Concept'],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Đoàn xe bay tương lai',
      'bối_cảnh': 'Thành phố tương lai giờ vàng rực rỡ',
      'câu_chuyện': 'Khung cảnh thiết lập thế giới mở đầu cho bộ phim viễn tưởng',
      'phong_cách_hình_ảnh': 'Ultra high detail golden hour cinematic',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'hybrid',
      shotCount: 1,
      secondsPerShot: 0,
      totalSeconds: 0,
      extendStages: 0,
      formulaLabel: 'Tiền kỳ Concept: Gemini Enhance → Keyframe Ảnh (16:9)',
    },
    preview: {
      kind: 'image',
      src: 'template-previews/tpl-gemini-enhance-t2i.jpg',
      alt: 'Ảnh mẫu thành phố tương lai giờ vàng',
      aspect: '16/9',
    },
    nodes: [
      node('gem-1', 'prompt', 80, 160, { title: 'Raw Prompt', config: { prompt: '{nhân_vật} in {bối_cảnh}, {câu_chuyện}, {phong_cách_hình_ảnh}.' } }),
      node('gem-2', 'gemini', 420, 160, { title: 'Gemini Enhance', config: { model: 'cx/gpt-5.6-luna', style: 'AUTO' } }),
      node('gem-3', 't2i', 760, 160, { title: 'Text to Image', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('gem-4', 'download', 1100, 160, { title: 'Final Image', config: { format: 'Original media', fileName: 'gemini-t2i-result' } }),
    ],
    edges: [
      edge('gem-e1-2', 'gem-1', 'prompt', 'gem-2', 'prompt', W_PROMPT),
      edge('gem-e2-3', 'gem-2', 'enhancedPrompt', 'gem-3', 'prompt', W_PROMPT),
      edge('gem-e3-4', 'gem-3', 'image', 'gem-4', 'media', W_IMAGE),
    ],
  },

  // 9. LIVE TEST 08: All Nodes Master Pipeline (Live & Benchmark)
  {
    id: 'tpl-all-nodes-benchmark',
    title: 'All Nodes Master Pipeline (Live & Benchmark)',
    description: 'Quy trình đa nhánh hoàn chỉnh kết nối đồng thời Gemini Enhance + Start/End Interpolation + Direct T2V, hỗ trợ tùy biến Nhân vật, Bối cảnh, Câu chuyện và Thời lượng.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['Benchmark', 'All-Nodes', 'MultiBranch', 'Workflow'],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Siêu xe điện tương lai',
      'bối_cảnh': 'Cao tốc Neo-Tokyo đêm mưa và hầm đỗ xe ánh neon',
      'câu_chuyện': 'Siêu xe lao qua cao tốc rồi tiến vào gara ngầm bốc hơi nước, kèm nhánh flycam thành phố',
      'phong_cách_hình_ảnh': 'Neo-tokyo ultra sharp cinematic',
      'thời_lượng': '16s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'hybrid',
      shotCount: 2,
      secondsPerShot: 8,
      totalSeconds: 16,
      extendStages: 0,
      formulaLabel: '2 nhánh song song (Interp 8s + T2V 8s = 16s)',
      presets: [
        { label: '10s (2×5s)', totalDuration: '10s', formula: '2 nhánh × 5s = 10s' },
        { label: '16s (2×8s)', totalDuration: '16s', formula: '2 nhánh × 8s = 16s' },
        { label: '20s (2×10s)', totalDuration: '20s', formula: '2 nhánh × 10s = 20s' },
      ],
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-all-nodes-benchmark.mp4',
      poster: 'template-previews/tpl-all-nodes-benchmark.jpg',
      alt: 'Video mẫu tổng hợp đa nhánh các loại node thực thi',
      aspect: '16/9',
    },
    nodes: [
      node('bm-p1', 'prompt', 40, 60, { title: 'Prompt (Start Frame)', config: { prompt: '{nhân_vật} speeding through {bối_cảnh}, {câu_chuyện}, {phong_cách_hình_ảnh}.' } }),
      node('bm-gemini', 'gemini', 240, 60, { title: 'Gemini Enhance', config: { model: 'cx/gpt-5.6-luna', style: 'AUTO' } }),
      node('bm-t2i-1', 't2i', 460, 60, { title: 'T2I Start Frame', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('bm-p2', 'prompt', 40, 320, { title: 'Prompt (End Frame)', config: { prompt: 'The same {nhân_vật} parked inside {bối_cảnh}, steam rising, {phong_cách_hình_ảnh}.' } }),
      node('bm-t2i-2', 't2i', 460, 320, { title: 'T2I End Frame', config: { model: 'Nano Banana Pro', aspectRatio: '16:9' } }),
      node('bm-p3', 'prompt', 40, 560, { title: 'Prompt (Motion)', config: { prompt: 'Smooth camera dolly forward tracking {nhân_vật} seamlessly: {câu_chuyện}.' } }),
      node('bm-interp', 'interpolation', 800, 200, { title: 'Start - End Frame', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('bm-dl', 'download', 1140, 280, { title: 'Export Master MP4', config: { fileName: 'master-benchmark-video' } }),
      node('bm-p4', 'prompt', 40, 780, { title: 'Prompt (Direct T2V)', config: { prompt: 'Aerial drone view over {bối_cảnh}, {phong_cách_hình_ảnh}.' } }),
      node('bm-t2v', 't2v', 460, 780, { title: 'Direct T2V', config: { model: 'Omni 1.2 Flash', duration: '8 seconds', targetResolution: '720p', aspectRatio: '16:9' } }),
      node('bm-dl-t2v', 'download', 800, 780, { title: 'Download T2V', config: { fileName: 'direct-t2v' } }),
    ],
    edges: [
      edge('bm-e-p1-gem', 'bm-p1', 'prompt', 'bm-gemini', 'prompt', W_PROMPT),
      edge('bm-e-gem-t2i1', 'bm-gemini', 'enhancedPrompt', 'bm-t2i-1', 'prompt', W_PROMPT),
      edge('bm-e-p2-t2i2', 'bm-p2', 'prompt', 'bm-t2i-2', 'prompt', W_PROMPT),
      edge('bm-e-t2i1-int', 'bm-t2i-1', 'image', 'bm-interp', 'startImage', W_IMAGE),
      edge('bm-e-t2i2-int', 'bm-t2i-2', 'image', 'bm-interp', 'endImage', W_IMAGE),
      edge('bm-e-p3-int', 'bm-p3', 'prompt', 'bm-interp', 'prompt', W_PROMPT),
      edge('bm-e-int-dl', 'bm-interp', 'video', 'bm-dl', 'media', W_VIDEO),
      edge('bm-e-p4-t2v', 'bm-p4', 'prompt', 'bm-t2v', 'prompt', W_PROMPT),
      edge('bm-e-t2v-dl', 'bm-t2v', 'video', 'bm-dl-t2v', 'media', W_VIDEO),
    ],
  },
];

export function loadAllTemplates(storage?: Pick<Storage, 'getItem'>): WorkflowTemplate[] {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return BUILTIN_TEMPLATES;
    const raw = s.getItem(TEMPLATE_STORAGE_KEY);
    const parsed: WorkflowTemplate[] = raw ? JSON.parse(raw) : [];
    const custom = Array.isArray(parsed)
      ? parsed.map((tpl) => {
          const sanitizedNodes = Array.isArray(tpl.nodes) ? sanitizeTemplateNodes(tpl.nodes) : [];
          const preview = tpl.preview ?? defaultPreviewForTemplate(tpl);
          const sampleCharacterOutput = ensureSampleCharacterOutput(
            { ...tpl, nodes: sanitizedNodes, preview },
            preview,
          );
          return {
            ...tpl,
            nodes:
              tpl.templateKind === 'character' && sampleCharacterOutput
                ? attachSampleCharacterOutputToNodes(sanitizedNodes, sampleCharacterOutput)
                : sanitizedNodes,
            preview,
            ...(sampleCharacterOutput ? { sampleCharacterOutput } : {}),
          };
        })
      : [];
    return [...BUILTIN_TEMPLATES, ...custom];
  } catch {
    return BUILTIN_TEMPLATES;
  }
}

export function cloneAsCustomTemplate(
  source: WorkflowTemplate,
  newTitle?: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): WorkflowTemplate {
  const title = newTitle || `${source.title} (Bản sao)`;
  return saveCustomTemplate(
    {
      title,
      description: source.description,
      category: 'custom',
      tags: Array.from(new Set([...source.tags, 'Custom'])),
      nodes: sanitizeTemplateNodes(source.nodes),
      edges: JSON.parse(JSON.stringify(source.edges)),
      preview: source.preview ? { ...source.preview } : defaultPreviewForTemplate(source),
      ...(source.templateKind ? { templateKind: source.templateKind } : {}),
      ...(source.blueprintSections ? { blueprintSections: [...source.blueprintSections] } : {}),
      ...(source.variables ? { variables: [...source.variables] } : {}),
      ...(source.defaultValues ? { defaultValues: { ...source.defaultValues } } : {}),
      ...(source.promptTemplate ? { promptTemplate: source.promptTemplate } : {}),
      ...(source.sampleCharacterOutput
        ? {
            sampleCharacterOutput: {
              ...source.sampleCharacterOutput,
              colorPalette: [...source.sampleCharacterOutput.colorPalette],
              highlights: [...source.sampleCharacterOutput.highlights],
              preview: { ...source.sampleCharacterOutput.preview },
            },
          }
        : {}),
      ...(source.durationSpec ? { durationSpec: { ...source.durationSpec } } : {}),
      ...(source.durationFormula
        ? {
            durationFormula: {
              ...source.durationFormula,
              ...(source.durationFormula.presets
                ? { presets: source.durationFormula.presets.map((p) => ({ ...p })) }
                : {}),
            },
          }
        : {}),
    },
    storage,
  );
}
