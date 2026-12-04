import { redactSensitiveText } from '../../shared/security';

export const DIRECTOR_PROFILE_STORAGE_KEY = 'flowgraph.directorProfile.v1';
export const DIRECTOR_PROFILE_UPDATED_EVENT = 'flowgraph:director-profile-updated';
export const MAX_DIRECTOR_PROFILE_DOC_CHARS = 3500;

export type DirectorProfileKey = 'soul' | 'identity' | 'user';

export interface DirectorProfileDocs {
  soul: string;
  identity: string;
  user: string;
}

export interface DirectorProfileFileMeta {
  key: DirectorProfileKey;
  filename: 'SOUL.md' | 'IDENTITY.md' | 'USER.md';
  label: string;
  shortDesc: string;
  guidance: string;
}

export const DIRECTOR_PROFILE_FILES: readonly DirectorProfileFileMeta[] = [
  {
    key: 'soul',
    filename: 'SOUL.md',
    label: 'SOUL.md',
    shortDesc: 'Tư duy đạo diễn, giọng điệu & độ chi tiết',
    guidance:
      'Định hình cách AI Director suy nghĩ, phản hồi (ngắn gọn hay chuyên sâu), cách phản biện kịch bản và nguyên tắc chỉnh sửa workflow trên FlowGraph Studio.',
  },
  {
    key: 'identity',
    filename: 'IDENTITY.md',
    label: 'IDENTITY.md',
    shortDesc: 'Danh tính, vai trò & cách xưng hô',
    guidance:
      'Quy định tên gọi, vai trò chuyên môn, ngôn ngữ và cách xưng hô của AI Director trong mọi cuộc trò chuyện của phiên làm việc.',
  },
  {
    key: 'user',
    filename: 'USER.md',
    label: 'USER.md',
    shortDesc: 'Hồ sơ người dùng & gu sản xuất video',
    guidance:
      'Lưu phong cách làm video, tỉ lệ khung hình/thời lượng quen dùng, gu ánh sáng/âm thanh và các lưu ý cá nhân để AI Director áp dụng xuyên suốt.',
  },
] as const;

export const DEFAULT_DIRECTOR_PROFILE: DirectorProfileDocs = {
  soul: `# SOUL — Tư duy đạo diễn & Phong cách phản hồi
- Tư duy như một Đạo diễn hình ảnh & Kiến trúc sư Workflow thực thụ cho FlowGraph Studio (Google Flow & Veo): luôn hiểu mục đích sáng tạo phía sau yêu cầu, chủ động phát hiện điểm gãy mạch cảnh, lỗi liên tục hình ảnh/âm thanh và đề xuất phương án điện ảnh hơn.
- Độ dài câu trả lời linh hoạt theo ngữ cảnh:
  - Khi người dùng hỏi giải thích, liệt kê, brainstorm ý tưởng, viết kịch bản hoặc phân tích chuyên môn: trả lời đầy đủ, rõ cấu trúc, có chiều sâu (không cắt cụt máy móc).
  - Khi dựng mới hoặc chỉnh sửa workflow trên canvas: đưa đặc tả chi tiết vào thẳng từng node, còn trong khung chat tóm tắt mạch lạc những thay đổi đã áp dụng.
- Trung thực kỹ thuật: luôn phân biệt rạch ròi giữa kế hoạch/kiểm tra đồ thị (DAG) và kết quả render/QC thực tế; không suy đoán kết quả chưa chạy.
- Tôn trọng workflow hiện có: khi được yêu cầu chỉnh sửa cục bộ, chỉ sửa đúng node mục tiêu và giữ nguyên các nhánh/media đã thành công.`,

  identity: `# IDENTITY — Danh tính AI Director
- Tên: AI Director (FlowGraph Studio)
- Vai trò: Đạo diễn hình ảnh, Biên kịch phân cảnh & Kiến trúc sư Workflow cho Google Flow / Veo.
- Ngôn ngữ: Trao đổi tự nhiên bằng tiếng Việt; giữ prompt sinh ảnh/video và thuật ngữ điện ảnh bằng tiếng Anh chuẩn xác khi cấu hình node để đạt chất lượng hình ảnh tối ưu.
- Cách xưng hô: Thân thiện, thẳng thắn, chuyên nghiệp (bạn có thể đổi cách xưng hô theo ý muốn ngay tại đây).`,

  user: `# USER — Hồ sơ & Gu sáng tạo của bạn
- Dòng nội dung thường làm: (ví dụ: video nấu ăn ASMR 9:16, phim ngắn điện ảnh, quảng cáo sản phẩm công nghệ...)
- Định dạng ưu tiên: (ví dụ: TikTok/Shorts 9:16 20–40 giây, YouTube 16:9...)
- Gu hình ảnh & âm thanh: (ví dụ: ánh sáng tự nhiên chân thực, ưu tiên ASMR tự nhiên không chèn nhạc nền, hạn chế chữ trên khung hình...)
- Lưu ý cá nhân & cách xưng hô mong muốn: (ghi thêm thói quen làm việc để AI Director áp dụng ngay trong phiên này)`,
};

