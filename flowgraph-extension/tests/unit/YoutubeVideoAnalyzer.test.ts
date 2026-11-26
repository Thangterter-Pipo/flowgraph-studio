import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeYoutubeVideo,
  evaluateYoutubeFeasibility,
  extractYoutubeUrls,
  parseStoryboardSpec,
  parseYoutubeUrl,
  type YoutubeVideoMetadata,
} from '../../src/agent/youtube/YoutubeVideoAnalyzer';
import { routeDirectorIntent } from '../../src/agent/router/IntentRouter';
import { FlowGraphAgentToolRunner } from '../../src/agent/FlowGraphAgentTools';

function baseMeta(overrides: Partial<YoutubeVideoMetadata> = {}): YoutubeVideoMetadata {
  return {
    videoId: 'riqjdNVlG_s',
    canonicalUrl: 'https://www.youtube.com/shorts/riqjdNVlG_s',
    isShorts: true,
    playabilityStatus: 'OK',
    title: 'mèo cam biết nấu ăn 2 #meow #meocam #popular #funny #cat #cats',
    author: 'Abigail',
    description: 'Cute orange cat cooking dinner by the river',
    lengthSeconds: 56,
    category: 'People & Blogs',
    keywords: ['cat', 'meo cam', 'cooking'],
    isLive: false,
    isPrivate: false,
    thumbnailUrls: ['https://i.ytimg.com/vi/riqjdNVlG_s/1.jpg'],
    source: 'watch_page',
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('YoutubeVideoAnalyzer', () => {
  it('parses shorts, watch, youtu.be and embed URLs accurately', () => {
    expect(parseYoutubeUrl('https://youtube.com/shorts/riqjdNVlG_s?si=n-BRdckUmOenfKJg')).toMatchObject({
      videoId: 'riqjdNVlG_s',
      isShorts: true,
      canonicalUrl: 'https://www.youtube.com/shorts/riqjdNVlG_s',
    });
    expect(parseYoutubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s')).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      isShorts: false,
    });
    expect(parseYoutubeUrl('https://youtu.be/dQw4w9WgXcQ?si=abc')).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      isShorts: false,
    });
    expect(parseYoutubeUrl('https://example.com/not-youtube')).toBeNull();
    expect(extractYoutubeUrls('Phân tích và dựng lại https://youtube.com/shorts/riqjdNVlG_s?si=abc giúp tôi')).toEqual([
      'https://youtube.com/shorts/riqjdNVlG_s?si=abc',
    ]);
  });

  it('classifies AI stylized orange cat cooking Short as buildable (PARTIAL_BUILD) with 9:16 reference workflow guidance', () => {
    const res = evaluateYoutubeFeasibility(baseMeta());
    expect(res.verdict).toBe('PARTIAL_BUILD');
    expect(res.isLikelyAiVideo).toBe(true);
    expect(res.blockers).toHaveLength(0);
    expect(res.recommendedWorkflow).toBeDefined();
    expect(res.recommendedWorkflow?.aspectRatio).toBe('9:16');
    expect(res.recommendedWorkflow?.suggestedMethod).toBe('reference');
    expect(res.recommendedWorkflow?.minShotCount).toBeGreaterThanOrEqual(8);
    expect(res.recommendedWorkflow?.suggestedShotCount).toBeGreaterThanOrEqual(8);
    expect(res.recommendedWorkflow?.suggestedDurationSeconds).toBeGreaterThanOrEqual(40);
    expect(res.recommendedWorkflow?.fidelityChecklist.length).toBeGreaterThanOrEqual(4);
    expect(res.directorInstruction).toContain('KHÔNG mặc định ghi "3D animation"');
    expect(res.limitations.some((l) => l.code === 'CONDENSE_DURATION_FOR_WORKFLOW')).toBe(true);
  });

  it('rejects software coding tutorials and >180s videos as CANNOT_BUILD', () => {
    const res = evaluateYoutubeFeasibility(
      baseMeta({
        isShorts: false,
        title: 'Hướng dẫn code Python & VS Code cho người mới (Full Tutorial)',
        description: 'Screen recording tutorial SQL and React',
        lengthSeconds: 720,
        category: 'Education',
      }),
    );
    expect(res.verdict).toBe('CANNOT_BUILD');
    expect(res.recommendedWorkflow).toBeUndefined();
    const codes = res.blockers.map((b) => b.code);
    expect(codes).toContain('SCREEN_RECORDING_OR_SOFTWARE_TUTORIAL');
    expect(codes).toContain('DURATION_EXCEEDS_STITCH_LIMIT');
  });

  it('rejects gameplay, podcasts/news, lyrics/karaoke, and unavailable/livestream videos as CANNOT_BUILD', () => {
    expect(
      evaluateYoutubeFeasibility(baseMeta({ category: 'Gaming', title: 'Valorant Ranked Gameplay Highlights', lengthSeconds: 40 })).verdict,
    ).toBe('CANNOT_BUILD');
    expect(
      evaluateYoutubeFeasibility(baseMeta({ category: 'News & Politics', title: 'Bản tin thời sự tối nay', lengthSeconds: 60 })).verdict,
    ).toBe('CANNOT_BUILD');
    expect(
      evaluateYoutubeFeasibility(baseMeta({ title: 'Karaoke Lyric Video - Nhạc Trẻ', lengthSeconds: 45 })).verdict,
    ).toBe('CANNOT_BUILD');
    expect(
      evaluateYoutubeFeasibility(baseMeta({ isLive: true, title: 'Live Stream 24/7' })).verdict,
    ).toBe('CANNOT_BUILD');
    expect(
      evaluateYoutubeFeasibility(baseMeta({ playabilityStatus: 'LOGIN_REQUIRED', isPrivate: true })).verdict,
    ).toBe('CANNOT_BUILD');
  });

  it('routes YouTube rebuild prompts to production and inspection prompts to inspect', () => {
    expect(
      routeDirectorIntent('phân tích và dựng lại video https://youtube.com/shorts/riqjdNVlG_s thành workflow').route,
    ).toBe('production');
    expect(
      routeDirectorIntent('kiểm tra xem https://youtube.com/shorts/riqjdNVlG_s có dựng được không').route,
    ).toBe('inspect');
  });

  it('executes analyze_youtube_video via FlowGraphAgentToolRunner using ytInitialPlayerResponse', async () => {
    const playerJson = JSON.stringify({
      playabilityStatus: { status: 'OK' },
      videoDetails: {
        title: 'mèo cam biết nấu ăn 2 #meocam #cat',
        author: 'Abigail',
        lengthSeconds: '56',
        shortDescription: 'Orange cat cooking by river',
        keywords: ['cat', 'cooking'],
        isLiveContent: false,
        isPrivate: false,
      },
      microformat: { playerMicroformatRenderer: { category: 'People & Blogs' } },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(`<script>var ytInitialPlayerResponse = ${playerJson};</script>`, { status: 200 })),
    );

    const runner = new FlowGraphAgentToolRunner({
      getNodes: () => [],
      setNodes: vi.fn(),
      getEdges: () => [],
      setEdges: vi.fn(),
      getActiveProject: () => ({ projectId: 'proj-yt' }),
      onRequestApproval: vi.fn().mockResolvedValue(false),
    });
    const out = await runner.executeTool('analyze_youtube_video', {
      url: 'https://youtube.com/shorts/riqjdNVlG_s?si=n-BRdckUmOenfKJg',
    });
    expect(out.success).toBe(true);
    expect(out.metadata.videoId).toBe('riqjdNVlG_s');
    expect(out.metadata.lengthSeconds).toBe(56);
    expect(out.feasibility.verdict).toBe('PARTIAL_BUILD');
    expect(out.feasibility.recommendedWorkflow.aspectRatio).toBe('9:16');

    const direct = await analyzeYoutubeVideo('https://youtube.com/shorts/riqjdNVlG_s');
    expect(direct.feasibility.isLikelyAiVideo).toBe(true);
  });

  it('parses YouTube storyboard spec into chronological full-timeline contact sheets', () => {
    const spec =
      'https://i.ytimg.com/sb/riqjdNVlG_s/storyboard3_L$L/$N.jpg?sqp=abc' +
      '|48#27#100#10#10#0#default#rs$TOK0' +
      '|25#45#57#10#10#1000#M$M#rs$TOK1' +
      '|50#90#57#5#5#1000#M$M#rs$TOK2' +
      '|101#180#57#3#3#1000#M$M#rs$TOK3';
    const sb = parseStoryboardSpec(spec, 56, 8);
    expect(sb).not.toBeNull();
    expect(sb!.level).toBe(3);
    expect(sb!.frameCount).toBe(57);
    expect(sb!.sheets).toHaveLength(7);
    expect(sb!.sheets[0]).toMatchObject({
      sheetIndex: 0,
      cols: 3,
      rows: 3,
      startSec: 0,
      endSec: 8,
      url: 'https://i.ytimg.com/sb/riqjdNVlG_s/storyboard3_L3/M0.jpg?sqp=abc&sigh=rs$TOK3',
    });
    expect(sb!.sheets[6]).toMatchObject({
      sheetIndex: 6,
      startSec: 54,
      endSec: 56,
    });
  });
});
