import { node, type FlowEdge, type FlowNode } from '../model';
import { deriveRegistryConfig } from '../flowModelRegistry';
import type { WorkflowTemplate } from '../workflowTemplates';

/**
 * Built-in 12-Scene 9:16 Vietnamese Reality Drama Series Workflow Template
 * (3-Act NamDrama Karma Formula, verified against Flow Help 2026-12-09).
 *
 * Production & Google Flow invariants baked into this graph:
 *  - Stage 1 (3 Character Hero Refs: P Protagonist, A Antagonist, C Witness):
 *    Nano Banana 2 (NARWHAL, never retiring Nano Banana Pro), 9:16 portrait.
 *  - Stage 2 (12 hybrid 9:16 clips S01..S12 across 3 Acts):
 *    Default Veo 3.1 - Lite at 8 seconds (96s = 12x8s, 720p, zero Extend).
 *    Optional 120s (12x10s) variant via Omni 1.2 Flash (3-10s).
 *    Strict <= 3 references per node and i2v Start-frame XOR References.
 *    S11 bridges continuously from S10 via videoLastFrame -> i2v.image.
 *  - Stage 3: videoConcat (12 clips, cut, 24fps, 0.2s audio crossfade,
 *    loudness normalization) -> download.
 *  - Prompt hygiene: <= 1150 chars raw & resolved, NO TEXT IN THE IMAGE header,
 *    zero em-dashes, zero real trademarks, zero ambiguous prop slashes, zero BGM,
 *    explicit closed-mouth silent listeners, authentic 12-16 word Vietnamese
 *    first-person dialogue lines with zero digits.
 *
 * Built-in intentionally omits `preview` and `sample` until a verified live-run
 * capture exists so the UI renders an honest neutral placeholder.
 */

export const VN_REALITY_DRAMA_TEMPLATE_ID = 'tpl-pro-vn-reality-drama-12scene-9x16';

export type VnRealityDramaVideoModel = 'Veo 3.1 - Lite' | 'Omni 1.2 Flash';

export interface VnRealityDramaOptions {
  model?: VnRealityDramaVideoModel;
  secondsPerShot?: 8 | 10;
}

const W_PROMPT = { stroke: '#9a52f8' };
const W_IMAGE = { stroke: '#4e9fff' };
const W_VIDEO = { stroke: '#3ad39c' };

const TIER = 'SERVICE_TIER_INTERMEDIATE';
const ASPECT = '9:16';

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

const heroT2iConfig = (): Record<string, string> =>
  deriveRegistryConfig('t2i', {
    model: '🍌 Nano Banana 2',
    serviceTier: TIER,
    aspectRatio: ASPECT,
    batchCount: '1',
    promptSource: 'Input',
  });

const videoNodeConfig = (
  kind: 'i2v' | 'reference',
  model: VnRealityDramaVideoModel,
  secondsPerShot: 8 | 10,
): Record<string, string> =>
  deriveRegistryConfig(kind, {
    model,
    serviceTier: TIER,
    aspectRatio: ASPECT,
    duration: `${secondsPerShot} seconds`,
    targetResolution: '720p',
    batchCount: '1',
    promptSource: 'Input',
    ...(kind === 'i2v' ? { mode: 'Khung hình' } : {}),
  });

const promptNode = (
  id: string,
  x: number,
  y: number,
  title: string,
  subtitle: string,
  prompt: string,
): FlowNode => node(id, 'prompt', x, y, { title, subtitle, config: { prompt } });

type CastCode = 'p' | 'a' | 'c';

interface DramaSceneSpec {
  readonly code: string;
  readonly actLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly mode: 'keyframe_i2v' | 'reference' | 'continuous';
  readonly refs: readonly CastCode[];
  readonly keyframeTitle?: string;
  readonly keyframeSubtitle?: string;
  readonly keyframePrompt?: string;
  readonly videoPrompt: string;
}

const CHAR_REF_ID: Record<CastCode, string> = {
  p: 'vd12-char-p-ref',
  a: 'vd12-char-a-ref',
  c: 'vd12-char-c-ref',
};

