import type { StoryStructureType } from '../story/UniversalStoryEngine';

export const ALL_GENRE_IDS = [
  'tutorial_howto',
  'cooking',
  'process_manufacturing',
  'asmr',
  'everyday_chaos',
  'comedy',
  'cinematic_story',
  'action',
  'adventure_fantasy',
  'horror',
  'romance_emotional',
  'dialogue',
  'educational',
  'product_commercial',
  'product_demonstration',
  'before_after',
  'construction_renovation',
  'documentary',
  'music_video',
  'short_form_social',
  'episodic_series',
  'reality_drama',
  'loop_animation',
  'abstract_experimental',
] as const;

export type GenreId = (typeof ALL_GENRE_IDS)[number];

export type ActionComplexityPolicy =
  | 'strict_atomic_physical'
  | 'standard_narrative'
  | 'stylized_montage';

export type PreferredGenerationStrategy =
  | 't2v'
  | 'reference'
  | 'keyframe_i2v'
  | 'continuous'
  | 'interpolation';

export interface GenrePacingPolicy {
  minShotSec: number;
  typicalShotSec: number;
  maxShotSec: number;
  allowsEllipsis: boolean;
  allowsMontage: boolean;
  allowsSurrealTransition: boolean;
}

export interface GenreModelPreferences {
  anchorModel: string;
  draftVideoModel: string;
  masterVideoModel: string;
  preferredStrategies: readonly PreferredGenerationStrategy[];
}

export interface GenreAudioPolicy {
  mode: 'diegetic_foley_only' | 'dialogue_plus_room_tone' | 'music_or_stylized' | 'ambient_narrative';
  primaryFoley: string;
  allowsBackgroundMusic: boolean;
  allowsVoiceover: boolean;
  forbiddenAudio: readonly string[];
}

export interface GenreQualityWeights {
  contentFidelity: number;
  configurationValidity: number;
  continuity: number;
  modelSuitability: number;
  executionReliability: number;
  costEfficiency: number;
}

export interface GenreProfile {
  id: GenreId;
  label: string;
  aliases: readonly string[];
  defaultStoryStructure: StoryStructureType;
  narrativeStructure: string;
  requiredContent: readonly string[];
  optionalContent: readonly string[];
  pacingPolicy: GenrePacingPolicy;
  actionComplexityPolicy: ActionComplexityPolicy;
  typicalShotTypes: readonly string[];
  modelPreferences: GenreModelPreferences;
  continuityRequirements: readonly string[];
  cameraAndLightingConventions: readonly string[];
  audioPolicy: GenreAudioPolicy;
  promptRequirements: readonly string[];
  negativeConstraints: readonly string[];
  qualityWeights: GenreQualityWeights;
  blockingDefects: readonly string[];
  repairableDefects: readonly string[];
  selectiveRepairStrategy: string;
}

const GENRE_ID_SET = new Set<string>(ALL_GENRE_IDS);

export function isGenreId(value: unknown): value is GenreId {
  return typeof value === 'string' && GENRE_ID_SET.has(value);
}

const PHYSICAL_PROCESS_GENRES = new Set<GenreId>([
  'tutorial_howto',
  'cooking',
  'process_manufacturing',
  'asmr',
  'product_demonstration',
  'before_after',
  'construction_renovation',
]);

export function isPhysicalProcessGenre(genreId: GenreId | string): boolean {
  return typeof genreId === 'string' && PHYSICAL_PROCESS_GENRES.has(genreId as GenreId);
}

