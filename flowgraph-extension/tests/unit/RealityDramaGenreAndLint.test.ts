import { describe, expect, it } from 'vitest';
import {
  ALL_GENRE_IDS,
  formatGenreDirective,
  getGenreProfile,
  isGenreId,
  isPhysicalProcessGenre,
  resolveGenreProfile,
} from '../../src/agent/genre/GenreIntelligence';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { composeDirectorContext } from '../../src/agent/context/ContextComposer';
import { auditPrompt } from '../../src/ui/studio/promptSkills/promptRules';
import { validateGraph } from '../../src/runtime/GraphValidator';
import { portsForKind } from '../../src/ui/studio/ports';

describe('Reality Drama Genre Intelligence (12-scene 9:16 NamDrama)', () => {
  it('registers reality_drama with verified NamDrama craft, model, audio, and 100-point weight invariants', () => {
    expect(ALL_GENRE_IDS).toContain('reality_drama');
    expect(isGenreId('reality_drama')).toBe(true);
    expect(isPhysicalProcessGenre('reality_drama')).toBe(false);

    const profile = getGenreProfile('reality_drama');
    expect(profile.defaultStoryStructure).toBe('twist');
    expect(profile.actionComplexityPolicy).toBe('standard_narrative');
    expect(profile.pacingPolicy).toEqual({
      minShotSec: 6,
      typicalShotSec: 8,
      maxShotSec: 10,
      allowsEllipsis: true,
      allowsMontage: false,
      allowsSurrealTransition: false,
    });

    // Verified 2026-12-09 Flow capabilities: Nano Banana 2 (not retiring Pro), Omni 1.2 Flash 10s, Veo 3.1 - Lite 8s
    expect(profile.modelPreferences.anchorModel).toBe('🍌 Nano Banana 2');
    expect(profile.modelPreferences.draftVideoModel).toBe('Omni 1.2 Flash');
    expect(profile.modelPreferences.masterVideoModel).toBe('Veo 3.1 - Lite');
    expect(profile.modelPreferences.preferredStrategies).toEqual(['keyframe_i2v', 'reference', 'continuous']);

    // Audio hygiene: VN dialogue + room tone only, NO per-clip BGM or voiceover
    expect(profile.audioPolicy.mode).toBe('dialogue_plus_room_tone');
    expect(profile.audioPolicy.allowsBackgroundMusic).toBe(false);
    expect(profile.audioPolicy.allowsVoiceover).toBe(false);

    const weightSum = Object.values(profile.qualityWeights).reduce((sum, w) => sum + w, 0);
    expect(weightSum).toBe(100);

    // Craft rules encoded in profile & directive
    const directive = formatGenreDirective(profile);
    expect(profile.narrativeStructure).toContain('Mồi Lửa');
    expect(profile.narrativeStructure).toContain('Leo Thang');
    expect(profile.narrativeStructure).toContain('Lật Kèo');
    expect(profile.narrativeStructure).toContain('S02');
    expect(profile.narrativeStructure).toContain('S12');
    expect(directive).toContain('reality_drama');
    expect(directive).toContain('12-16 words');
    expect(directive).toContain('Zero-Trademark');
    expect(directive).toContain('Veo 3.1 - Lite 8s');
    expect(directive).toContain('Omni 1.2 Flash 10s');
    expect(directive).toContain('Nano Banana 2');
    expect(directive).toContain('<=3 reference');
  });

  it('detects Vietnamese and English reality drama / NamDrama prompts with high precision', () => {
    const positivePrompts = [
      'Tạo kịch bản namdrama 9:16 về cô dâu đòi thách cưới',
      'Làm drama 12 cảnh dọc về con dâu đối xử bất công với mẹ chồng',
      'Viết drama đời thường quay dọc cho TikTok',
      'Dựng video drama nhân quả 12 cảnh lật kèo cực gắt',
      'Sản xuất phim ngắn drama 9:16 với 3 nhân vật cố định',
      'Lập kịch bản 12 cảnh nhân quả về tài xế công nghệ và vị khách hống hách',
      'Tạo phim drama 9:16 có hội thoại tiếng Việt tự nhiên',
      'Làm clip lật kèo đạo lý giữa giám đốc giả dạng bảo vệ và ứng viên kiêu ngạo',
      'Drama nhân quả 12 phân cảnh về người con bất hiếu',
      'Chủ tịch giả nghèo thử lòng nhân viên và cái kết',
      'Tạo video phong cách reality_drama dọc có 3 nhân vật',
      'Build a 12-scene vertical Vietnamese reality drama episode with 3 recurring characters',
      'Create a 9:16 karma drama short film with a moral reversal payoff',
    ];

    for (const prompt of positivePrompts) {
      expect(resolveGenreProfile({ prompt }).id, `Expected reality_drama for: "${prompt}"`).toBe('reality_drama');
    }

    // Direct genre & alias resolution
    expect(resolveGenreProfile({ genre: 'reality_drama' }).id).toBe('reality_drama');
    expect(resolveGenreProfile({ genre: 'NamDrama' }).id).toBe('reality_drama');
    expect(resolveGenreProfile({ genre: 'Drama Đời Thường' }).id).toBe('reality_drama');
  });

  it('does NOT steal unrelated genres (cooking, horror, documentary, fashion/commercial, comedy, everyday_chaos, noir)', () => {
    const unrelatedCases: Array<[string, string]> = [
      ['Làm video nấu món gà xào sả ớt 9:16 ASMR trong bếp', 'cooking'],
      ['Phim kinh dị hành lang ma quái ám ảnh lúc nửa đêm', 'horror'],
      ['Phim tài liệu khám phá thiên nhiên hoang dã miền núi', 'documentary'],
      ['Quay TVC quảng cáo thời trang luxury brand hero packshot fashion film', 'product_commercial'],
      ['Phim ngắn điện ảnh noir trinh thám dưới mưa đêm', 'cinematic_story'],
      ['Thảm họa đời thường thú cưng quậy phá đổ bể hỗn loạn', 'everyday_chaos'],
      ['Tiểu phẩm hài vui nhộn về hai nhân vật ngốc nghếch', 'comedy'],
      ['Cảnh hội thoại đối thoại hai người shot-reverse-shot lip-sync phỏng vấn', 'dialogue'],
      ['Câu chuyện tình yêu lãng mạn xúc động dưới hoàng hôn', 'romance_emotional'],
      ['Video ngắn TikTok viral hook 9:16 chuyển cảnh nhanh', 'short_form_social'],
      ['Chuỗi tập phim dài tập episodic web series season 1', 'episodic_series'],
      ['ASMR tactile soap cutting and whispering tingles', 'asmr'],
      ['Quy trình chế tác gốm sứ thủ công trên bàn xoay', 'process_manufacturing'],
      // Mixed/conflicting 12-scene or family cues must NEVER let reality_drama hijack explicit genres
      ['Phim tài liệu, kịch bản 12 cảnh', 'documentary'],
      ['Phim hài, kịch bản 12 cảnh', 'comedy'],
      ['Phim kinh dị, kịch bản 12 cảnh', 'horror'],
      ['TVC quảng cáo, kịch bản 12 cảnh', 'product_commercial'],
      ['Phim tình cảm, drama gia đình', 'romance_emotional'],
      ['Phim ngắn điện ảnh, kịch bản 12 cảnh', 'cinematic_story'],
      ['Video hướng dẫn nấu ăn 12 cảnh dọc 9:16', 'cooking'],
      ['Phim tài liệu 12 cảnh về tài xế công nghệ', 'documentary'],
      ['Video quảng cáo 9:16 có 3 nhân vật cố định', 'product_commercial'],
    ];

    for (const [prompt, expectedGenre] of unrelatedCases) {
      const resolved = resolveGenreProfile({ prompt }).id;
      expect(resolved, `Prompt "${prompt}" must resolve to ${expectedGenre}, not steal into reality_drama`).toBe(
        expectedGenre,
      );
      expect(resolved).not.toBe('reality_drama');
    }

    // Generic scene-count text in `genre` must NOT short-circuit to reality_drama via alias
    expect(
      resolveGenreProfile({
        genre: 'kịch bản 12 cảnh',
        prompt: 'Phim tài liệu về động vật hoang dã',
      }).id,
    ).toBe('documentary');

    // Malformed runtime inputs must never throw
    expect(() =>
      resolveGenreProfile({
        genre: 123 as unknown as string,
        prompt: null as unknown as string,
      }),
    ).not.toThrow();
  });

  it('routes reality_drama through IntentRouter with character-consistency and injects directive via ContextComposer', () => {
    const prompt = 'Tạo phim drama 12 cảnh 9:16 đời thường nhân quả về gia đình 3 nhân vật';
    const routed = routeDirectorIntent(prompt);
    expect(routed.route).toBe('production');
    expect(routed.genreId).toBe('reality_drama');
    expect(routed.skills).toContain('character-consistency');
    expect(routed.skills).toContain('audio-design');

    // Wire IntentRouter's actual resolved genreId directly into ContextComposer
    const ctx = composeDirectorContext(prompt, false, 'proj-drama', {
      genre: routed.genreId,
    });
    expect(ctx.genreId).toBe('reality_drama');
    expect(ctx.systemPrompt).toContain('# Genre Intelligence Profile: Vietnamese Reality Drama');
    expect(ctx.systemPrompt).toContain('Zero-Trademark');
  });
});

