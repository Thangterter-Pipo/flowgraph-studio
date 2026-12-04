import { node, type FlowEdge, type FlowNode } from './model';
import type { WorkflowTemplate } from './workflowTemplates';
import { validateGraph } from '../../runtime/GraphValidator';
import { portsForKind } from './ports';
import { registryModelResolver } from '../../runtime/registryModelResolver';
import { supportedKinds } from '../../runtime/executors';
import { chooseConfig } from '../../agent/planner/CapabilityResolver';
import { sanitizeCinematicText } from '../../agent/planner/PromptCompiler';

/** Video generation and edit duration are intentionally different. */
export interface CookingStage {
  id: string;
  title: string;
  seconds: number;
  onScreenText: string;
  spokenGuide: string;
  cameraAndAction: string;
  /** When true, chains previous clip's VideoLastFrame -> i2v for seamless same-space continuity. */
  continuityFromPrevious?: boolean;
}

export interface CookingShortsSpec {
  slug: string;
  title: string;
  ingredients: readonly string[];
  styleBible: string;
  stages: readonly CookingStage[];
  /** Native clip generation duration in seconds (default 10 for legacy 7-stage template, 8 for Veo/Omni 8s). */
  sourceDurationSeconds?: 8 | 10;
  defaultCharacter?: string;
  defaultSetting?: string;
}

