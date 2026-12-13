import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_GENRE_IDS,
  formatGenreDirective,
  isPhysicalProcessGenre,
  listGenreProfiles,
  resolveGenreProfile,
  type GenreId,
} from '../../src/agent/genre/GenreIntelligence';
import {
  CREATIVE_BRIEF_LOCK_PREFIX,
  extractCreativeBriefLock,
  persistCreativeBriefLock,
  readCreativeBriefLock,
  validateCanonAgainstIntentLock,
} from '../../src/agent/brief/CreativeBriefLock';
import { skillRegistry } from '../../src/agent/skills/registry';
import { composeDirectorContext, loadDirectorSkills, MAX_SKILL_CHARS } from '../../src/agent/context/ContextComposer';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { blankFilmBible, lockFilmBibleBrief, readFilmBible, updateFilmBible } from '../../src/agent/filmBible';
import {
  compileStoryDnaToVideoIntent,
  saveStoryDna,
  validateCanonAgainstIntentLock as reexportedValidateCanon,
} from '../../src/agent/story/UniversalStoryEngine';
import { FlowGraphAgent } from '../../src/agent/FlowGraphAgent';
import type { FlowEdge, FlowNode } from '../../src/ui/studio/model';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
}

let store: MemoryStorage;

beforeEach(() => {
  store = new MemoryStorage();
  vi.stubGlobal('localStorage', store);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Section 6 — 24-Genre Intelligence System', () => {
  const REQUIRED_24_GENRES: GenreId[] = [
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
  ];

  it('registers all 24 required genres with valid qualityWeights summing to 100 and leaves 18 core skills untouched', () => {
    expect(Object.keys(skillRegistry)).toHaveLength(18);
    expect(loadDirectorSkills(Object.keys(skillRegistry)).chars).toBeLessThanOrEqual(MAX_SKILL_CHARS);

    const profiles = listGenreProfiles();
    expect(profiles).toHaveLength(24);
    expect(ALL_GENRE_IDS).toEqual(REQUIRED_24_GENRES);

    for (const profile of profiles) {
      expect(REQUIRED_24_GENRES).toContain(profile.id);
      expect(profile.label.length).toBeGreaterThan(2);
      expect(profile.aliases.length).toBeGreaterThanOrEqual(4);
      expect(profile.pacingPolicy.minShotSec).toBeLessThanOrEqual(profile.pacingPolicy.typicalShotSec);
      expect(profile.pacingPolicy.typicalShotSec).toBeLessThanOrEqual(profile.pacingPolicy.maxShotSec);
      const weightSum = Object.values(profile.qualityWeights).reduce((acc, n) => acc + n, 0);
      expect(weightSum, `qualityWeights for ${profile.id} must sum to 100`).toBe(100);
      expect(profile.blockingDefects.length).toBeGreaterThan(0);
      expect(profile.repairableDefects.length).toBeGreaterThan(0);
      expect(profile.selectiveRepairStrategy.length).toBeGreaterThan(10);
    }
  });

  it('resolves all 24 genres by direct ID and bilingual EN/VN prompts', () => {
    for (const id of REQUIRED_24_GENRES) {
      expect(resolveGenreProfile({ genre: id }).id).toBe(id);
    }

    expect(resolveGenreProfile({ prompt: 'Hướng dẫn cách làm kệ sách từng bước tại nhà' }).id).toBe('tutorial_howto');
    expect(resolveGenreProfile({ prompt: 'Làm video nấu món gà xào sả ớt trong bếp' }).id).toBe('cooking');
    expect(resolveGenreProfile({ prompt: 'Quy trình chế tác gốm sứ thủ công trên bàn xoay' }).id).toBe('process_manufacturing');
    expect(resolveGenreProfile({ prompt: 'ASMR tactile soap cutting and whispering tingles' }).id).toBe('asmr');
    expect(resolveGenreProfile({ prompt: 'Thảm họa đời thường thú cưng quậy phá đổ bể hỗn loạn' }).id).toBe('everyday_chaos');
    expect(resolveGenreProfile({ prompt: 'Tiểu phẩm hài vui nhộn về hai nhân vật' }).id).toBe('comedy');
    expect(resolveGenreProfile({ prompt: 'Phim ngắn điện ảnh noir dưới mưa đêm' }).id).toBe('cinematic_story');
    expect(resolveGenreProfile({ prompt: 'High-speed car chase and martial arts fight scene' }).id).toBe('action');
    expect(resolveGenreProfile({ prompt: 'Hành trình phiêu lưu giả tưởng phép thuật và rồng' }).id).toBe('adventure_fantasy');
    expect(resolveGenreProfile({ prompt: 'Phim kinh dị hành lang ma quái ám ảnh lúc nửa đêm' }).id).toBe('horror');
    expect(resolveGenreProfile({ prompt: 'Câu chuyện tình yêu lãng mạn xúc động dưới hoàng hôn' }).id).toBe('romance_emotional');
    expect(resolveGenreProfile({ prompt: 'Cảnh hội thoại đối thoại hai người shot-reverse-shot lip-sync' }).id).toBe('dialogue');
    expect(resolveGenreProfile({ prompt: 'Video giáo dục giải thích khoa học về hệ mặt trời' }).id).toBe('educational');
    expect(resolveGenreProfile({ prompt: 'Quay TVC quảng cáo nước hoa sang trọng hero packshot' }).id).toBe('product_commercial');
    expect(resolveGenreProfile({ prompt: 'Unboxing and hands-on product demonstration walkthrough' }).id).toBe('product_demonstration');
    expect(resolveGenreProfile({ prompt: 'Biến đổi trước và sau phục hồi đồ cũ before and after' }).id).toBe('before_after');
    expect(resolveGenreProfile({ prompt: 'Cải tạo phòng khách cũ xây dựng thi công nội thất mới' }).id).toBe('construction_renovation');
    expect(resolveGenreProfile({ prompt: 'Phim tài liệu khám phá thiên nhiên hoang dã' }).id).toBe('documentary');
    expect(resolveGenreProfile({ prompt: 'MV ca nhạc concert performance beat-synced' }).id).toBe('music_video');
    expect(resolveGenreProfile({ prompt: 'Video ngắn TikTok viral hook 9:16' }).id).toBe('short_form_social');
    expect(resolveGenreProfile({ prompt: 'Chuỗi tập phim dài tập episodic web series season 1' }).id).toBe('episodic_series');
    expect(resolveGenreProfile({ prompt: 'Làm kịch bản 12 cảnh drama đời thường nhân quả 9:16 namdrama' }).id).toBe('reality_drama');
    expect(resolveGenreProfile({ prompt: 'Seamless loop lofi animation vòng lặp vô tận' }).id).toBe('loop_animation');
    expect(resolveGenreProfile({ prompt: 'Abstract experimental avant-garde fluid simulation' }).id).toBe('abstract_experimental');
  });

  it('strictly isolates non-cooking ASMR and paper-folding process_asmr from cooking rules', () => {
    const origamiFromGenre = resolveGenreProfile({
      genre: 'process_asmr',
      prompt: 'Folding a crisp white origami paper crane on an oak desk and placing it upright',
    });
    expect(['process_manufacturing', 'asmr']).toContain(origamiFromGenre.id);
    expect(origamiFromGenre.id).not.toBe('cooking');

    const directive = formatGenreDirective(origamiFromGenre);
    expect(directive.toLowerCase()).not.toContain('wok sizzle');
    expect(directive.toLowerCase()).not.toContain('knife-on-board chop');

    const vnOrigamiAsmr = resolveGenreProfile({
      structure: 'process_asmr',
      prompt: 'ASMR gấp giấy hạc giấy thủ công trên bàn gỗ yên tĩnh',
    });
    expect(vnOrigamiAsmr.id).toBe('asmr');
    expect(vnOrigamiAsmr.audioPolicy.primaryFoley.toLowerCase()).toContain('paper rustle');

    const bareProcessAsmr = resolveGenreProfile({ structure: 'process_asmr' });
    expect(bareProcessAsmr.id).toBe('asmr');
    expect(bareProcessAsmr.id).not.toBe('cooking');

    const culinaryProcessAsmr = resolveGenreProfile({
      genre: 'process_asmr',
      prompt: 'Gà xào sả ớt trên chảo gang nóng',
    });
    expect(culinaryProcessAsmr.id).toBe('cooking');

    expect(isPhysicalProcessGenre('cooking')).toBe(true);
    expect(isPhysicalProcessGenre('process_manufacturing')).toBe(true);
    expect(isPhysicalProcessGenre('asmr')).toBe(true);
    expect(isPhysicalProcessGenre('comedy')).toBe(false);

    // UniversalStoryEngine compiles non-cooking process_asmr without leaking 'process_asmr' or kitchen audio
    const origamiDna = saveStoryDna(
      {
        id: 'dna:origami-crane',
        story: {
          theme: 'Origami paper crane craft',
          genre: 'process_asmr',
          characters: [{ id: 'paper', name: 'White origami paper sheet', role: 'object', traits: 'Crisp matte square sheet' }],
          setting: 'Minimalist wooden craft desk',
          initial_state: 'Flat unfolded white paper square centered on desk',
          actions: ['Fold diagonal creases cleanly', 'Place finished paper crane upright'],
          outcome: 'Finished paper crane resting cleanly on desk',
        },
        structure: {
          type: 'process_asmr',
          beats: [
            { id: 'b1', phase: 'initial', summary: 'Fold crisp white paper square into crane base' },
            { id: 'b2', phase: 'outcome', summary: 'Open wings and set finished origami crane on oak desk' },
          ],
        },
      },
      'proj-origami',
    );
    const compiled = compileStoryDnaToVideoIntent(origamiDna);
    expect(['process_manufacturing', 'asmr']).toContain(compiled.genre);
    expect(compiled.genre).not.toBe('cooking');
    expect(compiled.genre).not.toBe('process_asmr');
    expect(compiled.shots[0].audio?.toLowerCase()).not.toContain('wok');
    expect(compiled.shots[0].audio?.toLowerCase()).not.toContain('kitchen');
  });

  it('removes cooking-only bias in IntentRouter for characterless physical process genres while keeping character stories consistent', () => {
    const origamiRoute = routeDirectorIntent('Tạo video ASMR gấp giấy origami hạc giấy trên bàn gỗ');
    expect(origamiRoute.route).toBe('production');
    expect(['asmr', 'process_manufacturing']).toContain(origamiRoute.genreId);
    expect(origamiRoute.skills).not.toContain('character-consistency');

    const potteryRoute = routeDirectorIntent('Make a craft video showing pottery wheel ceramic shaping');
    expect(potteryRoute.route).toBe('production');
    expect(potteryRoute.genreId).toBe('process_manufacturing');
    expect(potteryRoute.skills).not.toContain('character-consistency');

    const catCookingRoute = routeDirectorIntent('Tạo video mèo màu cam nấu ăn trong bếp');
    expect(catCookingRoute.route).toBe('production');
    expect(catCookingRoute.genreId).toBe('cooking');
    expect(catCookingRoute.skills).toContain('character-consistency');
  });
});

