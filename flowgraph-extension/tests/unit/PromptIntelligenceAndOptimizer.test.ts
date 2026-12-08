import { describe, expect, it } from 'vitest';
import {
  detectPromptContradictions,
  type PromptContradictionCode,
} from '../../src/agent/planner/PromptContradictionDetector';
import {
  compileShotPrompt,
  compileStructuredPrompt,
  stripFutureActionForStillFrame,
} from '../../src/agent/planner/PromptCompiler';
import { compileVideoIntent, parseVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import {
  chooseConfig,
  inspectRegistryCapabilities,
} from '../../src/agent/planner/CapabilityResolver';
import {
  normalizeOptimizerWeights,
  optimizeWorkflowCandidates,
} from '../../src/agent/planner/WorkflowConfigOptimizer';
import { auditPrompt } from '../../src/ui/studio/promptSkills/promptRules';

describe('Section 6/13 Fix — qa_fold_place Cooking Hardcode Leak Isolation', () => {
  it('injects ZERO kitchen/cooking audio into process_asmr paper-folding workflows while preserving culinary ASMR for real cooking', () => {
    const foldPlan = compileVideoIntent(
      {
        genre: 'process_asmr',
        genreId: 'asmr',
        durationSeconds: 12,
        aspectRatio: '16:9',
        style: 'Clean overhead craft studio, soft natural daylight',
        entities: [
          {
            id: 'origami_sheet',
            description: 'Crisp square cream washi paper sheet on dark walnut desk mat',
            consistency: 'strict',
          },
        ],
        shots: [
          {
            id: 'S1',
            strategy: 'keyframe_i2v',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Hands fold the square cream washi paper diagonally along a clean sharp center crease',
            camera: 'Static top-down flat-lay framing',
            audio: 'Crisp paper fold crease and gentle finger press foley',
            entityIds: ['origami_sheet'],
          },
          {
            id: 'S2',
            strategy: 'keyframe_i2v',
            durationSeconds: 6,
            boundary: 'continuous',
            action: 'Hands align and place the folded triangle neatly onto the center of the walnut mat',
            camera: 'Static top-down flat-lay framing',
            audio: 'Soft paper slide and quiet placement tap on wooden mat',
            entityIds: ['origami_sheet'],
          },
        ],
      },
      'proj-fold-place',
    );

    const s0Prompt = foldPlan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '';
    const s1Prompt = foldPlan.nodes.find((n) => n.alias === 'shot1p')?.config.prompt ?? '';

    expect(s0Prompt).toContain('Crisp paper fold crease');
    expect(s1Prompt).toContain('Soft paper slide and quiet placement tap');
    expect(s0Prompt.toLowerCase()).not.toMatch(/\b(?:kitchen|cook|wok|sizzle|culinary|stock laughter)\b/);
    expect(s1Prompt.toLowerCase()).not.toMatch(/\b(?:kitchen|cook|wok|sizzle|culinary|stock laughter)\b/);

    // Genuine cooking workflow STILL gets kitchen ASMR protection when no music policy is set
    const cookingPlan = compileVideoIntent(
      {
        genre: 'cooking recipe',
        genreId: 'cooking',
        durationSeconds: 12,
        aspectRatio: '16:9',
        entities: [],
        shots: [
          {
            id: 'C1',
            strategy: 't2v',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Chef tosses marinated chicken and lemongrass in a hot cast-iron wok',
            entityIds: [],
          },
          {
            id: 'C2',
            strategy: 't2v',
            durationSeconds: 6,
            boundary: 'hard_cut',
            action: 'Chef plates the glossy stir-fry onto a warm ceramic dish',
            entityIds: [],
          },
        ],
      },
      'proj-real-cooking',
    );
    const c0Prompt = cookingPlan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '';
    expect(c0Prompt).toContain('Pure natural kitchen ASMR sound only');
  });
});

describe('Section 12/13 Fix — keyframe_10 Containment, Vessel Material & Medium Lock Preservation', () => {
  it('preserves "clear glass bowl", "raw cut chicken inside clear glass bowl", and "3D anime" medium lock in keyframe_i2v even when visualStart is supplied', () => {
    const visuals = new Map([
      [
        'S_MARINATE',
        {
          visualStart: 'Orange cat chef in green apron stands behind wooden kitchen counter ready to marinate',
          visualEnd: 'Chicken pieces are evenly coated with glossy amber marinade inside the bowl',
        },
      ],
    ]);

    const plan = compileVideoIntent(
      {
        genre: '3D anime cooking',
        genreId: 'cooking',
        mediumLock: '3D anime',
        hardConstraints: ['green apron', 'clear glass bowl', 'raw cut chicken inside clear glass bowl', '3D anime'],
        durationSeconds: 12,
        aspectRatio: '16:9',
        style: 'Warm cozy cel-shaded kitchen lighting, strictly non-photorealistic',
        entities: [
          {
            id: 'muop',
            description: 'Chubby orange tabby cat chef wearing a green apron',
            consistency: 'strict',
            dna: {
              ageGender: 'Young adult cartoon cat chef',
              face: 'Round whiskered face, bright amber eyes',
              hair: 'Soft orange striped fur',
              wardrobe: 'Crisp emerald green apron tied neatly',
              proportions: 'Compact stylized 3D anime cat proportions',
              accessories: 'Small wooden tasting spoon',
              personality: 'Focused, cheerful culinary artisan',
              forbiddenDrift: 'never blue apron, never human hands, never photorealistic live-action',
            },
          },
        ],
        shots: [
          {
            id: 'S_PREP',
            strategy: 'reference',
            durationSeconds: 6,
            boundary: 'initial',
            action: 'Muop inspects fresh lemongrass stalks beside an empty cutting board',
            camera: 'Medium shot',
            entityIds: ['muop'],
          },
          {
            id: 'S_MARINATE',
            strategy: 'keyframe_i2v',
            durationSeconds: 6,
            boundary: 'hard_cut',
            initialContainment: 'Every raw cut chicken piece is already inside clear glass bowl; cutting board is empty',
            action:
              'Muop pours liquid seasoning from a small clear cup into raw cut chicken inside clear glass bowl, then stirs until glossy and coated',
            camera: 'High-angle medium close-up, slow push-in',
            entityIds: ['muop'],
          },
        ],
      },
      'proj-keyframe-10',
      [],
      [],
      { shotVisuals: visuals },
    );

    const keyframePrompt = plan.nodes.find((n) => n.alias === 'shot1keyp')?.config.prompt ?? '';
    expect(keyframePrompt.length).toBeLessThanOrEqual(1150);
    expect(keyframePrompt.toLowerCase()).toContain('3d anime');
    expect(keyframePrompt.toLowerCase()).toContain('clear glass bowl');
    expect(keyframePrompt.toLowerCase()).toContain('raw cut chicken');
    expect(keyframePrompt.toLowerCase()).toContain('inside clear glass bowl');
    expect(keyframePrompt.toLowerCase()).toContain('green apron');
    // Future completion outcome ("stirs until glossy and coated" / "Ending visible state") MUST NOT leak into start_frame!
    expect(keyframePrompt.toLowerCase()).not.toContain('until glossy');
    expect(keyframePrompt.toLowerCase()).not.toContain('ending visible state');
    // Active camera motion ("slow push-in") is stripped from still start_frame while kept on video shot
    expect(keyframePrompt.toLowerCase()).not.toContain('push-in');
    const videoPrompt = plan.nodes.find((n) => n.alias === 'shot1p')?.config.prompt ?? '';
    expect(videoPrompt.toLowerCase()).toContain('push-in');
  });

  it('includes ALL Character DNA facets (Proportions, Accessories, Expression, Anti-drift, Wardrobe) in Hero Ref without .slice(0,4) truncation', () => {
    const plan = compileVideoIntent(
      {
        genre: '3D animated comedy',
        durationSeconds: 8,
        aspectRatio: '16:9',
        style: '3D anime stylized cel shading, strictly non-photorealistic',
        entities: [
          {
            id: 'chef_cat',
            description: 'Orange tabby cat chef wearing a green apron',
            consistency: 'strict',
            dna: {
              ageGender: 'Young cat chef',
              face: 'Round expressive cheeks, amber eyes',
              hair: 'Orange tabby fur with cream chin',
              wardrobe: 'Forest green apron with front pocket',
              proportions: 'Chibi 2.5-head-tall proportions',
              accessories: 'Miniature bamboo spatula on belt',
              personality: 'Proud playful grin',
              forbiddenDrift: 'never blue apron, never humanoid hands, never photorealistic',
            },
          },
        ],
        shots: [
          {
            id: 'S1',
            strategy: 'reference',
            durationSeconds: 8,
            boundary: 'initial',
            action: 'Chef cat waves cheerfully behind a wooden prep table',
            entityIds: ['chef_cat'],
          },
        ],
      },
      'proj-hero-ref-dna',
    );

    const heroRefPrompt = plan.nodes.find((n) => n.alias === 'anchor0p')?.config.prompt ?? '';
    expect(heroRefPrompt).toContain('Wardrobe: Forest green apron with front pocket');
    expect(heroRefPrompt).toContain('Proportions: Chibi 2.5-head-tall proportions');
    expect(heroRefPrompt).toContain('Accessories: Miniature bamboo spatula on belt');
    expect(heroRefPrompt).toContain('Expression: Proud playful grin');
    expect(heroRefPrompt).toContain('Anti-drift: never blue apron, never humanoid hands, never photorealistic');
  });
});

describe('Section 12 — 16-Slot PromptCompiler, Role Differentiation & HARD_CONSTRAINT Compaction Protection', () => {
  it('differentiates image/start_frame, video, reference, end_frame, and repair prompt roles cleanly and keeps acceptanceCriteria out of provider char budget by default', () => {
    const sharedSlots = {
      shotPurpose: 'Demonstrate clean liquid transfer into marinating bowl',
      subjectIdentity: [{ id: 'MUOP', description: 'Orange tabby cat chef wearing green apron; Anti-drift: never blue apron' }],
      startingState: 'Every raw diced chicken piece rests inside the clear glass bowl; small clear cup holds amber sauce beside bowl; cutting board is empty',
      spatialArrangement: 'Center: clear glass bowl; Right: small clear cup; Left: empty wooden cutting board',
      primaryAction: 'Muop lifts the small clear cup and pours amber sauce smoothly over the chicken',
      actionChronology: ['0-2s paw grasps clear cup', '2-5s steady amber stream pours into bowl', '5-6s empty cup set down'],
      intermediateStates: ['Cup half-empty mid-pour while top chicken pieces glisten'],
      motionDirection: 'Clockwise wrist tilt from right to center',
      endingState: 'Small clear cup is completely empty on counter; all chicken inside clear glass bowl is coated in amber sauce',
      camera: 'High-angle 45-degree close-up, slow push-in',
      lighting: 'Soft warm morning key light',
      visualStyle: 'Stylized cel-shaded',
      mediumLock: '3D anime',
      audio: 'Gentle liquid pour trickle and glass clink, no background music',
      continuity: 'Full-bleed edge-to-edge frame, no text',
      negativeConstraints: ['human hands', 'subtitles'],
      acceptanceCriteria: ['Cup must end empty', 'Zero chicken pieces outside clear glass bowl', 'Apron remains green'],
      hardConstraints: ['green apron', 'clear glass bowl', '3D anime', 'no human hands'],
    };

    const startCompiled = compileStructuredPrompt({ ...sharedSlots, promptRole: 'start_frame' });
    expect(startCompiled.role).toBe('start_frame');
    expect(startCompiled.acceptanceCriteria).toHaveLength(3);
    expect(startCompiled.text).not.toContain('Acceptance:');
    expect(startCompiled.text).toContain('Every raw diced chicken piece rests inside the clear glass bowl');
    expect(startCompiled.text).toContain('3D anime');
    expect(startCompiled.text).not.toContain('coated in amber sauce');
    expect(startCompiled.text).not.toContain('0-2s');
    expect(startCompiled.text).not.toContain('Audio:');
    expect(startCompiled.text).not.toContain('push-in');

    const videoCompiled = compileStructuredPrompt({ ...sharedSlots, promptRole: 'video' });
    expect(videoCompiled.text).toContain('0-2s paw grasps clear cup');
    expect(videoCompiled.text).toContain('Intermediate state:');
    expect(videoCompiled.text).toContain('Ending state:');
    expect(videoCompiled.text).toContain('Audio: Gentle liquid pour trickle');
    expect(videoCompiled.text).toContain('push-in');

    const endCompiled = compileStructuredPrompt({ ...sharedSlots, promptRole: 'end_frame' });
    expect(endCompiled.text).toContain('Small clear cup is completely empty on counter');
    expect(endCompiled.text).not.toContain('small clear cup holds amber sauce');
    expect(endCompiled.text).not.toContain('Audio:');

    const refCompiled = compileStructuredPrompt({ ...sharedSlots, promptRole: 'reference' });
    expect(refCompiled.text).toContain('MUOP:');
    expect(refCompiled.text).toContain('green apron');
    expect(refCompiled.text).not.toContain('0-2s');
    expect(refCompiled.text).not.toContain('Audio:');

    const repairCompiled = compileStructuredPrompt({
      core: ['Muop stands by blue apron defect and raw chicken on cutting board'],
      repairTargetDefect: 'raw chicken on cutting board',
      repairCorrection: 'Every raw cut chicken piece is strictly inside the clear glass bowl and the wooden cutting board is completely empty',
      verifiedPassingAttributes: ['Warm morning lighting and 3D anime cel-shaded linework remain locked'],
      subjectIdentity: sharedSlots.subjectIdentity,
      mediumLock: '3D anime',
      hardConstraints: sharedSlots.hardConstraints,
      promptRole: 'repair',
    });
    expect(repairCompiled.text).toContain('Every raw cut chicken piece is strictly inside the clear glass bowl');
    expect(repairCompiled.text).not.toContain('raw chicken on cutting board');
    expect(repairCompiled.text).toContain('Warm morning lighting and 3D anime cel-shaded linework remain locked');
  });

  it('deduplicates repeated phrases and compacts soft adjectives while NEVER truncating hardConstraints, Anti-drift, wardrobe colors, vessel materials, or containment locks at 1150 chars', () => {
    const bloatedEnv =
      'Very remarkably atmospheric cozy sunlit wooden kitchen interior with volumetric dust motes, rich tactile textures, gentle ambient haze, and warm morning rim glow, cozy sunlit wooden kitchen interior with volumetric dust motes '.repeat(
        3,
      );
    const bloatedStyle =
      'Extremely beautifully detailed stylized cel-shaded cinema with subtle film grain, cinematic bokeh falloff, and volumetric dust motes '.repeat(
        3,
      );
    const bloatedEntityDesc =
      'Very adorable expressive chubby ginger tabby cat artisan wearing an emerald green apron with finely stitched linen pockets and soft fluffy fur '.repeat(
        3,
      ) + '; Anti-drift: never blue apron, never human hands, keep round cat ears';

    const hardConstraints = [
      'emerald green apron',
      'clear glass bowl',
      'raw cut chicken inside the clear glass bowl',
      'wooden cutting board is empty',
      'no human hands',
      '3D anime',
    ];

    const res = compileShotPrompt({
      camera: 'High-angle medium close-up',
      core: ['Cat chef pours amber marinade smoothly from a small clear glass cup over the chicken'],
      spatial:
        'Every raw cut chicken piece is inside the clear glass bowl; wooden cutting board is empty; decorative ceramic herb pots sit softly blurred along the far background shelf '.repeat(
          2,
        ),
      environment: bloatedEnv,
      lighting: 'Warm golden morning sunlight with very remarkably atmospheric volumetric dust motes and gentle ambient haze',
      style: bloatedStyle,
      mediumLock: '3D anime',
      entities: [{ id: 'CHEF_MUOP', description: bloatedEntityDesc }],
      hardConstraints,
      maxChars: 1150,
    });

    expect(res.compacted).toBe(true);
    expect(res.text.length).toBeLessThanOrEqual(1150);
    expect(res.text).toContain('CHEF_MUOP:');
    expect(res.text).toContain('Anti-drift: never blue apron, never human hands, keep round cat ears');
    for (const hc of hardConstraints) {
      expect(res.text.toLowerCase()).toContain(hc.toLowerCase());
    }
    // Verify stripFutureActionForStillFrame helper directly too
    expect(
      stripFutureActionForStillFrame(
        '0-2s Raw diced chicken rests inside clear glass bowl. 2-6s Chef pours sauce, then stirs until glossy. Then hard cut to wok.',
      ),
    ).toBe('Raw diced chicken rests inside clear glass bowl');
  });
});

describe('Section 12 — PromptContradictionDetector & promptRules.ts Upgrades', () => {
  const codesOf = (...args: Parameters<typeof detectPromptContradictions>): PromptContradictionCode[] =>
    detectPromptContradictions(...args).map((c) => c.code);

  it('catches static + push-in, push-in + pull-back, future-cut leaks, still-keyframe motion leaks, spatial bowl-vs-board conflicts, silent+dialogue conflicts, medium conflicts, and hardConstraint violations', () => {
    // 1. Static + push-in AND push-in + pull-back
    expect(
      codesOf('Chef slices garlic on wooden board', { camera: 'Static locked-off top-down camera, slow push-in' }),
    ).toContain('MULTI_CAMERA_MOVE_CONFLICT');
    expect(
      codesOf('Slow push-in onto the bowl then wide pull-back revealing the kitchen'),
    ).toContain('MULTI_CAMERA_MOVE_CONFLICT');

    // 2. Intra-shot future cut / time-jump leaks
    expect(
      codesOf('Cat chef tosses chicken in marinade, then hard cut to sizzling wok after 20 minutes'),
    ).toContain('INTRA_SHOT_FUTURE_CUT_LEAK');
    expect(codesOf('Chop lemongrass finely; cut to wok with hot oil')).toContain('INTRA_SHOT_FUTURE_CUT_LEAK');

    // 3. Still keyframe motion / completion leaks
    expect(
      codesOf('Raw chicken in bowl, then stirs vigorously until golden-brown and finally plated', {
        promptRole: 'start_frame',
      }),
    ).toContain('STILL_KEYFRAME_MOTION_LEAK');

    // 4. Spatial containment conflict (chicken inside bowl AND on cutting board; empty board AND item on board)
    expect(
      codesOf(
        'Raw cut chicken inside the clear glass bowl while diced chicken pieces sit on the wooden cutting board',
      ),
    ).toContain('SPATIAL_CONTAINMENT_CONFLICT');
    expect(
      codesOf('The cutting board is empty, with chopped chicken on the cutting board'),
    ).toContain('SPATIAL_CONTAINMENT_CONFLICT');
    // Negated "no chicken on the cutting board" MUST NOT false-trigger!
    expect(
      codesOf('Raw cut chicken inside the clear glass bowl; cutting board is empty, no chicken on the cutting board'),
    ).not.toContain('SPATIAL_CONTAINMENT_CONFLICT');

    // 5. Silent speaker + dialogue conflict
    expect(
      codesOf('Chef nods quietly at the stove', {
        speakerIds: [],
        dialogue: '"Bây giờ mình cho nước sốt vào nhé!"',
      }),
    ).toContain('SILENT_SPEAKER_DIALOGUE_CONFLICT');

    // 6. Medium style conflict (3D anime vs photorealistic live-action, ignoring "non-photorealistic")
    expect(
      codesOf('3D anime cat chef stirring soup in photorealistic live-action DSLR footage'),
    ).toContain('MEDIUM_STYLE_CONFLICT');
    expect(
      codesOf('3D anime cat chef stirring soup, strictly non-photorealistic, never live-action'),
    ).not.toContain('MEDIUM_STYLE_CONFLICT');

    // 7. Hard constraint violations (green apron -> blue apron; no human hands -> human hand; clear glass bowl -> opaque ceramic bowl)
    expect(
      codesOf('Orange cat chef wearing a blue apron stirs the bowl with a human hand', {
        hardConstraints: ['green apron', 'no human hands', 'clear glass bowl'],
      }),
    ).toEqual(expect.arrayContaining(['HARD_CONSTRAINT_VIOLATION']));
    const violations = detectPromptContradictions(
      'Orange cat chef wearing a blue apron stirs an opaque ceramic bowl with a human hand',
      { hardConstraints: ['green apron', 'no human hands', 'clear glass bowl'] },
    ).filter((c) => c.code === 'HARD_CONSTRAINT_VIOLATION');
    expect(violations).toHaveLength(3);
  });

  it('upgrades promptRules.auditPrompt to catch push-in/pull-back camera conflicts and future-cut leaks while allowing single push-in/pull-back moves', () => {
    expect(auditPrompt('Static locked-off camera with slow push-in on the bowl').map((i) => i.code)).toContain(
      'CAMERA_MOVE_CONFLICT',
    );
    expect(auditPrompt('Slow push-in on character face, then wide pull-back across courtyard').map((i) => i.code)).toContain(
      'CAMERA_MOVE_CONFLICT',
    );
    expect(auditPrompt('Chef marinates chicken, then hard cut to wok after 20 minutes').map((i) => i.code)).toContain(
      'FUTURE_CUT_LEAK',
    );
    // Single smooth camera move remains 100% clean
    expect(auditPrompt('Slow push-in, eye-level macro on warm ceramic teacup')).toEqual([]);
    expect(auditPrompt('Wide pull-back revealing sunlit rooftop garden')).toEqual([]);
  });

  it('accepts expanded optional intent/shot fields in workflowIntentParser while strictly rejecting unknown typos', () => {
    const parsed = parseVideoIntent({
      genre: 'cooking',
      genreId: 'cooking',
      mediumLock: '3D anime',
      hardConstraints: ['green apron', 'clear glass bowl'],
      durationSeconds: 6,
      aspectRatio: '16:9',
      atomicActions: [{ actionId: 'a1', verbClass: 'pour_stream' }],
      objectLedger: [{ id: 'chicken', container: 'clear glass bowl', processingState: 'raw cut' }],
      entities: [],
      shots: [
        {
          id: 'S1',
          action: 'Pour sauce into raw cut chicken inside clear glass bowl',
          initialContainment: 'Raw cut chicken inside clear glass bowl; cutting board is empty',
          promptRole: 'video',
          mediumLock: '3D anime',
          hardConstraints: ['no human hands'],
          atomicActions: [{ actionId: 'a1', verbClass: 'pour_stream' }],
          objectLedger: { entries: [{ id: 'chicken', container: 'clear glass bowl' }] },
          durationSeconds: 6,
          entityIds: [],
          boundary: 'initial',
          strategy: 'keyframe_i2v',
        },
      ],
    });
    expect(parsed.genreId).toBe('cooking');
    expect(parsed.mediumLock).toBe('3D anime');
    expect(parsed.hardConstraints).toEqual(['green apron', 'clear glass bowl']);
    expect(parsed.shots[0]?.initialContainment).toContain('clear glass bowl');

    expect(() =>
      parseVideoIntent({
        genre: 'cooking',
        durationSeconds: 6,
        aspectRatio: '16:9',
        entities: [],
        typoTopLevelKey: true,
        shots: [{ id: 'S1', action: 'Stir bowl', durationSeconds: 6, entityIds: [], boundary: 'initial' }],
      }),
    ).toThrow(/UNKNOWN_INTENT_FIELD/);

    expect(() =>
      parseVideoIntent({
        genre: 'cooking',
        durationSeconds: 6,
        aspectRatio: '16:9',
        entities: [],
        shots: [
          {
            id: 'S1',
            action: 'Stir bowl',
            durationSeconds: 6,
            entityIds: [],
            boundary: 'initial',
            typoShotKey: 'oops',
          },
        ],
      }),
    ).toThrow(/UNKNOWN_SHOT_FIELD/);
  });

  it('handles category-prefixed CreativeBriefLock hardConstraints cleanly and avoids NP false positives on "wooden spoon inside bowl"', () => {
    const prefixedConstraints = [
      'forbidden: no blue',
      'wardrobe: green apron',
      'character: orange cat',
      'forbidden: no human hands',
      'material: clear glass bowl',
      'medium_style: 3D anime',
      'actor_ownership: orange cat performs all physical actions directly without human hands',
    ];

    // 1. Character reference sheet should not receive scene-prop "clear glass bowl" or raw "wardrobe:" prefix tags
    const refCompiled = compileShotPrompt({
      core: ['3D anime orange cartoon cat chef, white muzzle, bright emerald green apron, furry feline paws'],
      style: '3D anime studio turnaround',
      mediumLock: '3D anime',
      hardConstraints: prefixedConstraints,
      promptRole: 'reference',
      isStillKeyframe: true,
    });
    expect(refCompiled.text).not.toContain('wardrobe:');
    expect(refCompiled.text).not.toContain('clear glass bowl');
    expect(refCompiled.text).not.toMatch(/\bblue\b/i);

    // 2. "wooden spoon inside bowl" must NOT false-positive as wooden bowl when "material: clear glass bowl" is locked,
    // whereas actual "wooden mixing bowl" MUST still trigger HARD_CONSTRAINT_VIOLATION!
    const validBowlWithWoodenSpoon = detectPromptContradictions(
      '3D anime orange cat chef in bright green apron pours seasoning into clear glass mixing bowl with wooden spoon inside bowl; no human hands.',
      { hardConstraints: prefixedConstraints, mediumLock: '3D anime' },
    );
    expect(validBowlWithWoodenSpoon).toEqual([]);

    const actualDriftedWoodenBowl = detectPromptContradictions(
      '3D anime orange cat chef in bright green apron pours seasoning into wooden mixing bowl; no human hands.',
      { hardConstraints: prefixedConstraints, mediumLock: '3D anime' },
    );
    expect(actualDriftedWoodenBowl.some((c) => c.code === 'HARD_CONSTRAINT_VIOLATION')).toBe(true);
  });

  it('prevents negative garment hardConstraints ("no black gloves") from falling through as positive color locks and recognizes "-free" negations', () => {
    // Compliant prompt wearing white gloves under "no black gloves" MUST NOT trigger positive color-drift false positive!
    const compliantWhiteGloves = detectPromptContradictions(
      'Artisan hands wearing crisp white cotton gloves fold ivory paper in clay-free realism; no black gloves.',
      {
        hardConstraints: ['forbidden: no black gloves', 'no black gloves', 'forbidden: no clay'],
      },
    );
    expect(compliantWhiteGloves).toEqual([]);

    // Actual violation introducing black gloves MUST still trigger HARD_CONSTRAINT_VIOLATION
    const violatedBlackGloves = detectPromptContradictions(
      'Artisan hands wearing matte black gloves fold ivory paper on the desk.',
      {
        hardConstraints: ['forbidden: no black gloves'],
      },
    );
    expect(violatedBlackGloves.some((c) => c.code === 'HARD_CONSTRAINT_VIOLATION')).toBe(true);
  });

  it('scopes project-wide character: and wardrobe: hard locks to active characters so Character A locks never leak onto Character B solo prompts while preserving single-protagonist locks and compacting 0-entity shots', () => {
    const multiCharProjectLocks = [
      'character: red fox',
      'wardrobe: red scarf',
      'medium_style: 3D animation',
      'forbidden: no subtitles',
    ];

    // 1. Character B (owl_guest) solo DNA sheet MUST NOT receive Character A's "red fox" or "red scarf"
    const owlDnaSheet = compileShotPrompt({
      core: ['Wise snowy white owl guest with round brass spectacles and brown tweed vest'],
      entities: [
        { id: 'Face', description: 'Large amber owl eyes behind round brass spectacles' },
        { id: 'Wardrobe', description: 'Brown tweed vest' },
        { id: 'Anti-drift', description: 'never human hands' },
      ],
      style: '3D animation studio character turnaround',
      mediumLock: '3D animation',
      hardConstraints: multiCharProjectLocks,
      promptRole: 'reference',
      isStillKeyframe: true,
    });
    expect(owlDnaSheet.text.toLowerCase()).toContain('owl');
    expect(owlDnaSheet.text.toLowerCase()).not.toContain('fox');
    expect(owlDnaSheet.text.toLowerCase()).not.toContain('red scarf');

    // 2. Character B (owl_guest) solo keyframe MUST NOT receive Character A's "red fox" or "red scarf"
    const owlSoloKeyframe = compileShotPrompt({
      camera: 'Medium close-up',
      startingState: 'Owl guest sits calmly at the corner oak table holding a porcelain teacup',
      entities: [
        {
          id: 'owl_guest',
          description: 'Wise snowy white owl guest wearing brown tweed vest',
        },
      ],
      mediumLock: '3D animation',
      hardConstraints: multiCharProjectLocks,
      promptRole: 'start_frame',
      isStillKeyframe: true,
    });
    expect(owlSoloKeyframe.text.toLowerCase()).toContain('owl_guest');
    expect(owlSoloKeyframe.text.toLowerCase()).not.toContain('fox');
    expect(owlSoloKeyframe.text.toLowerCase()).not.toContain('red scarf');

    // 3. Character A (fox_barista) solo shot where LLM omitted "red scarf" MUST still preserve "red scarf"!
    const foxSoloShot = compileShotPrompt({
      camera: 'Medium shot',
      core: ['Fox barista steams milk behind the espresso counter'],
      entities: [{ id: 'fox_barista', description: 'Friendly red fox barista' }],
      mediumLock: '3D animation',
      hardConstraints: multiCharProjectLocks,
      promptRole: 'video',
    });
    expect(foxSoloShot.text.toLowerCase()).toContain('red fox');
    expect(foxSoloShot.text.toLowerCase()).toContain('red scarf');

    // 4. 0-entity object/hands-only workflow ("fold_and_place" / "product_demo") triggers Stage-4 soft-slot fallback compaction cleanly <= 1150 chars
    const zeroEntityCompacted = compileShotPrompt({
      camera: 'Locked-off overhead 90-degree macro close-up',
      startingState:
        'Unfolded crisp white square origami sheet lies centered flat on matte walnut workbench beside open kraft gift box',
      core: [
        'Gloved hands fold diagonal valley creases with razor-sharp symmetry, tuck wing flaps inward with zero V-gap, and place finished paper crane flat inside kraft gift box',
      ],
      actionChronology: [
        '0-2s fingertips align bottom corner to top corner and press crisp diagonal crease',
        '2-4s fold left and right edges symmetrically to center crease line with zero V-gap',
        '4-6s lift finished white paper crane cleanly and set flat inside open kraft gift box',
      ],
      endingState:
        'Finished white paper crane rests flat and centered inside open kraft gift box on empty walnut workbench',
      spatial:
        'Center: matte walnut craft area; Right: open kraft gift box with clean inner liner; Background: softly blurred minimalist studio shelf props and warm rim highlights '.repeat(
          3,
        ),
      environment:
        'Very remarkably atmospheric quiet Japanese craft workshop interior with warm wooden textures, floating volumetric dust motes, and gentle ambient studio depth '.repeat(
          3,
        ),
      lighting:
        'Soft diffused overhead key light with warm tungsten edge rim, subtle falloff, and remarkably atmospheric natural shadow gradients '.repeat(
          2,
        ),
      style:
        'Photorealistic live-action macro product cinematography with ultra-crisp paper fiber micro-texture, shallow depth of field, and natural filmic contrast '.repeat(
          3,
        ),
      mediumLock: 'photorealistic live-action',
      audio: 'Crisp paper fold crease and gentle box placement foley only, NO background music, NO voiceover',
      continuity: 'Full-bleed edge-to-edge frame, no subtitles, no text overlay',
      entities: [],
      hardConstraints: ['forbidden: no black gloves', 'forbidden: no v-gap', 'medium_style: photorealistic live-action'],
      maxChars: 1150,
      promptRole: 'video',
    });
    expect(zeroEntityCompacted.compacted).toBe(true);
    expect(zeroEntityCompacted.text.length).toBeLessThanOrEqual(1150);
    expect(zeroEntityCompacted.text.toLowerCase()).toContain('photorealistic live-action');
    expect(zeroEntityCompacted.text.toLowerCase()).toContain('no black gloves');
    expect(zeroEntityCompacted.text.toLowerCase()).not.toContain('red scarf');
  });
});

describe('Sections 13 & 14 — WorkflowConfigOptimizer & Real Registry Capability Alignment', () => {
  it('avoids Veo 8s r2v 2s-trim trap on 6s continuous shots, rejects videoLastFrame->references miswiring, and never trades HARD_CONSTRAINTs for cost', () => {
    const continuousCookingIntent = {
      genre: '3D anime cooking',
      genreId: 'cooking',
      mediumLock: '3D anime',
      hardConstraints: ['green apron', 'clear glass bowl', 'no human hands'],
      durationSeconds: 12,
      aspectRatio: '16:9',
      serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      entities: [
        {
          id: 'muop',
          description: 'Orange tabby cat chef wearing green apron',
          consistency: 'strict',
          dna: {
            face: 'Round amber eyes',
            wardrobe: 'Green apron',
            forbiddenDrift: 'never blue apron',
          },
        },
      ],
      shots: [
        {
          id: 'S1',
          durationSeconds: 6,
          boundary: 'initial',
          initialContainment: 'Raw cut chicken inside clear glass bowl; cutting board is empty',
          action: 'Muop pours amber marinade from small clear cup into raw cut chicken inside clear glass bowl',
          entityIds: ['muop'],
        },
        {
          id: 'S2',
          durationSeconds: 6,
          boundary: 'continuous',
          action: 'Muop stirs the marinated chicken smoothly inside the clear glass bowl with a wooden spoon',
          entityIds: ['muop'],
        },
      ],
    };

    const caps = inspectRegistryCapabilities('16:9', 'SERVICE_TIER_INTERMEDIATE');
    // Verify real registry truths: Omni supports 3..15s integer slider; Veo r2v on INTERMEDIATE is 8s-only
    const omniR2v = caps.operations.find((o) => o.kind === 'reference' && o.familyName === 'Omni 1.2 Flash');
    const veoR2v = caps.operations.find((o) => o.kind === 'reference' && o.familyName === 'Veo 3.1 - Lite');
    expect(omniR2v?.supportedDurationsSeconds).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(veoR2v?.supportedDurationsSeconds).toEqual([8]);

    const result = optimizeWorkflowCandidates(continuousCookingIntent, caps, {
      stateConservation: 18,
      actionCompleteness: 16,
      temporalContinuity: 14,
      userIntentFidelity: 14,
      workflowConfiguration: 12,
      creditEfficiency: 6,
    });

    // Recommended candidate MUST be valid, preserve hard constraints, have 0s trim waste, and wire S2 via last_frame_to_i2v_image!
    expect(result.recommended.valid).toBe(true);
    expect(result.recommended.hardConstraintsPreserved).toBe(true);
    expect(result.recommended.totalTrimWasteSeconds).toBe(0);
    expect(result.recommended.shots[0]?.modelFamily).toBe('Omni 1.2 Flash');
    expect(result.recommended.shots[0]?.generatedDurationSeconds).toBe(6);
    expect(result.recommended.shots[0]?.strategy).toBe('keyframe_i2v');
    expect(result.recommended.shots[0]?.startFrameWiring).toBe('keyframe_to_i2v_image');
    expect(result.recommended.shots[1]?.nodeKind).toBe('i2v');
    expect(result.recommended.shots[1]?.startFrameWiring).toBe('last_frame_to_i2v_image');

    // Veo 8s r2v candidate MUST be rejected due to CONTINUATION_AFTER_TRIM_UNSUPPORTED (8s generated > 6s requested before continuous S2)!
    const veoR2vCandidate = result.candidates.find((c) => c.candidateId === 'veo_reference_r2v')!;
    expect(veoR2vCandidate.valid).toBe(false);
    expect(
      veoR2vCandidate.rejectionReasons.some((r) => r.includes('CONTINUATION_AFTER_TRIM_UNSUPPORTED')),
    ).toBe(true);

    // Miswired videoLastFrame -> references candidate MUST be rejected!
    const miswiredCandidate = result.candidates.find((c) => c.candidateId === 'miswired_last_frame_to_references')!;
    expect(miswiredCandidate.valid).toBe(false);
    expect(
      miswiredCandidate.rejectionReasons.some((r) =>
        r.includes('INVALID_CONTINUATION_PORT_LAST_FRAME_TO_REFERENCES'),
      ),
    ).toBe(true);

    // Unanchored T2V budget candidate MUST be rejected for trading away HARD_CONSTRAINTs / strict identity!
    const budgetT2vCandidate = result.candidates.find((c) => c.candidateId === 'unanchored_t2v_budget')!;
    expect(budgetT2vCandidate.valid).toBe(false);
    expect(budgetT2vCandidate.hardConstraintsPreserved).toBe(false);
    expect(
      budgetT2vCandidate.rejectionReasons.some((r) => r.includes('HARD_CONSTRAINT_COMPROMISED_FOR_COST')),
    ).toBe(true);

    // Confirm appliedIntent compiles cleanly into a valid FlowGraph DAG!
    const compiled = compileVideoIntent(result.appliedIntent, 'proj-optimized');
    expect(compiled.methods).toEqual(['i2v', 'i2v']);
  });

  it('selects Veo 3.1 - Lite for 8s+8s Extend Forward master dialogue and Omni 1.2 Flash for >8s (10s) single shots while keeping chooseConfig backward compatible', () => {
    // Backward-compatible chooseConfig assertions
    expect(chooseConfig('t2i', '16:9', 'SERVICE_TIER_INTERMEDIATE', undefined, 'draft')?.model).toBe(
      '🍌 Nano Banana 2 Lite',
    );
    expect(chooseConfig('reference', '16:9', 'SERVICE_TIER_INTERMEDIATE', 8, 'draft')).toMatchObject({
      model: 'Omni 1.2 Flash',
      resolution: '360p',
    });
    expect(chooseConfig('t2i', '16:9', 'SERVICE_TIER_INTERMEDIATE', undefined, 'master')?.model).toBe(
      '🍌 Nano Banana Pro',
    );
    expect(chooseConfig('reference', '16:9', 'SERVICE_TIER_INTERMEDIATE', 8, 'master')).toMatchObject({
      model: 'Veo 3.1 - Lite',
      resolution: '720p',
    });

    // 8s + 8s Extend Forward master dialogue -> Veo 3.1 - Lite (Omni has no extend mode)
    const extendDialogueResult = optimizeWorkflowCandidates({
      genre: 'dialogue drama',
      qualityTarget: 'master',
      durationSeconds: 16,
      aspectRatio: '16:9',
      entities: [
        {
          id: 'linh',
          description: '26yo detective in dark navy trench coat',
          consistency: 'strict',
          voice: 'calm Vietnamese female alto',
          dna: { face: 'sharp dark eyes', wardrobe: 'dark navy trench coat' },
        },
      ],
      shots: [
        {
          id: 'D1',
          durationSeconds: 8,
          boundary: 'initial',
          action: 'Linh speaks calmly under warm streetlamp rain',
          dialogue: '"Chúng ta chỉ có một cơ hội duy nhất tối nay."',
          speakerIds: ['linh'],
          entityIds: ['linh'],
        },
        {
          id: 'D2',
          durationSeconds: 8,
          boundary: 'extend',
          action: 'Linh turns toward the iron gate and listens intently',
          speakerIds: [],
          entityIds: ['linh'],
        },
      ],
    });
    expect(extendDialogueResult.recommended.valid).toBe(true);
    expect(extendDialogueResult.recommended.shots[0]?.modelFamily).toBe('Veo 3.1 - Lite');
    expect(extendDialogueResult.recommended.shots[1]?.modelFamily).toBe('Veo 3.1 - Lite');
    expect(extendDialogueResult.recommended.shots[1]?.nodeKind).toBe('extend');

    // 10s standalone shot (> Veo 8s ceiling) -> Omni 1.2 Flash 10s exact slider
    const tenSecResult = optimizeWorkflowCandidates({
      genre: 'process_manufacturing',
      durationSeconds: 10,
      aspectRatio: '16:9',
      entities: [],
      shots: [
        {
          id: 'M1',
          durationSeconds: 10,
          boundary: 'initial',
          action: 'Precision CNC brass gear milling cycle from blank disc to finished teeth',
          entityIds: [],
        },
      ],
    });
    expect(tenSecResult.recommended.valid).toBe(true);
    expect(tenSecResult.recommended.shots[0]?.modelFamily).toBe('Omni 1.2 Flash');
    expect(tenSecResult.recommended.shots[0]?.generatedDurationSeconds).toBe(10);
    expect(tenSecResult.recommended.totalTrimWasteSeconds).toBe(0);

    const weights = normalizeOptimizerWeights({ contentFidelity: 30, continuity: 30, configurationValidity: 20, modelSuitability: 10, executionReliability: 5, costEfficiency: 5 });
    expect(
      Math.abs(
        weights.contentFidelity +
          weights.continuity +
          weights.configurationValidity +
          weights.modelSuitability +
          weights.executionReliability +
          weights.costEfficiency -
          1,
      ),
    ).toBeLessThan(1e-6);
  });
});
