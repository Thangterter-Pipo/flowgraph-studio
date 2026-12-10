import { node, type FlowEdge, type FlowNode } from '../model';
import { deriveRegistryConfig } from '../flowModelRegistry';
import { buildProfessionalFilm60 } from '../ProfessionalFilmWorkflow';
import {
  buildCookingShortsWorkflow,
  EGG_FRIED_RICE_SHORTS,
  LEMONGRASS_CHILI_CHICKEN_SHORTS,
} from '../CookingShortsWorkflow';
import type { WorkflowTemplate } from '../workflowTemplates';

/**
 * Production-grade multi-stage workflows (storyboard film, dialogue, UGC ad,
 * 60s character-locked film and vertical cooking shorts).
 *
 * Rules baked into every graph (Google Flow):
 *  - T2I grid -> Image Upscale 4K -> Storyboard Split (never T2I -> Split).
 *  - Extend / Video Upscale only on Flow-hosted clips and BEFORE Stitch.
 *  - i2v uses Start image XOR up to 3 references, never both.
 *  - One action + at most one camera move per 8s clip, diegetic audio only
 *    (no per-clip BGM), consistent lighting, no on-screen text.
 * Built-ins intentionally omit `preview`; the UI shows a neutral placeholder.
 */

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
): FlowEdge => ({ id, source, sourceHandle, target, targetHandle, type: 'default', animated: false, style });

const TIER = 'SERVICE_TIER_INTERMEDIATE';

const t2iConfig = (aspectRatio: string): Record<string, string> =>
  deriveRegistryConfig('t2i', {
    model: '🍌 Nano Banana 2',
    serviceTier: TIER,
    aspectRatio,
    batchCount: '1',
    promptSource: 'Input',
  });

const i2vConfig = (aspectRatio: string, mode: 'Khung hình' | 'Thành phần' = 'Khung hình'): Record<string, string> =>
  deriveRegistryConfig('i2v', {
    model: 'Omni 1.2 Flash',
    mode,
    serviceTier: TIER,
    aspectRatio,
    duration: '8 seconds',
    targetResolution: '720p',
    batchCount: '1',
    promptSource: 'Input',
  });

const promptNode = (id: string, x: number, y: number, title: string, subtitle: string, prompt: string): FlowNode =>
  node(id, 'prompt', x, y, { title, subtitle, config: { prompt } });

// ---------------------------------------------------------------------------
// 6. Storyboard 9-grid film: T2I grid -> 4K upscale -> split -> 9x I2V -> concat
// ---------------------------------------------------------------------------

const STORYBOARD_SHOTS: ReadonlyArray<{ title: string; motion: string }> = [
  {
    title: 'Toàn cảnh mở đầu',
    motion:
      '{nhân_vật} walks into the frame and stops at the center of {bối_cảnh}. One slow dolly-in on the wide establishing view. Natural ambience and soft footsteps only, no music.',
  },
  {
    title: 'Trung cảnh quan sát',
    motion:
      '{nhân_vật} pauses and slowly looks around {bối_cảnh}. Static medium shot, no camera movement. Room tone and light breathing only, no music.',
  },
  {
    title: 'Cận mặt nhận ra',
    motion:
      '{nhân_vật} notices something off-screen and the expression shifts from calm to focused. One gentle push-in on the face. Quiet ambience and a soft inhale only, no music.',
  },
  {
    title: 'Đặc tả chi tiết',
    motion:
      'The hands of {nhân_vật} reach out and touch the key object of the story in {bối_cảnh}. Static macro insert shot. Soft tactile sound of the touch and room tone only, no music.',
  },
  {
    title: 'Qua vai chuyển hướng',
    motion:
      '{nhân_vật} turns slowly toward a new direction in {bối_cảnh}. One smooth pan following the turn over the shoulder. Fabric rustle and ambient air only, no music.',
  },
  {
    title: 'Góc thấp quyết tâm',
    motion:
      '{nhân_vật} steps forward with quiet resolve. One slow tilt up from a low angle. Firm footsteps and ambient air only, no music.',
  },
  {
    title: 'Theo sau hành động',
    motion:
      '{nhân_vật} moves quickly across {bối_cảnh} with purpose. One lateral tracking move alongside the subject. Rhythmic footsteps and natural ambience only, no music.',
  },
  {
    title: 'Cận cảnh cao trào',
    motion:
      'Close-up of {nhân_vật} reacting to the key moment of the story, emotion rising in the eyes. One slow push-in. A held breath and quiet ambience only, no music.',
  },
  {
    title: 'Toàn cảnh khép lại',
    motion:
      '{nhân_vật} stands still then walks away from the camera through {bối_cảnh}. One slow pull-back to a wide closing view. Fading footsteps and gentle ambience only, no music.',
  },
];

