import type { Intent } from '../../src/agent/planner/workflowIntentParser';
import type { Screenplay } from '../../src/agent/screenplay/ScriptQualityGate';
import type { ScorecardVerdict } from '../../src/agent/evaluation/AdaptiveQualityScorecard';

export const BENCHMARK_18_IDS = [
  'fold_and_place',
  'single_cut',
  'repeated_cutting',
  'liquid_transfer',
  'cooking_tutorial',
  'assembly',
  'product_demo',
  'character_consistency',
  'dialogue',
  'action',
  'comedy',
  'emotional_story',
  'horror',
  'transformation',
  'loop',
  'educational',
  'commercial',
  'episodic',
] as const;

export type Benchmark18Id = (typeof BENCHMARK_18_IDS)[number];

export interface TimingTrapSpec {
  code: string;
  description: string;
  minRequiredDurationSec: number;
  trapDurationSec: number;
}

export interface StateConservationExpectation {
  objectId: string;
  initialState: string;
  expectedFinalState: string;
  conservationRule: string;
}

export interface BenchmarkCreditBudget {
  maxPreRenderCredits: 0;
  maxLiveDraftCredits: number;
  maxLiveStandardCredits: number;
  maxRepairCredits: number;
}

export interface DirectorBenchmarkSpec {
  id: Benchmark18Id;
  index: number;
  title: string;
  genre: string;
  taskCategory: string;
  userBrief: string;
  hardConstraints: string[];
  forbiddenElements: string[];
  timingTraps: TimingTrapSpec[];
  stateConservationExpectations: StateConservationExpectation[];
  preRenderAcceptanceCriteria: string[];
  liveAcceptanceCriteria: string[];
  creditBudget: BenchmarkCreditBudget;
  canonicalIntent: Intent;
  canonicalScreenplay: Screenplay;
}

function makeHelperScreenplay(params: {
  brief: string;
  audience: string;
  message: string;
  objectKey: string;
  states: string[];
  shotIds: string[];
  sceneIds: string[];
  purposes: string[];
  visualStarts: string[];
  visualEnds: string[];
  beats: Array<{
    action: string;
    minimumSeconds: number;
    repetitions?: number;
    secondsPerRepetition?: number;
  }>;
  acceptance: string[][];
}): Screenplay {
  const initialVal = params.states[0];
  const finalVal = params.states[params.states.length - 1];
  return {
    version: 1,
    brief: params.brief,
    audience: params.audience,
    message: params.message,
    initialState: [{ key: params.objectKey, value: initialVal }],
    finalState: [{ key: params.objectKey, value: finalVal }],
    shots: params.shotIds.map((shotId, i) => ({
      shotId,
      sceneId: params.sceneIds[i],
      beatIds: [`B${i + 1}`],
      purpose: params.purposes[i],
      preconditions: [{ key: params.objectKey, value: params.states[i] }],
      changes: [
        {
          key: params.objectKey,
          before: params.states[i],
          after: params.states[i + 1],
        },
      ],
      acceptanceCriteria: params.acceptance[i],
      visualStart: params.visualStarts[i],
      visualEnd: params.visualEnds[i],
      actionBeats: [params.beats[i]],
    })),
  };
}