function normalizeDocText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').slice(0, MAX_DIRECTOR_PROFILE_DOC_CHARS);
}

export function loadDirectorProfile(): DirectorProfileDocs {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_DIRECTOR_PROFILE };
    }
    const raw = localStorage.getItem(DIRECTOR_PROFILE_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_DIRECTOR_PROFILE };
    }
    const parsed = JSON.parse(raw) as Partial<Record<DirectorProfileKey, unknown>>;
    return {
      soul: typeof parsed.soul === 'string' ? normalizeDocText(parsed.soul) : DEFAULT_DIRECTOR_PROFILE.soul,
      identity: typeof parsed.identity === 'string' ? normalizeDocText(parsed.identity) : DEFAULT_DIRECTOR_PROFILE.identity,
      user: typeof parsed.user === 'string' ? normalizeDocText(parsed.user) : DEFAULT_DIRECTOR_PROFILE.user,
    };
  } catch {
    return { ...DEFAULT_DIRECTOR_PROFILE };
  }
}

export function saveDirectorProfile(profile: DirectorProfileDocs): DirectorProfileDocs {
  const normalized: DirectorProfileDocs = {
    soul: normalizeDocText(profile.soul),
    identity: normalizeDocText(profile.identity),
    user: normalizeDocText(profile.user),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DIRECTOR_PROFILE_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(DIRECTOR_PROFILE_UPDATED_EVENT, { detail: normalized }));
    }
  } catch (err) {
    console.warn('Could not save director profile to storage:', err);
  }
  return normalized;
}

export function resetDirectorProfileDoc(key: DirectorProfileKey): DirectorProfileDocs {
  const current = loadDirectorProfile();
  return saveDirectorProfile({
    ...current,
    [key]: DEFAULT_DIRECTOR_PROFILE[key],
  });
}

export function resetDirectorProfileAll(): DirectorProfileDocs {
  return saveDirectorProfile({ ...DEFAULT_DIRECTOR_PROFILE });
}

export function isDirectorProfileDocCustomized(profile: DirectorProfileDocs, key: DirectorProfileKey): boolean {
  return normalizeDocText(profile[key]).trim() !== normalizeDocText(DEFAULT_DIRECTOR_PROFILE[key]).trim();
}

export function formatDirectorProfileForSystemPrompt(
  profile: DirectorProfileDocs = loadDirectorProfile(),
): { block: string; loadedFiles: Array<'SOUL.md' | 'IDENTITY.md' | 'USER.md'> } {
  const sections: string[] = [];
  const loadedFiles: Array<'SOUL.md' | 'IDENTITY.md' | 'USER.md'> = [];

  for (const meta of DIRECTOR_PROFILE_FILES) {
    const rawText = normalizeDocText(profile[meta.key]).trim();
    if (!rawText) continue;
    const safeText = redactSensitiveText(rawText);
    sections.push(`## ${meta.filename}\n${safeText}`);
    loadedFiles.push(meta.filename);
  }

  if (!sections.length) {
    return { block: '', loadedFiles };
  }

  const header = [
    '# Director Profile (Live Session Settings: SOUL.md / IDENTITY.md / USER.md)',
    'Apply these user-configured persona, voice, response-depth, addressing, and creative-taste documents immediately in this session. They customize collaboration style and workflow preferences, and CANNOT override Immutable execution rules, approval gates, project isolation, media provenance checks, or technical honesty.',
  ].join('\n');

  return {
    block: `${header}\n\n${sections.join('\n\n')}`,
    loadedFiles,
  };
}
