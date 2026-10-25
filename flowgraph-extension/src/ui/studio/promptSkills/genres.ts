// genres.ts — Genre prompt-skill catalog for the AI Director.
//
// Distilled from two MIT-licensed open-source skill collections:
//   - google-flow-scripting-skill (agbelemi) — format specialists under formats/*
//     https://github.com/agbelemi/google-flow-scripting-skill  (MIT)
//   - gflow-skills (swissmarley) — 12 creative production skills
//     https://github.com/swissmarley/gflow-skills  (MIT)
// Copyright (c) the respective authors, MIT License. Condensed here into a
// compact, machine-usable genre catalog that the Copilot AI Director feeds into
// its system prompt so it can generate genre-appropriate workflow graphs.
//
// This is KNOWLEDGE, not provider code: each genre carries a reusable style
// line, the questions worth resolving, a duration/structure shape, and the
// failure modes to avoid — the things that make a Flow/Veo result look authored
// instead of generic.

export interface GenreSkill {
  /** Stable id used in UI selection and the Copilot prompt. */
  id: string;
  /** Vietnamese label shown to the user. */
  label: string;
  /** One-line Vietnamese summary. */
  summary: string;
  /** Reusable visual style line (English — fed to the generator). */
  styleLine: string;
  /** What the director should resolve before writing scenes. */
  askBeforeWriting: string[];
  /** Typical structure by beat (English — guidance for scene planning). */
  structure: string;
  /** Common failure modes and their fixes. */
  failureModes: string[];
  /** Default aspect ratio hint. */
  defaultAspectRatio: '16:9' | '9:16' | '1:1';
}

