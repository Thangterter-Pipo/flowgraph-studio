import { describe, expect, it } from 'vitest';
import { auditPrompt, expectedBeatCount } from '../../src/ui/studio/promptSkills/promptRules';

const codes = (p: string, o?: Parameters<typeof auditPrompt>[1]) =>
  auditPrompt(p, o).map((i) => i.code);

describe('auditPrompt — backward references (generator cannot resolve)', () => {
  it('flags "the same X" family', () => {
    expect(codes('A wide shot of the same vendor walking')).toContain('BACKWARD_THE_SAME');
  });
  it('flags "from segment N" / "as in scene N"', () => {
    expect(codes('Continue the action from segment 3')).toContain('BACKWARD_SEGMENT');
    expect(codes('The market as in scene 2, busy and loud')).toContain('BACKWARD_AS_IN');
  });
  it('flags "as before / previously shown / still wet"', () => {
    expect(codes('The hero, as before, enters the room')).toContain('BACKWARD_AS_BEFORE');
    expect(codes('The alley previously shown at night')).toContain('BACKWARD_PREVIOUSLY');
    expect(codes('He is still wet from the rain')).toContain('BACKWARD_STILL');
  });
  it('passes a clean self-contained prompt', () => {
    expect(codes('A 30-year-old fisherman in a yellow raincoat stands on a wet pier at dawn')).toEqual([]);
  });
});

describe('auditPrompt — token leaks that bleed into the frame', () => {
  it('flags colour temperature and hex codes', () => {
    expect(codes('Warm 3500K key light')).toContain('TOKEN_COLOR_TEMP');
    expect(codes('Background painted #1A2B3C with soft glow')).toContain('TOKEN_HEX');
  });
  it('flags a bracketed set name', () => {
    expect(codes('He walks (Old Market Street) toward the camera')).toContain('TOKEN_SET_NAME');
  });
});

describe('auditPrompt — em dash and ratio specs', () => {
  it('flags an em dash', () => {
    expect(codes('A cat sits quietly \u2014 then it pounces')).toContain('EM_DASH');
  });
  it('does not flag an ordinary hyphen', () => {
    expect(codes('A well-lit, close-up portrait')).not.toContain('EM_DASH');
  });
  it('flags a non 16:9 / 9:16 ratio as INFO', () => {
    expect(codes('Shot in aspect ratio 4:3 vintage look')).toContain('SPEC_RATIO');
  });
});

describe('auditPrompt — border-triggering wording', () => {
  it('flags un-negated contact sheet, film strip, storyboard page, and framed panels', () => {
    expect(codes('One single 3x3 cinematic storyboard contact sheet with nine panels')).toContain('BORDER_TRIGGER');
    expect(codes('A 35mm film strip showing nine sequential frames')).toContain('BORDER_TRIGGER');
    expect(codes('Detailed anime storyboard page with action beats')).toContain('BORDER_TRIGGER');
    expect(codes('Nine framed panels arranged in a 3x3 grid')).toContain('BORDER_TRIGGER');
  });

  it('allows explicitly negated border-triggering terms', () => {
    expect(codes('Hero tiger portrait in forest. No contact sheets or text.')).not.toContain('BORDER_TRIGGER');
    expect(
      codes('Full-bleed edge-to-edge 3x3 grid. Strictly no white borders, no film-strip sprocket holes, no framed panels.'),
    ).not.toContain('BORDER_TRIGGER');
  });
});

describe('auditPrompt — canonical @PascalCase handles', () => {
  it('accepts a clean handle', () => {
    expect(codes('@Kwame enters @SidewalkCafe at dusk')).toEqual([]);
  });
  it('flags a handle with a space or hyphen', () => {
    expect(codes('@Cafe Ladies serve coffee')).toContain('BAD_HANDLE');
    expect(codes('@Sidewalk-Cafe at night')).toContain('BAD_HANDLE');
  });
});

describe('auditPrompt — text policy (image/video prompts only)', () => {
  it('requires a text policy on the first line when asked', () => {
    expect(codes('A cat on a mat', { requireTextPolicy: true })).toContain('MISSING_TEXT_POLICY');
  });
  it('is satisfied by a NO TEXT / INTENTIONAL TEXT opener', () => {
    expect(codes('NO TEXT IN THE IMAGE: a cat on a mat', { requireTextPolicy: true })).not.toContain('MISSING_TEXT_POLICY');
    expect(codes('INTENTIONAL TEXT: the word OPEN on a neon sign', { requireTextPolicy: true })).not.toContain('MISSING_TEXT_POLICY');
  });
  it('does not require a text policy by default', () => {
    expect(codes('A cat on a mat')).not.toContain('MISSING_TEXT_POLICY');
  });
});

describe('auditPrompt — misc', () => {
  it('returns nothing for an empty prompt', () => {
    expect(auditPrompt('')).toEqual([]);
    expect(auditPrompt('   ')).toEqual([]);
  });
  it('each issue carries a Vietnamese message', () => {
    for (const issue of auditPrompt('the same man, as before, 3500K')) {
      expect(issue.message.length).toBeGreaterThan(0);
    }
  });
});

describe('expectedBeatCount — one beat per second', () => {
  it('returns the second count for valid lengths', () => {
    expect(expectedBeatCount(8)).toBe(8);
    expect(expectedBeatCount(10)).toBe(10);
  });
  it('returns null for out-of-range / non-integer', () => {
    expect(expectedBeatCount(0)).toBeNull();
    expect(expectedBeatCount(61)).toBeNull();
    expect(expectedBeatCount(6.5)).toBeNull();
  });
});