function buildStoryboard9GridFilm(): WorkflowTemplate {
  const aspect = '16:9';
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const rowGap = 250;
  const rowsHeight = (STORYBOARD_SHOTS.length - 1) * rowGap;
  const midY = 60 + rowsHeight / 2;

  nodes.push(
    promptNode(
      'sb9-grid-prompt',
      60,
      midY,
      '01 · Prompt lưới Storyboard 3×3',
      'Ảnh lưới 9 ô tràn viền, không viền trắng',
      'Full-bleed edge-to-edge 3x3 seamless grid of nine equal rectangular cinematic frames filling 100% of the canvas corner-to-corner, with all outer panels touching the image edges directly and flush seams between cells. Strictly no white borders, no outer margins, no padding, no film-strip sprocket holes, no black outer frame, no paper background, no rounded corners, no text, no numbers, no captions, no watermarks. Same subject in every frame: {nhân_vật}, {ngoại_hình}. Location: {bối_cảnh}. Left to right, top to bottom: wide establishing shot, medium look-around, face close-up, hands macro on key object, over-the-shoulder turn, low-angle resolve, side motion, emotional close-up peak, wide closing walk-away. Story: {câu_chuyện}. Identical wardrobe, props and lighting in all nine frames. {phong_cách_hình_ảnh}.',
    ),
  );
  nodes.push(
    node('sb9-grid-t2i', 't2i', 440, midY, {
      title: '02 · T2I lưới 9 ô (Nano Banana 2)',
      subtitle: 'Ảnh lưới gốc, chưa tách',
      config: t2iConfig(aspect),
    }),
  );
  nodes.push(
    node('sb9-upscale', 'imageUpscale', 820, midY, {
      title: '03 · Image Upscale 4K',
      subtitle: 'Bắt buộc trước khi tách: 1 lần upscale cho cả 9 ô',
      config: { targetResolution: '4K' },
    }),
  );
  nodes.push(
    node('sb9-split', 'storyboardSplit', 1200, midY - 120, {
      title: '04 · Storyboard Split 3×3',
      subtitle: '9 khung hình sắc nét',
      config: { gridFormat: '3x3', cleanBorders: 'true' },
    }),
  );
  edges.push(edge('sb9-e-prompt', 'sb9-grid-prompt', 'prompt', 'sb9-grid-t2i', 'prompt', W_PROMPT));
  edges.push(edge('sb9-e-upscale', 'sb9-grid-t2i', 'image', 'sb9-upscale', 'image', W_IMAGE));
  edges.push(edge('sb9-e-split', 'sb9-upscale', 'image', 'sb9-split', 'image', W_IMAGE));

  STORYBOARD_SHOTS.forEach((shot, i) => {
    const n = i + 1;
    const y = 60 + i * rowGap;
    const label = String(n).padStart(2, '0');
    nodes.push(
      promptNode(
        `sb9-motion-${n}`,
        1620,
        y,
        `${label} · Chuyển động · ${shot.title}`,
        '1 hành động + tối đa 1 chuyển động máy',
        `${shot.motion} Keep the exact character, wardrobe, location and lighting of the start frame. No text, no subtitles.`,
      ),
    );
    nodes.push(
      node(`sb9-i2v-${n}`, 'i2v', 2020, y, {
        title: `${label} · I2V 8s · ${shot.title}`,
        subtitle: `Start = Shot ${n}`,
        config: i2vConfig(aspect),
      }),
    );
    edges.push(edge(`sb9-e-shot-${n}`, 'sb9-split', `shot${n}`, `sb9-i2v-${n}`, 'image', W_IMAGE));
    edges.push(edge(`sb9-e-motion-${n}`, `sb9-motion-${n}`, 'prompt', `sb9-i2v-${n}`, 'prompt', W_PROMPT));
    edges.push(edge(`sb9-e-clip-${n}`, `sb9-i2v-${n}`, 'video', 'sb9-concat', 'videos', W_VIDEO));
  });

  nodes.push(
    node('sb9-concat', 'videoConcat', 2440, midY, {
      title: '05 · Stitch 9 cảnh → 72s',
      subtitle: 'Ghép theo thứ tự Shot 1 → 9, giữ âm thanh gốc',
      config: {
        transition: 'cut',
        fps: '24',
        expectedClipCount: '9',
        expectedDurationSeconds: '72',
        outputName: 'Storyboard9Grid_RoughCut.webm',
      },
    }),
  );
  nodes.push(
    node('sb9-download', 'download', 2820, midY, {
      title: '06 · Xuất phim Storyboard 72s',
      subtitle: 'WebM rough cut',
      config: { format: 'Original media', fileName: 'storyboard-9grid-film-72s.webm' },
    }),
  );
  edges.push(edge('sb9-e-download', 'sb9-concat', 'video', 'sb9-download', 'media', W_VIDEO));

  return {
    id: 'tpl-pro-storyboard-9grid-film',
    title: 'Phim Storyboard 9 ô · 72s (Upscale 4K)',
    description:
      'Quy trình điện ảnh chuẩn Google Flow: 1 ảnh lưới 3×3 → Image Upscale 4K → Storyboard Split → 9 clip I2V 8s (Start = từng ô) → Stitch 72s → Xuất. Một lần upscale cho cả 9 khung hình, nhân vật và ánh sáng nhất quán xuyên suốt.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['Storyboard', '9-Grid', '4K', 'I2V', 'Stitch', '72s', 'Chuyên nghiệp'],
    variables: ['nhân_vật', 'ngoại_hình', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'An, a slim 27-year-old woman in a charcoal wool overcoat',
      'ngoại_hình': 'shoulder-length black hair, brown eyes, grey wool scarf, black leather gloves',
      'bối_cảnh': 'an old post office on a rainy night, warm tungsten lamps and wet tiled floor',
      'câu_chuyện':
        'An enters the empty post office, finds an old postcard from a lost loved one, reads it, smiles softly and walks back out into the rain',
      'phong_cách_hình_ảnh': 'Cinematic photoreal film still, warm tungsten practical lights, soft rain haze, shallow depth of field',
      'thời_lượng': '72s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'storyboard-grid',
      shotCount: 9,
      secondsPerShot: 8,
      totalSeconds: 72,
      extendStages: 0,
      formulaLabel: 'Lưới 3×3 → 9 cảnh I2V × 8s = 72s',
      presets: [
        { label: '45s (9×5s)', totalDuration: '45s', formula: 'Lưới 3×3 → 9 cảnh × 5s = 45s' },
        { label: '72s (9×8s)', totalDuration: '72s', formula: 'Lưới 3×3 → 9 cảnh × 8s = 72s' },
        { label: '90s (9×10s)', totalDuration: '90s', formula: 'Lưới 3×3 → 9 cảnh × 10s = 90s' },
      ],
    },
    nodes,
    edges,
  };
}