const WITNESS_SHORT =
  'Chị Hương, 38-year-old Vietnamese woman in a soft sage-green short-sleeve blouse, beige trousers, plain brown leather handbag';

const DRAMA_SCENES: readonly DramaSceneSpec[] = [
  // -------------------------------------------------------------------------
  // HỒI 1: MỒI LỬA (S01 - S04)
  // -------------------------------------------------------------------------
  {
    code: 's01',
    actLabel: 'Hồi 1 · Mồi Lửa',
    title: 'S01 · Khai cảnh quán phở sáng',
    subtitle: 'Chính diện (P) mở đầu ấm áp · Keyframe I2V',
    mode: 'keyframe_i2v',
    refs: ['p'],
    keyframeTitle: 'S01 · Keyframe quán phở buổi sáng',
    keyframeSubtitle: 'Nano Banana 2 · Khóa bối cảnh và nhân vật P',
    keyframePrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 naturalistic cinematic still frame, 35mm lens, shallow depth of field. {nhân_vật} stands calmly behind a steaming stainless steel noodle counter in {bối_cảnh}, ladling clear golden beef broth into a plain white ceramic bowl. Warm morning sunlight streams through the open doorway with soft indoor ceiling fill, clean realistic steam, zero logos, zero menus with readable words. Theme: {chủ_đề}. {phong_cách_hình_ảnh}.',
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 naturalistic medium shot, 35mm lens, warm morning sunlight in {bối_cảnh}. {nhân_vật} ladles steaming broth into a plain ceramic bowl with gentle pride, looks warmly toward waiting diners, and speaks in calm Northern Vietnamese: "Nước dùng hầm xương từ sớm mới ngọt thanh, mời bà con dùng bữa nhé!" One gentle push-in toward his warm smile. Natural kitchen steam, light clink of ceramic spoon, and morning street tone only, no background music, no voiceover, no subtitles.',
  },
  {
    code: 's02',
    actLabel: 'Hồi 1 · Mồi Lửa',
    title: 'S02 · Cú Hook · Khách hống hách chen hàng',
    subtitle: 'Phản diện (A) cắt ngang · Ref A+P',
    mode: 'reference',
    refs: ['a', 'p'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 medium two-shot, 35mm lens, morning doorway light in {bối_cảnh}. {nhân_vật_phụ} strides past seated diners, taps a stainless table, glares at {nhân_vật}, and barks in arrogant Vietnamese: "Quán cóc lụp xụp thế này mà bắt tôi xếp hàng chờ bát phở sao?!" Ông Minh stays silent beside the counter with closed lips. Conflict: {xung_đột}. Static locked-off shot. Palm tap on metal and dining murmur only, no background music, no subtitles.',
  },
  {
    code: 's03',
    actLabel: 'Hồi 1 · Mồi Lửa',
    title: 'S03 · Chủ quán giữ nguyên tắc công bằng',
    subtitle: 'Chính diện (P) điềm tĩnh · Ref P+A',
    mode: 'reference',
    refs: ['p', 'a'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 over-the-shoulder medium close-up, 50mm lens, warm morning light in {bối_cảnh}. {nhân_vật} gestures politely toward an empty wooden stool with steady dignity and speaks in gentle firm Vietnamese: "Mời anh ngồi đợi chút, khách đến trước tôi làm trước cho công bằng nhé!" In the foreground edge, {nhân_vật_phụ} listens silently with tight closed mouth and irritated brow. Static locked-off shot. Soft wooden stool scrape, boiling broth simmer, and room tone only, no background music, no subtitles.',
  },
  {
    code: 's04',
    actLabel: 'Hồi 1 · Mồi Lửa',
    title: 'S04 · Đòi trả gấp đôi để chen ngang',
    subtitle: 'Phản diện (A) áp đảo bằng tiền · Ref A+P',
    mode: 'reference',
    refs: ['a', 'p'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 tight medium close-up, 50mm lens, bright morning window light inside the noodle shop. {nhân_vật_phụ} leans forward across the stainless table, taps his plain silver wristwatch sharply, and snaps in condescending Vietnamese: "Tôi trả gấp đôi tiền, ông bưng ngay ra đây chứ đừng bày đặt nữa!" In the soft background, {nhân_vật} listens silently with closed lips and steady eyes. Conflict: {xung_đột}. One subtle push-in on the scoffing face. Crisp finger tap and tense room silence only, no background music, no subtitles.',
  },

  // -------------------------------------------------------------------------
  // HỒI 2: LEO THANG (S05 - S08)
  // -------------------------------------------------------------------------
  {
    code: 's05',
    actLabel: 'Hồi 2 · Leo Thang',
    title: 'S05 · Cười khẩy coi thường quán nhỏ',
    subtitle: 'Phản diện (A) mỉa mai · Ref A',
    mode: 'reference',
    refs: ['a'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 close-up portrait, 85mm lens, warm morning cross-light in {bối_cảnh}. {nhân_vật_phụ} glances down disdainfully at the wooden stools and tiled walls, lets out a cold smirk, and sneers in mocking Vietnamese: "Tôi đi khắp nơi chưa thấy quán vỉa hè nào nhỏ bé mà làm cao thế!" Story beat: {câu_chuyện}. Static locked-off shot. Soft scornful exhale, distant motorbike hum outside, and quiet room tone only, no background music, no voiceover, no subtitles.',
  },
  {
    code: 's06',
    actLabel: 'Hồi 2 · Leo Thang',
    title: 'S06 · Đáp trả bình tĩnh đầy tự trọng',
    subtitle: 'Chính diện (P) giữ lập trường · Ref P+A',
    mode: 'reference',
    refs: ['p', 'a'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 medium close-up, 50mm lens, warm morning sunlight inside the noodle shop. {nhân_vật} wipes his hands calmly on a clean towel beside the steaming pot, meets the gaze of {nhân_vật_phụ}, and says in clear resolute Vietnamese: "Quán tôi tuy nhỏ nhưng bán bằng tâm, anh đừng nên coi thường người khác!" Thành stands across the aisle silently with lips pressed shut and jaw clenched. Conflict: {xung_đột}. Static locked-off shot. Gentle broth simmer and steady breathing only, no background music, no subtitles.',
  },
  {
    code: 's07',
    actLabel: 'Hồi 2 · Leo Thang',
    title: 'S07 · Khoe tiền khinh miệt trước quán',
    subtitle: 'Phản diện (A) rút ví · Ref A+P',
    mode: 'reference',
    refs: ['a', 'p'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 tense medium two-shot, 50mm lens, bright morning window light inside the noodle shop. {nhân_vật_phụ} pulls a folded plain cyan-blue Vietnamese paper banknote from an unbranded dark leather wallet, holds it up arrogantly toward {nhân_vật}, and taunts in loud Vietnamese: "Ông bán cả đời chắc gì cầm nổi năm trăm nghìn tôi đang có đây?!" Ông Minh listens silently with closed lips and unshaken eyes. Story beat: {câu_chuyện}. Static locked-off shot. Crisp paper rustle and hushed dining silence only, no background music, no subtitles.',
  },
  {
    code: 's08',
    actLabel: 'Hồi 2 · Leo Thang',
    title: 'S08 · Đỉnh điểm · Đập tiền mua cả bàn',
    subtitle: 'Phản diện (A) quá giới hạn · Keyframe I2V',
    mode: 'keyframe_i2v',
    refs: ['a', 'p'],
    keyframeTitle: 'S08 · Keyframe đập tờ tiền lên bàn inox',
    keyframeSubtitle: 'Nano Banana 2 · Khóa đạo cụ tờ tiền và bố cục 2 người',
    keyframePrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 dramatic medium shot, 35mm lens, morning sunlight in {bối_cảnh}. {nhân_vật_phụ} leans over a stainless steel table pressing a single plain cyan-blue paper banknote flat on the tabletop with arrogant posture, while {nhân_vật} stands calmly on the opposite side with composed eyes and closed mouth. Zero brand logos, zero readable print on the paper note, crisp naturalistic skin and fabric detail.',
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 tense medium shot, 35mm lens, warm morning light inside the sunlit noodle shop. {nhân_vật_phụ} slaps a single plain cyan-blue paper banknote flat onto the stainless table, raises his chin toward {nhân_vật}, and shouts in smug Vietnamese: "Cầm tờ năm trăm nghìn này đi, tôi mua cả bàn khỏi ai ngồi cạnh!" Ông Minh watches silently with closed lips. Climax: {cao_trào}. One subtle push-in toward the banknote and faces. Sharp slap on metal and stunned hush only, no background music, no subtitles.',
  },

  // -------------------------------------------------------------------------
  // HỒI 3: LẬT KÈO & ĐẠO LÝ (S09 - S12)
  // -------------------------------------------------------------------------
  {
    code: 's09',
    actLabel: 'Hồi 3 · Lật Kèo & Đạo Lý',
    title: 'S09 · Lật kèo · Nhân chứng lên tiếng vạch trần',
    subtitle: 'Nhân chứng (C) bước ra · Keyframe I2V 3 nhân vật',
    mode: 'keyframe_i2v',
    refs: ['c', 'a', 'p'],
    keyframeTitle: 'S09 · Keyframe 3 nhân vật đối diện Trái-Giữa-Phải',
    keyframeSubtitle: 'Nano Banana 2 · Khóa vị trí C (trái), A (giữa), P (phải)',
    keyframePrompt:
      `NO TEXT IN THE IMAGE. Vertical 9:16 naturalistic three-shot blocking, 35mm lens, warm morning sunlight in {bối_cảnh}. Left foreground: ${WITNESS_SHORT}, standing upright with righteous expression facing right. Center: {nhân_vật_phụ}, startled and frozen beside the stainless table. Right background: {nhân_vật}, standing quietly beside the noodle counter with closed lips. Clear visual separation, zero logos, authentic documentary realism.`,
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 medium three-shot, 35mm lens, warm morning light inside the sunlit noodle shop. On the left, Chị Hương in her sage-green blouse steps forward toward {nhân_vật_phụ} in the center and speaks in crisp courageous Vietnamese: "Anh đừng xúc phạm bác Minh, tôi chứng kiến quán phát cơm cho người nghèo!" Thành freezes silently with closed mouth, and {nhân_vật} on the right stays silent with closed lips. Turn: {cao_trào}. Static locked-off shot. Firm footsteps and sudden dining quiet only, no background music, no subtitles.',
  },
  {
    code: 's10',
    actLabel: 'Hồi 3 · Lật Kèo & Đạo Lý',
    title: 'S10 · Trả tiền dứt khoát · Phán quyết nhân cách',
    subtitle: 'Chính diện (P) từ chối phục vụ · Ref P+A+C',
    mode: 'reference',
    refs: ['p', 'a', 'c'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 medium three-shot, 50mm lens, warm morning sunlight inside the noodle shop. {nhân_vật} calmly lifts the plain cyan-blue paper banknote from the stainless table, slides it back toward {nhân_vật_phụ}, and declares in dignified Vietnamese: "Anh cầm lại tiền đi, quán tôi không bán phở cho người thiếu tôn trọng!" Thành lowers his eyes silently with closed lips while Chị Hương in her sage-green blouse watches silently with closed mouth. Turn: {cao_trào}. Static locked-off shot. Paper slide on metal and hushed ambience only, no background music, no subtitles.',
  },
  {
    code: 's11',
    actLabel: 'Hồi 3 · Lật Kèo & Đạo Lý',
    title: 'S11 · Phản diện xấu hổ nhận lỗi rút lui',
    subtitle: 'Cầu nối liền khung S10 · videoLastFrame → I2V',
    mode: 'continuous',
    refs: [],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 medium shot, 50mm lens, warm morning sunlight inside the noodle shop. Flushing with embarrassment, {nhân_vật_phụ} quickly grabs the plain cyan-blue paper banknote off the stainless table, glances awkwardly around at quiet diners, bows his head toward {nhân_vật}, and mutters in flustered Vietnamese: "Mọi người đang nhìn sang đây, tôi lỡ lời xin lỗi bác cho tôi về!" Ông Minh stands silently with closed lips and calm eyes. Resolution: {kết_thúc}. One slow pull-back as Thành turns toward the sunlit doorway. Hurried footsteps and quiet room tone only, no background music, no subtitles.',
  },
  {
    code: 's12',
    actLabel: 'Hồi 3 · Lật Kèo & Đạo Lý',
    title: 'S12 · Thông điệp đạo lý nhìn thẳng ống kính',
    subtitle: 'Chính diện (P) kết đọng nhân quả · Ref P',
    mode: 'reference',
    refs: ['p'],
    videoPrompt:
      'NO TEXT IN THE IMAGE. Vertical 9:16 intimate close-up portrait, 85mm lens, soft golden morning sunlight inside the noodle shop. {nhân_vật} wipes the stainless counter cleanly, then looks straight into the lens with serene wisdom and speaks in warm resonant Vietnamese: "Tiền bạc có thể mua bữa ăn ngon, nhưng không bao giờ mua được nhân cách!" Theme: {chủ_đề}. Ending: {kết_thúc}. {phong_cách_hình_ảnh}. One gentle push-in toward his calm eyes. Soft morning street breeze and quiet kitchen tone only, no background music, no voiceover, no subtitles.',
  },
];

export function buildVnRealityDrama12Scene(options: VnRealityDramaOptions = {}): WorkflowTemplate {
  if (options.model === 'Veo 3.1 - Lite' && options.secondsPerShot === 10) {
    throw new Error(
      'Veo 3.1 - Lite supports 8s clips (not 10s); use Omni 1.2 Flash for 10s clips (120s total).',
    );
  }
  const model: VnRealityDramaVideoModel =
    options.model ?? (options.secondsPerShot === 10 ? 'Omni 1.2 Flash' : 'Veo 3.1 - Lite');
  const secondsPerShot: 8 | 10 = options.secondsPerShot ?? (model === 'Omni 1.2 Flash' ? 10 : 8);
  const totalSeconds = secondsPerShot * DRAMA_SCENES.length;

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];

  // -------------------------------------------------------------------------
  // STAGE 1: 3 Character Hero Reference Portraits (Nano Banana 2 · 9:16)
  // -------------------------------------------------------------------------
  const charDefs: ReadonlyArray<{
    code: CastCode;
    y: number;
    promptTitle: string;
    promptSubtitle: string;
    refTitle: string;
    refSubtitle: string;
    prompt: string;
  }> = [
    {
      code: 'p',
      y: 60,
      promptTitle: '01 · Prompt Nhân vật P (Chính diện)',
      promptSubtitle: 'Khóa mặt, tuổi và đồng phục chủ quán',
      refTitle: '01 · Hero Ref P (Nano Banana 2)',
      refSubtitle: 'Ảnh gốc 9:16 · Ông Minh',
      prompt:
        'NO TEXT IN THE IMAGE. Vertical 9:16 clean studio-natural waist-up character reference portrait, 85mm lens, even soft morning daylight against a plain warm-cream plaster wall. Single person only: {nhân_vật}. Natural relaxed posture facing forward, genuine gentle expression, zero text, zero watermarks, zero logos, zero extra people. {phong_cách_hình_ảnh}.',
    },
    {
      code: 'a',
      y: 320,
      promptTitle: '02 · Prompt Nhân vật A (Phản diện)',
      promptSubtitle: 'Khóa mặt, trang phục tương phản sạch thương hiệu',
      refTitle: '02 · Hero Ref A (Nano Banana 2)',
      refSubtitle: 'Ảnh gốc 9:16 · Thành',
      prompt:
        'NO TEXT IN THE IMAGE. Vertical 9:16 clean studio-natural waist-up character reference portrait, 85mm lens, even soft morning daylight against a plain neutral light-gray wall. Single person only: {nhân_vật_phụ}. Confident slightly haughty posture facing forward, crisp unbranded tailored fabric, zero logos, zero text, zero extra people. {phong_cách_hình_ảnh}.',
    },
    {
      code: 'c',
      y: 580,
      promptTitle: '03 · Prompt Nhân vật C (Nhân chứng)',
      promptSubtitle: 'Khóa nhân vật xúc tác lật kèo Hồi 3',
      refTitle: '03 · Hero Ref C (Nano Banana 2)',
      refSubtitle: 'Ảnh gốc 9:16 · Chị Hương',
      prompt:
        `NO TEXT IN THE IMAGE. Vertical 9:16 clean studio-natural waist-up character reference portrait, 85mm lens, even soft morning daylight in softly blurred {bối_cảnh}. Single person only: ${WITNESS_SHORT}, shoulder-length black hair tied low, honest warm expression facing forward. Zero logos, zero text, zero extra people. {phong_cách_hình_ảnh}.`,
    },
  ];

  for (const ch of charDefs) {
    const pId = `vd12-char-${ch.code}-prompt`;
    const rId = CHAR_REF_ID[ch.code];
    nodes.push(promptNode(pId, 60, ch.y, ch.promptTitle, ch.promptSubtitle, ch.prompt));
    nodes.push(
      node(rId, 't2i', 440, ch.y, {
        title: ch.refTitle,
        subtitle: ch.refSubtitle,
        config: heroT2iConfig(),
      }),
    );
    edges.push(edge(`vd12-e-char-${ch.code}`, pId, 'prompt', rId, 'prompt', W_PROMPT));
  }

  // -------------------------------------------------------------------------
  // STAGE 2: 12 Hybrid 9:16 Drama Scenes (S01..S12 across 3 Acts)
  // -------------------------------------------------------------------------
  const startY = 920;
  const rowGap = 320;
  const concatId = 'vd12-concat';

  DRAMA_SCENES.forEach((scene, index) => {
    const y = startY + index * rowGap;
    const vidPromptId = `vd12-${scene.code}-prompt`;
    const vidNodeId = `vd12-${scene.code}-video`;

    if (scene.mode === 'keyframe_i2v') {
      const keyPromptId = `vd12-${scene.code}-key-prompt`;
      const keyT2iId = `vd12-${scene.code}-key-t2i`;

      nodes.push(
        promptNode(
          keyPromptId,
          60,
          y,
          scene.keyframeTitle ?? `${scene.title} · Prompt Keyframe`,
          scene.keyframeSubtitle ?? 'Nano Banana 2 · Khóa bố cục khung đầu',
          scene.keyframePrompt ?? '',
        ),
      );
      nodes.push(
        node(keyT2iId, 't2i', 440, y, {
          title: `${scene.code.toUpperCase()} · Keyframe 9:16 (Nano Banana 2)`,
          subtitle: `${scene.actLabel} · ${scene.refs.length} Hero Ref`,
          config: heroT2iConfig(),
        }),
      );
      edges.push(edge(`vd12-e-${scene.code}-kp`, keyPromptId, 'prompt', keyT2iId, 'prompt', W_PROMPT));
      for (const refCode of scene.refs) {
        edges.push(
          edge(`vd12-e-${scene.code}-kref-${refCode}`, CHAR_REF_ID[refCode], 'image', keyT2iId, 'references', W_IMAGE),
        );
      }

      nodes.push(promptNode(vidPromptId, 860, y, `${scene.title} · Prompt Video`, scene.subtitle, scene.videoPrompt));
      nodes.push(
        node(vidNodeId, 'i2v', 1260, y, {
          title: `${scene.title} (${secondsPerShot}s · I2V)`,
          subtitle: `${scene.actLabel} · ${model} · Start Frame`,
          config: videoNodeConfig('i2v', model, secondsPerShot),
        }),
      );
      edges.push(edge(`vd12-e-${scene.code}-start`, keyT2iId, 'image', vidNodeId, 'image', W_IMAGE));
      edges.push(edge(`vd12-e-${scene.code}-vp`, vidPromptId, 'prompt', vidNodeId, 'prompt', W_PROMPT));
      edges.push(edge(`vd12-e-${scene.code}-clip`, vidNodeId, 'video', concatId, 'videos', W_VIDEO));
      return;
    }

    if (scene.mode === 'continuous') {
      const prevScene = DRAMA_SCENES[index - 1];
      if (!prevScene) {
        throw new Error(`Continuous scene ${scene.code} cannot be the first scene in DRAMA_SCENES.`);
      }
      const lastFrameId = `vd12-${scene.code}-lastframe`;
      const prevSceneCode = prevScene.code;
      const prevVidId = `vd12-${prevSceneCode}-video`;

      nodes.push(
        node(lastFrameId, 'videoLastFrame', 440, y, {
          title: `${scene.code.toUpperCase()} · Trích khung cuối ${prevSceneCode.toUpperCase()}`,
          subtitle: 'Cầu nối liền mạch không dùng Extend',
          config: {},
        }),
      );
      nodes.push(promptNode(vidPromptId, 860, y, `${scene.title} · Prompt Video`, scene.subtitle, scene.videoPrompt));
      nodes.push(
        node(vidNodeId, 'i2v', 1260, y, {
          title: `${scene.title} (${secondsPerShot}s · I2V)`,
          subtitle: `${scene.actLabel} · ${model} · Nối khung cuối`,
          config: videoNodeConfig('i2v', model, secondsPerShot),
        }),
      );
      edges.push(edge(`vd12-e-${scene.code}-lf-in`, prevVidId, 'video', lastFrameId, 'video', W_VIDEO));
      edges.push(edge(`vd12-e-${scene.code}-start`, lastFrameId, 'image', vidNodeId, 'image', W_IMAGE));
      edges.push(edge(`vd12-e-${scene.code}-vp`, vidPromptId, 'prompt', vidNodeId, 'prompt', W_PROMPT));
      edges.push(edge(`vd12-e-${scene.code}-clip`, vidNodeId, 'video', concatId, 'videos', W_VIDEO));
      return;
    }

    // Standard Ingredients-to-Video (`reference`) scene with 1..3 Hero Refs
    nodes.push(promptNode(vidPromptId, 860, y, `${scene.title} · Prompt Video`, scene.subtitle, scene.videoPrompt));
    nodes.push(
      node(vidNodeId, 'reference', 1260, y, {
        title: `${scene.title} (${secondsPerShot}s · Ref)`,
        subtitle: `${scene.actLabel} · ${model} · ${scene.refs.length} Hero Ref`,
        config: videoNodeConfig('reference', model, secondsPerShot),
      }),
    );
    for (const refCode of scene.refs) {
      edges.push(
        edge(`vd12-e-${scene.code}-ref-${refCode}`, CHAR_REF_ID[refCode], 'image', vidNodeId, 'references', W_IMAGE),
      );
    }
    edges.push(edge(`vd12-e-${scene.code}-vp`, vidPromptId, 'prompt', vidNodeId, 'prompt', W_PROMPT));
    edges.push(edge(`vd12-e-${scene.code}-clip`, vidNodeId, 'video', concatId, 'videos', W_VIDEO));
  });

  // -------------------------------------------------------------------------
  // STAGE 3: Stitch 12 Clips (videoConcat) -> Download
  // -------------------------------------------------------------------------
  const midY = startY + ((DRAMA_SCENES.length - 1) * rowGap) / 2;
  const downloadId = 'vd12-download';

  nodes.push(
    node(concatId, 'videoConcat', 1720, midY, {
      title: `13 · Ghép 12 cảnh → ${totalSeconds}s`,
      subtitle: 'Cắt thẳng 24fps · Crossfade audio 0.2s · Chuẩn hóa âm lượng',
      config: {
        transition: 'cut',
        fps: '24',
        expectedClipCount: '12',
        expectedDurationSeconds: String(totalSeconds),
        audioCrossfadeSeconds: '0.2',
        normalizeAudioLoudness: 'true',
        outputName: `VN_Reality_Drama_12Scene_9x16_${totalSeconds}s.webm`,
      },
    }),
  );
  nodes.push(
    node(downloadId, 'download', 2140, midY, {
      title: `14 · Xuất tập Drama 9:16 (${totalSeconds}s)`,
      subtitle: 'Master 720p dọc · Không phụ đề · Không nhạc nền',
      config: {
        format: 'Original media',
        fileName: `vn-reality-drama-12scene-9x16-${totalSeconds}s.webm`,
      },
    }),
  );
  edges.push(edge('vd12-e-out', concatId, 'video', downloadId, 'media', W_VIDEO));

  return {
    id: VN_REALITY_DRAMA_TEMPLATE_ID,
    title: 'Drama Đời Thực Việt 9:16 · 12 Cảnh (3 Hồi Nhân Quả)',
    description:
      'Quy trình sản xuất 1 tập phim ngắn đời thực Việt Nam 9:16 gồm 12 cảnh chia 3 hồi (Mồi Lửa S01–04, Leo Thang S05–08, Lật Kèo & Đạo Lý S09–12). Giai đoạn 1 tạo 3 ảnh gốc nhân vật (Chính diện P, Phản diện A, Nhân chứng C) bằng Nano Banana 2; Giai đoạn 2 dựng 12 clip hybrid (Keyframe I2V + Ingredients Ref <=3 ảnh + cầu nối khung cuối S11, mặc định Veo 3.1 - Lite 8s = 96s hoặc chuyển Omni 1.2 Flash 10s = 120s, thoại tiếng Việt 12–16 từ sạch thương hiệu, không nhạc nền trong clip); Giai đoạn 3 ghép Stitch 24fps, crossfade âm thanh 0.2s và chuẩn hóa âm lượng rồi xuất file.',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: [
      'Drama Việt',
      '9:16',
      '12 Cảnh',
      '3 Hồi',
      'Veo 3.1 Lite',
      'Nano Banana 2',
      'Thoại Việt',
      'Chuyên nghiệp',
    ],
    variables: [
      'chủ_đề',
      'nhân_vật',
      'nhân_vật_phụ',
      'bối_cảnh',
      'câu_chuyện',
      'xung_đột',
      'cao_trào',
      'kết_thúc',
      'phong_cách_hình_ảnh',
      'thời_lượng',
      'tỷ_lệ',
    ],
    defaultValues: {
      'chủ_đề': 'Phở gia truyền và giá trị của sự tử tế',
      'nhân_vật':
        'Ông Minh, 56-year-old Vietnamese noodle shop owner, salt-and-pepper short hair, warm weathered face, faded navy collared shirt, dark-brown canvas apron, dark trousers',
      'nhân_vật_phụ':
        'Thành, 33-year-old arrogant wealthy guest, neat swept-back black hair, sharp brows, tailored cream linen blazer, black polo shirt, dark slacks, plain silver wristwatch',
      'bối_cảnh':
        'a sunlit neighborhood Vietnamese beef noodle shop with stainless steel tables, wooden stools, steaming broth pot at the front counter, pale cream tiled walls, and morning street light through the open front doorway',
      'câu_chuyện':
        'an arrogant guest tries to buy priority service with cash, belittles the humble owner, and gets exposed by a regular customer who knows the owner serves free meals to struggling neighbors',
      'xung_đột': 'entitled cash arrogance clashing against quiet working-class dignity and fair queue rules',
      'cao_trào':
        'the witness speaks up before the whole dining room and the owner calmly hands back the banknote, refusing to serve disrespect',
      'kết_thúc':
        'the humiliated guest leaves under quiet stares while the owner looks directly at the camera to share a timeless lesson on money and character',
      'phong_cách_hình_ảnh':
        'Naturalistic Vietnamese social realism cinema, handheld documentary feel, warm morning window light, true-to-life skin textures, clean neutral color grade',
      'thời_lượng': `${totalSeconds}s`,
      'tỷ_lệ': ASPECT,
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: DRAMA_SCENES.length,
      secondsPerShot,
      totalSeconds,
      extendStages: 0,
      formulaLabel:
        secondsPerShot === 10
          ? '12 cảnh × 10s = 120s (3 hồi · Omni 1.2 Flash, không extend)'
          : '12 cảnh × 8s = 96s (3 hồi · Veo 3.1 Lite 720p, không extend)',
      presets: [
        {
          label: '96s (12×8s · Veo 3.1 Lite)',
          totalDuration: '96s',
          formula: '12 cảnh × 8s = 96s · Veo 3.1 - Lite 720p (mặc định tiết kiệm nhất)',
        },
        {
          label: '120s (12×10s · Omni 1.2 Flash)',
          totalDuration: '120s',
          formula: '12 cảnh × 10s = 120s · chuyển model video sang Omni 1.2 Flash (3–10s)',
        },
      ],
    },
    nodes,
    edges,
  };
}

export const DRAMA_SERIES_WORKFLOW_TEMPLATES: WorkflowTemplate[] = [buildVnRealityDrama12Scene()];