export const EGG_FRIED_RICE_SHORTS: CookingShortsSpec = {
  slug: 'com-chien-trung-40s',
  title: 'CƠM CHIÊN TRỨNG — 40 GIÂY',
  ingredients: [
    '200 g cơm nguội tơi (khoảng 1 bát)',
    '2 quả trứng gà',
    '2 nhánh hành lá thái nhỏ',
    '1 tép tỏi băm',
    '1 thìa canh dầu ăn (15 ml)',
    '1 thìa cà phê nước tương (5 ml)',
    'Ít muối và tiêu tùy khẩu vị',
  ],
  styleBible: [
    'ONE consistent bright clean contemporary Vietnamese home kitchen.',
    'Pale beige stone countertop, ONE single-handle dark cast-iron wok, walnut chopping board, white ceramic ingredient bowls, warm natural window light.',
    'Only one adult cook visible through two clean bare hands entering from the bottom/side edge, no jewelry, neutral dark-blue apron.',
    'Photoreal professional food commercial cinematography, unobstructed framing, ultra detailed appetizing steam, authentic ingredient colors, realistic physics.',
    'Vertical 9:16 full-frame composition, all key cooking action within central safe 70%, no letterbox.',
    'NO tripod, NO camera gear, NO camera stand, NO overhead rig, NO hands from opposite sides, no graphic overlays, NO on-screen text, NO subtitles, NO watermark or logos, NO extra fingers, NO changing utensils, NO ingredient substitutions.',
    'Keep continuity of quantity: one bowl of cold rice, exactly two eggs, one wok. Edible-looking food, properly cooked.',
    'Pure natural kitchen ASMR sound only (knife chops, ceramic bowl, egg sizzling, wok stirring), NO background music, NO piano, NO voiceover.',
  ].join(' '),
  stages: [
    {
      id: 'hook', title: 'Thành phẩm hấp dẫn', seconds: 3,
      onScreenText: 'CƠM CHIÊN TRỨNG • 40 GIÂY',
      spokenGuide: 'Cơm chiên trứng thơm, dễ làm!',
      cameraAndAction: 'Macro hero beauty shot of a full bowl of golden, fluffy cooked egg fried rice in a white ceramic bowl. Visible small egg curds and fine green scallions; steamy rice, lacquered wood spoon gently scoops once. Shallow depth of field, warm side window light, slow push-in. The plated meal is already completed in this preview shot.',
    },
    {
      id: 'ingredients', title: 'Đong nguyên liệu', seconds: 5,
      onScreenText: 'Cơm nguội 200g • 2 trứng • Hành • Tỏi',
      spokenGuide: 'Có cơm nguội, hai trứng, hành lá, tỏi và gia vị.',
      cameraAndAction: 'Clean top-down flat-lay framing showing exactly one 200g white bowl of cold separated cooked rice, two whole raw chicken eggs, two fresh scallions, one clove garlic, tiny clear glass bowls of soy sauce and a little cooking oil, neatly arranged on walnut cutting board. One pair of human hands enters from the bottom edge to arrange each item, not changing their quantities.',
    },
    {
      id: 'prep', title: 'Sơ chế', seconds: 6,
      onScreenText: 'Đánh trứng • Băm tỏi • Thái hành',
      spokenGuide: 'Đánh đều hai quả trứng, băm một tép tỏi và thái nhỏ hành lá.',
      cameraAndAction: 'Static locked-off clean top-down flat-lay composition: cook cracks exactly two eggs into a white bowl and whisks briskly, then makes quick precise cuts through one garlic clove and two green onion stalks on a walnut board, maintaining stable two human hands and a safe sharp knife. One fluid 10 second kitchen preparation sequence, no teleporting and no duplicate bowls.',
    },
    {
      id: 'egg', title: 'Xào trứng', seconds: 6,
      onScreenText: 'Rưới trứng vào cơm • Đảo nhanh',
      spokenGuide: 'Phi tỏi, cho cơm, rưới trứng và đảo nhanh tay.',
      cameraAndAction: 'Unobstructed 45-degree food photography angle at a dark cast-iron wok on a stove, warm window light. A tablespoon of oil shimmers, the cook briefly stirs chopped garlic, adds cold cooked rice then pours two beaten eggs over the rice. The cook stirs with one wooden spatula until soft golden egg curds evenly coat the rice grains, no burning, realistic steam and hand movements. Keep a consistent wok and wooden tool.',
    },
    {
      id: 'rice', title: 'Đảo cơm', seconds: 9,
      onScreenText: 'Đảo cơm và trứng tơi đều trên lửa vừa',
      spokenGuide: 'Đảo liên tục để trứng bám đều từng hạt cơm, không để vón cục.',
      cameraAndAction: 'Long appetizing cooking shot: the SAME wok already contains 200g rice lightly coated in egg, chef stirs energetically with wooden spatula in a satisfying circular motion. Distinct fluffy rice grains break apart with believable physics, gentle steam and soft sizzling; camera starts unobstructed side macro and makes one smooth dolly to near overhead framing. No uncooked rice or extra eggs.',
    },
    {
      id: 'season', title: 'Nêm gia vị', seconds: 7,
      onScreenText: '1 thìa cà phê nước tương • Hành lá • Tiêu',
      spokenGuide: 'Nêm nước tương, thêm hành lá và chút tiêu, đảo đều thêm một phút.',
      cameraAndAction: 'SAME wok with already golden fried rice, warm professional food commercial light. Cook drizzles a SINGLE teaspoon of soy sauce around the wok edge, adds chopped green scallions and tiny pinch of black pepper, tosses continuously and evenly with wooden spatula. Close steam plume, rich appetizing aroma implied, distinct grains and bright green garnish. Do not pour a bottle of sauce or add unrelated ingredients.',
    },
    {
      id: 'plate', title: 'Bày ra đĩa', seconds: 4,
      onScreenText: 'DỌN RA ĐĨA • ĂN NÓNG NGON NHẤT!',
      spokenGuide: 'Xúc ra bát, ăn nóng ngon nhất!',
      cameraAndAction: 'Satisfied ending: same human hands transfer finished fluffy golden egg fried rice from SAME wok into one clean white ceramic bowl, lightly garnish with already chopped scallions, place bowl onto beige stone countertop. Camera smooth short push-in to tasty steam, then one spoon gently scoops a bite; no face, no forks, no extra garnish, no text.',
    },
  ],
};

/**
 * 10-shot vertical pro cooking formula with strict Kitchen Anchor, culinary chronology,
 * VideoLastFrame -> i2v continuity across wok (S5->S8) and plating->hero (S9->S10) clusters,
 * zero camera-hardware leaks, and pure kitchen ASMR audio.
 */
