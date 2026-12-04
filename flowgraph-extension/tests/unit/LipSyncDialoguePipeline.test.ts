import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compileVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import { compileShotPrompt, sanitizeCinematicText } from '../../src/agent/planner/PromptCompiler';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { portsForKind } from '../../src/ui/studio/ports';
import { supportedKinds } from '../../src/runtime/executors';
import { registryModelResolver } from '../../src/runtime/registryModelResolver';
import { readFilmBible, updateFilmBible } from '../../src/agent/filmBible';
import { composeDirectorContext, loadDirectorSkills, MAX_SKILL_CHARS } from '../../src/agent/context/ContextComposer';
import { skillRegistry } from '../../src/agent/skills/registry';
import { selectStitchClipDurations } from '../../src/runtime/stitch/StitchTimeline';

class MemoryStore {
  private readonly entries = new Map<string, string>();
  getItem(k: string) { return this.entries.get(k) ?? null; }
  setItem(k: string, v: string) { this.entries.set(k, v); }
  removeItem(k: string) { this.entries.delete(k); }
  clear() { this.entries.clear(); }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStore());
});

describe('Episodic Dialogue, Strict Lip-Sync, Voice Bible & 16s Extend Pipeline', () => {
  it('compiles 1-speaker lip-sync with Voice Bible, closed-mouth listener lock, spatial lock, and clean-frame no-subtitles guard', () => {
    const plan = compileVideoIntent(
      {
        genre: '3D animated folktale drama',
        durationSeconds: 16,
        aspectRatio: '16:9',
        style: 'Stylized 3D animated film, smooth cartoon character shading, strictly non-photorealistic',
        entities: [
          {
            id: 'tam',
            description: 'Young Vietnamese girl, clean-shaven youthful face, neat black bun, warm beige everyday ao ba ba',
            consistency: 'strict',
            voice: 'giọng nữ trẻ miền Nam trong sáng, nhẹ nhàng',
          },
          {
            id: 'cam',
            description: 'Young Vietnamese girl, sharp eyebrows, crimson silk ao ba ba, jealous smirk',
            consistency: 'strict',
            voice: 'giọng nữ miền Nam đanh đá, cao',
          },
        ],
        shots: [
          {
            id: 'S1',
            camera: 'Medium two-shot, gentle push-in',
            action: '0-3s Tam steps forward holding a wooden broom. 3-6s Tam speaks politely. 6-8s Cam narrows her eyes silently.',
            spatial: 'Left: tam holding one wooden broom; Right: cam empty-handed; no mirrors',
            environment: 'Sunlit rustic brick courtyard with bamboo fence',
            lighting: 'Warm morning sunlight',
            dialogue: '"Chị đã quét xong sân rồi, giờ chị ra giếng gánh nước nha Cám."',
            speakerIds: ['tam'],
            durationSeconds: 8,
            entityIds: ['tam', 'cam'],
            boundary: 'initial',
          },
          {
            id: 'S2',
            camera: 'Close-up reaction on Cam',
            action: '0-3s Cam folds her arms slowly. 3-6s Cam sneers and answers sharply. 6-8s Tam lowers her eyes quietly.',
            spatial: 'Center-right: cam with folded arms; Left foreground: tam shoulder',
            environment: 'Sunlit rustic brick courtyard with bamboo fence',
            lighting: 'Warm morning sunlight',
            dialogue: '"Làm cho lẹ lên, đừng để mẹ chờ."',
            speakerIds: ['cam'],
            durationSeconds: 8,
            entityIds: ['tam', 'cam'],
            boundary: 'hard_cut',
          },
        ],
      },
      'tam-cam-lipsync-1',
    );

    const s1Prompt = String(plan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '');
    expect(s1Prompt.length).toBeLessThanOrEqual(1150);
    expect(s1Prompt).toContain('Dialogue: "Chị đã quét xong sân rồi, giờ chị ra giếng gánh nước nha Cám."');
    expect(s1Prompt).toContain('Natural lip-sync strictly on tam (giọng nữ trẻ miền Nam trong sáng, nhẹ nhàng)');
    expect(s1Prompt).toContain('cam remains completely closed-mouth reacting silently, no overlapping speech');
    expect(s1Prompt).toContain('Left: tam holding one wooden broom; Right: cam empty-handed; no mirrors');
    expect(s1Prompt).toContain('Clean frame, no subtitles, no on-screen text, no narrator voiceover');
    expect(s1Prompt).toContain('NO background music, NO sudden stock laughter');
    expect(plan.warnings.some((w) => w.includes('MISSING_VOICE_PROFILE'))).toBe(false);
    expect(plan.warnings.some((w) => w.includes('UNSPECIFIED_LIPSYNC_SPEAKER'))).toBe(false);
    expect(plan.warnings.some((w) => w.includes('DIALOGUE_TOO_LONG_FOR_DURATION'))).toBe(false);
  });

  it('compiles 2-speaker alternating lip-sync with 1-second closed-mouth pause gap and locks 3rd bystander closed-mouth', () => {
    const plan = compileVideoIntent(
      {
        genre: '3D animated comedy',
        durationSeconds: 8,
        aspectRatio: '16:9',
        entities: [
          { id: 'king', description: 'Young prince in golden embroidered robe', consistency: 'strict', voice: 'giọng nam trầm ấm' },
          { id: 'tam', description: 'Young woman in lotus silk dress', consistency: 'strict', voice: 'giọng nữ dịu dàng' },
          { id: 'guard', description: 'Royal palace guard in bronze armor', consistency: 'strict' },
        ],
        shots: [
          {
            id: 'S1',
            camera: 'Medium wide shot',
            action: '0-3.5s King asks softly. 3.5-4.5s Brief silent beat as King closes mouth. 4.5-8s Tam replies with a shy smile.',
            dialogue: 'king: "Chiếc hài này là của nàng?" / tam: "Dạ đúng rồi điện hạ."',
            speakerIds: ['king', 'tam'],
            durationSeconds: 8,
            entityIds: ['king', 'tam', 'guard'],
            boundary: 'initial',
          },
        ],
      },
      'tam-cam-two-speakers',
    );

    const s1Prompt = String(plan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '');
    expect(s1Prompt).toContain('Natural alternating lip-sync with a 1-second closed-mouth pause between turns');
    expect(s1Prompt).toContain('king (giọng nam trầm ấm) speaks first while tam stays closed-mouth');
    expect(s1Prompt).toContain('then king closes mouth before tam (giọng nữ dịu dàng) replies');
    expect(s1Prompt).toContain('guard stay completely closed-mouth');
  });

  it('locks silent shots (speakerIds=[]) closed-mouth and strips dialogue/lipSync/audio from still keyframe t2i prompts while keeping spatial lock', () => {
    const plan = compileVideoIntent(
      {
        genre: 'emotional drama',
        durationSeconds: 16,
        aspectRatio: '16:9',
        entities: [
          { id: 'grandpa', description: '70yo grandfather in light blue shirt', consistency: 'strict', voice: 'giọng ông cụ miền Nam trầm ấm' },
          { id: 'an', description: '8yo boy in mustard yellow t-shirt', consistency: 'strict', voice: 'giọng bé trai trong trẻo' },
        ],
        shots: [
          {
            id: 'S1',
            camera: 'Close-up on faces across dining table',
            action: 'Grandfather gently slides a glazed chicken piece onto the boy plate without speaking.',
            spatial: 'Left: grandpa holding bamboo chopsticks; Right: an looking up quietly; one white plate center',
            speakerIds: [],
            durationSeconds: 8,
            entityIds: ['grandpa', 'an'],
            boundary: 'initial',
            strategy: 'keyframe_i2v',
          },
          {
            id: 'S2',
            camera: 'Close-up on boy smiling softly',
            action: 'Boy whispers thanks warmly.',
            spatial: 'Center: an smiling with hands resting on table',
            dialogue: '"Con cảm ơn ông nội nhiều lắm ạ."',
            speakerIds: ['an'],
            durationSeconds: 8,
            entityIds: ['an'],
            boundary: 'hard_cut',
            strategy: 'keyframe_i2v',
          },
        ],
      },
      'silent-and-keyframe',
    );

    const s1VideoPrompt = String(plan.nodes.find((n) => n.alias === 'shot0p')?.config.prompt ?? '');
    expect(s1VideoPrompt).toContain('All visible characters (grandpa, an) stay completely closed-mouth');
    expect(s1VideoPrompt).not.toContain('no subtitles');

    const s2KeyPrompt = String(plan.nodes.find((n) => n.alias === 'shot1keyp')?.config.prompt ?? '');
    expect(s2KeyPrompt).toContain('Center: an smiling with hands resting on table');
    expect(s2KeyPrompt).not.toContain('Dialogue:');
    expect(s2KeyPrompt).not.toContain('lip-sync');
    expect(s2KeyPrompt).not.toContain('Audio:');

    // Direct PromptCompiler still-keyframe guarantee
    const still = compileShotPrompt({
      core: ['Hero stands in courtyard'],
      spatial: 'Left: hero; only one lantern on stone table',
      dialogue: '"Never leak into still image"',
      lipSync: 'Natural lip-sync strictly on hero',
      audio: 'Quiet wind',
      isStillKeyframe: true,
    });
    expect(still.text).toContain('Left: hero; only one lantern on stone table');
    expect(still.text).not.toContain('Never leak');
    expect(still.text).not.toContain('lip-sync');
    expect(still.text).not.toContain('Quiet wind');
  });

  it('emits actionable warnings for 3+ speakers, over-long dialogue, missing Voice Bible, unspecified speakerIds, and rejects invalid speakerIds', () => {
    const noisy = compileVideoIntent(
      {
        genre: 'dialogue drama',
        durationSeconds: 16,
        aspectRatio: '16:9',
        entities: [
          { id: 'a', description: 'Woman A in blue coat', consistency: 'strict' },
          { id: 'b', description: 'Man B in gray sweater', consistency: 'strict' },
          { id: 'c', description: 'Woman C in green scarf', consistency: 'strict' },
        ],
        shots: [
          {
            id: 'S1',
            action: 'Three people argue at once in a cafe.',
            dialogue: '"Hôm nay chúng ta phải bàn hết mọi chuyện từ đầu đến cuối không sót một chi tiết nào nữa vì cả ba người đều đã chờ đợi quá lâu rồi đó nhé mọi người ơi."',
            speakerIds: ['a', 'b', 'c'],
            durationSeconds: 8,
            entityIds: ['a', 'b', 'c'],
            boundary: 'initial',
          },
          {
            id: 'S2',
            action: 'Close-up of a and b talking: "Anh có nghe em nói không?"',
            durationSeconds: 8,
            entityIds: ['a', 'b'],
            boundary: 'hard_cut',
          },
        ],
      },
      'lipsync-warnings',
    );

    expect(noisy.warnings.some((w) => w.includes('TOO_MANY_SPEAKERS_PER_SHOT:S1'))).toBe(true);
    expect(noisy.warnings.some((w) => w.includes('DIALOGUE_TOO_LONG_FOR_DURATION:S1'))).toBe(true);
    expect(noisy.warnings.some((w) => w.includes('MISSING_VOICE_PROFILE:a'))).toBe(true);
    expect(noisy.warnings.some((w) => w.includes('UNSPECIFIED_LIPSYNC_SPEAKER:S2'))).toBe(true);

    expect(() =>
      compileVideoIntent(
        {
          genre: 'drama',
          durationSeconds: 8,
          aspectRatio: '16:9',
          entities: [
            { id: 'a', description: 'Woman A', consistency: 'strict' },
            { id: 'b', description: 'Man B', consistency: 'strict' },
          ],
          shots: [
            { id: 'S1', action: 'Woman A speaks', speakerIds: ['b'], durationSeconds: 8, entityIds: ['a'], boundary: 'initial' },
          ],
        },
        'bad-speaker-id',
      ),
    ).toThrow(/INVALID_SPEAKER_IDS/);
  });

  it('wires 16s same-location dialogue via boundary="extend" (Extend Forward) cleanly into Stitch with valid registry config and lineage', () => {
    const plan = compileVideoIntent(
      {
        genre: '3D animated folktale',
        durationSeconds: 24,
        aspectRatio: '16:9',
        entities: [
          { id: 'tam', description: 'Young woman in warm beige ao ba ba', consistency: 'strict', voice: 'giọng nữ trẻ miền Nam trong sáng' },
          { id: 'cam', description: 'Young woman in red ao ba ba', consistency: 'strict', voice: 'giọng nữ đanh đá' },
        ],
        shots: [
          {
            id: 'S1',
            camera: 'Medium two-shot',
            action: '0-3s Tam enters courtyard. 3-6s Tam asks softly. 6-8s Cam turns slowly.',
            dialogue: '"Cám ơi, em có thấy con cá bống của chị đâu không?"',
            speakerIds: ['tam'],
            durationSeconds: 8,
            entityIds: ['tam', 'cam'],
            boundary: 'initial',
          },
          {
            id: 'S2',
            camera: 'Continuous gentle push-in on Cam',
            action: '0-3s Cam smirks calmly. 3-6s Cam lies smoothly. 6-8s Tam freezes in shock.',
            dialogue: '"Em đâu có biết, chắc nó bơi ra sông rồi đó chị."',
            speakerIds: ['cam'],
            durationSeconds: 8,
            entityIds: ['tam', 'cam'],
            boundary: 'extend',
          },
          {
            id: 'S3',
            camera: 'Close-up on Tam eyes',
            action: 'Tam stares down at the empty well in quiet grief.',
            speakerIds: [],
            durationSeconds: 8,
            entityIds: ['tam'],
            boundary: 'hard_cut',
          },
        ],
      },
      'tam-cam-extend-24s',
    );

    const extNode = plan.nodes.find((n) => n.alias === 'shot1')!;
    expect(extNode.kind).toBe('extend');
    expect(extNode.config.mode).toBe('Extend Forward');
    expect(extNode.config.duration).toBe('8 seconds');
    // Extend segment must chain from shot0.video and must NOT re-attach character reference anchors
    expect(plan.edges.some((e) => e.source === 'shot0' && e.sourceHandle === 'video' && e.target === 'shot1' && e.targetHandle === 'video')).toBe(true);
    expect(plan.edges.some((e) => e.target === 'shot1' && e.targetHandle === 'references')).toBe(false);

    // Stitch receives only terminal clips [shot1, shot2] (since shot1 carries [shot0, shot1] lineage),
    // while clipDurationsSeconds preserves all 3 expanded clip durations [8, 8, 8].
    const stitch = plan.nodes.find((n) => n.kind === 'videoConcat')!;
    const stitchVideoSources = plan.edges.filter((e) => e.target === stitch.alias && e.targetHandle === 'videos').map((e) => e.source);
    expect(stitchVideoSources).toEqual(['shot1', 'shot2']);
    expect(stitch.config.expectedClipCount).toBe('2');
    expect(selectStitchClipDurations([8.01, 8.01, 8.01], stitch.config)).toEqual([8, 8, 8]);

    // Full GraphValidator + registryModelResolver verification
    const report = validateGraph(
      plan.nodes.map((n) => ({
        id: n.alias,
        kind: n.kind,
        config: n.config,
        inputs: portsForKind(n.kind).inputs,
        outputs: portsForKind(n.kind).outputs,
      })),
      plan.edges.map((e, i) => ({ id: 'e' + i, ...e })),
      { activeProject: { projectId: 'tam-cam-extend-24s' }, supportedKinds, modelResolver: registryModelResolver },
    );
    expect(report.valid, JSON.stringify(report.errors)).toBe(true);

    // Standalone 2-shot 16s Extend pair still routes through Stitch (expectedClipCount=1, clipDurations=[8,8])
    const pair16 = compileVideoIntent(
      {
        genre: 'drama',
        durationSeconds: 16,
        aspectRatio: '16:9',
        entities: [{ id: 'hero', description: 'Young man in linen shirt', consistency: 'strict', voice: 'giọng nam ấm áp' }],
        shots: [
          { id: 'S1', action: 'Hero speaks part 1', dialogue: '"Câu mở đầu."', speakerIds: ['hero'], durationSeconds: 8, entityIds: ['hero'], boundary: 'initial' },
          { id: 'S2', action: 'Hero continues seamlessly', dialogue: '"Câu nối tiếp."', speakerIds: ['hero'], durationSeconds: 8, entityIds: ['hero'], boundary: 'extend' },
        ],
      },
      'extend-pair-16s',
    );
    const pairStitch = pair16.nodes.find((n) => n.kind === 'videoConcat')!;
    expect(pairStitch.config.expectedClipCount).toBe('1');
    expect(pairStitch.config.clipDurationsSeconds).toBe('[8,8]');

    // Fail-closed guards for invalid extend chains (min generated clip >= 3s, so 2s is trimmed)
    expect(() =>
      compileVideoIntent(
        {
          genre: 'drama',
          durationSeconds: 10,
          aspectRatio: '16:9',
          entities: [{ id: 'hero', description: 'Young man', consistency: 'strict' }],
          shots: [
            { id: 'S1', action: 'Trimmed shot', durationSeconds: 2, entityIds: ['hero'], boundary: 'initial' },
            { id: 'S2', action: 'Extend after trim', durationSeconds: 8, entityIds: ['hero'], boundary: 'extend' },
          ],
        },
        'extend-after-trim',
      ),
    ).toThrow(/EXTEND_AFTER_TRIM_UNSUPPORTED/);

    expect(() =>
      compileVideoIntent(
        {
          genre: 'drama',
          durationSeconds: 16,
          aspectRatio: '16:9',
          entities: [
            { id: 'hero', description: 'Young man', consistency: 'strict' },
            { id: 'villain', description: 'Stepmother in dark robe', consistency: 'strict' },
          ],
          shots: [
            { id: 'S1', action: 'Hero alone', durationSeconds: 8, entityIds: ['hero'], boundary: 'initial' },
            { id: 'S2', action: 'Villain appears suddenly in extend', durationSeconds: 8, entityIds: ['hero', 'villain'], boundary: 'extend' },
          ],
        },
        'extend-new-entity',
      ),
    ).toThrow(/EXTEND_NEW_STRICT_ENTITY_UNSUPPORTED/);

    expect(() =>
      compileVideoIntent(
        {
          genre: 'drama',
          durationSeconds: 18,
          aspectRatio: '16:9',
          entities: [{ id: 'hero', description: 'Young man', consistency: 'strict' }],
          shots: [
            { id: 'S1', action: 'Base shot', durationSeconds: 8, entityIds: ['hero'], boundary: 'initial' },
            { id: 'S2', action: 'Too long extend', durationSeconds: 10, entityIds: ['hero'], boundary: 'extend' },
          ],
        },
        'extend-over-8s',
      ),
    ).toThrow(/EXTEND_UNSUPPORTED/);
  });

  it('persists character Voice Bible in Film Bible and keeps all 18 core Director skills inside MAX_SKILL_CHARS', () => {
    const saved = updateFilmBible('proj-voice', {
      section: 'characters',
      expectedRevision: 0,
      id: 'tam',
      fields: {
        name: 'Tấm',
        description: 'Cô gái 18 tuổi, áo bà ba nâu nhạt, búi tóc gọn',
        voice: 'giọng nữ trẻ miền Nam trong sáng, nhẹ nhàng',
      },
    });
    expect(saved.characters[0].voice).toBe('giọng nữ trẻ miền Nam trong sáng, nhẹ nhàng');
    expect(readFilmBible('proj-voice').characters[0].voice).toBe('giọng nữ trẻ miền Nam trong sáng, nhẹ nhàng');
    expect(() =>
      updateFilmBible('proj-voice', {
        section: 'locations',
        expectedRevision: 1,
        id: 'courtyard',
        fields: { name: 'Sân nhà', description: 'Sân gạch', voice: 'not allowed' },
      }),
    ).toThrow('INVALID_FILM_BIBLE_FIELD');

    expect(Object.keys(skillRegistry)).toHaveLength(18);
    const allSkills = loadDirectorSkills(Object.keys(skillRegistry));
    expect(allSkills.deferred).toEqual([]);
    expect(allSkills.chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);

    const ctx = composeDirectorContext('Tạo phim hoạt hình 3D Tấm Cám có thoại lip-sync 2 nhân vật');
    expect(ctx.route).toBe('production');
    expect(ctx.deferred).toEqual([]);
    expect(ctx.loaded).toEqual(expect.arrayContaining(['audio-design', 'character-consistency', 'shot-planning', 'prompt-engineering', 'workflow-planning']));
  });

  it('builds 2-stage Studio Character DNA Sheet -> single-subject Hero Ref for r2v, direct DNA Sheet for keyframe_i2v, persists Film Bible DNA, and preserves "never photorealistic"', () => {
    // 1. PromptCompiler preserves negated "never photorealistic" in stylized 3D canon (no stray "never .")
    const sanitized = sanitizeCinematicText('Stylized 3D animated film, smooth shading, never photorealistic.', true);
    expect(sanitized.text).toContain('never photorealistic');
    expect(sanitized.text).not.toContain('never .');

    // 2. Film Bible persists structured characters[].dna and rejects unknown DNA keys
    const withDna = updateFilmBible('proj-dna', {
      section: 'characters',
      expectedRevision: 0,
      id: 'cam',
      fields: {
        name: 'Cám',
        description: 'Cô gái 20 tuổi tinh nghịch, áo dài hồng đỏ thêu hoa vàng',
        voice: 'giọng nữ trẻ miền Nam lanh lảnh, tinh nghịch',
        dna: {
          ageGender: '20yo Vietnamese woman',
          face: 'oval face, mischievous arched eyebrows, bright almond eyes, rosy cheeks',
          hair: 'black hair pinned under red khan vanh headpiece',
          wardrobe: 'red-pink silk ao dai with gold floral embroidery, long fitted sleeves, golden sash',
          proportions: 'slender 3D animated cartoon proportions',
          accessories: 'red khan vanh headpiece',
          personality: 'smug playful expression',
          forbiddenDrift: 'strictly non-photorealistic, no modern accessories, never clone subject',
        },
      },
    });
    expect(withDna.characters[0].dna?.wardrobe).toContain('red-pink silk ao dai');
    expect(readFilmBible('proj-dna').characters[0].dna?.face).toContain('mischievous arched eyebrows');
    expect(() =>
      updateFilmBible('proj-dna', {
        section: 'characters',
        expectedRevision: 1,
        id: 'cam',
        fields: { dna: { badKey: 'nope' } },
      }),
    ).toThrow('INVALID_FILM_BIBLE_FIELD');

    // 3. Multi-shot r2v character WITH structured dna auto-compiles into 2-stage Look-Dev:
    //    DNA Sheet (16:9 multi-view/expression, text-free) -> Hero Ref (single figure only) -> Veo r2v!
    const plan = compileVideoIntent(
      {
        genre: '3D animated folktale',
        durationSeconds: 16,
        aspectRatio: '9:16',
        style: 'Stylized 3D Vietnamese folktale cartoon, smooth shading, never photorealistic',
        entities: [
          {
            id: 'cam',
            description: '20yo Vietnamese woman in red-pink silk ao dai',
            consistency: 'strict',
            voice: 'giọng nữ trẻ miền Nam lanh lảnh',
            dna: {
              ageGender: '20yo Vietnamese woman',
              face: 'mischievous eyebrows, bright dark eyes, warm peach skin',
              hair: 'neat black hair under red khan vanh',
              wardrobe: 'red-pink gold-embroidered silk ao dai, fitted sleeves, golden sash',
              proportions: 'slender stylized 3D animated proportions',
              forbiddenDrift: 'never photorealistic, no western clothes',
            },
          },
          {
            id: 'sorter',
            description: 'Compact ivory magical rice sorting machine',
            consistency: 'strict',
            dna: {
              ageGender: 'magical folk artifact',
              wardrobe: 'ivory ceramic-wood body with jade-green trim and glowing golden-green pearl',
              proportions: 'compact tabletop height, left paddy chute, right white rice chute',
              personality: 'quiet rhythmic mechanical hum',
              forbiddenDrift: 'no wires, no text on body',
            },
          },
        ],
        shots: [
          {
            id: 'S1',
            action: 'Cam smirks and speaks to the courtyard.',
            dialogue: '"Hội vui lắm, em đi trước đây!"',
            speakerIds: ['cam'],
            durationSeconds: 8,
            entityIds: ['cam'],
            boundary: 'initial',
            strategy: 'reference',
          },
          {
            id: 'S2',
            action: 'Cam watches the magical sorter separate golden paddy and white rice.',
            speakerIds: [],
            durationSeconds: 8,
            entityIds: ['cam', 'sorter'],
            boundary: 'hard_cut',
            strategy: 'keyframe_i2v',
          },
        ],
      },
      'tam-cam-dna-lookdev',
    );

    const camDnaNode = plan.nodes.find((n) => n.alias === 'anchor0_dna')!;
    const camHeroNode = plan.nodes.find((n) => n.alias === 'anchor0')!;
    const sorterDnaNode = plan.nodes.find((n) => n.alias === 'anchor1')!;

    expect(camDnaNode.kind).toBe('t2i');
    expect(camDnaNode.title).toBe('DNA Sheet · cam');
    expect(camDnaNode.config.aspectRatio).toContain('16:9'); // DNA Sheet stays 16:9 even on 9:16 video
    expect(camHeroNode.kind).toBe('t2i');
    expect(camHeroNode.title).toBe('Hero Ref · cam');
    expect(camHeroNode.config.aspectRatio).toContain('9:16');
    // Hero Ref references DNA Sheet; r2v S1 references Hero Ref (not turnaround sheet); keyframe_i2v S2 keyframe references DNA Sheet!
    expect(plan.edges.some((e) => e.source === 'anchor0_dna' && e.target === 'anchor0' && e.targetHandle === 'references')).toBe(true);
    expect(plan.edges.some((e) => e.source === 'anchor0' && e.target === 'shot0' && e.targetHandle === 'references')).toBe(true);
    expect(plan.edges.some((e) => e.source === 'anchor0_dna' && e.target === 'shot1key' && e.targetHandle === 'references')).toBe(true);
    expect(sorterDnaNode.title).toBe('DNA Sheet · sorter');

    const camDnaPrompt = String(plan.nodes.find((n) => n.alias === 'anchor0_dnap')?.config.prompt ?? '');
    const camHeroPrompt = String(plan.nodes.find((n) => n.alias === 'anchor0p')?.config.prompt ?? '');
    const sorterDnaPrompt = String(plan.nodes.find((n) => n.alias === 'anchor1p')?.config.prompt ?? '');
    expect(camDnaPrompt).toContain('Studio Character DNA Reference Sheet');
    expect(camDnaPrompt).toContain('never photorealistic');
    expect(camDnaPrompt).not.toContain('never .');
    expect(camHeroPrompt).toContain('Solo studio full-body photograph of ONE single centered individual');
    expect(camHeroPrompt).not.toMatch(/turnaround|DNA Sheet/i);
    expect(sorterDnaPrompt).toContain('Studio Prop DNA Reference Sheet');
    expect(sorterDnaPrompt).not.toContain('expression busts');
    expect(plan.warnings.some((w) => w.includes('SPARSE_CHARACTER_DNA'))).toBe(false);

    // Passes full GraphValidator + registryModelResolver
    const report = validateGraph(
      plan.nodes.map((n) => ({
        id: n.alias,
        kind: n.kind,
        config: n.config,
        inputs: portsForKind(n.kind).inputs,
        outputs: portsForKind(n.kind).outputs,
      })),
      plan.edges.map((e, i) => ({ id: 'e' + i, ...e })),
      { activeProject: { projectId: 'tam-cam-dna-lookdev' }, supportedKinds, modelResolver: registryModelResolver },
    );
    expect(report.valid, JSON.stringify(report.errors)).toBe(true);

    // 4. Flat character without structured dna emits SPARSE_CHARACTER_DNA warning in multi-shot film
    const sparse = compileVideoIntent(
      {
        genre: 'drama',
        durationSeconds: 16,
        aspectRatio: '16:9',
        entities: [{ id: 'hero', description: 'Young woman in brown shirt', consistency: 'strict', voice: 'giọng nữ nhẹ' }],
        shots: [
          { id: 'S1', action: 'Hero smiles', speakerIds: [], durationSeconds: 8, entityIds: ['hero'], boundary: 'initial' },
          { id: 'S2', action: 'Close-up on hero eyes', speakerIds: [], durationSeconds: 8, entityIds: ['hero'], boundary: 'hard_cut' },
        ],
      },
      'sparse-dna-warn',
    );
    expect(sparse.warnings.some((w) => w.includes('SPARSE_CHARACTER_DNA:hero'))).toBe(true);
    const sparseAnchorPrompt = String(sparse.nodes.find((n) => n.alias === 'anchor0p')?.config.prompt ?? '');
    expect(sparseAnchorPrompt).toContain('NOT a turnaround sheet');
  });
});