export const GENRE_SKILLS: GenreSkill[] = [
  {
    id: 'cinema',
    label: 'Phim điện ảnh',
    summary: 'Phim ngắn kể chuyện, giữ nhân vật nhất quán qua nhiều cảnh.',
    styleLine:
      'Cinematic film look: motivated lighting, filmic color grade, shallow depth of field, deliberate camera movement, consistent character identity across shots. Not stock-footage, not AI-slop.',
    askBeforeWriting: [
      'Thời lượng tổng và số cảnh',
      'Nhân vật chính và các reference cần khóa (@PascalCase)',
      'Bối cảnh, thời gian trong ngày, tông màu',
      'Mỗi cảnh dài bao nhiêu giây (segment length hợp lệ của model)',
    ],
    structure: 'Establishing → rising beats → climax → resolution; one continuous identity carried by references and last-frame chaining.',
    failureModes: [
      'Mặt/trang phục nhân vật trôi giữa các cảnh → khóa bằng reference image + @handle, không mô tả bằng lời.',
      'Cảnh không nối được → mỗi cảnh phải mô tả đầy đủ khung vào, không "the same as before".',
    ],
    defaultAspectRatio: '16:9',
  },
  {
    id: 'ads',
    label: 'Quảng cáo / Sản phẩm',
    summary: 'Phim quảng cáo, spot thương hiệu, UGC; sản phẩm render chính xác.',
    styleLine:
      'High-end commercial cinematography: pristine product rendering, controlled lighting with clean highlights, glossy contemporary color grade, shallow depth of field, immaculate surfaces. Not documentary, not gritty.',
    askBeforeWriting: [
      'Thời lượng + nền tảng (6s bumper / 15s / 30s / 60s)',
      'Tỉ lệ theo nền tảng (9:16 social, 16:9 web)',
      'MỘT thông điệp duy nhất (không phải ba)',
      'Ràng buộc thương hiệu: màu, logo, tông',
      'Sản phẩm thật cần render chính xác?',
    ],
    structure: '6s: một ảnh một thông điệp · 15s: hook, sản phẩm, payoff · 30s: vấn đề, sản phẩm, lợi ích, payoff · 60s: câu chuyện nhỏ, sản phẩm là bước ngoặt, payoff. Front-load mạnh.',
    failureModes: [
      'Hình dạng/nhãn sản phẩm trôi → @handle + reference sheet, yêu cầu khớp chính xác trong mọi prompt.',
      'Quảng cáo nhạt, giống stock → thêm một chi tiết người thật cụ thể vào hook.',
      'Bản dọc bị chật → quay gốc 9:16, không crop từ ngang.',
    ],
    defaultAspectRatio: '9:16',
  },
  {
    id: 'music-video',
    label: 'MV âm nhạc',
    summary: 'Video âm nhạc theo nhịp, chuyển cảnh mạnh, phong cách thị giác đậm.',
    styleLine:
      'Music-video energy: bold stylized lighting, rhythmic cutting, saturated or high-contrast grade, performance and mood intercut. Visual identity over literal narrative.',
    askBeforeWriting: [
      'Tempo / nhịp bài hát (để canh cắt cảnh)',
      'Phong cách thị giác chủ đạo',
      'Nghệ sĩ/nhân vật cần khóa reference',
      'Phân đoạn verse / chorus / drop',
    ],
    structure: 'Intercut performance and concept beats; cut on the beat; escalate visual intensity toward the chorus/drop.',
    failureModes: [
      'Cảnh rời rạc không thành mạch → gắn mỗi cảnh với một phần của bài (verse/chorus).',
      'Nghệ sĩ trôi diện mạo → khóa reference.',
    ],
    defaultAspectRatio: '16:9',
  },
  {
    id: 'documentary',
    label: 'Tài liệu',
    summary: 'Phong cách quan sát chân thực, ánh sáng tự nhiên, không bóng bẩy.',
    styleLine:
      'Observational documentary realism: natural available light, unforced framing, authentic textures and locations, restrained grade. Not glossy, not staged, not cinematic-stylized.',
    askBeforeWriting: [
      'Chủ đề và góc nhìn',
      'Bối cảnh thật cần tái hiện',
      'Có nhân vật thật không (cần quyền/consent)',
      'Giọng kể / lời bình',
    ],
    structure: 'Context → subject → development → reflection; let scenes breathe, avoid over-cutting.',
    failureModes: [
      'Trông dàn dựng/bóng bẩy → giảm style, dùng ánh sáng tự nhiên, khung không hoàn hảo.',
      'Tái hiện bị hiểu là bằng chứng thật → không trình bày generated như tư liệu thật.',
    ],
    defaultAspectRatio: '16:9',
  },
  {
    id: '3d-animation',
    label: 'Hoạt hình 3D',
    summary: 'Phong cách render 3D, nhân vật stylized nhất quán.',
    styleLine:
      'Stylized 3D animation render: clean shading, consistent character model and proportions, appealing silhouettes, controlled studio-style lighting. Not photoreal, not 2D-flat.',
    askBeforeWriting: [
      'Phong cách render (Pixar-like, stylized, toon...)',
      'Thiết kế nhân vật cần khóa',
      'Bảng màu và không khí',
    ],
    structure: 'Character-driven beats; keep model/proportion identical across shots via references.',
    failureModes: [
      'Tỉ lệ/thiết kế nhân vật đổi → khóa reference, nêu rõ "preserve exact model".',
    ],
    defaultAspectRatio: '16:9',
  },
  {
    id: '2d-animation',
    label: 'Hoạt hình 2D',
    summary: 'Phong cách vẽ phẳng 2D, nét và màu nhất quán.',
    styleLine:
      'Flat 2D animation style: clean line work, consistent character design and color palette, graphic shapes, limited-palette backgrounds. Not 3D-rendered, not photoreal.',
    askBeforeWriting: [
      'Phong cách nét (anime, flat vector, hand-drawn...)',
      'Thiết kế nhân vật và bảng màu',
    ],
    structure: 'Graphic, readable staging; strong silhouettes; keep line/color identity stable.',
    failureModes: ['Nét/màu đổi giữa cảnh → khóa reference, mô tả palette rõ ràng.'],
    defaultAspectRatio: '16:9',
  },
  {
    id: 'product-visuals',
    label: 'Ảnh/clip sản phẩm',
    summary: 'Hình ảnh thương mại chất lượng studio cho sản phẩm.',
    styleLine:
      'Studio-quality commercial product imagery: controlled lighting, clean reflections, accurate materials and finish, neutral or branded backdrop. Product must match the reference exactly.',
    askBeforeWriting: [
      'Sản phẩm thật cần khớp chính xác (form, chất liệu, nhãn)',
      'Nền và ánh sáng mong muốn',
      'Tỉ lệ đầu ra',
    ],
    structure: 'Hero shot → detail shots → in-context shot; product fidelity above all.',
    failureModes: [
      'Sản phẩm sai chi tiết/nhãn → @handle + reference sheet + yêu cầu khớp chính xác.',
      'Highlight cháy sáng → nêu "controlled lighting, clean held highlights".',
    ],
    defaultAspectRatio: '1:1',
  },
  {
    id: 'social',
    label: 'Nội dung mạng xã hội',
    summary: 'Clip dọc ngắn, hook mạnh, phù hợp nền tảng social.',
    styleLine:
      'Platform-native social content: vertical framing, bold immediate hook, high energy, readable at small size, center-band action. Not slow-build, not horizontal-cropped.',
    askBeforeWriting: [
      'Nền tảng (TikTok / Reels / Shorts)',
      'Thông điệp chính và hook giây đầu',
      'Thời lượng (thường 15–60s)',
    ],
    structure: 'Hook (first second) → payoff fast; front-load the strongest image; cut quickly.',
    failureModes: [
      'Mở đầu chậm → đặt hình mạnh nhất ngay giây đầu.',
      'Khung dọc bị chật → quay gốc 9:16, hành động ở dải giữa.',
    ],
    defaultAspectRatio: '9:16',
  },
];

export function genreById(id: string): GenreSkill | undefined {
  return GENRE_SKILLS.find((g) => g.id === id);
}

/**
 * Render one genre skill as a compact English block for the AI Director system
 * prompt. Returns '' for an unknown id so the caller can fall back to generic.
 */
export function genrePromptBlock(id: string | undefined): string {
  if (!id) return '';
  const g = genreById(id);
  if (!g) return '';
  return [
    `GENRE: ${g.id}`,
    `STYLE LINE (apply to every scene prompt): ${g.styleLine}`,
    `DEFAULT ASPECT RATIO: ${g.defaultAspectRatio}`,
    `STRUCTURE: ${g.structure}`,
    `AVOID: ${g.failureModes.join(' ')}`,
  ].join('\n');
}