export const LEMONGRASS_CHILI_CHICKEN_SHORTS: CookingShortsSpec = {
  slug: 'ga-xao-sa-ot-10shot',
  title: 'GÀ XÀO SẢ ỚT — 10 SHOT CHUYÊN NGHIỆP',
  sourceDurationSeconds: 8,
  defaultCharacter: 'Đầu bếp mặc áo sơ mi linen be nhạt xắn tay (chỉ quay đôi tay từ mép dưới/bên)',
  defaultSetting: 'Bàn gỗ sồi sáng (light oak butcher-block), 1 chảo thép carbon đen cán gỗ hướng 2 giờ trên bếp gas kiềng đen',
  ingredients: [
    '500 g thịt đùi gà rút xương nguyên miếng (cắt khối vuông vừa ăn)',
    '3 nhánh sả tươi băm nhỏ',
    '3 tép tỏi băm & 2 quả ớt sừng đỏ thái lát',
    '2 thìa canh nước mắm ngon, 1 thìa cà phê đường nâu',
    '1/2 thìa cà phê tiêu đen & chút bột nghệ tạo màu vàng óng',
    '2 thìa canh dầu ăn & bát cơm trắng nóng ăn kèm',
  ],
  styleBible: [
    'Kitchen Anchor: warm light oak butcher-block countertop, ONE black carbon-steel wok (dark wood handle at 2 o\'clock) on black cast-iron gas burner, walnut/white boards, matte white bowls, warm side window light.',
    'Single cook, rolled-up light beige linen sleeves, hands from bottom/side only.',
    'Vertical 9:16 unobstructed framing, NO tripod, NO camera gear, NO overhead rig, NO hands from opposite sides, no graphic overlays, NO text/subtitles/watermark.',
    'Pure natural kitchen ASMR sound only, NO background music, NO piano, NO voiceover.',
  ].join(' '),
  stages: [
    {
      id: 'ingredients', title: 'Bày nguyên liệu tươi', seconds: 6,
      onScreenText: 'GÀ XÀO SẢ ỚT • NGUYÊN LIỆU TƯƠI',
      spokenGuide: 'Chuẩn bị đùi gà rút xương nguyên miếng, sả tươi, tỏi, ớt đỏ và gia vị.',
      cameraAndAction: 'Clean top-down flat-lay framing over warm light oak countertop: matte white bowl with whole uncut boneless chicken thigh fillets (NOT pre-cut), fresh whole lemongrass stalks, garlic cloves, whole red chilies, and small bowls of fish sauce, brown sugar, pepper, turmeric and oil (no duplicate salt bowls). Two hands in rolled-up beige linen sleeves enter from bottom edge to arrange bowls.',
    },
    {
      id: 'aromatics', title: 'Băm sả tỏi & thái ớt', seconds: 6,
      onScreenText: 'SƠ CHẾ • SẢ BĂM • TỎI BĂM • ỚT LÁT',
      spokenGuide: 'Thái mỏng rồi băm nhỏ sả tỏi và thái lát ớt sừng đỏ.',
      cameraAndAction: 'Unobstructed 45-degree food photography angle on walnut cutting board: chef finely slices and minces fresh lemongrass and garlic with a sharp chef knife into fine aromatic pieces (no floating slices sticking to blade), then cleanly slices one fresh red chili on the corner of the board with crisp rhythmic knife cuts.',
    },
    {
      id: 'cut_chicken', title: 'Thái thịt gà miếng vừa ăn', seconds: 6,
      onScreenText: 'THÁI ĐÙI GÀ KHỐI VUÔNG VỪA ĂN',
      spokenGuide: 'Thái đùi gà rút xương nguyên miếng thành khối vuông vừa ăn.',
      cameraAndAction: 'Unobstructed 45-degree food photography angle on clean white plastic cutting board resting on the light oak butcher-block countertop: chef takes whole boneless chicken thigh fillet from white ceramic bowl, cuts it cleanly into uniform bite-sized cubes with natural ergonomic grip, and transfers all cubes neatly into a clean white ceramic mixing bowl.',
    },
    {
      id: 'marinate', title: 'Ướp gà đậm vị', seconds: 6,
      onScreenText: 'ƯỚP GÀ • SẢ TỎI • NƯỚC MẮM • TIÊU NGHỆ',
      spokenGuide: 'Ướp thịt gà với sả tỏi băm, nước mắm, đường, tiêu và chút bột nghệ.',
      cameraAndAction: 'Clean top-down flat-lay framing over the white ceramic bowl of uniform raw chicken thigh cubes on the light oak countertop: chef adds finely minced lemongrass, minced garlic, fish sauce, pinch of brown sugar, cracked black pepper and pinch of turmeric powder (no red chili yet), then mixes thoroughly with wooden chopsticks so every cube glistens evenly with warm golden marinade.',
    },
    {
      id: 'fry_aromatics', title: 'Phi thơm sả tỏi', seconds: 8,
      onScreenText: 'PHI THƠM SẢ TỎI TRONG CHẢO NÓNG',
      spokenGuide: 'Phi vàng thơm sả tỏi băm trong chảo thép carbon nóng.',
      cameraAndAction: 'Unobstructed 45-degree food photography angle focused on the single-handle seasoned black carbon-steel wok (dark wooden handle fixed at 2 o\'clock) on a black cast-iron gas burner: shimmering hot cooking oil sizzles as chef tips in finely minced lemongrass and garlic and stirs smoothly with a wooden spatula until lightly golden and fragrant with gentle rising steam.',
    },
    {
      id: 'sear_chicken', title: 'Đổ gà vào xào săn', seconds: 8,
      continuityFromPrevious: true,
      onScreenText: 'XÀO LỬA LỚN CHO THỊT GÀ SĂN MẶT',
      spokenGuide: 'Cho gà ướp vào chảo đảo mạnh tay lửa lớn cho thịt săn đều.',
      cameraAndAction: 'Seamless continuation from the exact last frame of the same black carbon-steel wok with golden sizzling lemongrass: chef pours the marinated chicken thigh cubes from the white ceramic bowl into the hot wok and actively tosses and flips the cubes with the wooden spatula over high heat so surfaces sear opaque and release lively steam.',
    },
    {
      id: 'glaze_sauce', title: 'Nêm sốt & rim vàng óng', seconds: 8,
      continuityFromPrevious: true,
      onScreenText: 'NÊM SỐT ĐẬM ĐÀ • RIM VÀNG ÓNG',
      spokenGuide: 'Rưới nước mắm pha đường rim lửa vừa cho gà vàng nâu sánh sốt.',
      cameraAndAction: 'Seamless continuation on the EXACT same black carbon-steel wok and gas burner: chef drizzles a measured spoon of savory caramelized fish-sauce glaze around the wok edge and stirs steadily over medium heat until the uniform chicken thigh cubes turn rich glossy golden-brown coated in thick reduced lemongrass glaze (still no red chilies added yet).',
    },
    {
      id: 'toss_chili', title: 'Rắc ớt đỏ & đảo bóng', seconds: 8,
      continuityFromPrevious: true,
      onScreenText: 'THÊM ỚT ĐỎ • ĐẢO BÓNG DẬY HƯƠNG',
      spokenGuide: 'Cho ớt đỏ thái lát cùng sả băm đảo nhanh cho bóng đẹp.',
      cameraAndAction: 'Seamless continuation on the EXACT same black carbon-steel wok on the black cast-iron gas burner: chef scatters sliced bright red chilies and a fresh spoonful of minced lemongrass over the glossy golden-brown glazed chicken cubes and gives brisk final tosses with the wooden spatula so red chili rings glisten evenly across the sizzling wok.',
    },
    {
      id: 'plate_dish', title: 'Múc đầy đĩa bên cơm nóng', seconds: 8,
      onScreenText: 'MÚC RA ĐĨA CÙNG CƠM NÓNG',
      spokenGuide: 'Xúc đầy đĩa gà xào sả ớt vàng bóng đặt cạnh bát cơm trắng nóng.',
      cameraAndAction: 'Unobstructed 45-degree food photography angle on warm light oak countertop: same black carbon-steel wok beside a matte white serving plate and steaming white rice bowl. Chef uses a metal serving spoon to mound generous glossy golden lemongrass chili chicken cubes onto the plate, topped with red chili rings and golden minced lemongrass.',
    },
    {
      id: 'hero_closeup', title: 'Thành phẩm cận cảnh', seconds: 6,
      continuityFromPrevious: true,
      onScreenText: 'GÀ XÀO SẢ ỚT • THƠM LỪNG HAO CƠM',
      spokenGuide: 'Đĩa gà xào sả ớt vàng bóng nóng hổi ăn cùng cơm trắng cực hao cơm.',
      cameraAndAction: 'Seamless continuation from exact last frame of the full plated matte white dish of glossy golden lemongrass chili chicken beside steaming white rice on warm light oak countertop: smooth slow push-in to appetizing macro close-up showing caramelized glaze, crispy minced lemongrass, red chili rings and natural rising steam in warm side light.',
    },
  ],
};