describe('promptRules.auditPrompt — TRADEMARK_LEAK & SCRUB_DUPLICATE_PHRASE advisories', () => {
  const codes = (p: string) => auditPrompt(p).map((i) => i.code);
  const trademarkMatches = (p: string) =>
    auditPrompt(p)
      .filter((i) => i.code === 'TRADEMARK_LEAK')
      .map((i) => i.match);

  it('flags unmasked real commercial brand names across fashion, tech, automotive, F&B, and VN apps', () => {
    const brandSamples = [
      ['Chanel', 'Vietnamese woman carrying a black Chanel quilted handbag in a hotel lobby'],
      ['Hermes', 'Assistant holds a brown Hermes leather briefcase'],
      ['Hermès', 'Cô gái xách túi da Hermès bước xuống xe'],
      ['Gucci', 'Antagonist adjusts his Gucci belt arrogantly'],
      ['Louis Vuitton', 'She drops a Louis Vuitton travel bag on the table'],
      ['Dior', 'Woman sprays Dior perfume beside the vanity mirror'],
      ['Prada', 'He wears sleek black Prada sunglasses'],
      ['Rolex', 'Man taps his gold Rolex wristwatch impatiently'],
      ['iPhone', 'Protagonist pulls out an iPhone showing CCTV footage'],
      ['MacBook', 'Director opens a silver MacBook on the desk'],
      ['Mercedes', 'Wealthy guest steps out of a glossy black Mercedes sedan'],
      ['Porsche', 'A white Porsche pulls up beside the street noodle stall'],
      ['Lamborghini', 'Sports car resembling a yellow Lamborghini parks outside'],
      ['Ferrari', 'Red Ferrari speeds past the alley entrance'],
      ['Petrolimex', 'Station attendant in a blue Petrolimex uniform blocks the exit'],
      ['Starbucks', 'She sips from a green Starbucks paper cup'],
      ['Nike', 'Teenager wears white Nike running sneakers'],
      ['Adidas', 'He wears a navy Adidas tracksuit jacket'],
      ['Coca-Cola', 'Cold bottle of Coca-Cola rests on the plastic table'],
      ['Pepsi', 'Can of Pepsi sits beside the bowl of pho'],
      ['Grab', 'Tài xế mặc áo khoác Grab màu xanh dừng xe trước hẻm'],
      ['GrabBike', 'Người lái grabbike đội mũ bảo hiểm xanh'],
      ['Shopee', 'Nhân viên giao hàng mặc áo cam Shopee cầm kiện hàng'],
      ['TikTok', 'Cô gái mở ứng dụng TikTok quay clip giữa quán'],
      ['Facebook', 'Anh ta dọa đăng bài bóc phốt lên Facebook ngay lập tức'],
      ['YouTube', 'Màn hình điện thoại mở kênh YouTube rõ nét'],
      ['Zalo', 'Chị đưa màn hình tin nhắn Zalo làm bằng chứng'],
      ['Honda', 'Người đàn ông dựng chiếc xe máy Honda trước cổng'],
      ['Yamaha', 'Thanh niên nổ máy chiếc xe tay ga Yamaha'],
      ['Toyota', 'Chiếc xe Toyota màu bạc đỗ ngay đầu ngõ'],
      ['VinFast', 'Chiếc ô tô điện VinFast lăn bánh rời khỏi bãi đỗ'],
      ['Samsung', 'Cô giơ chiếc điện thoại Samsung lên ngang tầm mắt'],
      ['Apple Watch', 'Anh liếc nhìn mặt đồng hồ Apple Watch trên cổ tay'],
    ] as const;

    for (const [expectedBrand, prompt] of brandSamples) {
      const issues = auditPrompt(prompt).filter((i) => i.code === 'TRADEMARK_LEAK');
      expect(issues.length, `Expected TRADEMARK_LEAK for ${expectedBrand} in "${prompt}"`).toBeGreaterThanOrEqual(1);
      expect(issues[0].severity).toBe('WARNING');
      expect(issues[0].match?.toLowerCase()).toBe(expectedBrand.toLowerCase());
      expect(issues[0].message).toContain('Zero-Trademark');
    }
  });

  it('produces ZERO false positives when trademarks are explicitly negated in English or Vietnamese', () => {
    const negatedPrompts = [
      'Unbranded black leather handbag, no Chanel logo, no brand marks anywhere.',
      'Plain matte smartphone with zero Apple branding and zero subtitles.',
      'Unmarked blue fuel-station jacket, không có biển hiệu Petrolimex, không logo thương hiệu.',
      'Simple neutral wristwatch, without any Rolex watch markings, tránh thương hiệu Gucci hoặc Hermès.',
      'Generic unbranded sneakers, no Nike, Adidas, or Dior logos anywhere in frame.',
      'Strictly non-Chanel quilted bag and Prada-free sunglasses in soft natural light.',
      'Tài xế mặc áo khoác xanh trơn, không mặc áo Grab, không chữ trên lưng áo.',
      'Clean matte coffee cup with no subtitles, no Starbucks logo, no watermarks.',
      'No Gucci, no visible branding from Chanel.',
      'Không mặc Nike, cũng không Adidas.',
      'Avoid Gucci, as well as Chanel.',
      'Không dùng Gucci, kể cả Prada.',
      'Không dùng Nike, đồ hiệu Adidas.',
      // Unicode NFD Vietnamese negation equivalence
      'không mặc đồ hiệu Nike'.normalize('NFD'),
    ];

    for (const prompt of negatedPrompts) {
      expect(trademarkMatches(prompt), `Negated prompt should not warn: "${prompt}"`).toEqual([]);
    }
  });

  it('still catches real brand leaks after unrelated negations, contrast pivots, anti- prefixes, and NFD Unicode', () => {
    expect(trademarkMatches('No subtitles, she carries a Chanel handbag into the cafe.')).toEqual(['Chanel']);
    expect(trademarkMatches('Không phụ đề, anh rút iPhone ra quay bằng chứng.')).toEqual(['iPhone']);
    expect(trademarkMatches('No logo on the wall, but he wears a gold Rolex watch.')).toEqual(['Rolex']);
    expect(trademarkMatches('Không dùng nhạc nền nhưng cô ấy xách túi Gucci màu đen.')).toEqual(['Gucci']);

    // Same-clause unrelated negation must NOT mask subsequent real brand leaks
    expect(trademarkMatches('No subtitles and she wears Gucci')).toEqual(['Gucci']);
    expect(trademarkMatches('Without background music she carries Chanel')).toEqual(['Chanel']);
    expect(trademarkMatches('Không có phụ đề và cô ấy mặc Nike')).toEqual(['Nike']);
    expect(trademarkMatches('Not only Gucci but also Prada')).toEqual(['Gucci', 'Prada']);
    expect(trademarkMatches('No logos with a Gucci handbag')).toEqual(['Gucci']);
    expect(trademarkMatches('Zero camera movement with a Rolex watch')).toEqual(['Rolex']);
    expect(trademarkMatches('No Chanel logo, she carries a Gucci bag.')).toEqual(['Gucci']);
    expect(trademarkMatches('No Chanel logo. A Chanel bag sits nearby.')).toEqual(['Chanel']);
    expect(trademarkMatches('No Nike logos;\nhe wears Adidas shoes.')).toEqual(['Adidas']);
    expect(trademarkMatches('Không dùng Gucci nhưng cô xách túi Dior.')).toEqual(['Dior']);
    expect(trademarkMatches('An anti-Nike protest poster on the concrete wall.')).toEqual(['Nike']);
    expect(trademarkMatches('Cô ấy xách túi HERMÈS và Chanel.')).toEqual(['HERMÈS', 'Chanel']);

    // Unicode NFD brand & contextual Grab equivalence
    expect(trademarkMatches('Cô gái xách túi da Hermès bước xuống xe'.normalize('NFD'))).toEqual(['Hermès']);
    expect(trademarkMatches('Tài xế grab dừng trước cổng'.normalize('NFD'))).toEqual(['grab']);
    expect(trademarkMatches('A grab driver waits outside the coffee shop.')).toEqual(['grab']);
    expect(trademarkMatches('Grab logo stitched onto a bright green helmet.')).toEqual(['Grab']);
    expect(trademarkMatches('She orders a Grab outside the noodle shop.')).toEqual(['Grab']);
  });

  it('produces ZERO false positives on ordinary English/Vietnamese words and Zero-Trademark descriptions', () => {
    const cleanPrompts = [
      'Water flows through a narrow stone channel beneath the wooden bridge at dawn.',
      'Miniature architectural diorama of a cozy Hanoi street corner under warm practical lamps.',
      'Chef slices a crisp red apple on a walnut cutting board, pure kitchen ASMR.',
      'The woman reaches forward to grab the ceramic bowl from the table without rushing.',
      'Grab a warm towel and wipe the countertop cleanly in one steady movement.',
      'Grab scissors and trim the loose thread neatly.',
      'Grab food quickly before the broth cools down.',
      'Grab vegetables from the woven basket beside the stove.',
      'Grab firmly with both hands while lifting the heavy tray.',
      'Người phụ nữ cầm túi xách da đen không logo, bước xuống từ chiếc xe sedan tối màu không biển hiệu.',
      'Anh thợ sửa xe dựng chiếc xe tay ga màu xám cạnh bàn gỗ, đeo đồng hồ cơ dây da mộc mạc.',
      'Nhân viên trạm xăng mặc đồng phục xanh dương trơn không chữ giơ tay ra hiệu dừng lại.',
    ];

    for (const prompt of cleanPrompts) {
      expect(trademarkMatches(prompt), `Clean prompt should have 0 trademark leaks: "${prompt}"`).toEqual([]);
    }
  });

  it('catches doubled-noun regex-scrub artifacts without false-flagging Vietnamese reduplications, quotes, or cross-line splits', () => {
    expect(codes('Người đàn ông dựng chiếc xe máy xe máy cũ cạnh vỉa hè.')).toContain('SCRUB_DUPLICATE_PHRASE');
    expect(codes('Anh đeo chiếc đồng hồ đồng hồ mặt tròn dây kim loại.')).toContain('SCRUB_DUPLICATE_PHRASE');
    expect(codes('Cô gái lái chiếc xe tay ga xe tay ga màu trắng.')).toContain('SCRUB_DUPLICATE_PHRASE');
    expect(codes('Bác sĩ đeo ống nghe y tế ống nghe y tế quanh cổ.')).toContain('SCRUB_DUPLICATE_PHRASE');

    // Ordinary Vietnamese reduplications, quoted dialogue, cross-quote phrases, and cross-line phrases must NOT trigger
    expect(codes('Cô nhẹ nhẹ đặt tách trà xuống, từ từ quay mặt nhìn sang phải, chậm chậm thở dài.')).not.toContain(
      'SCRUB_DUPLICATE_PHRASE',
    );
    expect(codes('Đèn nhấp nháy đỏ đỏ đỏ đỏ, bước chân đi từ từ từ từ.')).not.toContain('SCRUB_DUPLICATE_PHRASE');
    expect(
      codes('Người phụ nữ hoảng hốt kêu lên: "Anh ơi anh ơi, xin anh đừng bỏ đi như vậy!"'),
    ).not.toContain('SCRUB_DUPLICATE_PHRASE');
    expect(
      codes('Người phụ nữ hoảng hốt kêu lên: “Anh ơi anh ơi!” rồi quay bước.'),
    ).not.toContain('SCRUB_DUPLICATE_PHRASE');
    expect(codes('Chiếc xe máy "Tôi không đồng ý" xe máy dừng sát lề đường.')).not.toContain(
      'SCRUB_DUPLICATE_PHRASE',
    );
    expect(codes('Cảnh 1: chiếc xe máy\nxe máy chạy ngang qua cổng')).not.toContain('SCRUB_DUPLICATE_PHRASE');
  });

  it('handles malformed non-string inputs safely and scales linearly on large repeated-brand stress prompts', () => {
    expect(auditPrompt(123 as unknown as string)).toEqual([]);
    expect(auditPrompt({ text: 'Gucci' } as unknown as string)).toEqual([]);

    const stressPrompt = 'Gucci Nike Chanel Prada '.repeat(2000);
    const t0 = performance.now();
    const matches = trademarkMatches(stressPrompt);
    const elapsedMs = performance.now() - t0;
    expect(matches).toEqual(['Gucci', 'Nike', 'Chanel', 'Prada']);
    expect(elapsedMs).toBeLessThan(500);
  });

  it('surfaces TRADEMARK_LEAK in GraphValidator as a non-blocking warning (graph stays valid)', () => {
    const report = validateGraph(
      [
        {
          id: 'p1',
          kind: 'prompt',
          config: { prompt: 'Woman carries a Chanel handbag beside a Petrolimex fuel pump.' },
          inputs: portsForKind('prompt').inputs,
          outputs: portsForKind('prompt').outputs,
        },
      ],
      [],
      { activeProject: { projectId: 'proj-drama' } },
    );

    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    const trademarkWarnings = report.warnings.filter((w) => w.code === 'PROMPT_TRADEMARK_LEAK');
    expect(trademarkWarnings).toHaveLength(2);
    expect(trademarkWarnings.map((w) => w.nodeIds)).toEqual([['p1'], ['p1']]);
  });
});