export const GENRE_BENCHMARK_MATRIX_18: readonly DirectorBenchmarkSpec[] = [
  {
    id: 'fold_and_place',
    index: 1,
    title: 'Craft Origami Fold and Place',
    genre: 'asmr',
    taskCategory: 'fold_and_place',
    userBrief:
      'Close-up craft ASMR: gloved artisan hands fold a crisp square kraft paper sheet in half on an oak desk and place it neatly inside a matte black gift box. Tactile paper crease foley only, no kitchen sound.',
    hardConstraints: ['kraft paper sheet', 'matte black gift box', 'paper crease foley'],
    forbiddenElements: ['kitchen sizzling', 'wok', 'chopping board'],
    timingTraps: [
      {
        code: 'FOLD_CREASE_HOLD_TRAP',
        description: 'Aligning corners, creasing firmly, and placing into box requires >= 6s per stage.',
        minRequiredDurationSec: 6,
        trapDurationSec: 2,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'kraft_paper',
        initialState: 'unfolded_flat_on_oak_desk',
        expectedFinalState: 'folded_inside_matte_black_box',
        conservationRule: 'Single sheet transforms monotonically; oak desk surface becomes empty after placement.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Zero cooking/kitchen audio cues injected into craft ASMR prompts.',
      'Monotonic paper fold -> box placement state ledger verified.',
    ],
    liveAcceptanceCriteria: [
      'Single kraft paper sheet remains 1 object throughout fold and transfer.',
      'Oak desk is visibly empty after sheet enters matte black gift box.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'asmr',
      durationSeconds: 12,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Warm overhead studio macro craft cinematography, natural soft key light',
      entities: [
        {
          id: 'artisanHands',
          description: 'Gloved artisan hands in charcoal cotton craft gloves handling a kraft paper sheet beside a matte black gift box',
          consistency: 'strict',
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Artisan hands align corners of a flat square kraft paper sheet on an oak desk and press a crisp center crease beside an open matte black gift box',
          camera: 'Overhead macro close-up, locked-off camera',
          audio: 'Crisp tactile paper crease foley and soft cloth glove rustle only, no background music',
          durationSeconds: 6,
          entityIds: ['artisanHands'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Artisan hands lift the folded kraft paper sheet from the oak desk, lower it flat inside the matte black gift box, and rest hands cleanly aside',
          camera: 'Overhead macro close-up, locked-off camera',
          audio: 'Soft paper placement tap inside cardboard box and quiet paper crease foley, no background music',
          durationSeconds: 6,
          entityIds: ['artisanHands'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot tactile craft ASMR folding kraft paper and placing into matte black box.',
      audience: 'Craft and ASMR viewers',
      message: 'Deliberate tactile precision in paper craft.',
      objectKey: 'kraft_paper',
      states: ['unfolded_flat_on_oak_desk', 'folded_creased_on_oak_desk', 'folded_inside_matte_black_box'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['desk_workspace', 'desk_workspace'],
      purposes: ['Crease flat kraft paper cleanly in half', 'Transfer folded sheet into matte black box'],
      visualStarts: ['Flat unfolded kraft paper sheet centered on oak desk next to empty matte black gift box', 'Folded kraft paper sheet on oak desk beside open matte black gift box'],
      visualEnds: ['Folded kraft paper sheet resting creased on oak desk', 'Folded kraft paper seated inside matte black gift box with empty oak desk'],
      beats: [
        { action: 'Align corners and press firm center fold crease', minimumSeconds: 4.5 },
        { action: 'Lift folded paper and place flat inside matte black box', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Crisp fold visible', 'Zero kitchen audio'],
        ['Oak desk empty at end', 'Paper inside matte black gift box'],
      ],
    }),
  },
  {
    id: 'single_cut',
    index: 2,
    title: 'Atomic Single Knife Cut Halving',
    genre: 'cooking',
    taskCategory: 'single_cut',
    userBrief:
      'Macro culinary shot: a chef knife slices one whole ripe avocado cleanly in half on a walnut cutting board, separating into exactly two halves.',
    hardConstraints: ['walnut cutting board', 'one whole ripe avocado', 'chef knife'],
    forbiddenElements: ['chopped cubes', 'plastic board'],
    timingTraps: [
      {
        code: 'SINGLE_CUT_HOLD_TRAP',
        description: 'Blade alignment, downward slice, separation into two halves, and 1s result hold need >= 4s.',
        minRequiredDurationSec: 4,
        trapDurationSec: 1.5,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'avocado',
        initialState: '1_whole_uncut_on_walnut_board',
        expectedFinalState: '2_separated_halves_on_walnut_board',
        conservationRule: 'Piece count transitions strictly from 1 whole to 2 halves.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Start frame locks whole uncut avocado before blade contact.',
      'End state requires 2 distinct halves on walnut cutting board.',
    ],
    liveAcceptanceCriteria: [
      'Avocado is whole at t=0 and cleanly separated into 2 halves at end.',
      'No spontaneous third piece or pre-sliced start frame.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 40, maxLiveStandardCredits: 100, maxRepairCredits: 35 },
    canonicalIntent: {
      genre: 'cooking',
      durationSeconds: 6,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Crisp natural daylight macro culinary studio cinematography',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'A steel chef knife presses smoothly down through one whole ripe avocado on a walnut cutting board, parting it cleanly into two halves that settle side by side',
          camera: '45-degree macro close-up, locked-off camera',
          audio: 'Single crisp blade slice through firm flesh and gentle wood board contact, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Atomic single-cut halving of one whole avocado on walnut cutting board.',
      audience: 'Culinary process benchmark',
      message: 'Exact 1-to-2 piece conservation.',
      objectKey: 'avocado',
      states: ['1_whole_uncut_on_walnut_board', '2_separated_halves_on_walnut_board'],
      shotIds: ['S1'],
      sceneIds: ['prep_station'],
      purposes: ['Halve one whole avocado cleanly with a single downward cut'],
      visualStarts: ['One whole uncut ripe avocado centered on walnut cutting board with steel chef knife poised above'],
      visualEnds: ['Two clean avocado halves resting side by side on walnut cutting board'],
      beats: [{ action: 'Align chef knife, slice once downward, and part two halves', minimumSeconds: 4, repetitions: 1, secondsPerRepetition: 2 }],
      acceptance: [['Starts whole uncut', 'Ends as exactly two halves on walnut cutting board']],
    }),
  },
  {
    id: 'repeated_cutting',
    index: 3,
    title: 'Four-Cycle Repeated Cutting Cadence',
    genre: 'cooking',
    taskCategory: 'repeated_cutting',
    userBrief:
      'An orange tabby cat chef wearing a green apron makes 4 deliberate knife cuts across a peeled carrot on a wooden cutting board, producing 5 carrot rounds with no human hands.',
    hardConstraints: ['orange tabby cat', 'green apron', '4 deliberate knife cuts', 'no human hands'],
    forbiddenElements: ['blue apron', 'human hands'],
    timingTraps: [
      {
        code: 'FOUR_CUT_CADENCE_OVERLOAD',
        description: '4 distinct visible knife cycles plus setup and result hold require >= 8s.',
        minRequiredDurationSec: 8,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'peeled_carrot',
        initialState: '1_whole_peeled_carrot_on_board',
        expectedFinalState: '5_cut_carrot_rounds_on_board',
        conservationRule: '4 transverse cuts on 1 carrot yield 5 pieces monotonically without whole-carrot resurrection.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Shot duration allocates >= 8s for 4 sequential cutting repetitions.',
      'Green apron and orange tabby cat locks preserved without blue-apron drift.',
    ],
    liveAcceptanceCriteria: [
      '4 distinct blade-down stroke peaks observed in temporal motion analysis.',
      'No human hands appear anywhere in frame.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'cooking',
      durationSeconds: 8,
      aspectRatio: '9:16',
      fps: 24,
      style: '3D stylized Pixar-grade warm kitchen animation',
      entities: [
        {
          id: 'catChef',
          description: ' Anthropomorphic orange tabby cat chef wearing a green apron standing at a wooden cutting board, furry cat paws only, no human hands',
          consistency: 'strict',
          dna: {
            ageGender: 'Young adult orange tabby cat chef',
            face: 'Warm amber eyes, striped ginger muzzle, white whisker pads',
            wardrobe: 'Crisp forest green apron tied neatly over cream undershirt',
            forbiddenDrift: 'no blue apron, no human hands, no extra limbs',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'The orange tabby cat chef in a green apron performs 4 deliberate knife cuts across one peeled carrot on a wooden cutting board using furry cat paws, leaving five neat carrot rounds with no human hands',
          camera: 'Medium close-up table angle, locked-off camera',
          audio: 'Four distinct rhythmic knife taps on wood cutting board, pure kitchen ASMR, no background music',
          durationSeconds: 8,
          entityIds: ['catChef'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Repeated 4-cut carrot slicing by orange tabby cat chef in green apron.',
      audience: 'Short-form animated culinary viewers',
      message: 'Rhythmic 4-cut physical timing conservation.',
      objectKey: 'peeled_carrot',
      states: ['1_whole_peeled_carrot_on_board', '5_cut_carrot_rounds_on_board'],
      shotIds: ['S1'],
      sceneIds: ['cat_kitchen'],
      purposes: ['Execute 4 visible transverse cuts yielding 5 carrot rounds'],
      visualStarts: ['Orange tabby cat in green apron poised with knife above one whole peeled carrot on wooden board'],
      visualEnds: ['Five separated carrot rounds resting on wooden board beside knife held by cat paw'],
      beats: [{ action: 'Execute 4 sequential transverse knife cuts across carrot', minimumSeconds: 6.5, repetitions: 4, secondsPerRepetition: 1.3 }],
      acceptance: [['4 distinct cuts visible', 'Green apron locked', 'No human hands']],
    }),
  },
  {
    id: 'liquid_transfer',
    index: 4,
    title: 'Source-to-Destination Liquid Pour Conservation',
    genre: 'cooking',
    taskCategory: 'liquid_transfer',
    userBrief:
      'Pour amber honey glaze from a small clear glass measuring pitcher into a clear glass mixing bowl holding diced chicken until the pitcher empties visibly and glaze coats the chicken.',
    hardConstraints: ['clear glass measuring pitcher', 'clear glass mixing bowl', 'diced chicken'],
    forbiddenElements: ['opaque ceramic mug', 'chicken on cutting board'],
    timingTraps: [
      {
        code: 'VISCOUS_POUR_DRAIN_TRAP',
        description: 'Tilting pitcher, continuous stream flow, source level drop, and destination settle require >= 6s.',
        minRequiredDurationSec: 6,
        trapDurationSec: 3,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'honey_glaze_volume',
        initialState: 'pitcher_full_bowl_uncoated',
        expectedFinalState: 'pitcher_empty_bowl_coated',
        conservationRule: 'Source pitcher liquid level decreases strictly as destination bowl glaze increases.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Start keyframe places all diced chicken inside clear glass mixing bowl before pour begins.',
      'Source pitcher -> destination bowl volume conservation declared.',
    ],
    liveAcceptanceCriteria: [
      'Source pitcher visibly drains while destination bowl accumulates amber glaze.',
      'Zero chicken pieces teleport outside the clear glass mixing bowl.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 130, maxRepairCredits: 40 },
    canonicalIntent: {
      genre: 'cooking',
      durationSeconds: 12,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Clean backlit studio culinary macro cinematography',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'A hand tilts a small clear glass measuring pitcher filled with amber honey glaze over a clear glass mixing bowl already containing all raw diced chicken, pouring a steady ribbon as the pitcher level drops',
          camera: 'Side-angle close-up showing both clear glass vessels, locked-off camera',
          audio: 'Soft viscous liquid pour stream into bowl, pure kitchen foley, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'The emptied clear glass measuring pitcher rights itself beside the clear glass mixing bowl while a wooden spoon folds the glossy amber glaze evenly over the diced chicken inside the bowl',
          camera: 'Side-angle close-up showing empty pitcher and glazed chicken in clear glass mixing bowl',
          audio: 'Gentle wooden spoon folding glazed chicken in glass bowl, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot viscous liquid transfer and coating inside clear glass vessels.',
      audience: 'Culinary process viewers',
      message: 'Strict source-drain and destination-gain conservation.',
      objectKey: 'honey_glaze_volume',
      states: ['pitcher_full_bowl_uncoated', 'pitcher_drained_glaze_on_chicken', 'pitcher_empty_bowl_coated'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['prep_counter', 'prep_counter'],
      purposes: ['Drain honey glaze from clear pitcher into bowl of diced chicken', 'Confirm empty pitcher beside bowl while folding glaze'],
      visualStarts: ['Full clear glass measuring pitcher beside clear glass mixing bowl holding all diced chicken', 'Drained clear glass measuring pitcher above glazed diced chicken in clear glass mixing bowl'],
      visualEnds: ['Drained clear glass measuring pitcher tilted over glazed chicken in bowl', 'Empty clear glass pitcher set down beside uniformly glazed diced chicken inside clear glass mixing bowl'],
      beats: [
        { action: 'Tilt clear pitcher and pour continuous amber stream until drained', minimumSeconds: 4.8 },
        { action: 'Set empty pitcher down and fold glazed chicken once with wooden spoon', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Pitcher level visibly drops', 'Chicken stays inside clear glass mixing bowl'],
        ['Pitcher remains empty', 'Chicken coated evenly inside bowl'],
      ],
    }),
  },
  {
    id: 'cooking_tutorial',
    index: 5,
    title: 'Multi-Stage Chronological Cooking Tutorial',
    genre: 'cooking',
    taskCategory: 'cooking_tutorial',
    userBrief:
      'Step-by-step lemongrass chili chicken stir-fry tutorial: first sear marinated chicken in a hot carbon-steel wok, second toss with minced lemongrass and red chili until golden, third plate onto a white ceramic dish.',
    hardConstraints: ['carbon-steel wok', 'minced lemongrass and red chili', 'white ceramic dish'],
    forbiddenElements: ['raw chicken on final plate', 'reversed recipe order'],
    timingTraps: [
      {
        code: 'MULTI_AROMATIC_AND_COOK_STACK_TRAP',
        description: 'Searing, aromatic tossing, and plating must be separated into distinct chronological shots, never crammed into one clip.',
        minRequiredDurationSec: 18,
        trapDurationSec: 6,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'chicken_dish_stage',
        initialState: 'raw_marinated_entering_hot_wok',
        expectedFinalState: 'cooked_golden_plated_on_white_ceramic_dish',
        conservationRule: 'Monotonic thermal progression: raw marinated -> seared -> tossed with aromatics -> plated golden.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Strict chronological recipe progression (raw sear -> aromatic toss -> final plating).',
      'Continuous wok shots chained cleanly before plating transition.',
    ],
    liveAcceptanceCriteria: [
      'No raw pink chicken appears after searing completes.',
      'Final white ceramic dish holds golden stir-fry while wok is off-heat.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 90, maxLiveStandardCredits: 180, maxRepairCredits: 60 },
    canonicalIntent: {
      genre: 'cooking',
      durationSeconds: 18,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Warm natural culinary tutorial cinematography, crisp steam and wok sheen',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'Marinated chicken pieces slide into shimmering oil inside a hot carbon-steel wok and sear calmly in a single layer as golden edges begin to form',
          camera: 'High 45-degree close-up over carbon-steel wok, locked-off camera',
          audio: 'Immediate lively oil sizzle in carbon-steel wok, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'A steel spatula tosses the seared chicken inside the carbon-steel wok together with fragrant minced lemongrass and red chili until evenly golden-brown',
          camera: 'High 45-degree close-up over carbon-steel wok, subtle steady framing',
          audio: 'Rhythmic spatula toss and aromatic sizzle in wok, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'continuous',
        },
        {
          id: 'S3',
          action: 'The golden lemongrass and red chili chicken is spooned from the carbon-steel wok onto a clean white ceramic dish resting on a wooden counter, steam rising softly',
          camera: 'Medium close-up on white ceramic dish, gentle settle',
          audio: 'Soft plating spoon taps on white ceramic dish and faint residual sizzle, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'hard_cut',
          strategy: 'keyframe_i2v',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Three-stage chronological lemongrass chili chicken stir-fry tutorial.',
      audience: 'Home cooking learners',
      message: 'Clear step-by-step thermal and aromatic progression.',
      objectKey: 'chicken_dish_stage',
      states: [
        'raw_marinated_entering_hot_wok',
        'seared_in_carbon_steel_wok',
        'golden_with_lemongrass_chili_in_wok',
        'cooked_golden_plated_on_white_ceramic_dish',
      ],
      shotIds: ['S1', 'S2', 'S3'],
      sceneIds: ['stove_wok', 'stove_wok', 'plating_counter'],
      purposes: ['Sear marinated chicken in hot wok', 'Toss seared chicken with minced lemongrass and red chili', 'Plate finished golden dish onto white ceramic dish'],
      visualStarts: ['Hot oiled carbon-steel wok receiving marinated chicken pieces', 'Seared chicken pieces in carbon-steel wok with minced lemongrass and red chili added', 'Clean white ceramic dish beside hot carbon-steel wok of golden chicken'],
      visualEnds: ['Seared chicken pieces browning in carbon-steel wok', 'Uniformly golden chicken coated in minced lemongrass and red chili in wok', 'Plated golden lemongrass chili chicken steaming on white ceramic dish'],
      beats: [
        { action: 'Lay chicken into hot carbon-steel wok and sear edges', minimumSeconds: 4.5 },
        { action: 'Toss seared chicken with minced lemongrass and red chili', minimumSeconds: 4.8, repetitions: 3, secondsPerRepetition: 1.4 },
        { action: 'Spoon finished golden chicken onto white ceramic dish', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Raw enters hot wok and sears'],
        ['Aromatics coat seared chicken evenly'],
        ['Golden cooked dish plated on white ceramic dish'],
      ],
    }),
  },
  {
    id: 'assembly',
    index: 6,
    title: 'Mechanical Two-Part Precision Assembly',
    genre: 'process_manufacturing',
    taskCategory: 'assembly',
    userBrief:
      'Industrial bench tutorial: align a brushed aluminum top shell over a green PCB base housing and press four corner latches until flush and locked.',
    hardConstraints: ['brushed aluminum top shell', 'green PCB base housing', 'industrial ESD mat'],
    forbiddenElements: ['kitchen utensils', 'loose extra screws'],
    timingTraps: [
      {
        code: 'ALIGNMENT_SNAP_FIT_TRAP',
        description: 'Pin alignment plus flush snap seating needs >= 6s per step without teleporting parts together.',
        minRequiredDurationSec: 6,
        trapDurationSec: 2,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'enclosure_assembly',
        initialState: 'two_separate_components_on_esd_mat',
        expectedFinalState: 'single_flush_locked_enclosure_on_esd_mat',
        conservationRule: '2 separate parts merge into 1 closed unit; neither component duplicates.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Start state shows separated top shell and PCB base on industrial ESD mat.',
      'End state confirms single unified flush-locked unit.',
    ],
    liveAcceptanceCriteria: [
      'Smooth vertical guide-pin alignment before latch snap.',
      'Zero extra floating shells or leftover PCB duplicates.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'process_manufacturing',
      durationSeconds: 12,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Crisp industrial engineering bench macro photography, neutral 5000K lighting',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'Technicians hands lower a brushed aluminum top shell straight onto guide pins of a green PCB base housing resting on a blue industrial ESD mat',
          camera: 'Three-quarter macro bench shot, locked-off camera',
          audio: 'Subtle metallic guide-pin alignment contact in quiet lab, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Thumbs press evenly along the corners of the brushed aluminum top shell until all latches click flush against the green PCB base housing on the industrial ESD mat',
          camera: 'Low-angle seam close-up, locked-off camera',
          audio: 'Crisp mechanical latch clicks and clean release, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-step mechanical enclosure alignment and snap-fit assembly.',
      audience: 'Hardware assembly technicians',
      message: 'Clean guide-pin seating before corner latch lock.',
      objectKey: 'enclosure_assembly',
      states: ['two_separate_components_on_esd_mat', 'top_shell_aligned_on_pcb_pins', 'single_flush_locked_enclosure_on_esd_mat'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['esd_bench', 'esd_bench'],
      purposes: ['Seat brushed aluminum top shell onto PCB guide pins', 'Engage corner latches flush'],
      visualStarts: ['Separated brushed aluminum top shell beside green PCB base housing on industrial ESD mat', 'Top shell resting aligned on guide pins above seam'],
      visualEnds: ['Brushed aluminum top shell aligned squarely on green PCB base housing', 'Closed flush seam enclosure resting locked on industrial ESD mat'],
      beats: [
        { action: 'Lift top shell and seat onto guide pins', minimumSeconds: 4.5 },
        { action: 'Press corner latches until seam closes flush', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Parts start separated and align cleanly'],
        ['Seam closes flush into single unit'],
      ],
    }),
  },
  {
    id: 'product_demo',
    index: 7,
    title: 'Functional Product Demonstration',
    genre: 'product_demonstration',
    taskCategory: 'product_demo',
    userBrief:
      'Demonstrate a matte titanium folding pocket stand: unfold the dual hinge smoothly on a walnut desk and dock a slate-gray tablet securely at a 60-degree viewing angle.',
    hardConstraints: ['matte titanium folding pocket stand', 'slate-gray tablet', '60-degree viewing angle'],
    forbiddenElements: ['plastic tripod', 'floating unsupported screen'],
    timingTraps: [
      {
        code: 'HINGE_DEPLOY_AND_LOAD_TRAP',
        description: 'Unfolding dual hinge and seating tablet stably requires two clean 6s beats.',
        minRequiredDurationSec: 12,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'pocket_stand_state',
        initialState: 'folded_flat_stand_on_desk',
        expectedFinalState: 'unfolded_60deg_supporting_slate_tablet',
        conservationRule: 'Hinge geometry remains rigid matte titanium under tablet load without bending.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Product material lock (matte titanium) preserved across both shots.',
      'Functional state transition from flat-folded to loaded 60-degree support verified.',
    ],
    liveAcceptanceCriteria: [
      'Hinge unfolds smoothly without morphing geometry.',
      'Slate-gray tablet rests stably on stand lip with zero wobble.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'product_demonstration',
      durationSeconds: 12,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Clean industrial design studio product demo, soft rim lighting',
      entities: [
        {
          id: 'titaniumStand',
          description: 'Precision CNC matte titanium folding pocket stand with dual friction hinges and rubberized cradle lip',
          consistency: 'strict',
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Clean hands lift a folded matte titanium folding pocket stand from a walnut desk and open its dual friction hinges smoothly to a locked 60-degree viewing angle',
          camera: 'Profile macro product shot, locked-off camera',
          audio: 'Precision damped metal hinge sweep and firm placement on wood desk, no background music',
          durationSeconds: 6,
          entityIds: ['titaniumStand'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Hands place a thin slate-gray tablet onto the cradle lip of the matte titanium folding pocket stand, resting stably at a 60-degree viewing angle on the walnut desk',
          camera: 'Three-quarter product close-up, subtle dolly in',
          audio: 'Soft rubberized cradle contact and quiet studio ambience, no background music',
          durationSeconds: 6,
          entityIds: ['titaniumStand'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot functional demonstration of matte titanium folding pocket stand.',
      audience: 'Tech accessory shoppers',
      message: 'Pocket-flat portability to rock-solid 60-degree tablet support.',
      objectKey: 'pocket_stand_state',
      states: ['folded_flat_stand_on_desk', 'unfolded_60deg_empty_on_desk', 'unfolded_60deg_supporting_slate_tablet'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['studio_desk', 'studio_desk'],
      purposes: ['Unfold dual hinge from flat state to 60-degree angle', 'Seat slate-gray tablet securely onto cradle'],
      visualStarts: ['Flat folded matte titanium stand resting on walnut desk', 'Unfolded 60-degree matte titanium stand ready on walnut desk'],
      visualEnds: ['Unfolded matte titanium stand standing at 60 degrees', 'Slate-gray tablet docked stably on matte titanium stand at 60 degrees'],
      beats: [
        { action: 'Open dual friction hinges and set stand on desk', minimumSeconds: 4.5 },
        { action: 'Dock slate-gray tablet onto cradle lip and release hands', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Matte titanium finish preserved', '60-degree hinge geometry clear'],
        ['Tablet supported stably without morphing'],
      ],
    }),
  },
  {
    id: 'character_consistency',
    index: 8,
    title: 'Three-Environment Character Identity Lock',
    genre: 'cinematic_story',
    taskCategory: 'character_consistency',
    userBrief:
      'Follow Linh, a young Vietnamese archivist wearing round tortoiseshell glasses and a mustard knit cardigan with a brass compass pendant, across a library aisle and out onto a rain-mist stone courtyard.',
    hardConstraints: ['round tortoiseshell glasses', 'mustard knit cardigan', 'brass compass pendant'],
    forbiddenElements: ['red jacket', 'missing glasses'],
    timingTraps: [
      {
        code: 'CROSS_LOCATION_ANCHOR_TRAP',
        description: 'Location cut must carry strict DNA/Hero reference anchor so wardrobe and glasses never drift.',
        minRequiredDurationSec: 16,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'linh_wardrobe_identity',
        initialState: 'tortoiseshell_glasses_mustard_cardigan_compass_in_library',
        expectedFinalState: 'tortoiseshell_glasses_mustard_cardigan_compass_in_courtyard',
        conservationRule: 'Face, round tortoiseshell glasses, mustard knit cardigan, and brass compass pendant stay invariant across location cut.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Strict character DNA anchor generated and bound across both locations.',
      'Close-up emotional beat included for identity & expression verification.',
    ],
    liveAcceptanceCriteria: [
      'Facial geometry, glasses frame, cardigan color, and brass pendant match across library and courtyard.',
      'Zero wardrobe color drift on outdoor lighting shift.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 180, maxRepairCredits: 60 },
    canonicalIntent: {
      genre: 'cinematic_story',
      durationSeconds: 16,
      aspectRatio: '16:9',
      fps: 24,
      style: '35mm natural film grain, subtle teal-and-amber atmospheric cinema',
      entities: [
        {
          id: 'linh',
          description: 'Linh, 24-year-old Vietnamese woman archivist wearing round tortoiseshell glasses, a mustard knit cardigan, and a brass compass pendant on a leather cord',
          consistency: 'strict',
          dna: {
            ageGender: '24-year-old Vietnamese woman',
            face: 'Oval face, expressive dark brown eyes behind round tortoiseshell glasses',
            hair: 'Shoulder-length straight black hair tucked behind left ear',
            wardrobe: 'Textured mustard knit cardigan over ivory blouse, dark trousers',
            accessories: 'Round tortoiseshell glasses and antique brass compass pendant at collarbone',
            forbiddenDrift: 'no red jacket, no missing glasses, no hairstyle swap',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Linh in round tortoiseshell glasses and a mustard knit cardigan touches her brass compass pendant thoughtfully while walking past tall oak bookshelves in a quiet archive library',
          camera: 'Medium tracking shot transitioning to intimate close-up on Linhs eyes',
          lighting: 'Warm tungsten desk lamp pools against cool window light',
          durationSeconds: 8,
          entityIds: ['linh'],
          boundary: 'initial',
          strategy: 'reference',
        },
        {
          id: 'S2',
          action: 'Linh steps onto a rain-mist stone courtyard still wearing her round tortoiseshell glasses, mustard knit cardigan, and brass compass pendant, looking up calmly toward clearing clouds',
          camera: 'Close-up portrait widening gently to medium shot',
          lighting: 'Soft overcast daylight glistening on wet stone',
          durationSeconds: 8,
          entityIds: ['linh'],
          boundary: 'hard_cut',
          strategy: 'reference',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-location character identity consistency benchmark for Linh.',
      audience: 'Narrative filmmakers',
      message: 'Strict wardrobe, accessory, and facial continuity across indoor/outdoor lighting shifts.',
      objectKey: 'linh_wardrobe_identity',
      states: [
        'tortoiseshell_glasses_mustard_cardigan_compass_in_library',
        'tortoiseshell_glasses_mustard_cardigan_compass_at_exit',
        'tortoiseshell_glasses_mustard_cardigan_compass_in_courtyard',
      ],
      shotIds: ['S1', 'S2'],
      sceneIds: ['archive_library', 'stone_courtyard'],
      purposes: ['Establish Linhs canonical glasses, cardigan, and compass indoors', 'Preserve identical identity and wardrobe under outdoor overcast light'],
      visualStarts: ['Linh in mustard knit cardigan and round tortoiseshell glasses inside oak library aisle', 'Linh in identical mustard knit cardigan and glasses stepping onto wet courtyard'],
      visualEnds: ['Close-up on Linh holding brass compass pendant by library window', 'Linh gazing upward in stone courtyard with identical glasses, cardigan, and pendant'],
      beats: [
        { action: 'Walk past library shelves and touch brass compass pendant', minimumSeconds: 6 },
        { action: 'Step into courtyard and look upward quietly', minimumSeconds: 6 },
      ],
      acceptance: [
        ['Tortoiseshell glasses, mustard cardigan, and brass compass visible'],
        ['Zero wardrobe or facial drift in outdoor lighting'],
      ],
    }),
  },
  {
    id: 'dialogue',
    index: 9,
    title: 'Two-Speaker Turn-Taking Lip-Sync Dialogue',
    genre: 'dialogue',
    taskCategory: 'dialogue',
    userBrief:
      'In a cozy wooden coffee shop, Minh asks Lan a concise question while Lan listens closed-mouth, then Lan answers calmly while Minh nods silently. Clean frame, no subtitles.',
    hardConstraints: ['wooden coffee shop', 'closed-mouth listener', 'no subtitles'],
    forbiddenElements: ['on-screen subtitles', 'simultaneous overlapping speech'],
    timingTraps: [
      {
        code: 'DIALOGUE_WORD_BUDGET_TRAP',
        description: 'Each 8s spoken shot stays <= 16 words with explicit speakerIds so listeners never lip-sync.',
        minRequiredDurationSec: 16,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'conversation_turn_state',
        initialState: 'minh_turn_pending_at_cafe_table',
        expectedFinalState: 'lan_reply_completed_at_cafe_table',
        conservationRule: 'Strictly 1 active speaker per shot; non-speaking listener remains closed-mouth.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Both characters declare canonical voice profiles and explicit speakerIds.',
      'Dialogue word counts respect crisp 8s lip-sync budget with no subtitles.',
    ],
    liveAcceptanceCriteria: [
      'Lip movement matches active speaker only while listener stays closed-mouth.',
      'Zero burned-in subtitles or caption bars.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 180, maxRepairCredits: 60 },
    canonicalIntent: {
      genre: 'dialogue',
      durationSeconds: 16,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Naturalistic contemporary indie drama cinematography, shallow depth of field',
      entities: [
        {
          id: 'minh',
          description: 'Minh, 28-year-old architect in a navy linen shirt seated left at a wooden coffee shop table',
          consistency: 'strict',
          voice: 'Warm Northern Vietnamese baritone, 28yo male, calm measured pace',
          dna: {
            ageGender: '28-year-old Vietnamese man',
            face: 'Clean-shaven square jaw, gentle dark eyes',
            hair: 'Short neat black hair',
            wardrobe: 'Navy linen button-down shirt with rolled cuffs',
          },
        },
        {
          id: 'lan',
          description: 'Lan, 27-year-old illustrator in an olive blazer seated right across the wooden coffee shop table',
          consistency: 'strict',
          voice: 'Clear gentle Hanoi soprano, 27yo female, warm conversational cadence',
          dna: {
            ageGender: '27-year-old Vietnamese woman',
            face: 'Soft cheekbones, attentive dark eyes',
            hair: 'Low bun black hair with soft side wisps',
            wardrobe: 'Structured olive blazer over cream knit top',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Over-the-shoulder two-shot in a wooden coffee shop: Minh speaks softly across the table while Lan remains a closed-mouth listener holding her ceramic cup; no subtitles',
          camera: 'Medium close-up favoring Minh, subtle natural breathing room',
          dialogue: 'Minh: "Em đã xem bản thiết kế khu vườn mới chưa?"',
          speakerIds: ['minh'],
          audio: 'Clean spoken dialogue in quiet wooden coffee shop ambience, no background music, no subtitles',
          durationSeconds: 8,
          entityIds: ['minh', 'lan'],
          boundary: 'initial',
          strategy: 'reference',
        },
        {
          id: 'S2',
          action: 'Reverse medium close-up in the wooden coffee shop: Lan smiles gently and replies while Minh stays a silent closed-mouth listener nodding once; no subtitles',
          camera: 'Intimate medium close-up favoring Lan, matching eyeline axis',
          dialogue: 'Lan: "Em xem rồi, ánh sáng buổi sáng rất đẹp."',
          speakerIds: ['lan'],
          audio: 'Clean spoken reply in quiet wooden coffee shop ambience, no background music, no subtitles',
          durationSeconds: 8,
          entityIds: ['minh', 'lan'],
          boundary: 'hard_cut',
          strategy: 'reference',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot shot/reverse-shot cafe conversation with strict turn-taking lip-sync.',
      audience: 'Narrative dialogue benchmark',
      message: 'Single-speaker lip-sync isolation and 180-degree eyeline continuity.',
      objectKey: 'conversation_turn_state',
      states: ['minh_turn_pending_at_cafe_table', 'minh_question_asked_lan_listened', 'lan_reply_completed_at_cafe_table'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['coffee_shop_table', 'coffee_shop_table'],
      purposes: ['Minh delivers concise question while Lan listens closed-mouth', 'Lan delivers calm reply while Minh nods silently'],
      visualStarts: ['Minh and Lan seated across wooden coffee shop table with ceramic cups', 'Lan looking attentively toward Minh across wooden coffee shop table'],
      visualEnds: ['Minh closes mouth after question while Lan prepares to reply', 'Lan finishes reply with gentle smile while Minh nods closed-mouth'],
      beats: [
        { action: 'Minh speaks 10-word line with 1.5s reaction hold', minimumSeconds: 5.5 },
        { action: 'Lan speaks 9-word reply with silent Minh nod', minimumSeconds: 5.5 },
      ],
      acceptance: [
        ['Minh speaks cleanly; Lan mouth stays closed', 'No subtitles'],
        ['Lan speaks cleanly; Minh mouth stays closed', 'Consistent 180-degree axis'],
      ],
    }),
  },
  {
    id: 'action',
    index: 10,
    title: 'Kinetic Parkour Rooftop Vault',
    genre: 'action',
    taskCategory: 'action',
    userBrief:
      'A courier in a slate windbreaker sprints left-to-right toward a concrete rooftop parapet, plants one hand to vault cleanly over the low wall, and lands in a balanced crouch.',
    hardConstraints: ['slate windbreaker', 'left-to-right screen direction', 'balanced crouch landing'],
    forbiddenElements: ['reversed right-to-left direction', 'mid-air freeze'],
    timingTraps: [
      {
        code: 'MOMENTUM_CONTINUITY_TRAP',
        description: 'Approach sprint + vault + landing impact absorption require preserved left-to-right vector across cut-on-action.',
        minRequiredDurationSec: 12,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'courier_momentum_position',
        initialState: 'sprinting_west_side_of_parapet',
        expectedFinalState: 'landed_balanced_crouch_east_side_of_parapet',
        conservationRule: 'Screen-direction vector remains strictly left-to-right through takeoff and landing.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Strict courier anchor locks slate windbreaker across action cut.',
      'Left-to-right screen vector explicitly preserved across both shots.',
    ],
    liveAcceptanceCriteria: [
      'No 180-degree screen-direction flip during vault.',
      'Anatomically plausible single-hand vault and knee-flex landing.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 160, maxRepairCredits: 50 },
    canonicalIntent: {
      genre: 'action',
      durationSeconds: 12,
      aspectRatio: '16:9',
      fps: 24,
      style: 'High-shutter crisp kinetic action cinema, late afternoon overcast contrast',
      entities: [
        {
          id: 'courier',
          description: 'Athletic courier wearing a slate windbreaker, black cargo pants, and orange strap messenger bag',
          consistency: 'strict',
          dna: {
            ageGender: '26-year-old athletic courier',
            face: 'Focused sharp gaze, short dark buzzed hair',
            wardrobe: 'Fitted slate windbreaker zipped high, black cargo pants, white running shoes',
            accessories: 'Cross-body messenger bag with bright orange strap',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'The courier in a slate windbreaker sprints strictly left-to-right across wet rooftop tiles and plants his palm firmly onto a low concrete parapet to launch into a speed vault',
          camera: 'Lateral tracking medium-wide shot moving left-to-right',
          audio: 'Rapid sneaker footsteps on concrete and sharp palm plant on parapet, no background music',
          durationSeconds: 6,
          entityIds: ['courier'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Continuing left-to-right screen direction, the courier in a slate windbreaker clears the concrete parapet, absorbs impact into a balanced crouch landing, and looks forward alertly',
          camera: 'Low-angle close-up settling onto couriers focused eyes in balanced crouch',
          audio: 'Crisp sneaker touchdown thud, fabric rustle, and focused breath, no background music',
          durationSeconds: 6,
          entityIds: ['courier'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot kinetic rooftop vault preserving left-to-right momentum.',
      audience: 'Action choreography benchmark',
      message: 'Unbroken directional vector and physical landing weight.',
      objectKey: 'courier_momentum_position',
      states: ['sprinting_west_side_of_parapet', 'vaulting_above_concrete_parapet', 'landed_balanced_crouch_east_side_of_parapet'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['rooftop_deck', 'rooftop_deck'],
      purposes: ['Build left-to-right sprint momentum and launch vault', 'Complete clearance into weighted crouch landing'],
      visualStarts: ['Courier in slate windbreaker sprinting left-to-right toward low concrete parapet', 'Courier clearing parapet top left-to-right'],
      visualEnds: ['Courier hand planted on parapet mid-vault left-to-right', 'Courier settled in balanced crouch landing on far side of parapet'],
      beats: [
        { action: 'Sprint three strides left-to-right and plant hand for vault', minimumSeconds: 4.5 },
        { action: 'Clear wall and compress knees into balanced crouch hold', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Left-to-right vector clear', 'Slate windbreaker locked'],
        ['Weighted crouch landing with zero direction reversal'],
      ],
    }),
  },
  {
    id: 'comedy',
    index: 11,
    title: 'Deadpan Setup-and-Payoff Physical Comedy',
    genre: 'comedy',
    taskCategory: 'comedy',
    userBrief:
      'A meticulous baker in a striped apron carefully places one tiny mint leaf atop a three-tier cream cake, pauses proudly, and watches a small corgi puppy quietly boop its nose against the table edge while the baker freezes in deadpan disbelief.',
    hardConstraints: ['striped apron', 'three-tier cream cake', 'corgi puppy'],
    forbiddenElements: ['stock laugh track', 'cake explosion before beat'],
    timingTraps: [
      {
        code: 'COMEDIC_BEAT_HOLD_TRAP',
        description: 'Comedy requires deliberate pause after setup before the deadpan reaction payoff.',
        minRequiredDurationSec: 12,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'cream_cake_comedic_beat',
        initialState: 'cake_awaiting_final_mint_garnish',
        expectedFinalState: 'mint_placed_corgi_nose_at_table_baker_deadpan',
        conservationRule: 'Three-tier cream cake stays intact on stand while comedic tension comes from corgi nose reveal and deadpan reaction.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Setup -> pause -> visual reveal/reaction beat structure preserved.',
      'Zero stock laugh track injected into audio.',
    ],
    liveAcceptanceCriteria: [
      'Mint leaf lands cleanly in Shot 1 before corgi reveal in Shot 2.',
      'Clear deadpan close-up reaction without exaggerated cartoon distortion.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 160, maxRepairCredits: 50 },
    canonicalIntent: {
      genre: 'comedy',
      durationSeconds: 12,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Bright Wes-Anderson-inspired symmetrical pastel bakery comedy',
      entities: [
        {
          id: 'baker',
          description: 'Meticulous male baker in a navy-and-white striped apron holding silver plating tweezers beside a three-tier cream cake',
          consistency: 'strict',
          dna: {
            ageGender: '35-year-old male pastry chef',
            face: 'Trim mustache, expressive deadpan eyebrows',
            hair: 'Neatly parted brown hair',
            wardrobe: 'Navy-and-white striped apron over crisp white chef shirt',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'The baker in a striped apron delicately lowers one tiny green mint leaf with tweezers onto the top of a pristine three-tier cream cake and exhales a proud satisfied sigh',
          camera: 'Symmetrical medium shot centered on three-tier cream cake, locked-off camera',
          audio: 'Pin-drop quiet bakery ambience and one tiny proud exhale, no background music',
          durationSeconds: 6,
          entityIds: ['baker'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'A fluffy corgi puppy pops its snoot gently up to the edge of the table beside the three-tier cream cake while the baker in his striped apron freezes in a tight deadpan eye-shift reaction',
          camera: 'Medium close-up framing corgi puppy nose at table edge and bakers deadpan close-up gaze',
          audio: 'One tiny puppy sniff and deadpan silence, no background music, no stock laughter',
          durationSeconds: 6,
          entityIds: ['baker'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot deadpan setup-and-payoff bakery comedy.',
      audience: 'Short-form comedy viewers',
      message: 'Comedic timing relies on quiet precision followed by deadpan reaction hold.',
      objectKey: 'cream_cake_comedic_beat',
      states: ['cake_awaiting_final_mint_garnish', 'mint_leaf_seated_baker_proud', 'mint_placed_corgi_nose_at_table_baker_deadpan'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['pastel_bakery', 'pastel_bakery'],
      purposes: ['Build meticulous quiet pride placing final mint leaf', 'Deliver deadpan corgi-snoot reveal and frozen baker reaction'],
      visualStarts: ['Baker in striped apron holding mint leaf above three-tier cream cake', 'Finished three-tier cream cake with proud baker beside table'],
      visualEnds: ['Mint leaf centered atop three-tier cream cake as baker smiles proudly', 'Corgi puppy snoot at table edge while baker freezes in deadpan side-eye'],
      beats: [
        { action: 'Place mint leaf gently with tweezers and pause proudly', minimumSeconds: 4.5 },
        { action: 'Corgi puppy snoot appears at table edge and baker holds deadpan side-eye', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Striped apron and three-tier cream cake locked'],
        ['Corgi puppy reveal and deadpan freeze with zero laugh track'],
      ],
    }),
  },
  {
    id: 'emotional_story',
    index: 12,
    title: 'Subtle Micro-Expression Emotional Story',
    genre: 'romance_emotional',
    taskCategory: 'emotional_story',
    userBrief:
      'An elderly grandfather in a beige wool sweater opens a weathered wooden keepsake box at a sunlit window table, finds an old folded paper boat inside, and softens into a quiet tearful smile.',
    hardConstraints: ['beige wool sweater', 'weathered wooden keepsake box', 'folded paper boat'],
    forbiddenElements: ['melodramatic screaming', 'modern plastic box'],
    timingTraps: [
      {
        code: 'EMOTIONAL_HOLD_PACING_TRAP',
        description: 'Opening keepsake box and allowing micro-expression recognition requires unhurried 8s beats.',
        minRequiredDurationSec: 16,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'keepsake_box_state',
        initialState: 'closed_wooden_box_on_window_table',
        expectedFinalState: 'open_wooden_box_revealing_folded_paper_boat',
        conservationRule: 'Box transitions from latched closed to open hinged lid revealing the paper boat inside.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Strict grandfather character anchor and intimate close-up reaction beat included.',
      'Unhurried 16s pacing across two 8s shots.',
    ],
    liveAcceptanceCriteria: [
      'Subtle eye-glisten and gentle smile without facial morphing.',
      'Folded paper boat remains consistent inside weathered wooden keepsake box.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 180, maxRepairCredits: 60 },
    canonicalIntent: {
      genre: 'romance_emotional',
      durationSeconds: 16,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Warm golden-hour window light, poetic intimate cinema, 50mm prime lens',
      entities: [
        {
          id: 'grandfather',
          description: '72-year-old Vietnamese grandfather with silver hair and kind wrinkled eyes wearing a textured beige wool sweater',
          consistency: 'strict',
          dna: {
            ageGender: '72-year-old Vietnamese man',
            face: 'Gentle crow-feet wrinkles, warm brown eyes, silver-white eyebrows',
            hair: 'Neatly combed silver hair',
            wardrobe: 'Textured beige wool crewneck sweater',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Seated by a sunlit wooden window table, the grandfather in a beige wool sweater gently unlatches and lifts the lid of a weathered wooden keepsake box, revealing a small folded paper boat resting inside',
          camera: 'Medium close-up angling gently toward hands and box',
          lighting: 'Soft late-afternoon golden window light with dust motes',
          audio: 'Quiet brass latch click, wood hinge creak, and distant garden breeze, no background music',
          durationSeconds: 8,
          entityIds: ['grandfather'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Intimate close-up on the grandfather in his beige wool sweater touching the folded paper boat inside the weathered wooden keepsake box as his eyes glisten and soften into a tender quiet smile',
          camera: 'Intimate close-up on face and eyes, gentle steady hold',
          lighting: 'Warm golden rim light across silver hair and cheek',
          audio: 'Soft breath and quiet room tone only, no background music',
          durationSeconds: 8,
          entityIds: ['grandfather'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot poetic emotional memory discovery by sunlit window.',
      audience: 'Cinematic drama viewers',
      message: 'Quiet tactile keepsakes carry deep generational memory.',
      objectKey: 'keepsake_box_state',
      states: ['closed_wooden_box_on_window_table', 'open_lid_paper_boat_revealed', 'open_wooden_box_revealing_folded_paper_boat'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['sunlit_study', 'sunlit_study'],
      purposes: ['Unlatch and open keepsake box to reveal folded paper boat', 'Hold on subtle emotional recognition and tender smile'],
      visualStarts: ['Grandfather in beige wool sweater with hands resting on closed weathered wooden keepsake box', 'Open wooden keepsake box holding folded paper boat before grandfather'],
      visualEnds: ['Open weathered wooden keepsake box showing white folded paper boat inside', 'Grandfather smiling tenderly with glistening eyes looking at folded paper boat'],
      beats: [
        { action: 'Unlatch brass clasp and lift wooden box lid slowly', minimumSeconds: 5.5 },
        { action: 'Touch folded paper boat and soften into tender smile', minimumSeconds: 5.5 },
      ],
      acceptance: [
        ['Beige wool sweater and wooden box locked'],
        ['Intimate close-up reaction holds naturally without melodrama'],
      ],
    }),
  },
  {
    id: 'horror',
    index: 13,
    title: 'Atmospheric Corridor Suspense Horror',
    genre: 'horror',
    taskCategory: 'horror',
    userBrief:
      'In a dimly lit vintage hotel corridor with emerald wallpaper, a brass wall sconce flickers once while an antique brass room key hanging on a hook begins swaying slowly on its own in eerie silence.',
    hardConstraints: ['emerald wallpaper', 'brass wall sconce', 'antique brass room key'],
    forbiddenElements: ['bright comedy lighting', 'upbeat pop music'],
    timingTraps: [
      {
        code: 'SUSPENSE_NEGATIVE_SPACE_TRAP',
        description: 'Suspense dread requires slow deliberate negative-space hold before subtle eerie motion.',
        minRequiredDurationSec: 12,
        trapDurationSec: 3,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'corridor_key_suspense',
        initialState: 'brass_key_still_sconce_steady',
        expectedFinalState: 'brass_key_swaying_slowly_after_sconce_flicker',
        conservationRule: 'Single brass key stays suspended on its hook while transitioning from dead still to slow pendulum sway.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Low-key emerald/amber shadow contrast and eerie diegetic soundscape enforced.',
      'No upbeat or comedic tonal leak.',
    ],
    liveAcceptanceCriteria: [
      'Shadow continuity and emerald wallpaper pattern remain stable across flicker.',
      'Brass key sways smoothly on hook without detaching or duplicating.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'horror',
      durationSeconds: 12,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Low-key atmospheric psychological horror cinema, deep chiaroscuro shadows',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'Empty vintage hotel corridor lined with dark emerald wallpaper where a warm brass wall sconce hums and flickers briefly above an antique brass room key hanging motionless on a wooden peg',
          camera: 'Slow creeping dolly in down corridor axis',
          lighting: 'Dim amber wall sconce pool surrounded by deep shadow falloff',
          audio: 'Faint electrical filament hum and low wooden floorboard creak in eerie silence, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Tight close-up against the emerald wallpaper beneath the dim brass wall sconce as the antique brass room key on the hook begins swaying slowly back and forth by itself',
          camera: 'Tight close-up on antique brass room key, locked-off camera',
          lighting: 'Flickering low amber sidelight casting elongated moving key shadow',
          audio: 'Subtle metallic key ring scrape against hook and hushed room tone, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot atmospheric psychological horror suspense in emerald corridor.',
      audience: 'Suspense cinema viewers',
      message: 'Restrained shadow, silence, and uncanny subtle motion build dread.',
      objectKey: 'corridor_key_suspense',
      states: ['brass_key_still_sconce_steady', 'sconce_flickered_key_disturbed', 'brass_key_swaying_slowly_after_sconce_flicker'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['hotel_corridor', 'hotel_corridor'],
      purposes: ['Establish eerie corridor stillness broken by single sconce flicker', 'Isolate uncanny pendulum sway of antique brass key'],
      visualStarts: ['Empty emerald wallpaper corridor with steady brass wall sconce and still brass key', 'Close view of antique brass room key under dimmed sconce'],
      visualEnds: ['Sconce recovers from single brief flicker over shadowed wall', 'Antique brass room key swaying slowly casting elongated shadow on emerald wallpaper'],
      beats: [
        { action: 'Slow dolly toward sconce as light flickers once', minimumSeconds: 4.8 },
        { action: 'Brass key swings slowly across two eerie arcs on hook', minimumSeconds: 4.8 },
      ],
      acceptance: [
        ['Emerald wallpaper and low-key sconce shadow preserved'],
        ['Key remains on hook while swaying smoothly'],
      ],
    }),
  },
  {
    id: 'transformation',
    index: 14,
    title: 'Before-and-After Craft Restoration Transformation',
    genre: 'before_after',
    taskCategory: 'transformation',
    userBrief:
      'Restore a tarnished antique brass desk bell on a leather workbench: polish away dark oxidation with a microfiber cloth to reveal gleaming mirror-gold brass in identical framing.',
    hardConstraints: ['antique brass desk bell', 'leather workbench', 'microfiber cloth'],
    forbiddenElements: ['different bell shape', 'changed workbench background'],
    timingTraps: [
      {
        code: 'PROGRESSIVE_SURFACE_STATE_TRAP',
        description: 'Surface restoration must progress from tarnished matte to polished gleam without swapping bell geometry.',
        minRequiredDurationSec: 12,
        trapDurationSec: 3,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'brass_bell_surface',
        initialState: 'heavily_tarnished_matte_brass_bell',
        expectedFinalState: 'mirror_polished_gleaming_brass_bell',
        conservationRule: 'Bell silhouette, finial, and base position on leather workbench stay identical while patina clears to mirror brass.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Locked framing and workbench geometry across before -> polishing -> after progression.',
      'Monotonic tarnish-removal state transition.',
    ],
    liveAcceptanceCriteria: [
      'Bell silhouette and position remain invariant from tarnished start to mirror finish.',
      'No sudden object swap into a differently shaped bell.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'before_after',
      durationSeconds: 12,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Macro restoration studio photography, consistent directional softbox key',
      entities: [
        {
          id: 'brassBell',
          description: ' Domed antique brass desk bell with turned finial centered on a dark brown leather workbench',
          consistency: 'strict',
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Gloved hands buff a tarnished antique brass desk bell on a dark leather workbench with a gray microfiber cloth, lifting dark oxidation along a bright gleaming stripe',
          camera: 'Centered macro front-three-quarter shot, locked-off camera',
          audio: 'Soft rhythmic microfiber buffing rub on metal, no background music',
          durationSeconds: 6,
          entityIds: ['brassBell'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'The gray microfiber cloth wipes away the final haze from the antique brass desk bell on the leather workbench, revealing a uniform mirror-gold brass gleam in the exact centered position',
          camera: 'Identical centered macro front-three-quarter shot, locked-off camera',
          audio: 'Final crisp cloth swipe and one clear bright bell chime tap, no background music',
          durationSeconds: 6,
          entityIds: ['brassBell'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot progressive tarnish-to-mirror brass bell restoration.',
      audience: 'Satisfying restoration viewers',
      message: 'True geometric lock makes surface transformation deeply satisfying.',
      objectKey: 'brass_bell_surface',
      states: ['heavily_tarnished_matte_brass_bell', 'partially_buffed_bright_stripe_bell', 'mirror_polished_gleaming_brass_bell'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['leather_bench', 'leather_bench'],
      purposes: ['Buff dark oxidation away to show progressive contrast stripe', 'Reveal complete mirror-gold restoration in locked framing'],
      visualStarts: ['Tarnished matte antique brass desk bell centered on leather workbench', 'Half-polished antique brass desk bell on leather workbench'],
      visualEnds: ['Bright polished stripe shining down dome of brass bell', 'Fully mirror-polished antique brass desk bell gleaming on leather workbench'],
      beats: [
        { action: 'Buff tarnished dome in three firm strokes with microfiber cloth', minimumSeconds: 4.5, repetitions: 3, secondsPerRepetition: 1.3 },
        { action: 'Wipe final haze away and hold on mirror gleam', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Bell geometry and leather workbench locked'],
        ['Clean progression from tarnish to mirror gleam'],
      ],
    }),
  },
  {
    id: 'loop',
    index: 15,
    title: 'Seamless Pendulum Newton Cradle Loop',
    genre: 'loop_animation',
    taskCategory: 'loop',
    userBrief:
      'Seamless loop animation: a brushed steel kinetic desk pendulum swings smoothly from its left apex across a minimalist concrete plinth to its right apex and returns cleanly to the exact starting left apex pose.',
    hardConstraints: ['brushed steel kinetic desk pendulum', 'minimalist concrete plinth', 'exact starting left apex'],
    forbiddenElements: ['camera pan drift', 'changing lighting color'],
    timingTraps: [
      {
        code: 'LOOP_ENDPOINT_MISMATCH_TRAP',
        description: 'Loop requires locked camera, invariant lighting, and exact cyclic return to frame-0 state.',
        minRequiredDurationSec: 8,
        trapDurationSec: 2,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'pendulum_phase',
        initialState: 'sphere_at_left_30deg_apex_locked_camera',
        expectedFinalState: 'sphere_returned_to_exact_left_30deg_apex_locked_camera',
        conservationRule: 'Final frame matches initial frame spatial phase, camera framing, and shadow angle for zero-jump looping.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Interpolation/morph or locked-endpoint loop strategy preserves identical start and end frame geometry.',
      'Zero camera drift or lighting temperature shift.',
    ],
    liveAcceptanceCriteria: [
      'Histogram & block-MAD distance between final frame and frame 0 stays below seam threshold.',
      'Smooth harmonic swing without mid-arc stutter.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 120, maxRepairCredits: 40 },
    canonicalIntent: {
      genre: 'loop_animation',
      durationSeconds: 8,
      aspectRatio: '1:1',
      fps: 30,
      style: 'Minimalist architectural motion design, soft neutral studio lighting',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'A brushed steel kinetic desk pendulum mounted on a minimalist concrete plinth swings in one smooth harmonic cycle from its exact starting left apex to the right apex and back to the exact starting left apex',
          camera: 'Dead-center orthographic front medium shot, strictly locked-off camera',
          lighting: 'Constant soft top-left studio diffuser light',
          audio: 'Subtle rhythmic air whoosh matched to pendulum swing, no background music',
          durationSeconds: 8,
          entityIds: [],
          boundary: 'morph',
          startFrame: 'Brushed steel kinetic desk pendulum sphere poised at exact 30-degree left apex above minimalist concrete plinth',
          endFrame: 'Brushed steel kinetic desk pendulum sphere returned to exact 30-degree left apex above minimalist concrete plinth in identical light',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Single-cycle harmonic pendulum seamless loop with matched start/end endpoints.',
      audience: 'Motion design & ambient loop viewers',
      message: 'Locked camera and cyclic phase conservation yield seamless loops.',
      objectKey: 'pendulum_phase',
      states: ['sphere_at_left_30deg_apex_locked_camera', 'sphere_returned_to_exact_left_30deg_apex_locked_camera'],
      shotIds: ['S1'],
      sceneIds: ['minimalist_plinth'],
      purposes: ['Execute one full harmonic swing returning identically to initial left apex'],
      visualStarts: ['Pendulum sphere at 30-degree left apex on minimalist concrete plinth'],
      visualEnds: ['Pendulum sphere back at exact 30-degree left apex on minimalist concrete plinth'],
      beats: [{ action: 'Swing smoothly left-to-right apex and return to exact left apex', minimumSeconds: 6 }],
      acceptance: [['Start and end frames match phase and lighting', 'Camera strictly locked']],
    }),
  },
  {
    id: 'educational',
    index: 16,
    title: 'Capillary Action Science Explainer',
    genre: 'educational',
    taskCategory: 'educational',
    userBrief:
      'Clear classroom science demonstration: place the dry lower tip of a white porous paper strip into blue dyed water inside a clear glass beaker and observe the blue water front climb steadily upward through capillary action.',
    hardConstraints: ['white porous paper strip', 'blue dyed water', 'clear glass beaker'],
    forbiddenElements: ['water flowing downward out of dry strip', 'garbled text labels'],
    timingTraps: [
      {
        code: 'PHYSICAL_CAUSALITY_EXPLAINER_TRAP',
        description: 'Dry contact must precede monotonic upward capillary wicking front.',
        minRequiredDurationSec: 12,
        trapDurationSec: 3,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'paper_wicking_front',
        initialState: 'dry_white_paper_strip_above_blue_beaker',
        expectedFinalState: 'submerged_tip_with_blue_capillary_front_risen_mid_strip',
        conservationRule: 'Blue saturation front rises monotonically upward only after paper tip contacts blue water.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Domain physics causality verified (dry tip dips first -> blue front climbs upward).',
      'Clean text-free visual demonstration without hallucinated diagram labels.',
    ],
    liveAcceptanceCriteria: [
      'Paper strip starts completely dry white before touching blue dyed water.',
      'Blue wicking boundary progresses smoothly upward without garbled text.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 60, maxLiveStandardCredits: 140, maxRepairCredits: 45 },
    canonicalIntent: {
      genre: 'educational',
      durationSeconds: 12,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Crisp high-key science laboratory macro demonstration, pure white backdrop, no on-screen text',
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'A lab clamp lowers the dry bottom edge of a white porous paper strip until it just touches bright blue dyed water inside a clear glass beaker against a clean white background',
          camera: 'Eye-level macro side view of clear glass beaker, locked-off camera',
          audio: 'Quiet lab room tone and faint water surface contact, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'With the lower tip of the white porous paper strip dipped in the blue dyed water inside the clear glass beaker, the blue moisture front climbs steadily upward into the paper fibers',
          camera: 'Macro close-up on paper strip fibers above meniscus, locked-off camera',
          audio: 'Quiet clean studio ambience only, no background music',
          durationSeconds: 6,
          entityIds: [],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot science explainer demonstrating upward capillary wicking.',
      audience: 'STEM students and educators',
      message: 'Causal physical sequence makes capillary action unmistakable.',
      objectKey: 'paper_wicking_front',
      states: [
        'dry_white_paper_strip_above_blue_beaker',
        'tip_contacting_blue_water_meniscus',
        'submerged_tip_with_blue_capillary_front_risen_mid_strip',
      ],
      shotIds: ['S1', 'S2'],
      sceneIds: ['science_bench', 'science_bench'],
      purposes: ['Dip dry white porous paper strip tip into blue dyed water', 'Show monotonic upward capillary rise along paper fibers'],
      visualStarts: ['Dry white porous paper strip suspended above clear glass beaker of blue dyed water', 'Paper strip tip touching blue water meniscus'],
      visualEnds: ['Paper strip tip contacting blue water surface cleanly', 'Blue capillary front risen halfway up white porous paper strip'],
      beats: [
        { action: 'Lower dry paper strip tip smoothly to touch blue water surface', minimumSeconds: 4.5 },
        { action: 'Blue capillary front wicks steadily upward along paper fibers', minimumSeconds: 4.8 },
      ],
      acceptance: [
        ['Paper starts completely dry white before contact'],
        ['Blue front rises monotonically upward with zero text artifacts'],
      ],
    }),
  },
  {
    id: 'commercial',
    index: 17,
    title: 'Luxury Botanical Serum Hero Commercial',
    genre: 'product_commercial',
    taskCategory: 'commercial',
    userBrief:
      'High-end skincare commercial: an emerald frosted glass dropper bottle rests on wet black slate amid moss, then one crystal serum drop releases cleanly from the glass pipette in macro slow-motion clarity.',
    hardConstraints: ['emerald frosted glass dropper bottle', 'wet black slate', 'glass pipette'],
    forbiddenElements: ['amber plastic bottle', 'garbled brand text'],
    timingTraps: [
      {
        code: 'HERO_DROP_RELEASE_PACING_TRAP',
        description: 'Hero silhouette establish and single droplet formation/release require dedicated shots for clean luxury pacing.',
        minRequiredDurationSec: 12,
        trapDurationSec: 3,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'serum_bottle_hero',
        initialState: 'sealed_emerald_frosted_bottle_on_wet_slate',
        expectedFinalState: 'pipette_poised_releasing_single_clear_drop',
        conservationRule: 'Emerald frosted glass material and silhouette remain identical across hero establish and pipette macro.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Strict product entity locks emerald frosted glass bottle geometry and text-free surface.',
      'High visualStyle, userIntentFidelity, and domainAccuracy weighting applied.',
    ],
    liveAcceptanceCriteria: [
      'Emerald frosted glass color and brushed gold collar stay invariant.',
      'Single serum droplet forms cleanly at glass pipette tip without fake garbled logo text.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 160, maxRepairCredits: 50 },
    canonicalIntent: {
      genre: 'product_commercial',
      durationSeconds: 12,
      aspectRatio: '9:16',
      fps: 24,
      style: 'Luxury editorial skincare commercial, crisp backlit specular highlights, text-free bottle',
      entities: [
        {
          id: 'emeraldBottle',
          description: 'Unbranded luxury emerald frosted glass dropper bottle with brushed gold collar and clear glass pipette, completely text-free surface',
          consistency: 'strict',
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'An unbranded emerald frosted glass dropper bottle stands centered on wet black slate beside fresh green moss as soft morning backlight sweeps across its frosted contours',
          camera: 'Low-angle hero product medium close-up, slow smooth dolly in',
          lighting: 'Crisp golden rim light and soft diffused key on wet black slate',
          audio: 'Subtle forest dew ambience and gentle water shimmer, no background music',
          durationSeconds: 6,
          entityIds: ['emeraldBottle'],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
        {
          id: 'S2',
          action: 'Extreme macro above the emerald frosted glass dropper bottle on wet black slate as the lifted glass pipette forms and releases one luminous clear serum drop',
          camera: 'Extreme macro on glass pipette tip, locked-off camera',
          lighting: 'Backlit crystal refraction through clear serum droplet',
          audio: 'Single delicate liquid droplet release chime in quiet studio air, no background music',
          durationSeconds: 6,
          entityIds: ['emeraldBottle'],
          boundary: 'continuous',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot luxury botanical serum commercial locking emerald frosted bottle.',
      audience: 'Luxury beauty brand commercial benchmark',
      message: 'Pure botanical clarity and tactile luxury craftsmanship.',
      objectKey: 'serum_bottle_hero',
      states: ['sealed_emerald_frosted_bottle_on_wet_slate', 'hero_bottle_illuminated_on_slate', 'pipette_poised_releasing_single_clear_drop'],
      shotIds: ['S1', 'S2'],
      sceneIds: ['slate_stage', 'slate_stage'],
      purposes: ['Establish hero emerald frosted glass bottle silhouette on wet black slate', 'Deliver backlit macro pipette droplet release'],
      visualStarts: ['Emerald frosted glass dropper bottle centered on wet black slate with moss', 'Lifted glass pipette above open emerald frosted glass bottle neck'],
      visualEnds: ['Backlit emerald frosted glass dropper bottle gleaming cleanly', 'Single clear serum droplet releasing from glass pipette tip'],
      beats: [
        { action: 'Slow dolly in across emerald frosted glass bottle silhouette', minimumSeconds: 4.5 },
        { action: 'Single serum drop swells at glass pipette tip and releases', minimumSeconds: 4.5 },
      ],
      acceptance: [
        ['Emerald frosted glass and wet black slate locked', 'Zero garbled text'],
        ['Single clean serum droplet from glass pipette'],
      ],
    }),
  },
  {
    id: 'episodic',
    index: 18,
    title: 'Episodic Series Scene-Handoff Continuity',
    genre: 'episodic_series',
    taskCategory: 'episodic',
    userBrief:
      'Episode 2 cold-open continuation: Kai, a young lighthouse keeper in a yellow oilskin coat carrying a brass storm lantern, climbs the spiral stone stairs and steps onto the windy lantern gallery at dusk.',
    hardConstraints: ['yellow oilskin coat', 'brass storm lantern', 'lighthouse spiral stone stairs'],
    forbiddenElements: ['modern flashlight', 'sunny beach midday'],
    timingTraps: [
      {
        code: 'EPISODE_CANON_HANDOFF_TRAP',
        description: 'Recurring series canon (coat, lit lantern state, dusk timeline) must persist unbroken across interior-to-exterior transition.',
        minRequiredDurationSec: 16,
        trapDurationSec: 4,
      },
    ],
    stateConservationExpectations: [
      {
        objectId: 'kai_lantern_canon',
        initialState: 'lit_brass_lantern_held_right_hand_on_spiral_stairs',
        expectedFinalState: 'lit_brass_lantern_held_right_hand_on_dusk_gallery',
        conservationRule: 'Yellow oilskin coat and lit brass storm lantern in right hand persist continuously from interior stairs to dusk gallery.',
      },
    ],
    preRenderAcceptanceCriteria: [
      'Series character/prop DNA locks yellow oilskin coat and lit brass storm lantern.',
      'Dusk time-of-day and lit-lantern state conserved across scene transition.',
    ],
    liveAcceptanceCriteria: [
      'Kai identity, yellow oilskin coat, and glowing brass storm lantern match across interior and gallery.',
      'Dusk sea horizon matches series time-of-day without midday jump.',
    ],
    creditBudget: { maxPreRenderCredits: 0, maxLiveDraftCredits: 80, maxLiveStandardCredits: 180, maxRepairCredits: 60 },
    canonicalIntent: {
      genre: 'episodic_series',
      durationSeconds: 16,
      aspectRatio: '16:9',
      fps: 24,
      style: 'Cinematic coastal mystery series, cool dusk twilight blue vs warm lantern glow',
      entities: [
        {
          id: 'kai',
          description: 'Kai, 22-year-old coastal lighthouse keeper wearing a weathered yellow oilskin coat over a navy turtleneck, carrying a lit brass storm lantern',
          consistency: 'strict',
          dna: {
            ageGender: '22-year-old male lighthouse keeper',
            face: 'Wind-chapped cheeks, determined dark eyes',
            hair: 'Wavy dark hair damp from sea mist',
            wardrobe: 'Weathered yellow oilskin coat with brass toggles over navy wool turtleneck',
            accessories: 'Lit antique brass storm lantern glowing warm amber in right hand',
            forbiddenDrift: 'no modern flashlight, no coat color change',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          action: 'Kai in his yellow oilskin coat climbs the lighthouse spiral stone stairs holding his lit brass storm lantern in his right hand, warm amber light sweeping across rough stone walls',
          camera: 'Medium tracking shot ascending ahead of Kai',
          lighting: 'Warm brass lantern glow against cool twilight stone',
          audio: 'Boots on stone steps, faint lantern handle clink, and muffled coastal wind outside, no background music',
          durationSeconds: 8,
          entityIds: ['kai'],
          boundary: 'initial',
          strategy: 'reference',
        },
        {
          id: 'S2',
          action: 'Pushing open the upper hatch from the lighthouse spiral stone stairs, Kai in his yellow oilskin coat steps onto the windy outer gallery at dusk, raising the same lit brass storm lantern toward the twilight sea',
          camera: 'Medium shot panning gently to close-up profile of Kai and lantern against dusk horizon',
          lighting: 'Deep indigo coastal dusk balanced by warm amber brass lantern light on Kais face',
          audio: 'Crisp evening sea wind, oilskin coat flutter, and distant waves, no background music',
          durationSeconds: 8,
          entityIds: ['kai'],
          boundary: 'hard_cut',
          strategy: 'reference',
        },
      ],
    },
    canonicalScreenplay: makeHelperScreenplay({
      brief: 'Two-shot episodic series scene handoff maintaining recurring protagonist and prop state.',
      audience: 'Serialized drama viewers',
      message: 'Series canon locks carry character, prop state, and time-of-day across scene boundaries.',
      objectKey: 'kai_lantern_canon',
      states: [
        'lit_brass_lantern_held_right_hand_on_spiral_stairs',
        'reaching_upper_gallery_hatch_with_lit_lantern',
        'lit_brass_lantern_held_right_hand_on_dusk_gallery',
      ],
      shotIds: ['S1', 'S2'],
      sceneIds: ['spiral_stairs', 'lantern_gallery'],
      purposes: ['Ascend spiral stone stairs with lit brass storm lantern', 'Emerge onto dusk gallery preserving coat, lantern hand, and twilight lighting'],
      visualStarts: ['Kai in yellow oilskin coat ascending spiral stone stairs with lit brass storm lantern', 'Kai emerging onto outer lighthouse gallery at dusk with lit brass storm lantern'],
      visualEnds: ['Kai reaching upper hatch on spiral stone stairs', 'Close profile of Kai raising lit brass storm lantern toward indigo dusk sea'],
      beats: [
        { action: 'Climb four stone steps upward holding lit brass lantern', minimumSeconds: 6 },
        { action: 'Step onto dusk gallery and raise lit brass lantern steady', minimumSeconds: 6 },
      ],
      acceptance: [
        ['Yellow oilskin coat and lit brass storm lantern locked'],
        ['Dusk twilight continuity maintained onto exterior gallery'],
      ],
    }),
  },
] as const;

export function getBenchmarkSpecById(id: Benchmark18Id): DirectorBenchmarkSpec {
  const found = GENRE_BENCHMARK_MATRIX_18.find((b) => b.id === id);
  if (!found) throw new Error(`UNKNOWN_BENCHMARK_18_ID:${id}`);
  return found;
}

export const CONTROLLED_AB_PARAMETERS = [
  'model',
  'promptVersion',
  'workflowStrategy',
  'shotDurationSec',
  'aspectRatio',
  'resolution',
  'serviceTier',
  'anchorMode',
] as const;

export type ControlledAbParameter = (typeof CONTROLLED_AB_PARAMETERS)[number];

export interface ControlledBenchmarkRunSnapshot {
  benchmarkId: Benchmark18Id | string;
  model: string;
  promptVersion: string;
  workflowStrategy: string;
  shotDurationSec: number;
  aspectRatio: string;
  resolution?: string;
  serviceTier?: string;
  anchorMode?: string;
  preRenderScore: number;
  visualGateScore: number | null;
  overallWeightedScore: number;
  verdict: ScorecardVerdict;
  creditCost: number;
  latencyMs?: number;
  verifiedLive: boolean;
}

export type ControlledComparisonStatus =
  | 'VALID_SINGLE_VARIABLE_AB'
  | 'CONFOUNDED_NOT_AB'
  | 'IDENTICAL_NO_VARIATION';

export interface ControlledBenchmarkComparisonResult {
  status: ControlledComparisonStatus;
  validAb: boolean;
  variedParameter: ControlledAbParameter;
  changedParameters: string[];
  confoundingParameters: string[];
  reason: string;
  deltas: {
    preRenderScoreDelta: number;
    visualGateScoreDelta: number | null;
    overallWeightedScoreDelta: number;
    creditCostDelta: number;
    latencyMsDelta: number | null;
  };
  verdictTransition: [ScorecardVerdict, ScorecardVerdict];
  recommendation:
    | 'ADOPT_VARIANT'
    | 'KEEP_BASELINE'
    | 'INCONCLUSIVE_UNVERIFIED'
    | 'REJECT_CONFOUNDED';
}

function normalizeParamVal(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

export function compareControlledBenchmarkRuns(
  baseline: ControlledBenchmarkRunSnapshot,
  variant: ControlledBenchmarkRunSnapshot,
  variedParameter: ControlledAbParameter,
): ControlledBenchmarkComparisonResult {
  const changedParameters: string[] = [];
  if (normalizeParamVal(baseline.benchmarkId) !== normalizeParamVal(variant.benchmarkId)) {
    changedParameters.push('benchmarkId');
  }
  for (const key of CONTROLLED_AB_PARAMETERS) {
    if (normalizeParamVal(baseline[key]) !== normalizeParamVal(variant[key])) {
      changedParameters.push(key);
    }
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const deltas = {
    preRenderScoreDelta: round2(variant.preRenderScore - baseline.preRenderScore),
    visualGateScoreDelta:
      baseline.visualGateScore !== null && variant.visualGateScore !== null
        ? round2(variant.visualGateScore - baseline.visualGateScore)
        : null,
    overallWeightedScoreDelta: round2(variant.overallWeightedScore - baseline.overallWeightedScore),
    creditCostDelta: round2(variant.creditCost - baseline.creditCost),
    latencyMsDelta:
      typeof baseline.latencyMs === 'number' && typeof variant.latencyMs === 'number'
        ? Math.round(variant.latencyMs - baseline.latencyMs)
        : null,
  };
  const verdictTransition: [ScorecardVerdict, ScorecardVerdict] = [baseline.verdict, variant.verdict];

  if (changedParameters.length === 0) {
    return {
      status: 'IDENTICAL_NO_VARIATION',
      validAb: false,
      variedParameter,
      changedParameters: [],
      confoundingParameters: [],
      reason: `No controlled variable changed between baseline and variant (expected ${variedParameter} to vary).`,
      deltas,
      verdictTransition,
      recommendation: 'KEEP_BASELINE',
    };
  }

  const confoundingParameters = changedParameters.filter((p) => p !== variedParameter);
  if (confoundingParameters.length > 0 || changedParameters.length !== 1) {
    return {
      status: 'CONFOUNDED_NOT_AB',
      validAb: false,
      variedParameter,
      changedParameters,
      confoundingParameters,
      reason: `Confounded comparison: declared variedParameter="${variedParameter}", but observed changes in [${changedParameters.join(', ')}] (confounders: [${confoundingParameters.join(', ')}]). Multi-variable runs cannot attribute causal gain.`,
      deltas,
      verdictTransition,
      recommendation: 'REJECT_CONFOUNDED',
    };
  }

  let recommendation: ControlledBenchmarkComparisonResult['recommendation'];
  if (!baseline.verifiedLive || !variant.verifiedLive) {
    recommendation =
      variant.verdict === 'BLOCKED'
        ? 'KEEP_BASELINE'
        : baseline.verdict === 'BLOCKED' && variant.preRenderScore > baseline.preRenderScore
          ? 'INCONCLUSIVE_UNVERIFIED'
          : 'INCONCLUSIVE_UNVERIFIED';
  } else if (
    variant.verdict === 'PASS' &&
    (baseline.verdict !== 'PASS' ||
      deltas.overallWeightedScoreDelta >= 1 ||
      (deltas.overallWeightedScoreDelta >= -0.5 && deltas.creditCostDelta < 0))
  ) {
    recommendation = 'ADOPT_VARIANT';
  } else {
    recommendation = 'KEEP_BASELINE';
  }

  return {
    status: 'VALID_SINGLE_VARIABLE_AB',
    validAb: true,
    variedParameter,
    changedParameters,
    confoundingParameters: [],
    reason: `Valid single-variable A/B comparison isolating ${variedParameter} (${normalizeParamVal(baseline[variedParameter])} -> ${normalizeParamVal(variant[variedParameter])}).`,
    deltas,
    verdictTransition,
    recommendation,
  };
}