// ---------------------------------------------------------------------------
// 7. Two-shot dialogue 16s: 2 hero refs -> i2v 8s -> videoLastFrame -> i2v 8s -> concat
// ---------------------------------------------------------------------------

function buildDialogueTwoShot16s(): WorkflowTemplate {
  const aspect = '16:9';
  const nodes: FlowNode[] = [
    promptNode(
      'dlg-hero-a-prompt',
      60,
      60,
      '01 · Hồ sơ nhân vật A',
      'Ảnh tham chiếu sạch, không chữ',
      'Clean waist-up reference portrait of {nhân_vật}, facing the camera with a neutral relaxed expression, plain soft grey studio background, even soft key light, sharp focus on face and wardrobe. One person only, no props, no text, no logos, no collage. {phong_cách_hình_ảnh}.',
    ),
    node('dlg-hero-a', 't2i', 440, 60, {
      title: '02 · Hero Ref nhân vật A',
      subtitle: 'T2I · Nano Banana 2',
      config: t2iConfig(aspect),
    }),
    promptNode(
      'dlg-hero-b-prompt',
      60,
      360,
      '03 · Hồ sơ nhân vật B',
      'Ảnh tham chiếu sạch, không chữ',
      'Clean waist-up reference portrait of {nhân_vật_phụ}, facing the camera with a neutral relaxed expression, plain soft grey studio background, even soft key light, sharp focus on face and wardrobe. One person only, no props, no text, no logos, no collage. {phong_cách_hình_ảnh}.',
    ),
    node('dlg-hero-b', 't2i', 440, 360, {
      title: '04 · Hero Ref nhân vật B',
      subtitle: 'T2I · Nano Banana 2',
      config: t2iConfig(aspect),
    }),
    promptNode(
      'dlg-motion-1',
      820,
      60,
      '05 · Cảnh 1 · A mở lời',
      'Hai nhân vật, 1 hành động, 1 chuyển động máy',
      'Medium two-shot in {bối_cảnh}: {nhân_vật} and {nhân_vật_phụ} sit facing each other. {nhân_vật} speaks one short natural line of about eight words about the story beat "{câu_chuyện}" while {nhân_vật_phụ} listens attentively. One slow push-in. Clear natural voice with room tone only, no subtitles, no music, no on-screen text. Keep both characters exactly as in the references. {phong_cách_hình_ảnh}.',
    ),
    node('dlg-i2v', 'i2v', 1220, 60, {
      title: '06 · I2V 8s · Cảnh 1 (2 Ref)',
      subtitle: 'References: A + B, không dùng Start',
      config: i2vConfig(aspect, 'Thành phần'),
    }),
    node('dlg-last-frame', 'videoLastFrame', 1600, 60, {
      title: '07 · Trích khung cuối cảnh 1',
      subtitle: 'Cầu nối khung hình liền mạch sang cảnh 2',
    }),
    promptNode(
      'dlg-motion-2',
      1600,
      360,
      '08 · Cảnh 2 · B đáp lời (Nối khung cuối)',
      'Cùng địa điểm, cùng ánh sáng',
      'Begin directly from the supplied start frame in {bối_cảnh}. {nhân_vật_phụ} answers {nhân_vật} with one short natural line of about eight words, then gives a small nod while {nhân_vật} listens. Camera holds steady with no movement. Clear natural voice and room tone only, no subtitles, no music, no on-screen text. Both characters keep identical faces, wardrobe and positions.',
    ),
    node('dlg-i2v-2', 'i2v', 2000, 60, {
      title: '09 · I2V 8s · Cảnh 2 (Từ khung cuối)',
      subtitle: 'Nối tiếp mượt từ khung cuối cảnh 1 → 16s',
      config: i2vConfig(aspect, 'Khung hình'),
    }),
    node('dlg-stitch', 'videoConcat', 2400, 60, {
      title: '10 · Stitch 2 cảnh hội thoại (16s)',
      subtitle: 'Ghép Cảnh 1 (8s) + Cảnh 2 (8s) theo thứ tự',
      config: { transition: 'cut', fps: '24', expectedClipCount: '2', expectedDurationSeconds: '16', outputName: 'dialogue-two-shot-16s.webm' },
    }),
    node('dlg-download', 'download', 2800, 60, {
      title: '11 · Đầu ra hội thoại hoàn chỉnh',
      subtitle: 'Xem và tải thủ công video đã ghép',
      config: { format: 'Original media', fileName: 'dialogue-two-shot-16s' },
    }),
  ];
  const edges: FlowEdge[] = [
    edge('dlg-e-ap', 'dlg-hero-a-prompt', 'prompt', 'dlg-hero-a', 'prompt', W_PROMPT),
    edge('dlg-e-bp', 'dlg-hero-b-prompt', 'prompt', 'dlg-hero-b', 'prompt', W_PROMPT),
    edge('dlg-e-refa', 'dlg-hero-a', 'image', 'dlg-i2v', 'references', W_IMAGE),
    edge('dlg-e-refb', 'dlg-hero-b', 'image', 'dlg-i2v', 'references', W_IMAGE),
    edge('dlg-e-m1', 'dlg-motion-1', 'prompt', 'dlg-i2v', 'prompt', W_PROMPT),
    edge('dlg-e-lf', 'dlg-i2v', 'video', 'dlg-last-frame', 'video', W_VIDEO),
    edge('dlg-e-lf-i2v', 'dlg-last-frame', 'image', 'dlg-i2v-2', 'image', W_IMAGE),
    edge('dlg-e-m2', 'dlg-motion-2', 'prompt', 'dlg-i2v-2', 'prompt', W_PROMPT),
    edge('dlg-e-stitch-1', 'dlg-i2v', 'video', 'dlg-stitch', 'videos', W_VIDEO),
    edge('dlg-e-stitch-2', 'dlg-i2v-2', 'video', 'dlg-stitch', 'videos', W_VIDEO),
    edge('dlg-e-out', 'dlg-stitch', 'video', 'dlg-download', 'media', W_VIDEO),
  ];

  return {
    id: 'tpl-pro-dialogue-two-shot-16s',
    title: 'Hội thoại hai nhân vật · 16s (Ref + Last Frame)',
    description:
      'Cảnh đối thoại chuyên nghiệp 16s: 2 ảnh Hero Ref (T2I) → I2V 8s với 2 References → Trích khung cuối (Video Last Frame) → I2V 8s nối tiếp cùng bối cảnh → Stitch 2 cảnh 16s. Khóa khuôn mặt, trang phục và ánh sáng; chạy thông Preflight trên mọi gói tài khoản.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['Dialogue', 'TwoShot', 'LastFrame', 'References', '16s', 'Chuyên nghiệp'],
    variables: ['nhân_vật', 'nhân_vật_phụ', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': 'Minh, a 35-year-old man with short black hair in a navy shirt with rolled sleeves',
      'nhân_vật_phụ': 'Lan, a 32-year-old woman with a low bun in a cream knit sweater',
      'bối_cảnh': 'a quiet small cafe in the afternoon, wooden table by the window, soft sunlight',
      'câu_chuyện': 'Minh invites Lan to start a business together, Lan thinks it over and agrees with a gentle smile',
      'phong_cách_hình_ảnh': 'Cinematic photoreal drama, soft natural window light, shallow depth of field, naturalistic color',
      'thời_lượng': '16s',
      'tỷ_lệ': '16:9',
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: 2,
      secondsPerShot: 8,
      totalSeconds: 16,
      extendStages: 0,
      formulaLabel: '2 cảnh × 8s = 16s',
      presets: [
        { label: '16s (2×8s)', totalDuration: '16s', formula: '2 cảnh × 8s = 16s' },
        { label: '12s (2×6s)', totalDuration: '12s', formula: '2 cảnh × 6s = 12s' },
      ],
    },
    nodes,
    edges,
  };
}