describe('Section 7 — Creative Brief & User Intent Lock', () => {
  it('extracts HARD_CONSTRAINTs accurately from both English and Vietnamese prompts', () => {
    const enLock = extractCreativeBriefLock(
      '3D anime cooking video in 9:16, 18s: orange cat, green apron, clear glass bowl, no human hands, prefer gentle morning breeze',
    );
    expect(enLock.lockedWardrobeColors).toEqual({ apron: 'green' });
    expect(enLock.lockedMaterials).toEqual({ bowl: 'clear glass' });
    expect(enLock.lockedActors).toContain('orange cat');
    expect(enLock.forbiddenElements).toContain('human hands');
    expect(enLock.lockedMedium).toBe('3D anime');
    expect(enLock.constraints.some((c) => c.tier === 'HARD_CONSTRAINT' && c.category === 'wardrobe' && c.value === 'green apron')).toBe(true);
    expect(enLock.constraints.some((c) => c.tier === 'HARD_CONSTRAINT' && c.category === 'aspect_ratio' && c.value === '9:16')).toBe(true);
    expect(enLock.constraints.some((c) => c.tier === 'HARD_CONSTRAINT' && c.category === 'duration' && c.value === '18s')).toBe(true);
    expect(enLock.constraints.some((c) => c.tier === 'SOFT_PREFERENCE')).toBe(true);
    expect(enLock.constraints.some((c) => c.tier === 'INFERRED_DEFAULT')).toBe(true);
    expect(enLock.constraints.some((c) => c.tier === 'CREATIVE_FREEDOM')).toBe(true);

    const vnLock = extractCreativeBriefLock(
      'mèo màu cam, tạp dề xanh lá, tô thủy tinh trong suốt, không có người, không render',
    );
    expect(vnLock.lockedWardrobeColors).toEqual({ apron: 'green' });
    expect(vnLock.lockedMaterials).toEqual({ bowl: 'clear glass' });
    expect(vnLock.lockedActors).toContain('orange cat');
    expect(vnLock.forbiddenElements).toContain('humans');
    // Workflow meta command "không render" must NEVER become a visual forbidden element
    expect(vnLock.forbiddenElements).not.toContain('render');
    expect(vnLock.constraints.some((c) => c.category === 'actor_ownership' && c.locked)).toBe(true);
  });

  it('catches green apron -> blue apron drift, vessel material drift, medium drift, forbidden leaks, and missing constraints', () => {
    const lock = extractCreativeBriefLock(
      '3D anime video: orange cat, green apron, clear glass bowl, no human hands',
    );
    expect(reexportedValidateCanon).toBe(validateCanonAgainstIntentLock);

    // 1. Passing prompt with faithful negative guard ("NO human hands")
    const validRes = validateCanonAgainstIntentLock(lock, {
      prompts: [
        {
          id: 'shot1',
          text: '3D anime orange cat wearing a green apron mixes diced chicken inside a clear glass bowl using cat paws, NO human hands.',
        },
      ],
    });
    expect(validRes.valid).toBe(true);
    expect(validRes.violations).toEqual([]);

    // 2. Wardrobe drift: green apron -> blue apron (EN & VN)
    const driftEn = validateCanonAgainstIntentLock(lock, {
      prompts: [{ id: 'shot1', text: '3D anime orange cat wearing a blue apron next to a clear glass bowl.' }],
    });
    expect(driftEn.valid).toBe(false);
    expect(driftEn.violations).toContainEqual(
      expect.objectContaining({
        code: 'USER_INTENT_CANON_DRIFT',
        expected: 'green apron',
        observed: 'blue apron',
        location: 'prompts[shot1]',
      }),
    );

    const driftVn = validateCanonAgainstIntentLock(lock, {
      entities: [{ id: 'cat_chef', description: 'Mèo màu cam mặc tạp dề xanh dương' }],
    });
    expect(driftVn.valid).toBe(false);
    expect(driftVn.violations).toContainEqual(
      expect.objectContaining({
        code: 'USER_INTENT_CANON_DRIFT',
        expected: 'green apron',
        observed: 'blue apron',
        location: 'entities[cat_chef]',
      }),
    );

    // 3. Material & medium drift: clear glass bowl -> ceramic bowl, 3D anime -> photorealistic
    const matAndMedDrift = validateCanonAgainstIntentLock(lock, {
      prompts: [{ id: 'shot2', text: 'Photorealistic live-action orange cat in green apron stirring a ceramic bowl.' }],
    });
    expect(matAndMedDrift.valid).toBe(false);
    expect(matAndMedDrift.violations.map((v) => v.expected)).toEqual(
      expect.arrayContaining(['clear glass bowl', '3D anime']),
    );

    // 4. Forbidden element introduced: human hands
    const forbiddenLeak = validateCanonAgainstIntentLock(lock, {
      prompts: [{ id: 'shot3', text: '3D anime orange cat in green apron watches as human hands pour sauce into the clear glass bowl.' }],
    });
    expect(forbiddenLeak.valid).toBe(false);
    expect(forbiddenLeak.violations).toContainEqual(
      expect.objectContaining({
        code: 'FORBIDDEN_ELEMENT_INTRODUCED',
        expected: 'no human hands',
        location: 'prompts[shot3]',
      }),
    );

    // 5. HARD_CONSTRAINT_MISSING when character entities completely drop the locked green apron
    const missingApron = validateCanonAgainstIntentLock(lock, {
      entities: [{ id: 'cat_chef', description: 'Cute orange cat standing in a kitchen' }],
    });
    expect(missingApron.valid).toBe(false);
    expect(missingApron.violations).toContainEqual(
      expect.objectContaining({
        code: 'HARD_CONSTRAINT_MISSING',
        expected: 'green apron',
        location: 'entities',
      }),
    );
  });

  it('supports explicit user overrides in EN & VN while blocking unauthorized silent drift', () => {
    const initial = extractCreativeBriefLock('mèo màu cam, tạp dề xanh lá, tô thủy tinh trong suốt, không có người');
    expect(initial.lockedWardrobeColors.apron).toBe('green');

    // Blocked when allowExplicitOverride is false
    const blocked = extractCreativeBriefLock('đổi tạp dề sang màu đỏ', {
      existingLock: initial,
      allowExplicitOverride: false,
    });
    expect(blocked.lockedWardrobeColors.apron).toBe('green');

    // Permitted on explicit VN user override turn
    const vnOverridden = extractCreativeBriefLock('đổi tạp dề sang màu đỏ', {
      existingLock: initial,
      allowExplicitOverride: true,
    });
    expect(vnOverridden.lockedWardrobeColors.apron).toBe('red');
    expect(vnOverridden.lockedActors).toContain('orange cat');
    expect(vnOverridden.lockedMaterials.bowl).toBe('clear glass');
    expect(vnOverridden.forbiddenElements).toContain('humans');

    // Old green apron is now flagged as drift against red apron!
    expect(
      validateCanonAgainstIntentLock(vnOverridden, {
        prompts: [{ id: 's1', text: 'Orange cat wearing green apron' }],
      }).valid,
    ).toBe(false);
    expect(
      validateCanonAgainstIntentLock(vnOverridden, {
        prompts: [{ id: 's1', text: 'Orange cat wearing red apron with clear glass bowl, no humans' }],
      }).valid,
    ).toBe(true);

    // Permitted on explicit EN user override turn
    const enOverridden = extractCreativeBriefLock('change apron to blue, change bowl to ceramic', {
      existingLock: vnOverridden,
      allowExplicitOverride: true,
    });
    expect(enOverridden.lockedWardrobeColors.apron).toBe('blue');
    expect(enOverridden.lockedMaterials.bowl).toBe('ceramic');
  });

  it('persists CreativeBriefLock in localStorage with graceful fallback and protects FilmBible & StoryDna from silent drift', () => {
    const lock = extractCreativeBriefLock('orange cat, green apron, clear glass bowl, no human hands');
    persistCreativeBriefLock('proj-lock-1', lock);

    expect(store.getItem(CREATIVE_BRIEF_LOCK_PREFIX + 'proj-lock-1')).toBeTruthy();
    const loaded = readCreativeBriefLock('proj-lock-1');
    expect(loaded?.lockedWardrobeColors).toEqual({ apron: 'green' });
    expect(loaded?.projectId).toBe('proj-lock-1');

    // FilmBible lock persistence & silent overwrite protection
    const lockedBible = lockFilmBibleBrief('proj-lock-1', lock);
    expect(lockedBible.genreId).toBe(lock.genreId);
    expect(lockedBible.creativeBriefLock?.lockedWardrobeColors.apron).toBe('green');
    expect(readFilmBible('proj-lock-1').creativeBriefLock?.lockedWardrobeColors.apron).toBe('green');

    const withCat = updateFilmBible('proj-lock-1', {
      section: 'characters',
      expectedRevision: lockedBible.revision,
      id: 'chefCat',
      fields: { name: 'Chef Cat', description: 'Orange cat wearing a green apron' },
    });
    expect(withCat.characters[0].description).toContain('green apron');

    // Silent overwrite to blue apron MUST fail closed without mutating stored FilmBible
    expect(() =>
      updateFilmBible('proj-lock-1', {
        section: 'characters',
        expectedRevision: withCat.revision,
        id: 'chefCat',
        fields: { description: 'Orange cat wearing a blue apron' },
      }),
    ).toThrow(/USER_INTENT_CANON_DRIFT/);
    expect(readFilmBible('proj-lock-1').characters[0].description).toBe('Orange cat wearing a green apron');

    // Blank FilmBible backward compatibility
    expect(readFilmBible('untouched-proj')).toEqual(blankFilmBible('untouched-proj'));

    // StoryDna drift protection
    expect(() =>
      saveStoryDna(
        {
          creativeBriefLock: lock,
          story: {
            theme: 'Cat cooking',
            genre: 'cooking',
            characters: [{ id: 'cat', name: 'Orange cat', role: 'protagonist', traits: 'wearing a blue apron' }],
            setting: 'Kitchen',
            initial_state: 'Ingredients in clear glass bowl',
            actions: ['Mix ingredients'],
            objects: ['clear glass bowl'],
            outcome: 'Finished dish',
          },
          structure: {
            type: 'process_asmr',
            beats: [
              { id: 'b1', phase: 'initial', summary: 'Cat stands by clear glass bowl' },
              { id: 'b2', phase: 'outcome', summary: 'Cat finishes mixing' },
            ],
          },
        },
        'proj-lock-1',
      ),
    ).toThrow(/USER_INTENT_CANON_DRIFT/);

    // Graceful fallback when localStorage is absent
    vi.unstubAllGlobals();
    Reflect.deleteProperty(globalThis, 'localStorage');
    expect(readCreativeBriefLock('proj-lock-1')).toBeNull();
    expect(() => persistCreativeBriefLock('proj-lock-1', lock)).not.toThrow();
  });

  it('keeps ContextComposer legacy calls byte-identical while injecting directives when lock/genre is supplied and persists via FlowGraphAgent', async () => {
    const legacyPrompt = 'Tạo phim ngắn về thám tử dưới mưa';
    const defaultCtx = composeDirectorContext(legacyPrompt, false, 'proj-ctx');
    expect(defaultCtx.systemPrompt).not.toContain('# Genre Intelligence Profile:');
    expect(defaultCtx.systemPrompt).not.toContain('# Creative Brief & User Intent Lock');

    const lock = extractCreativeBriefLock('orange cat, green apron, clear glass bowl, no human hands');
    const enrichedCtx = composeDirectorContext(legacyPrompt, false, 'proj-ctx', {
      creativeBriefLock: lock,
    });
    expect(enrichedCtx.systemPrompt).toContain('# Genre Intelligence Profile:');
    expect(enrichedCtx.systemPrompt).toContain('# Creative Brief & User Intent Lock');
    expect(enrichedCtx.systemPrompt).toContain('apron=green');

    // FlowGraphAgent extracts & persists CreativeBriefLock across turns
    let nodes: FlowNode[] = [];
    let edges: FlowEdge[] = [];
    const agent = new FlowGraphAgent({
      getNodes: () => nodes,
      setNodes: (u) => { nodes = u(nodes); },
      getEdges: () => edges,
      setEdges: (u) => { edges = u(edges); },
      getActiveProject: () => ({ projectId: 'agent-brief-proj' }),
      onRequestApproval: vi.fn().mockResolvedValue(false),
    });
    const chatSpy = vi
      .spyOn((agent as unknown as { client: { chat: (...args: unknown[]) => Promise<unknown> } }).client, 'chat')
      .mockResolvedValue({ message: { role: 'assistant', content: 'Đã ghi nhận yêu cầu.' }, finishReason: 'stop' });

    const incompleteBuild = await agent.runPrompt('Tạo video mèo màu cam, tạp dề xanh lá, tô thủy tinh trong suốt, không có người, chưa cần render');
    expect(incompleteBuild.success).toBe(false);
    expect(incompleteBuild.error).toContain('COMPLETION_GATE_BLOCKED');
    expect(chatSpy).toHaveBeenCalledTimes(4);
    expect(nodes).toHaveLength(0);
    expect(edges).toHaveLength(0);
    expect(readCreativeBriefLock('agent-brief-proj')?.lockedWardrobeColors.apron).toBe('green');

    await agent.runPrompt('đổi tạp dề sang màu đỏ, chưa cần render');
    expect(readCreativeBriefLock('agent-brief-proj')?.lockedWardrobeColors.apron).toBe('red');
    expect(chatSpy).toHaveBeenCalledTimes(5);
  });

  it('strips parenthetical/colon negations before positive wardrobe & medium extraction, stops enNegationRe at "and <verb>", and honors hyphenated negations ("non-clay", "clay-free")', () => {
    const craftLock = extractCreativeBriefLock(
      'Photorealistic live-action macro video (never black gloves, no claymation, never 3D anime): hands in white gloves fold sheet with zero V-gap and places flat inside box; no clay.',
    );

    // 1. "(never black gloves)" MUST NOT become lockedWardrobeColors.gloves = 'black'; positive "white gloves" wins
    expect(craftLock.lockedWardrobeColors.gloves).toBe('white');
    expect(craftLock.forbiddenElements).toContain('black gloves');

    // 2. "(no claymation, never 3D anime)" MUST NOT hijack detectMedium away from "photorealistic live-action"
    expect(craftLock.lockedMedium).toBe('photorealistic live-action');

    // 3. "zero V-gap and places flat inside box" MUST ONLY forbid "v-gap", never bleeding into "places flat inside box"
    expect(craftLock.forbiddenElements).toContain('v-gap');
    expect(craftLock.forbiddenElements.some((f) => f.includes('places'))).toBe(false);
    expect(craftLock.forbiddenElements).toContain('clay');

    // 4. Colon-prefixed purely negated wardrobe ("Wardrobe: no black gloves") MUST NOT extract positive black gloves lock
    const colonNegLock = extractCreativeBriefLock('Product demo in 16:9 — Wardrobe: no black gloves; Style: clay-free realism, non-clay');
    expect(colonNegLock.lockedWardrobeColors.gloves).toBeUndefined();
    expect(colonNegLock.forbiddenElements).toContain('black gloves');

    // 5. findForbiddenMatch MUST accept "non-clay" and "clay-free realism" without false-flagging forbidden "clay",
    //    AND must not falsely reject "places flat inside box"!
    const validHyphenNegated = validateCanonAgainstIntentLock(craftLock, {
      prompts: [
        {
          id: 'shot1',
          text: 'Photorealistic live-action macro shot in clay-free realism, strictly non-clay texture: hands in white gloves fold paper with zero V-gap and places flat inside box, never black gloves.',
        },
      ],
    });
    expect(validHyphenNegated.valid, JSON.stringify(validHyphenNegated.violations)).toBe(true);
    expect(validHyphenNegated.violations).toEqual([]);

    // 6. Actual unnegated "clay" violation is STILL caught even when "clay-free" also appears earlier in the prompt!
    const actualClayLeak = validateCanonAgainstIntentLock(craftLock, {
      prompts: [
        {
          id: 'shot2',
          text: 'Photorealistic live-action shot with clay-free background where white gloves mold wet clay on the table.',
        },
      ],
    });
    expect(actualClayLeak.valid).toBe(false);
    expect(actualClayLeak.violations).toContainEqual(
      expect.objectContaining({
        code: 'FORBIDDEN_ELEMENT_INTRODUCED',
        expected: 'no clay',
        observed: 'clay',
        location: 'prompts[shot2]',
      }),
    );
  });
});
