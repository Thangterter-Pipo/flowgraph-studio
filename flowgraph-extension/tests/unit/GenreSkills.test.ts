import { describe, expect, it } from 'vitest';
import { GENRE_SKILLS, genreById, genrePromptBlock } from '../../src/ui/studio/promptSkills/genres';

describe('genre skill catalog', () => {
  it('has a sane set of genres, each fully specified', () => {
    expect(GENRE_SKILLS.length).toBeGreaterThanOrEqual(6);
    for (const g of GENRE_SKILLS) {
      expect(g.id).toMatch(/^[a-z0-9-]+$/);
      expect(g.label.length).toBeGreaterThan(0);
      expect(g.styleLine.length).toBeGreaterThan(20);
      expect(g.askBeforeWriting.length).toBeGreaterThan(0);
      expect(g.structure.length).toBeGreaterThan(0);
      expect(g.failureModes.length).toBeGreaterThan(0);
      expect(['16:9', '9:16', '1:1']).toContain(g.defaultAspectRatio);
    }
  });

  it('has unique ids', () => {
    const ids = GENRE_SKILLS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('covers the key genres from the source skills', () => {
    const ids = new Set(GENRE_SKILLS.map((g) => g.id));
    for (const expected of ['cinema', 'ads', 'music-video', 'documentary', 'social']) {
      expect(ids.has(expected)).toBe(true);
    }
  });

  it('genreById resolves known ids and rejects unknown', () => {
    expect(genreById('ads')?.label).toBe('Quảng cáo / Sản phẩm');
    expect(genreById('nope')).toBeUndefined();
  });
});

describe('genrePromptBlock — system-prompt injection', () => {
  it('renders a compact block with the style line and aspect ratio for a known genre', () => {
    const block = genrePromptBlock('ads');
    expect(block).toContain('GENRE: ads');
    expect(block).toContain('STYLE LINE');
    expect(block).toContain('commercial');
    expect(block).toContain('DEFAULT ASPECT RATIO: 9:16');
    expect(block).toContain('AVOID:');
  });

  it('returns empty string for unknown or missing id (caller falls back to generic)', () => {
    expect(genrePromptBlock('nope')).toBe('');
    expect(genrePromptBlock(undefined)).toBe('');
  });
});