// ---------------------------------------------------------------------------
// 8. UGC ad 32s (9:16): product + creator refs -> 4 beats -> concat
// ---------------------------------------------------------------------------

const UGC_BEATS: ReadonlyArray<{ key: string; title: string; subtitle: string; prompt: string }> = [
  {
    key: 'hook',
    title: 'Hook · Gây chú ý',
    subtitle: '0–8s · Câu mở đầu ngắn',
    prompt:
      'Vertical selfie-style medium close-up in {bối_cảnh}. {nhân_vật} holds up the {chủ_đề} from the reference toward the lens and says one short, energetic hook line. One slow push-in. Natural room ambience and clear voice only, no music, no on-screen text. The product keeps its exact shape and color from the reference. {phong_cách_hình_ảnh}.',
  },
  {
    key: 'problem',
    title: 'Problem · Nỗi đau',
    subtitle: '8–16s · Vấn đề thường gặp',
    prompt:
      'Vertical medium shot in {bối_cảnh}. {nhân_vật} shows the everyday frustration behind the story "{câu_chuyện}" with one expressive gesture and says one short sentence about the problem. Static framing, no camera movement. {chủ_đề} rests visible on the table. Natural ambience and clear voice only, no music, no on-screen text. Same person, outfit and lighting as the references. {phong_cách_hình_ảnh}.',
  },
  {
    key: 'solution',
    title: 'Solution · Giải pháp',
    subtitle: '16–24s · Dùng sản phẩm',
    prompt:
      'Vertical medium close-up in {bối_cảnh}. {nhân_vật} picks up the {chủ_đề} and uses it once, clearly showing the visible benefit, then says one short line of delight. One smooth slow pan from the hands to the face. Natural product sound and clear voice only, no music, no on-screen text. Product design stays identical to the reference. {phong_cách_hình_ảnh}.',
  },
  {
    key: 'cta',
    title: 'CTA · Kêu gọi hành động',
    subtitle: '24–32s · Chốt đơn',
    prompt:
      'Vertical selfie-style close-up in {bối_cảnh}. {nhân_vật} smiles, holds the {chủ_đề} beside the face facing the lens, and says one short call-to-action line of about eight words, ending with a small confident nod. Static framing, no camera movement. Natural ambience and clear voice only, no music, no on-screen text, no watermark. Same person, outfit and lighting as the references. {phong_cách_hình_ảnh}.',
  },
];