const total = (stages: readonly CookingStage[]) => stages.reduce((s, x) => s + x.seconds, 0);

function edge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  color: 'violet' | 'green' | 'amber',
): FlowEdge {
  const stroke = color === 'violet' ? '#9a52f8' : color === 'amber' ? '#f59e0b' : '#3ad39c';
  return { id, source, sourceHandle, target, targetHandle, type: 'default', animated: false, style: { stroke } };
}

/** One reusable vertical cooking tutorial with stage-weighted edits and optional Last-Frame continuity chains. */
export function buildCookingShortsWorkflow(spec: CookingShortsSpec = EGG_FRIED_RICE_SHORTS): WorkflowTemplate {
  if (!spec.slug.trim() || !spec.title.trim() || !spec.styleBible.trim() || !spec.ingredients.length) {
    throw Error('Cooking short requires title, slug, ingredients and a style Bible.');
  }
  if (spec.stages.length < 3 || spec.stages.length > 18) {
    throw Error('Cooking short requires 3–18 distinct stages.');
  }
  if (new Set(spec.stages.map(s => s.id)).size !== spec.stages.length) {
    throw Error('Cooking stage IDs must be unique.');
  }
  const sourceSeconds = spec.sourceDurationSeconds ?? 10;
  if (spec.stages.some(s =>
    !s.id.trim() || !s.title.trim() || !s.cameraAndAction.trim() || !s.onScreenText.trim() || !s.spokenGuide.trim()
    || !Number.isFinite(s.seconds) || s.seconds < 0.5 || s.seconds > sourceSeconds)) {
    throw Error(`Cooking stages require complete content and 0.5–${sourceSeconds} seconds of screen time.`);
  }
  for (let i = 0; i < spec.stages.length; i++) {
    if (spec.stages[i].continuityFromPrevious) {
      if (i === 0) throw Error('First cooking stage cannot use continuityFromPrevious.');
      if (spec.stages[i - 1].seconds !== sourceSeconds) {
        throw Error(`Cooking stage "${spec.stages[i].id}" requires previous stage "${spec.stages[i - 1].id}" to keep full uncut ${sourceSeconds}s duration for VideoLastFrame continuity.`);
      }
    }
  }
  const duration = total(spec.stages);
  if (duration > 180) throw Error('Cooking short may not exceed 180 seconds.');

  const t2vBaseConfig = sourceSeconds === 10
    ? {
        model: 'Omni 1.1 Flash', usageKey: 'veo_omni_flash_10s', duration: '10 seconds', aspectRatio: '9:16 (Portrait)',
        targetResolution: '720p', resolution: '720p', serviceTier: 'SERVICE_TIER_INTERMEDIATE', batchCount: '1', nativeAudio: 'Enabled',
      }
    : chooseConfig('t2v', '9:16', 'SERVICE_TIER_INTERMEDIATE', sourceSeconds, 'standard')!;
  const i2vBaseConfig = chooseConfig('i2v', '9:16', 'SERVICE_TIER_INTERMEDIATE', sourceSeconds, 'standard')!;
  const sourceWord = sourceSeconds === 8 ? 'eight' : 'ten';

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const prefix = 'cook-' + spec.slug;
  const stitchId = prefix + '-edit';
  let prevVideoId: string | undefined;

  spec.stages.forEach((stage, index) => {
    const y = 90 + index * 265;
    const promptId = prefix + '-p-' + stage.id;
    const videoId = prefix + '-v-' + stage.id;
    const isContinuous = Boolean(stage.continuityFromPrevious && prevVideoId);
    // Put the unique physical action FIRST: Google Flow displays/truncates
    // prompts, and a shared style Bible first made several clips have the same
    // 150-character prefix. That defeated exact media attribution across shots.
    // Never place shot numbers or caption wording in the generation prompt.
    const hasAsmrGuard = /\bno\s+background\s+music\b/i.test(spec.styleBible);
    const hasNoTripodGuard = /\bno\s+tripod\b/i.test(spec.styleBible) && /\bno\s+graphic\s+overlays\b/i.test(spec.styleBible);
    const rawPrompt = [
      stage.cameraAndAction,
      isContinuous
        ? 'Continue seamlessly from exact last frame with identical cookware, burner and lighting; one continuous shot, no cuts.'
        : 'One continuous shot of the physical cooking action above, no montage, no cuts.',
      `Source is ${sourceWord} seconds; finish key action within the first ${stage.seconds} seconds.`,
      'Continuity: ' + spec.styleBible,
      ...(!hasAsmrGuard ? ['Pure natural kitchen ASMR sound only, NO background music, NO piano, NO voiceover.'] : []),
      ...(!hasNoTripodGuard ? ['No tripod, no camera gear, no hands from opposite sides, no graphic overlays, no text, no subtitles, no watermark.'] : []),
    ].join(' ');
    const scenePrompt = sanitizeCinematicText(rawPrompt).text;

    nodes.push(node(promptId, 'prompt', 70, y, {
      title: String(index + 1).padStart(2, '0') + ' · ' + stage.title,
      subtitle: isContinuous ? 'Continuous shot instruction' : 'Shot instruction',
      config: { prompt: scenePrompt },
    }));

    if (isContinuous && prevVideoId) {
      const frameId = prefix + '-f-' + stage.id;
      nodes.push(node(frameId, 'videoLastFrame', 340, y - 90, {
        title: String(index + 1).padStart(2, '0') + ' · Last Frame',
        subtitle: 'Nối khung cuối shot trước',
        config: {},
      }));
      nodes.push(node(videoId, 'i2v', 620, y, {
        title: String(index + 1).padStart(2, '0') + ' · Cooking I2V',
        subtitle: `${stage.seconds}s edit from ${sourceSeconds}s continuous video`,
        config: { ...i2vBaseConfig, nativeAudio: 'Enabled' },
      }));
      edges.push(edge(prefix + '-last-' + stage.id, prevVideoId, 'video', frameId, 'video', 'green'));
      edges.push(edge(prefix + '-frame-' + stage.id, frameId, 'image', videoId, 'image', 'amber'));
      edges.push(edge(prefix + '-prompts-' + stage.id, promptId, 'prompt', videoId, 'prompt', 'violet'));
      edges.push(edge(prefix + '-clips-' + stage.id, videoId, 'video', stitchId, 'videos', 'green'));
    } else {
      nodes.push(node(videoId, 't2v', 620, y, {
        title: String(index + 1).padStart(2, '0') + ' · Cooking Video',
        subtitle: `${stage.seconds}s edit from ${sourceSeconds}s video`,
        config: { ...t2vBaseConfig, nativeAudio: 'Enabled' },
      }));
      edges.push(edge(prefix + '-prompts-' + stage.id, promptId, 'prompt', videoId, 'prompt', 'violet'));
      edges.push(edge(prefix + '-clips-' + stage.id, videoId, 'video', stitchId, 'videos', 'green'));
    }
    prevVideoId = videoId;
  });

  nodes.push(node(stitchId, 'videoConcat', 1180, 800, {
    title: 'Shorts Editor · ' + duration + 's',
    subtitle: 'Smart clip trim · 200ms audio fade · LUFS · 9:16',
    config: {
      transition: 'cut',
      fps: '24',
      audioCrossfadeSeconds: '0.2',
      normalizeAudioLoudness: 'true',
      clipDurationsSeconds: JSON.stringify(spec.stages.map(s => s.seconds)),
      expectedClipCount: String(spec.stages.length),
      expectedDurationSeconds: String(duration),
      outputName: spec.slug + '-roughcut.webm',
    },
  }));
  const end = prefix + '-output';
  nodes.push(node(end, 'download', 1580, 800, {
    title: 'Shorts Rough Cut · Export',
    subtitle: 'MP4/WebM · Balanced ASMR Audio',
    config: { format: 'Original media', fileName: spec.slug + '-roughcut.webm' },
  }));
  edges.push(edge(prefix + '-master', stitchId, 'video', end, 'media', 'green'));

  const report = validateGraph(nodes.map(n => ({
    id: n.id, kind: n.data.kind, config: n.data.config,
    inputs: portsForKind(n.data.kind).inputs, outputs: portsForKind(n.data.kind).outputs,
  })), edges, { activeProject: { projectId: 'preflight-cooking' }, supportedKinds, modelResolver: registryModelResolver });
  if (!report.valid) {
    throw Error('Cooking Shorts graph is invalid: ' + report.errors.map(e => e.code + ': ' + e.message).join('; '));
  }

  const continuousCount = spec.stages.filter(s => s.continuityFromPrevious).length;
  const presets = spec.stages.length === 10
    ? [
        { label: `${duration}s (Cắt gọn chuẩn)`, totalDuration: `${duration}s`, formula: `10 công đoạn nối khung hình = ${duration}s` },
        { label: '80s (10×8s đầy đủ)', totalDuration: '80s', formula: '10 công đoạn × 8s = 80s' },
      ]
    : [
        { label: '35s (7×5s)', totalDuration: '35s', formula: '7 công đoạn × 5s = 35s' },
        { label: '40s (Cắt chuẩn)', totalDuration: '40s', formula: '7 công đoạn cắt nhịp = 40s' },
        { label: '56s (7×8s)', totalDuration: '56s', formula: '7 công đoạn × 8s = 56s' },
      ];

  return {
    id: 'tpl-professional-cooking-shorts-' + spec.slug,
    title: 'Cooking Shorts · ' + spec.title,
    description:
      `${spec.stages.length} công đoạn nấu ăn dọc 9:16 (${duration}s cắt thông minh từ clip nguồn ${sourceSeconds}s`
      + (continuousCount ? `, ${continuousCount} điểm nối VideoLastFrame→I2V` : '')
      + ', audio fade 200ms + chuẩn hóa LUFS, thuần ASMR bếp).',
    category: 'cinematic',
    templateKind: 'workflow',
    tags: ['Cooking', 'Food', 'Shorts', '9:16', 'SmartTimeline', 'NativeAudio', ...(continuousCount ? ['Continuity'] : [])],
    variables: ['nhân_vật', 'bối_cảnh', 'câu_chuyện', 'phong_cách_hình_ảnh', 'thời_lượng', 'tỷ_lệ'],
    defaultValues: {
      'nhân_vật': spec.defaultCharacter ?? 'Đầu bếp gia đình tạp dề xanh đậm (quay cận đôi tay chế biến)',
      'bối_cảnh': spec.defaultSetting ?? 'Căn bếp Việt hiện đại sáng sạch, mặt đá be, chảo gang đen và thớt gỗ óc chó',
      'câu_chuyện': spec.title + ': ' + spec.stages.map((s) => s.title).join(' → '),
      'phong_cách_hình_ảnh': 'Photoreal commercial food cinematography, warm side window light, no tripod, pure kitchen ASMR',
      'thời_lượng': duration + 's',
      'tỷ_lệ': '9:16',
    },
    durationFormula: {
      mode: 'multi-scene-concat',
      shotCount: spec.stages.length,
      secondsPerShot: sourceSeconds,
      totalSeconds: duration,
      extendStages: 0,
      formulaLabel: `${spec.stages.length} công đoạn cắt thông minh = ${duration}s (từ ${spec.stages.length}×${sourceSeconds}s)`,
      presets,
    },
    preview: {
      kind: 'video',
      src: 'template-previews/tpl-professional-cooking-shorts-egg-fried-rice.mp4',
      poster: 'template-previews/tpl-professional-cooking-shorts-egg-fried-rice.jpg',
      alt: spec.title + ' Cooking Shorts',
      aspect: '16/9',
    },
    nodes,
    edges,
  };
}
