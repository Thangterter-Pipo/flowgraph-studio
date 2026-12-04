import { describe, expect, it } from 'vitest';
import { sanitizeCinematicText } from '../../src/agent/planner/PromptCompiler';
import { compileVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import {
  buildCookingShortsWorkflow,
  LEMONGRASS_CHILI_CHICKEN_SHORTS,
} from '../../src/ui/studio/CookingShortsWorkflow';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { portsForKind } from '../../src/ui/studio/ports';
import { supportedKinds } from '../../src/runtime/executors';
import { registryModelResolver } from '../../src/runtime/registryModelResolver';
import {
  computeClipLevelingGain,
  mixStitchPcm,
  parseAudioCrossfadeSeconds,
  stitchGain,
} from '../../src/runtime/stitch/StitchAudio';
import cinematographySkill from '../../src/agent/skills/production/cinematography/skill';
import promptEngineeringSkill from '../../src/agent/skills/production/prompt-engineering/skill';
import audioDesignSkill from '../../src/agent/skills/post-production/audio-design/skill';
import workflowPlanningSkill from '../../src/agent/skills/engineering/workflow-planning/skill';

describe('1) Camera hardware leak sanitization & Director skills', () => {
  it('rewrites positive tripod/rig/stand hardware words into clean framing while preserving explicit negations', () => {
    const locked = sanitizeCinematicText('Locked-off tripod shot over warm oak countertop');
    expect(locked.changed).toBe(true);
    expect(locked.text.toLowerCase()).not.toContain('tripod');
    expect(locked.text).toContain('static locked-off framing');

    const overhead = sanitizeCinematicText('Overhead tripod angle and overhead rig above wok');
    expect(overhead.changed).toBe(true);
    expect(overhead.text.toLowerCase()).not.toContain('tripod');
    expect(overhead.text.toLowerCase()).not.toContain('rig');
    expect(overhead.text).toContain('clean top-down flat-lay framing');

    const mounted = sanitizeCinematicText('Camera mounted on a tripod next to a camera stand');
    expect(mounted.text.toLowerCase()).not.toContain('tripod');
    expect(mounted.text.toLowerCase()).not.toContain('camera stand');

    const negated = sanitizeCinematicText('Clean flat-lay framing, NO tripod, no camera stand, without overhead rig, no hands from opposite sides.');
    expect(negated.text).toContain('NO tripod');
    expect(negated.text).toContain('no camera stand');
    expect(negated.text).toContain('without overhead rig');
  });

  it('Director skills forbid tripod hardware wording and enforce Kitchen Anchor + ASMR rules', () => {
    expect(cinematographySkill).not.toMatch(/\(locked-off tripod\b/i);
    expect(cinematographySkill).toContain('static locked-off framing');
    expect(promptEngineeringSkill).toContain('Kitchen Anchor');
    expect(audioDesignSkill).toContain('NO background music, NO piano, NO voiceover');
    expect(workflowPlanningSkill).toContain('Cooking / recipe formula');
  });
});

describe('2) 10-shot Gà Xào Sả Ớt Cooking Shorts template', () => {
  const graph = buildCookingShortsWorkflow(LEMONGRASS_CHILI_CHICKEN_SHORTS);

  it('registers in BUILTIN_TEMPLATES and passes graph validation with VideoLastFrame -> i2v chains', () => {
    expect(BUILTIN_TEMPLATES.some((t) => t.id === graph.id)).toBe(true);
    expect(graph.id).toBe('tpl-professional-cooking-shorts-ga-xao-sa-ot-10shot');

    const report = validateGraph(
      graph.nodes.map((n) => ({
        id: n.id,
        kind: n.data.kind,
        config: n.data.config,
        inputs: portsForKind(n.data.kind).inputs,
        outputs: portsForKind(n.data.kind).outputs,
      })),
      graph.edges,
      { activeProject: { projectId: 'test-cooking-10' }, supportedKinds, modelResolver: registryModelResolver },
    );
    expect(report.valid, JSON.stringify(report.errors)).toBe(true);

    // 4 continuous joins: S5->S6, S6->S7, S7->S8 (wok cluster) + S9->S10 (plating -> hero)
    expect(graph.nodes.filter((n) => n.data.kind === 'videoLastFrame')).toHaveLength(4);
    expect(graph.nodes.filter((n) => n.data.kind === 'i2v')).toHaveLength(4);
    expect(graph.nodes.filter((n) => n.data.kind === 't2v')).toHaveLength(6);

    const lastFrameIds = graph.nodes.filter((n) => n.data.kind === 'videoLastFrame').map((n) => n.id);
    expect(lastFrameIds.some((id) => id.endsWith('-f-sear_chicken'))).toBe(true);
    expect(lastFrameIds.some((id) => id.endsWith('-f-glaze_sauce'))).toBe(true);
    expect(lastFrameIds.some((id) => id.endsWith('-f-toss_chili'))).toBe(true);
    expect(lastFrameIds.some((id) => id.endsWith('-f-hero_closeup'))).toBe(true);
  });

  it('enforces Kitchen Anchor, culinary chronology, zero tripod, and pure ASMR audio on every shot', () => {
    const prompts = graph.nodes.filter((n) => n.data.kind === 'prompt');
    expect(prompts).toHaveLength(10);

    for (const p of prompts) {
      const text = String(p.data.config.prompt || '');
      expect(text.length, `${p.id} exceeds Flow 1150-char prompt budget (${text.length})`).toBeLessThanOrEqual(1150);
      expect(text).toContain('warm light oak butcher-block countertop');
      expect(text).toContain('black carbon-steel wok');
      expect(text).toContain('NO tripod');
      expect(text).toContain('NO hands from opposite sides');
      expect(text).toContain('Pure natural kitchen ASMR sound only');
      expect(text).toContain('NO background music, NO piano, NO voiceover');
    }

    const s1Prompt = String(prompts[0].data.config.prompt || '');
    expect(s1Prompt).toContain('whole uncut boneless chicken thigh fillets');

    const s7Prompt = String(prompts[6].data.config.prompt || '');
    expect(s7Prompt).toContain('no red chilies added yet');

    const s8Prompt = String(prompts[7].data.config.prompt || '');
    expect(s8Prompt).toContain('scatters sliced bright red chilies');

    const stitch = graph.nodes.find((n) => n.data.kind === 'videoConcat');
    expect(stitch?.data.config).toMatchObject({
      transition: 'cut',
      fps: '24',
      audioCrossfadeSeconds: '0.2',
      normalizeAudioLoudness: 'true',
      expectedClipCount: '10',
      expectedDurationSeconds: '70',
    });
    expect(JSON.parse(String(stitch!.data.config.clipDurationsSeconds))).toEqual([6, 6, 6, 6, 8, 8, 8, 8, 8, 6]);
  });

  it('rejects continuityFromPrevious on first stage or right after a trimmed stage', () => {
    expect(() =>
      buildCookingShortsWorkflow({
        ...LEMONGRASS_CHILI_CHICKEN_SHORTS,
        stages: LEMONGRASS_CHILI_CHICKEN_SHORTS.stages.map((s, i) =>
          i === 0 ? { ...s, continuityFromPrevious: true } : s,
        ),
      }),
    ).toThrow('First cooking stage');

    expect(() =>
      buildCookingShortsWorkflow({
        ...LEMONGRASS_CHILI_CHICKEN_SHORTS,
        stages: LEMONGRASS_CHILI_CHICKEN_SHORTS.stages.map((s) =>
          s.id === 'fry_aromatics' ? { ...s, seconds: 6 } : s,
        ),
      }),
    ).toThrow('full uncut 8s duration');
  });
});

describe('3) WorkflowPlanner automatic cooking guardrails', () => {
  it('sanitizes camera rig terms, injects no-tripod & ASMR guards, sets Stitch audio fade/LUFS, and warns if >=5 cooking shots lack continuous chains', () => {
    const plan = compileVideoIntent(
      {
        genre: 'cooking tutorial',
        durationSeconds: 30,
        aspectRatio: '9:16',
        style: 'Photoreal Vietnamese cooking shorts',
        entities: [],
        shots: [
          { id: 'S1', action: 'Arrange raw chicken and lemongrass', camera: 'Overhead tripod shot', durationSeconds: 6, entityIds: [], boundary: 'initial' },
          { id: 'S2', action: 'Mince lemongrass on board', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
          { id: 'S3', action: 'Cut chicken into cubes', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
          { id: 'S4', action: 'Stir-fry aromatics in wok', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
          { id: 'S5', action: 'Hero push-in on plated dish', durationSeconds: 6, entityIds: [], boundary: 'hard_cut' },
        ],
      },
      'cooking-proj-1',
    );

    const s1Prompt = String(plan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt || '');
    expect(s1Prompt).toContain('clean top-down flat-lay framing');
    expect(s1Prompt).toContain('No tripod, no camera gear, no hands from opposite sides.');
    expect(s1Prompt).toContain('Pure natural kitchen ASMR sound only, NO background music, NO voiceover.');

    const stitch = plan.nodes.find((n) => n.kind === 'videoConcat');
    expect(stitch?.config).toMatchObject({
      audioCrossfadeSeconds: '0.2',
      normalizeAudioLoudness: 'true',
    });
    expect(plan.warnings.some((w) => w.includes('boundary="continuous"'))).toBe(true);
  });
});

describe('4) StitchAudio cut-boundary crossfade and per-clip loudness leveling', () => {
  it('parses audioCrossfadeSeconds formats and validates bounds', () => {
    expect(parseAudioCrossfadeSeconds({})).toBe(0);
    expect(parseAudioCrossfadeSeconds({ audioCrossfadeSeconds: 0.2 })).toBe(0.2);
    expect(parseAudioCrossfadeSeconds({ audioCrossfadeSeconds: '0.25s' })).toBe(0.25);
    expect(parseAudioCrossfadeSeconds({ audioCrossfadeSeconds: '200ms' })).toBe(0.2);
    expect(() => parseAudioCrossfadeSeconds({ audioCrossfadeSeconds: '1.5s' })).toThrow(/0 and 0\.5/);
    expect(() => parseAudioCrossfadeSeconds({ audioCrossfadeSeconds: -0.1 })).toThrow(/0 and 0\.5/);
  });

  it('applies smooth half-cosine edge fade across cut boundaries when overlap is 0 and audioEdgeFade > 0', async () => {
    // At cut boundary with audioEdgeFade=0.2 (halfFade=0.1s), gain ramps 0 -> 1 over [0, 0.1s] and 1 -> 0 over [dur-0.1s, dur]
    expect(stitchGain(0, 2, 0, true, true, 0.2)).toBeCloseTo(0, 5);
    expect(stitchGain(0.05, 2, 0, true, true, 0.2)).toBeCloseTo(0.5, 5);
    expect(stitchGain(0.1, 2, 0, true, true, 0.2)).toBeCloseTo(1, 5);
    expect(stitchGain(1.0, 2, 0, true, true, 0.2)).toBe(1);
    expect(stitchGain(1.95, 2, 0, true, true, 0.2)).toBeCloseTo(0.5, 5);
    expect(stitchGain(2.0, 2, 0, true, true, 0.2)).toBeCloseTo(0, 5);

    const out = [new Float32Array(48_000), new Float32Array(48_000)];
    const flat = new Float32Array(48_000).fill(0.5);
    await mixStitchPcm(out, [flat], 48_000, 0, 1, 0, true, true, undefined, 0.2, 1);
    expect(out[0][0]).toBeCloseTo(0, 4);
    expect(out[0][24_000]).toBeCloseTo(0.5, 4);
    expect(out[0][47_999]).toBeLessThan(0.01);
  });

  it('levels quiet and loud clips safely without boosting near-silence or clipping peaks', () => {
    const quiet = new Float32Array(4800).fill(0.01); // -40 dBFS
    const gainQuiet = computeClipLevelingGain([quiet], -20, 10);
    expect(gainQuiet).toBeCloseTo(Math.pow(10, 10 / 20), 3); // capped at +10 dB

    const loud = new Float32Array(4800).fill(0.5); // -6 dBFS
    const gainLoud = computeClipLevelingGain([loud], -20, 10);
    expect(gainLoud).toBeLessThan(0.4); // attenuated toward -20 dBFS

    const nearSilent = new Float32Array(4800).fill(0.0005); // -66 dBFS
    expect(computeClipLevelingGain([nearSilent], -20, 10)).toBe(1);

    const spiky = new Float32Array(4800).fill(0.02);
    spiky[100] = 0.7;
    const gainSpiky = computeClipLevelingGain([spiky], -20, 10);
    expect(0.7 * gainSpiky).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6);
  });
});