function buildUgcAd32s(): WorkflowTemplate {
  const aspect = '9:16';
  const nodes: FlowNode[] = [
    promptNode(
      'ugc-product-prompt',
      60,
      60,
      '01 · Prompt ảnh sản phẩm',
      'Ảnh tham chiếu sản phẩm sạch',
      'Clean studio product reference photo of {chủ_đề}, centered, three-quarter front angle, plain unbranded matte surface with a blank solid-color label area and no readable text, plain soft white background with a gentle contact shadow, even soft lighting. Exactly one product, no hands, no extra objects, no logos, no watermark. {phong_cách_hình_ảnh}.',
    ),
    node('ugc-product-ref', 't2i', 440, 60, {
      title: '02 · Product Ref (Nano Banana 2)',
      subtitle: 'Khóa hình dạng và nhãn sản phẩm',
      config: t2iConfig(aspect),
    }),
    promptNode(
      'ugc-creator-prompt',
      60,
      360,
      '03 · Prompt nhân vật creator',
      'Ảnh tham chiếu người dẫn sạch',
      'Clean waist-up reference portrait of {nhân_vật}, friendly natural expression, facing the camera, soft daylight, softly blurred {bối_cảnh} behind. One person only, no props, no text, no logos. {phong_cách_hình_ảnh}.',
    ),
    node('ugc-creator-ref', 't2i', 440, 360, {
      title: '04 · Creator Ref (Nano Banana 2)',
      subtitle: 'Khóa khuôn mặt và trang phục',
      config: t2iConfig(aspect),
    }),
  ];
  const edges: FlowEdge[] = [
    edge('ugc-e-pp', 'ugc-product-prompt', 'prompt', 'ugc-product-ref', 'prompt', W_PROMPT),
    edge('ugc-e-cp', 'ugc-creator-prompt', 'prompt', 'ugc-creator-ref', 'prompt', W_PROMPT),
  ];

  UGC_BEATS.forEach((beat, i) => {
    const n = i + 1;
    const y = 60 + i * 260;
    nodes.push(
      promptNode(`ugc-${beat.key}-prompt`, 840, y, `${String(n + 4).padStart(2, '0')} · ${beat.title}`, beat.subtitle, beat.prompt),
    );
    nodes.push(
      node(`ugc-${beat.key}-i2v`, 'i2v', 1240, y, {
        title: `${String(n + 4).padStart(2, '0')} · I2V 8s · ${beat.title}`,
        subtitle: 'References: Product + Creator',
        config: { ...i2vConfig(aspect), mode: 'Thành phần' },
      }),
    );
    edges.push(edge(`ugc-e-${beat.key}-prod`, 'ugc-product-ref', 'image', `ugc-${beat.key}-i2v`, 'references', W_IMAGE));
    edges.push(edge(`ugc-e-${beat.key}-crea`, 'ugc-creator-ref', 'image', `ugc-${beat.key}-i2v`, 'references', W_IMAGE));
    edges.push(edge(`ugc-e-${beat.key}-p`, `ugc-${beat.key}-prompt`, 'prompt', `ugc-${beat.key}-i2v`, 'prompt', W_PROMPT));
    edges.push(edge(`ugc-e-${beat.key}-clip`, `ugc-${beat.key}-i2v`, 'video', 'ugc-concat', 'videos', W_VIDEO));
  });

  nodes.push(
    node('ugc-concat', 'videoConcat', 1660, 320, {
      title: '09 · Stitch 4 beat → 32s',
      subtitle: 'Hook → Problem → Solution → CTA, cắt thẳng',
      config: {
        transition: 'cut',
        fps: '24',
        expectedClipCount: '4',
        expectedDurationSeconds: '32',
        outputName: 'UGC_Ad_32s.webm',
      },
    }),
  );
  nodes.push(
    node('ugc-download', 'download', 2060, 320, {
      title: '10 · Xuất quảng cáo UGC 9:16',
      subtitle: 'WebM rough cut',
      config: { format: 'Original media', fileName: 'ugc-ad-32s.webm' },
    }),
  );
  edges.push(edge('ugc-e-out', 'ugc-concat', 'video', 'ugc-download', 'media', W_VIDEO));

  return {
    id: 'tpl-pro-ugc-ad-32s',
    title: 'Quảng cáo UGC dọc · 32s (Hook–Problem–Solution–CTA)',
    description:
      'Quảng cáo UGC 9:16 dài 32s theo cấu trúc Hook → Problem → Solution → CTA: ảnh sản phẩm + ảnh creator làm References, 4 clip I2V 8s đồng nhất sản phẩm và nhân vật, ghép Stitch và xuất. Âm thanh thoại và hiện trường, không nhạc nền.',
    category: 'standard',
    templateKind: 'workflow',
    tags: ['UGC', 'Ads', '9:16', 'Hook-Problem-Solution-CTA', 'References', '32s', 'Chuyên nghiệp'],
    variables: ['chủ_đề', 'nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'chủ_đề': '500ml moss-green stainless steel insulated bottle with a plain blank label area',
      'nhân_vật': 'Hanh, a 26-year-old woman creator with a ponytail in a cream hoodie',
      'bối_cảnh': 'a bright home workspace with a wooden desk and a large window with daylight',
      'câu_chuyện': 'drinks go cold too fast during the workday, this bottle keeps them hot for 12 hours',
      'phong_cách_hình_ảnh': 'Authentic UGC smartphone look, natural daylight, clean realistic colors',
      'thời_lượng': '32s',
      'tỷ_lệ': '9:16',
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: 4,
      secondsPerShot: 8,
      totalSeconds: 32,
      extendStages: 0,
      formulaLabel: '4 beat × 8s = 32s (Hook–Problem–Solution–CTA)',
      presets: [
        { label: '20s (4×5s)', totalDuration: '20s', formula: '4 beat × 5s = 20s' },
        { label: '32s (4×8s)', totalDuration: '32s', formula: '4 beat × 8s = 32s' },
      ],
    },
    nodes,
    edges,
  };
}

// ---------------------------------------------------------------------------
// 9 & 10. Existing builders reused as built-ins (no stock preview art).
// ---------------------------------------------------------------------------

/**
 * Cooking shorts use heterogeneous per-shot durations (smart timeline trims).
 * A default `thời_lượng` would make "Dùng mẫu" flatten every clip to
 * round(total / clips), so the binding is dropped for these built-ins.
 */
function withoutDurationBinding(template: WorkflowTemplate): WorkflowTemplate {
  const { 'thời_lượng': _duration, ...defaults } = template.defaultValues ?? {};
  void _duration;
  return {
    ...template,
    variables: (template.variables ?? []).filter((key) => key !== 'thời_lượng'),
    defaultValues: defaults,
  };
}

export const PRODUCTION_WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  buildStoryboard9GridFilm(),
  buildDialogueTwoShot16s(),
  buildUgcAd32s(),
  buildProfessionalFilm60(),
  withoutDurationBinding(buildCookingShortsWorkflow(LEMONGRASS_CHILI_CHICKEN_SHORTS)),
  withoutDurationBinding(buildCookingShortsWorkflow(EGG_FRIED_RICE_SHORTS)),
];