const GENRE_PROFILES: Record<GenreId, GenreProfile> = {
  tutorial_howto: {
    id: 'tutorial_howto',
    label: 'Tutorial & How-To',
    aliases: [
      'tutorial',
      'how to',
      'how-to',
      'step by step',
      'diy guide',
      'instructional',
      'huong dan',
      'cach lam',
      'tung buoc',
      'meo vat',
      'huong dan thu cong',
    ],
    defaultStoryStructure: 'linear',
    narrativeStructure: 'Goal setup -> ordered atomic tool/material steps -> clear finished result verification',
    requiredContent: ['starting materials/tools', 'ordered atomic action steps', 'verifiable final outcome'],
    optionalContent: ['presenter hands', 'comparison check', 'usage tip'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['top-down flat-lay', '45-degree workbench medium-close', 'macro detail insert'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'continuous', 'reference'],
    },
    continuityRequirements: [
      'Consistent workbench surface and tool placement across consecutive steps',
      'Monotonic step progression without reverting completed sub-assemblies',
      'Single consistent actor/hand ownership throughout',
    ],
    cameraAndLightingConventions: [
      'Clean unobstructed 45-degree or top-down instructional framing',
      'Bright even shadow-controlled task lighting',
      'Zero visible camera stands or studio rigs',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Clear tactile tool-and-material contact sounds matched to the visible step',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['distracting per-shot background music', 'unmotivated kitchen sizzle on non-food tasks'],
    },
    promptRequirements: [
      'State exact initial tool/object placement before motion starts',
      'One atomic instructional action per shot with visible result hold',
    ],
    negativeConstraints: [
      'No skipped intermediate assembly states',
      'No camera rig hardware in frame',
      'No contradictory multi-step jumps inside one clip',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 18,
      continuity: 22,
      modelSuitability: 14,
      executionReliability: 12,
      costEfficiency: 8,
    },
    blockingDefects: ['incomplete_action', 'state_teleportation', 'wrong_tool_usage'],
    repairableDefects: ['duration_insufficient', 'camera_discontinuity', 'start_keyframe_placement_error'],
    selectiveRepairStrategy: 'Redirect placement errors to upstream start keyframe and split overloaded multi-step clips',
  },

  cooking: {
    id: 'cooking',
    label: 'Cooking & Culinary Process',
    aliases: [
      'cooking',
      'culinary',
      'recipe',
      'food prep',
      'stir-fry',
      'kitchen shorts',
      'baking',
      'nau an',
      'am thuc',
      'cong thuc',
      'mon an',
      'nau mon',
      'ga xao',
      'chien',
      'nuong',
      'kho',
      'xao',
      'uop',
    ],
    defaultStoryStructure: 'process_asmr',
    narrativeStructure: 'Raw mise-en-place -> prep/cutting -> seasoning/marinating -> thermal cooking -> plating & hero hold',
    requiredContent: ['kitchen surface anchor', 'monotonic ingredient transformation', 'vessel material lock', 'plated payoff'],
    optionalContent: ['chef character or animal chef', 'garnish finishing touch', 'steam macro close-up'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 8,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['clean top-down flat-lay', '45-degree culinary close-up', 'macro wok/pan sizzle insert', 'hero dish push-in'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'continuous', 't2v'],
    },
    continuityRequirements: [
      'Consistent countertop, cookware material, and vessel geometry across shots',
      'Monotonic raw -> cut -> seasoned -> cooked state conservation (never resurrect uncut whole ingredients)',
      'Source-to-destination quantity conservation when pouring sauces or transferring ingredients',
    ],
    cameraAndLightingConventions: [
      'Warm motivated natural kitchen key light highlighting texture, gloss, and steam',
      'Static locked-off or single smooth push-in framing with zero tripod/rig words',
      'Consistent actor/paw/hand entry side',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Pure natural kitchen ASMR foley (knife-on-board chop, liquid pour, wok sizzle, ceramic plating)',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['per-shot background music', 'piano/lofi BGM', 'unrequested voiceover narration'],
    },
    promptRequirements: [
      'Affirmative initial containment on start keyframes (e.g. diced raw meat already inside clear glass bowl, cutting board empty)',
      'Explicit cookware/bowl material and actor wardrobe/species locks',
      'Single culinary operation per shot with 0.8s visible completion hold',
    ],
    negativeConstraints: [
      'No tripod or camera stand in frame',
      'No hands entering from opposite sides simultaneously',
      'No premature cooked food in raw prep keyframes',
    ],
    qualityWeights: {
      contentFidelity: 28,
      configurationValidity: 16,
      continuity: 24,
      modelSuitability: 14,
      executionReliability: 10,
      costEfficiency: 8,
    },
    blockingDefects: ['wrong_ingredient_location', 'premature_completion', 'unobserved_required_transfer', 'object_duplication'],
    repairableDefects: ['incomplete_action', 'identity_drift', 'audio_mismatch'],
    selectiveRepairStrategy: 'Rewrite keyframe containment affirmatively on upstream t2i or bump clip duration for multi-cut actions',
  },

  process_manufacturing: {
    id: 'process_manufacturing',
    label: 'Craft, Origami & Manufacturing Process',
    aliases: [
      'process_manufacturing',
      'manufacturing',
      'craft process',
      'origami',
      'paper folding',
      'woodworking',
      'pottery',
      'ceramics',
      'leathercraft',
      'metalworking',
      'assembly',
      'handcrafted',
      'quy trinh san xuat',
      'che tac',
      'gap giay',
      'thu cong',
      'lam gom',
      'moc',
      'lap rap',
      'gia cong',
    ],
    defaultStoryStructure: 'process_asmr',
    narrativeStructure: 'Raw stock/sheet -> sequential physical shaping/folding/machining stages -> finished artifact placement',
    requiredContent: ['raw material initial state', 'sequential geometric/physical transformation', 'finished craft artifact'],
    optionalContent: ['artisan hands', 'precision measuring tool', 'display pedestal placement'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['overhead craft desk flat-lay', 'macro crease/tool contact close-up', 'three-quarter finished object reveal'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'continuous', 'reference'],
    },
    continuityRequirements: [
      'Material color, sheet geometry, surface grain, and crease history conserved across shots',
      'Finished or folded object placed in destination without duplicating raw stock',
      'Zero cross-domain prop or audio contamination from culinary templates',
    ],
    cameraAndLightingConventions: [
      'Crisp directional studio/workbench side-light revealing folds, bevels, and surface grain',
      'Steady macro or medium-close framing centered on work surface',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Authentic workshop/craft material foley (paper crease, wood shave, ceramic wheel hum, leather stitch, click)',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['kitchen sizzling or chopping audio', 'cooking foley', 'per-clip background music'],
    },
    promptRequirements: [
      'Specify exact material stock state at shot start and exact geometric end state',
      'Keep fold-and-place or shape-and-set atomic with clear completion hold',
    ],
    negativeConstraints: [
      'Never inject kitchen props, utensils, or cooking audio',
      'No spontaneous appearance of finished object before folding/shaping completes',
    ],
    qualityWeights: {
      contentFidelity: 27,
      configurationValidity: 17,
      continuity: 24,
      modelSuitability: 14,
      executionReliability: 10,
      costEfficiency: 8,
    },
    blockingDefects: ['state_teleportation', 'object_duplication', 'missing_intermediate_states', 'audio_mismatch'],
    repairableDefects: ['incomplete_action', 'camera_discontinuity'],
    selectiveRepairStrategy: 'Redirect start-state geometry mismatches to upstream t2i keyframe and enforce subject-specific craft foley',
  },

  asmr: {
    id: 'asmr',
    label: 'Sensory & Tactile ASMR',
    aliases: [
      'asmr',
      'tactile asmr',
      'sensory relax',
      'tingles',
      'binaural foley',
      'soap cutting',
      'kinetic sand',
      'tea ceremony asmr',
      'calligraphy asmr',
      'asmr thu gian',
      'tieng dong thu gian',
      'am thanh asmr',
      'pha tra asmr',
    ],
    defaultStoryStructure: 'process_asmr',
    narrativeStructure: 'Quiet tactile setup -> unhurried micro-textured sensory interactions -> serene resting completion',
    requiredContent: ['tactile focal material', 'deliberate unhurried micro-motion', 'subject-matched intimate foley'],
    optionalContent: ['gentle artisan hands', 'soft natural steam or light motes'],
    pacingPolicy: {
      minShotSec: 5,
      typicalShotSec: 8,
      maxShotSec: 12,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['extreme macro texture close-up', 'locked-off overhead tabletop shot', 'shallow-DOF side profile'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'continuous', 't2v'],
    },
    continuityRequirements: [
      'Consistent material surface micro-texture, color, and ambient stillness',
      'Smooth unhurried motion cadence without abrupt jump cuts inside shots',
    ],
    cameraAndLightingConventions: [
      'Locked-off zero-shake macro framing with shallow depth of field',
      'Soft diffused low-contrast natural or warm accent lighting',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Close-mic subject-specific tactile foley strictly matching the visible material (paper rustle, brush stroke, ceramic clink, sand slice, water trickle)',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['background music', 'loud sudden stingers', 'kitchen cooking foley on non-food ASMR subjects'],
    },
    promptRequirements: [
      'Describe exact surface texture and slow deliberate contact motion',
      'Explicitly match close-mic foley to the actual object material in frame',
    ],
    negativeConstraints: [
      'Never apply cooking/sizzling sound rules to paper, calligraphy, sand, tea, or craft ASMR',
      'No frantic camera motion or multi-move camera conflicts',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 16,
      continuity: 22,
      modelSuitability: 16,
      executionReliability: 12,
      costEfficiency: 8,
    },
    blockingDefects: ['audio_mismatch', 'unexpected_internal_cut', 'state_teleportation'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Affirmative tactile & close-mic foley rewrite preserving calm single-action pacing',
  },

  everyday_chaos: {
    id: 'everyday_chaos',
    label: 'Everyday Chaos & Escalating Mishaps',
    aliases: [
      'everyday chaos',
      'chaotic',
      'mishap',
      'pet chaos',
      'domestic disaster',
      'escalating mess',
      'hon loan',
      'tham hoa doi thuong',
      'quay pha',
      'do be',
      'roi tung',
    ],
    defaultStoryStructure: 'twist',
    narrativeStructure: 'Calm ordinary routine -> sudden trigger mishap -> chain-reaction escalation -> comedic/chaotic aftermath hold',
    requiredContent: ['recognizable ordinary baseline', 'clear causal mishap trigger', 'visible aftermath state'],
    optionalContent: ['panicked pet or protagonist', 'deadpan final reaction'],
    pacingPolicy: {
      minShotSec: 3,
      typicalShotSec: 5,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['wide room setup', 'whip-focus trigger insert', 'handheld-feel medium reaction', 'wide aftermath tableau'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'continuous'],
    },
    continuityRequirements: [
      'Character/pet identity and wardrobe locked while room mess accumulates monotonically',
      'Spilled or broken props stay spilled in subsequent aftermath shots',
    ],
    cameraAndLightingConventions: [
      'Naturalistic lived-in interior lighting',
      'One clear camera move per clip (e.g. sudden push-in on reaction, never competing moves)',
    ],
    audioPolicy: {
      mode: 'ambient_narrative',
      primaryFoley: 'Crisp physical impact, clatter, splash, and expressive reaction SFX',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['per-clip mismatched BGM loops'],
    },
    promptRequirements: [
      'Keep cause-and-effect chain clear with 1 primary physical gag per shot',
      'Lock protagonist/pet appearance across escalation cuts',
    ],
    negativeConstraints: [
      'No clean room reset after mess occurs unless explicitly cleaning up',
      'No overcrowded 4-event pileup inside a single 4s clip',
    ],
    qualityWeights: {
      contentFidelity: 25,
      configurationValidity: 16,
      continuity: 21,
      modelSuitability: 16,
      executionReliability: 12,
      costEfficiency: 10,
    },
    blockingDefects: ['identity_drift', 'temporal_reversal', 'incomplete_action'],
    repairableDefects: ['camera_discontinuity', 'duration_insufficient'],
    selectiveRepairStrategy: 'Split overloaded chain-reaction gags into setup + impact + aftermath shots',
  },

  comedy: {
    id: 'comedy',
    label: 'Comedy & Character Skit',
    aliases: [
      'comedy',
      'sitcom',
      'skit',
      'funny',
      'slapstick',
      'humor',
      'gag',
      'parody',
      'phim hai',
      'hai',
      'hai huoc',
      'tieu pham hai',
      'vui nhon',
      'hai kich',
    ],
    defaultStoryStructure: 'twist',
    narrativeStructure: 'Confident setup -> comic expectation build -> subverted punchline twist -> expressive reaction beat',
    requiredContent: ['distinctive character identity', 'clear setup expectation', 'visual punchline & facial/body reaction'],
    optionalContent: ['duo foil character', 'prop gag', 'short punchy dialogue'],
    pacingPolicy: {
      minShotSec: 3,
      typicalShotSec: 5,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['two-shot comedic staging', 'tight facial reaction close-up', 'deadpan wide reveal'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v'],
    },
    continuityRequirements: [
      'Strict character face, proportions, and signature outfit color continuity across setup and punchline',
      'Consistent eyeline direction between comic duo',
    ],
    cameraAndLightingConventions: [
      'Bright readable high-key comedic lighting so facial expressions read instantly',
      'Clean compositional timing with reaction hold at end of punchline clip',
    ],
    audioPolicy: {
      mode: 'dialogue_plus_room_tone',
      primaryFoley: 'Expressive character foley, crisp comedic timing silence/room tone, optional short dialogue',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['per-shot competing music beds'],
    },
    promptRequirements: [
      'Specify exact micro-expression shift from initial pose to punchline reaction',
      'Preserve Character DNA wardrobe & silhouette locks',
    ],
    negativeConstraints: [
      'No character wardrobe color drift between setup and reaction',
      'No muddled punchline hidden by excessive camera motion',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 16,
      continuity: 22,
      modelSuitability: 15,
      executionReliability: 11,
      costEfficiency: 10,
    },
    blockingDefects: ['identity_drift', 'actor_duplication', 'incomplete_action'],
    repairableDefects: ['camera_discontinuity', 'unexpected_text'],
    selectiveRepairStrategy: 'Re-anchor character reference/wardrobe locks and isolate punchline reaction beat',
  },

  cinematic_story: {
    id: 'cinematic_story',
    label: 'Cinematic Narrative Short Film',
    aliases: [
      'cinematic_story',
      'cinematic',
      'narrative',
      'short film',
      'drama',
      'noir',
      'story',
      'film',
      'movie',
      'phim ngan',
      'dien anh',
      'phim truyen',
      'chinh kich',
      'kich tinh',
    ],
    defaultStoryStructure: 'three_act',
    narrativeStructure: 'Atmospheric world & protagonist establishment -> rising dramatic tension/turning point -> emotional or narrative payoff',
    requiredContent: ['protagonist & world anchor', 'motivated dramatic progression', 'visual resolution'],
    optionalContent: ['supporting cast', 'symbolic motif object', 'motivated dialogue'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['wide establishing shot', 'medium tracking shot', 'intimate emotional close-up', 'symbolic detail insert'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'continuous', 't2v'],
    },
    continuityRequirements: [
      'Character DNA, wardrobe, time-of-day lighting direction, and weather continuity within scenes',
      '180-degree spatial axis and eyeline consistency across cuts',
    ],
    cameraAndLightingConventions: [
      'Motivated cinematic key-to-fill contrast, atmospheric depth, and intentional shot scale progression',
      'Exactly one deliberate camera movement per clip',
    ],
    audioPolicy: {
      mode: 'ambient_narrative',
      primaryFoley: 'Rich spatial room tone, weather/environment ambience, footsteps, and motivated diegetic foley',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['unmixed per-shot background music seams across multi-shot timelines'],
    },
    promptRequirements: [
      'Ground subject identity, environment mood, motivated light source, and single clear action arc',
    ],
    negativeConstraints: [
      'No conflicting camera movements in one shot',
      'No abrupt visual medium/style drift across scenes',
    ],
    qualityWeights: {
      contentFidelity: 25,
      configurationValidity: 16,
      continuity: 23,
      modelSuitability: 16,
      executionReliability: 11,
      costEfficiency: 9,
    },
    blockingDefects: ['identity_drift', 'unexpected_internal_cut', 'actor_duplication'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Preserve hero reference anchors and rewrite shot action/lighting affirmatively',
  },

  action: {
    id: 'action',
    label: 'Action, Chase & Kinetic Choreography',
    aliases: [
      'action',
      'chase',
      'martial arts',
      'combat',
      'stunt',
      'cyberpunk action',
      'fight scene',
      'parkour',
      'hanh dong',
      'ruot duoi',
      'vo thuat',
      'chien dau',
      'kich tinh hanh dong',
    ],
    defaultStoryStructure: 'three_act',
    narrativeStructure: 'Tactical standoff/launch -> kinetic momentum & obstacle confrontation -> decisive impact & hero landing',
    requiredContent: ['clear spatial geography', 'directional kinetic vector', 'decisive impact/payoff pose'],
    optionalContent: ['antagonist', 'vehicle/weapon prop', 'environmental debris interaction'],
    pacingPolicy: {
      minShotSec: 3,
      typicalShotSec: 5,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['low-angle hero tracking', 'lateral pursuit pan', 'impact medium-close', 'wide geography anchor'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['continuous', 'reference', 'keyframe_i2v'],
    },
    continuityRequirements: [
      'Consistent screen-direction motion vector (left-to-right or right-to-left) across chase cuts',
      'Hero and opponent costume/prop distinction without identity swapping',
    ],
    cameraAndLightingConventions: [
      'High-contrast directional rim lighting separating fast-moving silhouettes from background',
      'Single committed tracking or pan vector per shot',
    ],
    audioPolicy: {
      mode: 'ambient_narrative',
      primaryFoley: 'Punchy kinetic impacts, engine/wind rush, footstep traction, and environmental debris foley',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['per-clip mismatched music restarts'],
    },
    promptRequirements: [
      'Limit each clip to 1-2 clean choreography beats with explicit motion direction and final pose',
    ],
    negativeConstraints: [
      'No 5-move fight choreography crammed into 4 seconds',
      'No screen-direction axis reversals mid-chase',
    ],
    qualityWeights: {
      contentFidelity: 24,
      configurationValidity: 16,
      continuity: 23,
      modelSuitability: 17,
      executionReliability: 12,
      costEfficiency: 8,
    },
    blockingDefects: ['actor_duplication', 'identity_drift', 'incomplete_action'],
    repairableDefects: ['camera_discontinuity', 'duration_insufficient'],
    selectiveRepairStrategy: 'Split overloaded choreography into atomic strike/chase beats and quarantine poisoned last-frame chains',
  },

  adventure_fantasy: {
    id: 'adventure_fantasy',
    label: 'Adventure, Sci-Fi & Fantasy Worldbuilding',
    aliases: [
      'adventure_fantasy',
      'adventure',
      'fantasy',
      'sci-fi',
      'mythical',
      'magical',
      'epic quest',
      'worldbuilding',
      'phieu luu',
      'gia tuong',
      'phep thuat',
      'than thoai',
      'khoa hoc vien tuong',
      'kham pha the gioi',
    ],
    defaultStoryStructure: 'hero_journey',
    narrativeStructure: 'Threshold departure -> wondrous/perilous realm traversal -> artifact/magic revelation & transformation',
    requiredContent: ['distinctive speculative world rules', 'hero silhouette/costume anchor', 'wonder or discovery payoff'],
    optionalContent: ['creature companion', 'magical artifact glow', 'portal transition'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['epic scale wide vista', 'over-the-shoulder realm reveal', 'artifact close-up', 'hero low-angle push-in'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'interpolation', 't2v'],
    },
    continuityRequirements: [
      'World palette, architectural motifs, and hero gear/relic consistency across realms',
      'Consistent light emission color from magical or sci-fi props',
    ],
    cameraAndLightingConventions: [
      'Volumetric atmospheric perspective, motivated bioluminescent/golden/celestial key light',
      'Sweeping single-axis crane or dolly reveal',
    ],
    audioPolicy: {
      mode: 'ambient_narrative',
      primaryFoley: 'Expansive environmental wind, cavern/forest resonance, footsteps, and subtle diegetic energy/material hum',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['abrupt per-clip BGM cuts'],
    },
    promptRequirements: [
      'Anchor speculative world scale, medium style, and hero costume details concretely',
    ],
    negativeConstraints: [
      'No modern anachronistic clutter leaking into fantasy worlds',
      'No medium drift from stylized fantasy to flat snapshot lighting',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 15,
      continuity: 22,
      modelSuitability: 17,
      executionReliability: 11,
      costEfficiency: 9,
    },
    blockingDefects: ['identity_drift', 'unexpected_internal_cut'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Reinforce world/medium style lock on anchor t2i and maintain hero reference wiring',
  },

  horror: {
    id: 'horror',
    label: 'Horror, Suspense & Atmospheric Dread',
    aliases: [
      'horror',
      'thriller',
      'suspense',
      'creepy',
      'haunted',
      'ghost',
      'supernatural dread',
      'kinh di',
      'ma quai',
      'am anh',
      'rung ron',
      'giat gan',
    ],
    defaultStoryStructure: 'twist',
    narrativeStructure: 'Uneasy quiet space -> subtle uncanny anomaly -> escalating dread/approach -> chilling reveal or freeze',
    requiredContent: ['claustrophobic or eerie spatial anchor', 'controlled shadow/negative space', 'suspense payoff'],
    optionalContent: ['protagonist witness', 'flickering practical light', 'uncanny silhouette'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 7,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: false,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['off-center negative-space wide', 'slow creeping hallway push-in', 'tight fearful eyes close-up'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'continuous', 'reference'],
    },
    continuityRequirements: [
      'Low-key lighting level, practical light source position, and protagonist wardrobe preserved',
      'Threat spatial distance progresses believably without accidental comedic teleportation',
    ],
    cameraAndLightingConventions: [
      'Chiaroscuro low-key practical lighting with readable subject rim so dark frames never collapse to pure black',
      'Slow deliberate creeping push-in or locked-off stillness',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Tense room tone silence, floorboards creaking, shallow breath, distant wind or metallic hum',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['upbeat music', 'unmixed per-clip soundtrack'],
    },
    promptRequirements: [
      'Specify a readable rim/practical light source so shadows stay atmospheric rather than blank black frames',
    ],
    negativeConstraints: [
      'No accidental bright flat sitcom lighting',
      'No completely black unlit frames that fail technical luminance QC',
    ],
    qualityWeights: {
      contentFidelity: 25,
      configurationValidity: 16,
      continuity: 23,
      modelSuitability: 16,
      executionReliability: 12,
      costEfficiency: 8,
    },
    blockingDefects: ['identity_drift', 'unexpected_internal_cut'],
    repairableDefects: ['camera_discontinuity', 'audio_mismatch'],
    selectiveRepairStrategy: 'Add explicit practical rim light to cure underexposed dark frames while preserving low-key dread',
  },

  romance_emotional: {
    id: 'romance_emotional',
    label: 'Romance & Emotional Human Drama',
    aliases: [
      'romance_emotional',
      'romance',
      'romantic',
      'emotional',
      'love story',
      'heartwarming',
      'melodrama',
      'reunion',
      'lang man',
      'tinh cam',
      'xuc dong',
      'tinh yeu',
      'chua lanh',
      'am ap tinh than',
    ],
    defaultStoryStructure: 'three_act',
    narrativeStructure: 'Emotional distance or longing -> shared vulnerable moment/gesture -> tender connection & lingering hold',
    requiredContent: ['consistent character pair/lead identity', 'intimate emotional micro-acting', 'motivated mood lighting'],
    optionalContent: ['symbolic keepsake object', 'weather shift (rain to golden hour)', 'quiet spoken line'],
    pacingPolicy: {
      minShotSec: 5,
      typicalShotSec: 7,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['shallow-DOF intimate close-up', 'over-the-shoulder shared gaze', 'warm golden-hour two-shot'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v'],
    },
    continuityRequirements: [
      'Strict facial features, hair, wardrobe color, and eyeline connection between leads',
      'Consistent warm/cool emotional color temperature within each scene',
    ],
    cameraAndLightingConventions: [
      'Soft wrap-around key light, gentle backlight rim, shallow depth of field isolating eyes and hands',
      'Slow gentle dolly or static intimate framing',
    ],
    audioPolicy: {
      mode: 'dialogue_plus_room_tone',
      primaryFoley: 'Soft fabric rustle, gentle breathing, rain/breeze ambience, and quiet natural dialogue',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['per-clip jarring music cuts'],
    },
    promptRequirements: [
      'Focus on subtle micro-expressions, eye contact, and gentle tactile gestures rather than rushed movement',
    ],
    negativeConstraints: [
      'No exaggerated slapstick motion',
      'No character face/wardrobe swapping between two leads',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 15,
      continuity: 25,
      modelSuitability: 15,
      executionReliability: 11,
      costEfficiency: 8,
    },
    blockingDefects: ['identity_drift', 'actor_duplication'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Bind dedicated reference anchors per lead character and hold final emotional gaze',
  },

  dialogue: {
    id: 'dialogue',
    label: 'Dialogue, Conversation & Lip-Sync Scene',
    aliases: [
      'dialogue',
      'conversation',
      'interview',
      'talking scene',
      'shot reverse shot',
      'lip sync',
      'lip-sync',
      'monologue',
      'hoi thoai',
      'doi thoai',
      'tro chuyen',
      'loi thoai',
      'phong van',
    ],
    defaultStoryStructure: 'linear',
    narrativeStructure: 'Spatial two-shot/speaker setup -> alternating speaking turns with listener reactions -> conversational resolution',
    requiredContent: ['clear active speaker designation per shot', '180-degree eyeline discipline', 'natural speech pacing'],
    optionalContent: ['over-the-shoulder listener foreground', 'tabletop props', 'reaction cutaway'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['establishing two-shot', 'over-the-shoulder medium-close', 'single speaker close-up'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v'],
    },
    continuityRequirements: [
      'Strict 180-degree camera axis: Speaker A looks right-to-left, Speaker B looks left-to-right consistently',
      'Exact voice, facial identity, and outfit preservation across alternating cuts',
    ],
    cameraAndLightingConventions: [
      'Balanced conversational key/fill lighting matching across shot-reverse-shot pairs',
      'Steady locked-off or ultra-subtle push-in framing so lip sync remains crisp',
    ],
    audioPolicy: {
      mode: 'dialogue_plus_room_tone',
      primaryFoley: 'Clean spoken dialogue synced to the designated active speaker plus consistent room tone',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['background music drowning speech', 'simultaneous overlapping speakers in one clip'],
    },
    promptRequirements: [
      'Explicitly state WHO speaks the exact line and keep non-speaking listener mouth closed/reacting naturally',
      'Fit spoken word count naturally within clip duration (~2-2.5 words/sec)',
    ],
    negativeConstraints: [
      'Never pair silent/ASMR constraints with spoken lip-sync lines',
      'No 180-degree eyeline axis flips between A/B cuts',
    ],
    qualityWeights: {
      contentFidelity: 27,
      configurationValidity: 16,
      continuity: 24,
      modelSuitability: 15,
      executionReliability: 10,
      costEfficiency: 8,
    },
    blockingDefects: ['identity_drift', 'actor_duplication', 'audio_mismatch', 'camera_discontinuity'],
    repairableDefects: ['duration_insufficient', 'incomplete_action'],
    selectiveRepairStrategy: 'Increase clip duration or split long lines so speech finishes cleanly with room-tone tail',
  },

  educational: {
    id: 'educational',
    label: 'Educational & Visual Explainer',
    aliases: [
      'educational',
      'explainer',
      'science explainer',
      'history lesson',
      'visual lesson',
      'stem',
      'giao duc',
      'kien thuc',
      'giai thich khoa hoc',
      'bai giang',
      'pho bien kien thuc',
    ],
    defaultStoryStructure: 'linear',
    narrativeStructure: 'Core question/phenomenon hook -> clear visual mechanism breakdown -> memorable takeaway illustration',
    requiredContent: ['clear visual concept subject', 'accurate causal mechanism progression', 'uncluttered educational focus'],
    optionalContent: ['host presenter', 'cross-section visual model', 'scale comparison'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['clean subject overview', 'macro mechanism demonstration', 'clear side-profile process diagram view'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 't2v', 'reference'],
    },
    continuityRequirements: [
      'Consistent visual style, color-coding of physical parts, and factual accuracy across shots',
    ],
    cameraAndLightingConventions: [
      'High-clarity neutral studio or natural lighting with zero visual clutter',
      'Smooth deliberate zoom/push-in guiding viewer attention to the active mechanism',
    ],
    audioPolicy: {
      mode: 'ambient_narrative',
      primaryFoley: 'Subtle clean physical phenomenon foley and quiet studio ambience',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['loud distracting music beds'],
    },
    promptRequirements: [
      'Illustrate concepts purely through physical visuals rather than relying on garbled AI-rendered text labels',
    ],
    negativeConstraints: [
      'Avoid requesting dense baked-in text paragraphs inside generated video frames',
      'No scientifically contradictory physical transitions',
    ],
    qualityWeights: {
      contentFidelity: 27,
      configurationValidity: 16,
      continuity: 20,
      modelSuitability: 15,
      executionReliability: 12,
      costEfficiency: 10,
    },
    blockingDefects: ['unexpected_text', 'state_teleportation', 'incomplete_action'],
    repairableDefects: ['camera_discontinuity', 'duration_insufficient'],
    selectiveRepairStrategy: 'Replace unreadable baked-in text expectations with clear physical visual demonstrations',
  },

  product_commercial: {
    id: 'product_commercial',
    label: 'Product Commercial & Brand TVC',
    aliases: [
      'product_commercial',
      'commercial',
      'tvc',
      'advertisement',
      'brand ad',
      'promo',
      'luxury product',
      'hero product',
      'quang cao',
      'tvc quang cao',
      'quang cao san pham',
      'gioi thieu thuong hieu',
    ],
    defaultStoryStructure: 'three_act',
    narrativeStructure: 'Aspirational sensory hook -> hero product sculptural reveal & material interplay -> iconic brand packshot hold',
    requiredContent: ['locked hero product silhouette/material/color', 'sensory benefit visual', 'clean hero packshot finale'],
    optionalContent: ['lifestyle talent', 'liquid/light/botanical accent elements'],
    pacingPolicy: {
      minShotSec: 3,
      typicalShotSec: 5,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'stylized_montage',
    typicalShotTypes: ['macro material highlight', ' turntable/orbital product glide', 'lifestyle interaction medium', 'centered packshot hold'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'interpolation'],
    },
    continuityRequirements: [
      'Exact product bottle/chassis geometry, material finish, and colorway locked via shared reference anchor',
    ],
    cameraAndLightingConventions: [
      'Sculpted commercial rim lighting, controlled specular highlights on glass/metal, clean negative space',
      'Smooth motorized-feel single-axis dolly or orbit',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Crisp luxury tactile foley (cap click, mist spray, ice clink, pour fizz, satin rustle)',
      allowsBackgroundMusic: true,
      allowsVoiceover: true,
      forbiddenAudio: ['per-shot disjointed music restarts on multi-shot timelines'],
    },
    promptRequirements: [
      'Lock product material, shape, and color identically to reference anchor in every shot',
      'End packshot with steady 1s settled hold',
    ],
    negativeConstraints: [
      'No deformed product geometry or hallucinated garbled brand typography',
      'No cluttered distracting backgrounds behind hero packshot',
    ],
    qualityWeights: {
      contentFidelity: 28,
      configurationValidity: 16,
      continuity: 23,
      modelSuitability: 16,
      executionReliability: 10,
      costEfficiency: 7,
    },
    blockingDefects: ['identity_drift', 'unexpected_text'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Route every product appearance through shared hero reference anchor and clean studio start keyframe',
  },

  product_demonstration: {
    id: 'product_demonstration',
    label: 'Product Demonstration & Hands-On Feature Walkthrough',
    aliases: [
      'product_demonstration',
      'product demo',
      'unboxing',
      'feature demo',
      'hands-on review',
      'gadget walkthrough',
      'demo san pham',
      'trai nghiem san pham',
      'huong dan su dung san pham',
      'mo hop',
      'review san pham',
    ],
    defaultStoryStructure: 'linear',
    narrativeStructure: 'Problem/context setup -> hands-on physical operation of product feature -> clear real-world result proof',
    requiredContent: ['exact product form factor', 'honest physical interaction step', 'visible functional result'],
    optionalContent: ['user hands/presenter', 'before-use vs after-use comparison'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 8,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['hands-on 45-degree tabletop medium', 'button/mechanism macro insert', 'result proof shot'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'continuous'],
    },
    continuityRequirements: [
      'Product proportions, ports/buttons, color, and hand grip consistent across operation shots',
      'Causal link between operating the product and observing its physical effect',
    ],
    cameraAndLightingConventions: [
      'True-to-color daylight-balanced lighting that accurately renders product finish',
      'Unobstructed framing showing both control interaction and functional output',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Authentic switch clicks, motor/airflow hum, unboxing texture, and contact foley',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['unrelated cooking audio', 'per-shot BGM clashes'],
    },
    promptRequirements: [
      'Describe exact physical grip, control actuation, and immediate visible response',
    ],
    negativeConstraints: [
      'No physically impossible levitating parts unless explicitly stylized',
      'No morphing product dimensions mid-operation',
    ],
    qualityWeights: {
      contentFidelity: 27,
      configurationValidity: 17,
      continuity: 23,
      modelSuitability: 14,
      executionReliability: 11,
      costEfficiency: 8,
    },
    blockingDefects: ['identity_drift', 'state_teleportation', 'incomplete_action'],
    repairableDefects: ['camera_discontinuity', 'start_keyframe_placement_error'],
    selectiveRepairStrategy: 'Lock product reference image and repair hand/product starting pose on upstream t2i keyframe',
  },

  before_after: {
    id: 'before_after',
    label: 'Before & After Transformation Reveal',
    aliases: [
      'before_after',
      'before and after',
      'before/after',
      'makeover',
      'restoration',
      'cleaning transformation',
      'truoc va sau',
      'bien doi truoc sau',
      'lot xac',
      'phuc hoi do cu',
    ],
    defaultStoryStructure: 'linear',
    narrativeStructure: 'Locked-camera "Before" degraded/initial state -> active transformation/restoration stage(s) -> matched-framing "After" reveal',
    requiredContent: ['unmistakable initial Before state', 'credible transformation bridge', 'matched-camera After payoff'],
    optionalContent: ['cleaning/restoration tools in action', 'final detail close-up'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['locked-architecture wide Before', 'active restoration medium-close', 'matched-angle wide After reveal'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['interpolation', 'keyframe_i2v', 'continuous'],
    },
    continuityRequirements: [
      'Underlying spatial geometry, camera focal length, and perspective locked between Before and After frames',
      'Transformation progresses strictly from worn/messy -> clean/restored without backward regression',
    ],
    cameraAndLightingConventions: [
      'Identical camera vantage point on Before and After anchors for maximum visual contrast',
      'Lighting upgrades naturally from flat/worn to warm inviting reveal while preserving room geometry',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Scrubbing, sanding, spray, polish, or structural placement foley matched to visible work',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['kitchen cooking sounds on non-food restorations'],
    },
    promptRequirements: [
      'Use explicit startFrame (Before) and endFrame (After) with identical camera geometry for morph/reveal shots',
    ],
    negativeConstraints: [
      'Never pre-render the clean After state inside the Before keyframe',
      'No room-architecture warps when transitioning Before -> After',
    ],
    qualityWeights: {
      contentFidelity: 27,
      configurationValidity: 18,
      continuity: 24,
      modelSuitability: 14,
      executionReliability: 10,
      costEfficiency: 7,
    },
    blockingDefects: ['premature_completion', 'temporal_reversal', 'camera_discontinuity'],
    repairableDefects: ['incomplete_action', 'start_keyframe_placement_error'],
    selectiveRepairStrategy: 'Repair start/end keyframe t2i pairs directly so Before and After geometry align cleanly',
  },

  construction_renovation: {
    id: 'construction_renovation',
    label: 'Construction, Architecture & Room Renovation',
    aliases: [
      'construction_renovation',
      'renovation',
      'construction',
      'remodel',
      'interior build',
      'architectural timelapse',
      'room makeover',
      'cai tao',
      'xay dung',
      'sua nha',
      'cai tao phong',
      'thi cong noi that',
      'kien truc xay dung',
    ],
    defaultStoryStructure: 'process_asmr',
    narrativeStructure: 'Bare/demolished shell -> structural framing & surface finishing -> fixture/furniture installation -> finished architectural showcase',
    requiredContent: ['fixed room/site architectural shell', 'chronological construction sequence', 'completed space reveal'],
    optionalContent: ['builders/craftspeople', 'time-lapse light sweep', 'architectural detail pan'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'strict_atomic_physical',
    typicalShotTypes: ['locked corner wide architectural frame', 'surface installation medium', 'finished interior slow push-in'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['interpolation', 'keyframe_i2v', 'continuous'],
    },
    continuityRequirements: [
      'Window positions, wall proportions, ceiling height, and structural columns remain fixed across build stages',
      'Strict structural order: shell -> flooring/paint -> cabinetry/fixtures -> decor (never furniture before floor)',
    ],
    cameraAndLightingConventions: [
      'Wide architectural lens without fisheye distortion, anchored camera corner across build stages',
      'Natural window daylight transitioning cleanly to warm interior architectural fixtures at completion',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Authentic construction & interior craft foley (drill, timber set, trowel, paint roller, quiet finished room tone)',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['kitchen cooking sizzle', 'jarring per-clip music cuts'],
    },
    promptRequirements: [
      'Lock room dimensions, window placement, and exact build stage state at start and end of every clip',
    ],
    negativeConstraints: [
      'No finished furniture appearing before walls and flooring are installed',
      'No shifting window or door locations across renovation stages',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 18,
      continuity: 25,
      modelSuitability: 14,
      executionReliability: 10,
      costEfficiency: 7,
    },
    blockingDefects: ['premature_completion', 'temporal_reversal', 'state_teleportation'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Enforce monotonic construction stage order via paired keyframe_i2v / interpolation anchors',
  },

  documentary: {
    id: 'documentary',
    label: 'Documentary, Wildlife & Observational Reportage',
    aliases: [
      'documentary',
      'docuseries',
      'wildlife documentary',
      'nature doc',
      'reportage',
      'observational',
      'phim tai lieu',
      'tai lieu',
      'phong su',
      'kham pha thien nhien',
      'the gioi dong vat',
    ],
    defaultStoryStructure: 'linear',
    narrativeStructure: 'Authentic habitat/environment context -> observational behavior & detail study -> reflective closing image',
    requiredContent: ['authentic non-staged subject behavior', 'credible ecological/cultural environment', 'observational camera honesty'],
    optionalContent: ['archival/macro detail cutaway', 'environmental weather transition'],
    pacingPolicy: {
      minShotSec: 5,
      typicalShotSec: 7,
      maxShotSec: 12,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['telephoto observational medium', 'environmental wide landscape', 'macro natural detail'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['t2v', 'keyframe_i2v', 'reference'],
    },
    continuityRequirements: [
      'Biome flora, weather, time of day, and animal/subject markings consistent across cutaways',
    ],
    cameraAndLightingConventions: [
      'Uncontrived natural available light (golden hour, overcast canopy, practical ambient)',
      'Patient telephoto observation or steady slow pan',
    ],
    audioPolicy: {
      mode: 'ambient_narrative',
      primaryFoley: 'Authentic field recording ambience (wind, birdsong, water, footsteps, natural vocalizations)',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['synthetic arcade SFX', 'per-clip pop music'],
    },
    promptRequirements: [
      'Specify authentic biome/location details, natural lens perspective, and unforced real-world motion',
    ],
    negativeConstraints: [
      'No cartoonish physics or artificial studio rim lighting in wildlife/observational scenes',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 15,
      continuity: 21,
      modelSuitability: 16,
      executionReliability: 12,
      costEfficiency: 10,
    },
    blockingDefects: ['identity_drift', 'unexpected_internal_cut'],
    repairableDefects: ['camera_discontinuity', 'audio_mismatch'],
    selectiveRepairStrategy: 'Rewrite prompts toward grounded observational realism and consistent habitat lighting',
  },

  music_video: {
    id: 'music_video',
    label: 'Music Video & Rhythmic Visual Performance',
    aliases: [
      'music_video',
      'music video',
      'mv',
      'performance video',
      'lyric visual',
      'beat montage',
      'mv ca nhac',
      'video ca nhac',
      'am nhac',
    ],
    defaultStoryStructure: 'three_act',
    narrativeStructure: 'Iconic visual motif intro -> verse/chorus performance & thematic visual escalation -> signature closing tableau',
    requiredContent: ['artist/protagonist visual persona lock', 'cohesive color palette & lighting motif', 'rhythmic visual energy'],
    optionalContent: ['performance location alternation', 'choreographed movement', 'symbolic visual metaphor'],
    pacingPolicy: {
      minShotSec: 3,
      typicalShotSec: 4,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'stylized_montage',
    typicalShotTypes: ['low-angle performance hero', 'stylized silhouette wide', 'kinetic dolly/orbit portrait', 'symbolic macro insert'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'interpolation'],
    },
    continuityRequirements: [
      'Artist face, hair, and iconic wardrobe color palette locked via shared reference anchor across cutaways',
    ],
    cameraAndLightingConventions: [
      'Bold stylized concert/neon/theatrical lighting with cohesive color contrast',
      'Dynamic single-vector camera glide or dramatic slow-motion feel',
    ],
    audioPolicy: {
      mode: 'music_or_stylized',
      primaryFoley: 'Subtle ambient room/stage texture ready for master audio stem sync (avoid conflicting per-clip random melodies)',
      allowsBackgroundMusic: true,
      allowsVoiceover: false,
      forbiddenAudio: ['clashing random melodies generated differently on every individual 4s clip'],
    },
    promptRequirements: [
      'Keep artist identity locked and keep multi-clip audio cohesive (prefer master stem or unified ambient bed)',
    ],
    negativeConstraints: [
      'No disjointed random music genres colliding across consecutive 4s clips',
      'No artist wardrobe drift within the same performance set',
    ],
    qualityWeights: {
      contentFidelity: 24,
      configurationValidity: 15,
      continuity: 22,
      modelSuitability: 18,
      executionReliability: 11,
      costEfficiency: 10,
    },
    blockingDefects: ['identity_drift', 'actor_duplication'],
    repairableDefects: ['camera_discontinuity', 'audio_mismatch'],
    selectiveRepairStrategy: 'Anchor artist identity via reference image and unify audio/lighting palette across cuts',
  },

  short_form_social: {
    id: 'short_form_social',
    label: 'Short-Form Social (TikTok / Reels / Shorts)',
    aliases: [
      'short_form_social',
      'tiktok',
      'reels',
      'youtube shorts',
      'shorts',
      'vertical video',
      'viral short',
      'video ngan tiktok',
      'clip ngan',
      'video doc',
      'xu huong',
    ],
    defaultStoryStructure: 'twist',
    narrativeStructure: 'Immediate 0-2s visual hook -> brisk high-clarity progression -> satisfying payoff or loopable ending',
    requiredContent: ['instant first-frame visual hook', 'mobile-readable 9:16 subject framing', 'clear payoff beat'],
    optionalContent: ['expressive mascot/creator', 'satisfying reveal'],
    pacingPolicy: {
      minShotSec: 3,
      typicalShotSec: 5,
      maxShotSec: 8,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['vertical 9:16 center-weighted medium-close', 'punchy hook close-up', 'payoff reveal'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'reference', 'continuous'],
    },
    continuityRequirements: [
      'Subject stays centered within vertical 9:16 safe zone without edge cropping',
      'Character/prop color locks preserved across fast cuts',
    ],
    cameraAndLightingConventions: [
      'High-contrast mobile-first clarity with clean background separation',
      'Immediate visual readability in the first 0.5 seconds',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Crisp immediate diegetic hook SFX and clean tactile/ambient sound',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['muddy per-clip competing background music'],
    },
    promptRequirements: [
      'Compose specifically for vertical mobile readability with zero dead lead-in frames',
    ],
    negativeConstraints: [
      'No tiny distant subjects lost in ultra-wide framing on 9:16 screens',
      'No garbled AI-baked social UI watermarks or fake captions',
    ],
    qualityWeights: {
      contentFidelity: 25,
      configurationValidity: 16,
      continuity: 20,
      modelSuitability: 16,
      executionReliability: 12,
      costEfficiency: 11,
    },
    blockingDefects: ['unexpected_text', 'identity_drift', 'incomplete_action'],
    repairableDefects: ['camera_discontinuity', 'duration_insufficient'],
    selectiveRepairStrategy: 'Tighten framing on upstream hook keyframe and strip baked-in UI/text artifacts',
  },

  episodic_series: {
    id: 'episodic_series',
    label: 'Episodic Series & Multi-Episode IP',
    aliases: [
      'episodic_series',
      'episodic',
      'series',
      'episode',
      'multi-episode',
      'season',
      'web series',
      'tap phim',
      'phim dai tap',
      'chuoi tap',
      'bo phim nhieu tap',
    ],
    defaultStoryStructure: 'three_act',
    narrativeStructure: 'Recurring IP canon hook -> episode-specific conflict & beat progression -> episode resolution + series hook',
    requiredContent: ['locked Story DNA / Film Bible cast canon', 'episode-specific variable plot', 'cross-episode visual bible consistency'],
    optionalContent: ['recurring home-base location', 'cliffhanger tag'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: ['recurring world establishing shot', 'character anchor medium', 'dramatic close-up', 'cliffhanger hold'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['reference', 'keyframe_i2v', 'continuous'],
    },
    continuityRequirements: [
      'Immutable Character DNA, signature wardrobe, and visual medium across all episodes via Film Bible & Story DNA locks',
      'Causal updates to dependent fields whenever episode setting or objects vary',
    ],
    cameraAndLightingConventions: [
      'Signature series visual language, aspect ratio, and color grade maintained episode to episode',
    ],
    audioPolicy: {
      mode: 'dialogue_plus_room_tone',
      primaryFoley: 'Consistent character voice profile, world ambience, and motivated scene foley',
      allowsBackgroundMusic: false,
      allowsVoiceover: true,
      forbiddenAudio: ['inconsistent per-shot music snippets'],
    },
    promptRequirements: [
      'Embed full Film Bible Character DNA and series medium lock in every episode anchor',
    ],
    negativeConstraints: [
      'Never mutate locked Story DNA / Creative Brief canon fields across episodes without user override',
    ],
    qualityWeights: {
      contentFidelity: 26,
      configurationValidity: 16,
      continuity: 26,
      modelSuitability: 14,
      executionReliability: 10,
      costEfficiency: 8,
    },
    blockingDefects: ['identity_drift', 'actor_duplication'],
    repairableDefects: ['camera_discontinuity', 'incomplete_action'],
    selectiveRepairStrategy: 'Re-bind Film Bible reference anchors and enforce CreativeBriefLock canon across episode nodes',
  },

  reality_drama: {
    id: 'reality_drama',
    label: 'Vietnamese Reality Drama & Karma Shorts (12-Scene 9:16)',
    aliases: [
      'reality_drama',
      'reality drama',
      'namdrama',
      'nam drama',
      'karma drama',
      'moral drama',
      'dramatic reality drama',
      'drama 12 canh',
      'drama doi thuong',
      'drama nhan qua',
      'drama dao ly',
      'phim drama 9:16',
      'lat keo dao ly',
      'phim dao ly',
    ],
    defaultStoryStructure: 'twist',
    narrativeStructure:
      '3-Act 12-Scene Karma Arc (9:16 vertical): Act 1 Mồi Lửa (S01 calm anchor -> S02 true inciting hook -> S03 entitlement friction -> S04 dignified boundary) -> Act 2 Leo Thang (S05 smug defiance -> S06 confrontation -> S07 shameless denial -> S08 peak provocation) -> Act 3 Lật Kèo & Đạo Lý (S09 3rd-party pivot -> S10 decisive proof/status/empathy reversal -> S11 collapse or awakening -> S12 direct-to-camera two-clause comma-antithesis moral maxim)',
    requiredContent: [
      'fixed 3-character cast (P protagonist / A antagonist / C witness-catalyst-enforcer, <=3 Flow reference anchors)',
      'Film Bible entityId-locked face, accurate age, hair, and Zero-Trademark wardrobe DNA per character (never fallback to Protagonist costume; never default children/elders to age 30)',
      'authentic 1st-person Vietnamese spoken dialogue (1 speaker/shot, 12-16 words, zero digits spelled out in Vietnamese words, closed-mouth silent listeners)',
      '3-act 12-scene karma reversal payoff ending with a direct-to-camera two-clause comma-antithesis moral maxim in S12',
    ],
    optionalContent: [
      'single concrete proof prop (smartphone CCTV clip, printed bank statement, or paper deed — never slash/hoặc choices)',
      'hidden-status authority reveal (chairman/boss/officer)',
      'bystander social jury reaction beat',
    ],
    pacingPolicy: {
      minShotSec: 6,
      typicalShotSec: 8,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: false,
      allowsSurrealTransition: false,
    },
    actionComplexityPolicy: 'standard_narrative',
    typicalShotTypes: [
      '9:16 vertical eye-level medium setup (50mm)',
      'over-the-shoulder medium close-up confrontation (85mm)',
      'three-person wide-medium pivot (35mm)',
      'intimate emotional close-up reaction & direct-to-camera S12 maxim (50mm/85mm)',
    ],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana 2',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['keyframe_i2v', 'reference', 'continuous'],
    },
    continuityRequirements: [
      'Lock all 3 recurring characters (P/A/C) in Film Bible by entityId with explicit age, face, hair, regional voice accent, and Zero-Trademark wardrobe DNA so speakers never fall back to Protagonist costume or default age 30',
      'Respect Google Flow <=3 reference cap per shot and i2v Start XOR Ref rule; use keyframe_i2v for 3-character blocking/unbranded sets, reference (1-2 Hero Refs) for dialogue close-ups, and videoLastFrame -> i2v (continuous) for same-space reactions',
      'Match setting and lighting accurately to scene time-of-day (interior/night/dusk practical light; never hardcode natural daylight on night or indoor scenes)',
      'Maintain 180-degree eyeline axis and locked character identity across all 12 scenes (Veo 3.1 - Lite 12x8s=96s without extend, or Omni 1.2 Flash 12x10s=120s)',
    ],
    cameraAndLightingConventions: [
      'Vertical 9:16 live-action Vietnamese cinema framing with real optical lenses (35mm, 50mm, 85mm) and at most one smooth camera move per clip',
      'Scene-accurate natural or motivated practical interior/night lighting matching exact time-of-day and location',
      'Match shot framing and acting beat to actual speaker role and emotional tone rather than rigid villain pose templates',
    ],
    audioPolicy: {
      mode: 'dialogue_plus_room_tone',
      primaryFoley:
        'Clean close-mic first-person Vietnamese spoken dialogue (1 speaker/shot, 12-16 words, consistent Northern/Southern accent per character) plus subtle diegetic room tone and street ambience only',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: [
        'per-clip background music or bass-drop stingers during multi-shot stitch',
        '3rd-person narrator voiceover inside character lip-sync',
        'overlapping simultaneous speakers',
      ],
    },
    promptRequirements: [
      'Enforce 1 speaker per shot with 12-16 words of 100% first-person Vietnamese dialogue (spell out all numbers in Vietnamese words, zero digits, never put 3rd-person stage directions inside quotes) and explicitly keep visible listeners closed-mouth',
      'Use Zero-Trademark generic visual descriptions (unbranded leather handbag, unmarked sedan, blank storefront signage) and choose ONE concrete prop/action per shot with zero "hoặc" or "/" ambiguous choices',
      'Plan Veo 3.1 - Lite 8s (cheapest 720p, 12x8s=96s, 0-2s setup / 2-6.5s speech / 6.5-8s silent reaction; never extend or 10s) OR Omni 1.2 Flash 10s (native 12x10s=120s), using Nano Banana 2 for Stage 1 Hero Refs and keeping every prompt <=1150 chars',
      'Include clean-frame hygiene on every shot: no subtitles, no captions, no on-screen text, no logos, no watermarks, no background music',
    ],
    negativeConstraints: [
      'Zero real commercial brand names, trademarks, or recognizable logos (no Chanel, Hermes, Gucci, iPhone, Mercedes, Petrolimex, Grab, etc.)',
      'No 3rd-person stage directions or character-name narrator prefixes inside spoken lip-sync quotes',
      'No ambiguous "hoặc" or "/" prop/action alternatives inside a single shot prompt',
      'No baked-in subtitles, watermarks, digits in dialogue, per-clip BGM, or wrong-character costume fallback',
    ],
    qualityWeights: {
      contentFidelity: 28,
      configurationValidity: 16,
      continuity: 25,
      modelSuitability: 14,
      executionReliability: 10,
      costEfficiency: 7,
    },
    blockingDefects: ['identity_drift', 'actor_duplication', 'audio_mismatch', 'unexpected_text'],
    repairableDefects: ['camera_discontinuity', 'duration_insufficient', 'incomplete_action'],
    selectiveRepairStrategy:
      'Lock P/A/C Character DNA + voice via Nano Banana 2 Hero Refs, rewrite any 3rd-person/brand-leaking/ambiguous dialogue shot cleanly within 12-16 Vietnamese words, and repair single failed clips in continue mode before Stitch',
  },

  loop_animation: {
    id: 'loop_animation',
    label: 'Seamless Loop & Cyclic Animation',
    aliases: [
      'loop_animation',
      'seamless loop',
      'infinite loop',
      'looping video',
      'cyclic animation',
      'lofi loop',
      'vong lap',
      'lap vo tan',
      'hoat hinh lap',
      'video lap',
    ],
    defaultStoryStructure: 'loop',
    narrativeStructure: 'Exact Anchor Frame A -> smooth cyclic motion excursion -> exact geometric & lighting return to Frame A',
    requiredContent: ['identical start and end composition state', 'cyclic periodic motion', 'locked camera & lighting'],
    optionalContent: ['ambient rain/steam/foliage cycle', 'character breathing/studying cycle'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 8,
      allowsEllipsis: false,
      allowsMontage: false,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'stylized_montage',
    typicalShotTypes: ['locked-off isometric or medium tableau', 'seamless orbital or cyclic walk frame'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['interpolation', 'keyframe_i2v'],
    },
    continuityRequirements: [
      'Final frame must match initial start frame position, pose, lighting, and camera angle seamlessly',
      'Zero irreversible state mutations (broken glass, spilled liquid) unless cyclically restored before clip end',
    ],
    cameraAndLightingConventions: [
      'Strictly locked-off camera or full 360-degree closed-cycle camera path returning to exact origin',
      'Constant ambient lighting level between frame 0 and final frame',
    ],
    audioPolicy: {
      mode: 'diegetic_foley_only',
      primaryFoley: 'Steady loop-safe ambient texture (gentle rain, fireplace crackle, soft breeze, clock tick)',
      allowsBackgroundMusic: false,
      allowsVoiceover: false,
      forbiddenAudio: ['abrupt transient audio hits at start/end boundaries'],
    },
    promptRequirements: [
      'Anchor both startImage and endImage to the identical shared keyframe for true zero-seam loops',
    ],
    negativeConstraints: [
      'No open-ended one-way camera drift that breaks the loop seam',
      'No irreversible prop displacement left unclosed at clip end',
    ],
    qualityWeights: {
      contentFidelity: 24,
      configurationValidity: 20,
      continuity: 26,
      modelSuitability: 14,
      executionReliability: 9,
      costEfficiency: 7,
    },
    blockingDefects: ['camera_discontinuity', 'incomplete_action', 'unexpected_internal_cut'],
    repairableDefects: ['audio_mismatch'],
    selectiveRepairStrategy: 'Wire shared t2i anchor into both startImage and endImage of interpolation node',
  },

  abstract_experimental: {
    id: 'abstract_experimental',
    label: 'Abstract, Surreal & Experimental Visual Art',
    aliases: [
      'abstract_experimental',
      'abstract',
      'experimental',
      'avant-garde',
      'surreal',
      'generative art',
      'fluid simulation',
      'truu tuong',
      'thu nghiem',
      'sieu thuc',
      'nghe thuat thi giac',
    ],
    defaultStoryStructure: 'loop',
    narrativeStructure: 'Tactile/chromatic form genesis -> fluid/geometric metamorphosis -> resonant visual equilibrium',
    requiredContent: ['cohesive material/color palette aesthetic', 'intentional visual motion language'],
    optionalContent: ['dreamlike metamorphosis', 'architectural light sculpture'],
    pacingPolicy: {
      minShotSec: 4,
      typicalShotSec: 6,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: true,
      allowsSurrealTransition: true,
    },
    actionComplexityPolicy: 'stylized_montage',
    typicalShotTypes: ['macro fluid/material sculpture', 'geometric architectural composition', 'seamless morph canvas'],
    modelPreferences: {
      anchorModel: '🍌 Nano Banana Pro',
      draftVideoModel: 'Omni 1.2 Flash',
      masterVideoModel: 'Veo 3.1 - Lite',
      preferredStrategies: ['interpolation', 't2v', 'keyframe_i2v'],
    },
    continuityRequirements: [
      'Intentional aesthetic palette, medium texture, and user-locked hard constraints preserved even during surreal morphs',
    ],
    cameraAndLightingConventions: [
      'Sculptural chiaroscuro, caustic refraction, or minimalist gallery lighting',
      'Smooth meditative glide or static contemplation',
    ],
    audioPolicy: {
      mode: 'music_or_stylized',
      primaryFoley: 'Subtle resonant acoustic texture, glass/water/wind harmonics matched to visual material',
      allowsBackgroundMusic: true,
      allowsVoiceover: false,
      forbiddenAudio: ['unintended kitchen/cooking foley', 'random spoken gibberish'],
    },
    promptRequirements: [
      'Describe concrete material textures, light behavior, and motion physics rather than vague buzzwords',
    ],
    negativeConstraints: [
      'No accidental human faces or watermark text appearing in pure abstract compositions',
    ],
    qualityWeights: {
      contentFidelity: 24,
      configurationValidity: 16,
      continuity: 18,
      modelSuitability: 19,
      executionReliability: 12,
      costEfficiency: 11,
    },
    blockingDefects: ['unexpected_text', 'unexpected_internal_cut'],
    repairableDefects: ['camera_discontinuity', 'audio_mismatch'],
    selectiveRepairStrategy: 'Switch to dual-keyframe interpolation or refine concrete material/lighting descriptors',
  },
};

function foldGenreText(text: string): string {
  return (text || '')
    .slice(0, 4000)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

const COOKING_CUE_RE =
  /\b(?:cook(?:ing)?|culinary|recipes?|stir[- ]?fry|wok|skillet|simmer(?:ing)?|marinat(?:e|ing)|minc(?:e|ing)|bake|baking|kitchen|dish|meal|ingredients?|lemongrass|chicken|pork|beef|soup|broth|noodles?|nau\s+pho|mon\s+pho|bat\s+pho|to\s+pho|pho\s+bo|pho\s+ga|ramen|sauce|seasoning|nau\s+an|nau\s+mon|nau\s+canh|mon\s+canh|canh\s+chua|am\s+thuc|cong\s+thuc|mon\s+an|ga\s+xao|ga\s+kho|ca\s+kho|thit\s+kho|mon\s+kho|mon\s+ham|ham\s+xuong|xao|chien|nuong|uop|luoc|nha\s+bep|can\s+bep|vao\s+bep|trong\s+bep|chao\s+gang|thot\s+go|nguyen\s+lieu|nuoc\s+sot|gia\s+vi)\b/;

const CRAFT_MANUFACTURING_CUE_RE =
  /\b(?:manufactur(?:e|ing)|origami|paper[- ]?fold(?:ing)?|fold(?:ing)?\s+(?:a\s+|an\s+|the\s+)?(?:crisp\s+|white\s+|red\s+|square\s+)?paper|woodwork(?:ing)?|pottery|ceramics?|leathercraft|metalwork(?:ing)?|machin(?:e|ing)|cnc|lathe|weld(?:ing)?|3d[- ]?print(?:ing)?|handcraft(?:ed)?|artisan|carpentry|assembl(?:e|y|ing)|quy\s+trinh\s+san\s+xuat|che\s+tac|gap\s+giay|hac\s+giay|thu\s+cong|lam\s+gom|gom\s+su|nghe\s+moc|gia\s+cong|lap\s+rap|det\s+vai|dan\s+len)\b/;

const ASMR_CUE_RE =
  /\b(?:asmr|tingles?|binaural|whisper(?:ing)?|soap\s+cut(?:ting)?|kinetic\s+sand|slime|tactile\s+sound|tea\s+ceremony|pha\s+tra|thu\s+gian\s+am\s+thanh|tieng\s+soat|tieng\s+dong\s+thu\s+gian)\b/;

interface GenreRule {
  id: GenreId;
  pattern: RegExp;
  weight: number;
}

const GENRE_SCORING_RULES: readonly GenreRule[] = [
  { id: 'loop_animation', pattern: /\b(?:seamless\s+loop|infinite\s+loop|loop(?:ing)?\s+(?:animation|video|clip)|lofi\s+loop|vong\s+lap|lap\s+vo\s+tan|video\s+lap|hoat\s+hinh\s+lap)\b/, weight: 14 },
  { id: 'before_after', pattern: /\b(?:before\s*(?:and|&|\/)\s*after|before[- ]after|truoc\s+va\s+sau|bien\s+doi\s+truoc\s+sau|makeover\s+reveal|phuc\s+hoi\s+do\s+cu)\b/, weight: 14 },
  { id: 'construction_renovation', pattern: /\b(?:renovat(?:e|ion|ing)|construction|remodel(?:ing)?|room\s+makeover|interior\s+build|cai\s+tao(?:\s+nha|\s+phong|\s+khong\s+gian)?|xay\s+dung|sua\s+nha|thi\s+cong\s+noi\s+that)\b/, weight: 13 },
  { id: 'cooking', pattern: COOKING_CUE_RE, weight: 12 },
  { id: 'process_manufacturing', pattern: CRAFT_MANUFACTURING_CUE_RE, weight: 13 },
  { id: 'asmr', pattern: ASMR_CUE_RE, weight: 12 },
  { id: 'product_demonstration', pattern: /\b(?:product\s+demo(?:nstration)?|hands[- ]on\s+demo|feature\s+walkthrough|unbox(?:ing)?|demo\s+san\s+pham|huong\s+dan\s+su\s+dung\s+san\s+pham|trai\s+nghiem\s+san\s+pham|mo\s+hop)\b/, weight: 13 },
  { id: 'product_commercial', pattern: /\b(?:product\s+commercial|commercial|tvc|brand\s+ad|advertisement|packshot|hero\s+product|quang\s+cao|tvc\s+quang\s+cao|gioi\s+thieu\s+(?:san\s+pham|thuong\s+hieu))\b/, weight: 12 },
  { id: 'tutorial_howto', pattern: /\b(?:tutorial|how[- ]to|step[- ]by[- ]step\s+guide|diy\s+guide|instructional|huong\s+dan(?:\s+cach|\s+tung\s+buoc)?|cach\s+lam|tung\s+buoc|meo\s+vat)\b/, weight: 10 },
  { id: 'everyday_chaos', pattern: /\b(?:everyday\s+chaos|chaotic|domestic\s+disaster|pet\s+chaos|mishap|escalating\s+mess|hon\s+loan|tham\s+hoa\s+doi\s+thuong|quay\s+pha|do\s+be|roi\s+tung)\b/, weight: 13 },
  { id: 'comedy', pattern: /\b(?:comedy|sitcom|skits?|slapstick|funny|humorous|parody|punchline|phim\s+hai|tieu\s+pham\s+hai|hai\s+huoc|hai\s+kich|vui\s+nhon)\b/, weight: 12 },
  { id: 'horror', pattern: /\b(?:horror|creepy|haunted|ghost(?:ly)?|supernatural\s+dread|eerie|jump\s*scare|kinh\s+di|ma\s+quai|am\s+anh|rung\s+ron)\b/, weight: 12 },
  { id: 'action', pattern: /\b(?:martial\s+arts|car\s+chase|high[- ]speed\s+chase|combat|fight\s+scene|gunfight|stunt|parkour|phim\s+hanh\s+dong|ruot\s+duoi|vo\s+thuat|chien\s+dau)\b/, weight: 12 },
  { id: 'adventure_fantasy', pattern: /\b(?:adventure|fantasy|mythical|dragon|wizard|magic(?:al)?\s+realm|epic\s+quest|sci[- ]fi\s+world|phieu\s+luu|gia\s+tuong|phep\s+thuat|than\s+thoai|khoa\s+hoc\s+vien\s+tuong)\b/, weight: 11 },
  { id: 'romance_emotional', pattern: /\b(?:romance|romantic|love\s+story|heartwarming|emotional(?:\s+reunion)?|melodrama|lang\s+man|tinh\s+cam|tinh\s+yeu|xuc\s+dong|cam\s+dong|chua\s+lanh)\b/, weight: 11 },
  { id: 'dialogue', pattern: /\b(?:dialogue\s+scene|two[- ]person\s+conversation|shot[- ]reverse[- ]shot|lip[- ]?sync|interview\s+scene|talking\s+heads|hoi\s+thoai|doi\s+thoai|canh\s+tro\s+chuyen|phong\s+van)\b/, weight: 12 },
  { id: 'educational', pattern: /\b(?:educational|science\s+explainer|explainer\s+video|history\s+lesson|visual\s+lesson|stem\s+lesson|giao\s+duc|giai\s+thich\s+khoa\s+hoc|bai\s+giang|pho\s+bien\s+kien\s+thuc)\b/, weight: 12 },
  { id: 'documentary', pattern: /\b(?:documentary|docuseries|wildlife\s+doc|nature\s+documentary|reportage|observational\s+film|phim\s+tai\s+lieu|phong\s+su|kham\s+pha\s+thien\s+nhien|the\s+gioi\s+dong\s+vat)\b/, weight: 12 },
  { id: 'music_video', pattern: /\b(?:music\s+video|\bmv\b|lyric\s+video|beat[- ]sync(?:ed)?|concert\s+performance|mv\s+ca\s+nhac|video\s+ca\s+nhac)\b/, weight: 12 },
  { id: 'episodic_series', pattern: /\b(?:episodic|multi[- ]episode|web\s+series|episode\s+\d+|season\s+\d+|tap\s+phim|phim\s+dai\s+tap|chuoi\s+tap|bo\s+phim\s+nhieu\s+tap)\b/, weight: 11 },
  {
    id: 'reality_drama',
    pattern:
      /(?:^|[^a-z0-9])(?:nam[- _]?drama|reality[- _]?drama|karma[- _]?drama|moral[- _]?drama|drama\s+12\s+(?:phan\s+)?canh|12\s+(?:phan\s+)?canh\s+(?:drama|nhan\s+qua|dao\s+ly|doi\s+thuong)|drama\s+doi\s+thuong|drama\s+nhan\s+qua|drama\s+dao\s+ly|drama\s+lat\s+keo|lat\s+keo\s+dao\s+ly|phim\s+drama\s+(?:9:16|doc|doi\s+thuong|nhan\s+qua|12\s+(?:phan\s+)?canh)|tieu\s+pham\s+(?:nhan\s+qua|dao\s+ly)|chu\s+tich\s+gia\s+ngheo)(?=$|[^a-z0-9])/,
    weight: 14,
  },
  {
    id: 'reality_drama',
    pattern:
      /\b(?:drama\s+gia\s+dinh|phim\s+ngan\s+drama|phim\s+dao\s+ly|tieu\s+pham\s+(?:drama|doi\s+thuong)|bai\s+hoc\s+dao\s+duc)\b/,
    weight: 10,
  },
  { id: 'short_form_social', pattern: /\b(?:tiktok|instagram\s+reels|\breels\b|youtube\s+shorts|viral\s+short|video\s+ngan\s+tiktok|clip\s+xu\s+huong)\b/, weight: 10 },
  { id: 'abstract_experimental', pattern: /\b(?:abstract|experimental\s+film|avant[- ]garde|surreal(?:ist)?\s+art|fluid\s+simulation|generative\s+art|truu\s+tuong|thu\s+nghiem|sieu\s+thuc)\b/, weight: 12 },
  { id: 'cinematic_story', pattern: /\b(?:cinematic|short\s+film|narrative\s+film|noir|drama|phim\s+ngan|dien\s+anh|phim\s+truyen|chinh\s+kich)\b/, weight: 8 },
];

export function listGenreProfiles(): GenreProfile[] {
  return ALL_GENRE_IDS.map((id) => GENRE_PROFILES[id]);
}

export function getGenreProfile(genreId: GenreId): GenreProfile {
  return GENRE_PROFILES[genreId];
}

export function resolveGenreProfile(input: {
  genre?: string;
  prompt?: string;
  structure?: string;
}): GenreProfile {
  const rawGenre = (typeof input?.genre === 'string' ? input.genre : '').trim();
  const normalizedGenreId = rawGenre.toLowerCase().replace(/[\s-]+/g, '_');

  // Direct exact GenreId match
  if (isGenreId(normalizedGenreId)) {
    return GENRE_PROFILES[normalizedGenreId];
  }

  const foldedGenre = foldGenreText(rawGenre);
  const foldedPrompt = foldGenreText(typeof input?.prompt === 'string' ? input.prompt : '');
  const foldedStructure = foldGenreText(typeof input?.structure === 'string' ? input.structure : '');
  const combined = `${foldedGenre} ${foldedPrompt}`.trim();

  // Check alias exact match on input.genre when provided (excluding overloaded 'process_asmr')
  if (foldedGenre && normalizedGenreId !== 'process_asmr') {
    for (const id of ALL_GENRE_IDS) {
      const profile = GENRE_PROFILES[id];
      for (const alias of profile.aliases) {
        if (foldGenreText(alias) === foldedGenre) {
          return profile;
        }
      }
    }
  }

  // Special disambiguation for `process_asmr` so non-cooking crafts/origami/tea NEVER leak into `cooking`
  const isProcessAsmrHint =
    normalizedGenreId === 'process_asmr' || foldedStructure === 'process_asmr';

  if (isProcessAsmrHint) {
    if (COOKING_CUE_RE.test(combined)) {
      return GENRE_PROFILES.cooking;
    }
    if (/\b(?:renovat|construction|remodel|cai\s+tao|xay\s+dung|sua\s+nha)\b/.test(combined)) {
      return GENRE_PROFILES.construction_renovation;
    }
    if (CRAFT_MANUFACTURING_CUE_RE.test(combined) && !ASMR_CUE_RE.test(combined)) {
      return GENRE_PROFILES.process_manufacturing;
    }
    if (ASMR_CUE_RE.test(combined)) {
      return GENRE_PROFILES.asmr;
    }
    if (CRAFT_MANUFACTURING_CUE_RE.test(combined)) {
      return GENRE_PROFILES.process_manufacturing;
    }
    // Default bare `process_asmr` without culinary cues to `asmr` (NEVER `cooking`!)
    return GENRE_PROFILES.asmr;
  }

  // Score across all 24 genres using genre hint (weighted 2x) + prompt text
  const scores = new Map<GenreId, number>();
  for (const rule of GENRE_SCORING_RULES) {
    let score = 0;
    if (foldedGenre && rule.pattern.test(foldedGenre)) {
      score += rule.weight * 2;
    }
    if (foldedPrompt && rule.pattern.test(foldedPrompt)) {
      score += rule.weight;
    }
    if (score > 0) {
      scores.set(rule.id, (scores.get(rule.id) ?? 0) + score);
    }
  }

  // Secondary alias whole-word matching if rules missed
  if (scores.size === 0 && combined) {
    for (const id of ALL_GENRE_IDS) {
      const profile = GENRE_PROFILES[id];
      for (const alias of profile.aliases) {
        const foldedAlias = foldGenreText(alias).trim();
        if (foldedAlias.length >= 3) {
          const escaped = foldedAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
          if (new RegExp(`\\b${escaped}\\b`).test(combined)) {
            scores.set(id, (scores.get(id) ?? 0) + foldedAlias.length);
          }
        }
      }
    }
  }

  // Disambiguate cooking tutorial vs non-cooking tutorial, and craft ASMR vs cooking
  if ((scores.get('cooking') ?? 0) > 0 && (scores.get('tutorial_howto') ?? 0) > 0) {
    scores.set('cooking', (scores.get('cooking') ?? 0) + 5);
  }
  if ((scores.get('process_manufacturing') ?? 0) > 0 && !COOKING_CUE_RE.test(combined)) {
    scores.delete('cooking');
  }
  if ((scores.get('asmr') ?? 0) > 0 && !COOKING_CUE_RE.test(combined)) {
    scores.delete('cooking');
  }

  let bestId: GenreId | undefined;
  let bestScore = 0;
  for (const id of ALL_GENRE_IDS) {
    const sc = scores.get(id) ?? 0;
    if (sc > bestScore) {
      bestScore = sc;
      bestId = id;
    }
  }

  if (bestId) {
    return GENRE_PROFILES[bestId];
  }

  // Fallback by StoryStructureType if provided
  if (foldedStructure === 'loop') return GENRE_PROFILES.loop_animation;
  if (foldedStructure === 'hero_journey') return GENRE_PROFILES.adventure_fantasy;
  if (foldedStructure === 'twist') return GENRE_PROFILES.comedy;

  return GENRE_PROFILES.cinematic_story;
}

export function formatGenreDirective(profile: GenreProfile): string {
  const p = profile.pacingPolicy;
  const a = profile.audioPolicy;
  const lines = [
    `# Genre Intelligence Profile: ${profile.label} (${profile.id})`,
    `- Story structure: ${profile.defaultStoryStructure} | Action complexity: ${profile.actionComplexityPolicy}`,
    `- Pacing: ${p.minShotSec}-${p.maxShotSec}s/shot (typical ${p.typicalShotSec}s) | ellipsis=${p.allowsEllipsis} | montage=${p.allowsMontage} | surreal=${p.allowsSurrealTransition}`,
    `- Preferred strategies: ${profile.modelPreferences.preferredStrategies.join(', ')}`,
    `- Audio policy (${a.mode}): ${a.primaryFoley} | BGM=${a.allowsBackgroundMusic} | VO=${a.allowsVoiceover} | Forbidden audio: ${a.forbiddenAudio.join('; ')}`,
    `- Continuity requirements: ${profile.continuityRequirements.join('; ')}`,
    `- Prompt requirements: ${profile.promptRequirements.join('; ')}`,
    `- Negative constraints: ${profile.negativeConstraints.join('; ')}`,
    `- Selective repair strategy: ${profile.selectiveRepairStrategy}`,
  ];
  return lines.join('\n');
}
