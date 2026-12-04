import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BIBLE_TOOL_DEFS,
  executeBibleTool,
  type BibleToolRuntime,
} from '../../src/agent/tools/bibleTools';

function createRuntime(): BibleToolRuntime {
  return {
    getActiveProjectId: () => 'test-proj',
    initialProjectId: 'test-proj',
    getNodes: () => [],
    getEdges: () => [],
    directorSkills: new Set(),
    getDirectorSkillChars: () => 0,
    addDirectorSkillChars: () => {},
  };
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('save_story_dna tool schema and error guidance', () => {
  it('exposes process_asmr enum and beats minItems=2 on save_story_dna schema', () => {
    const tool = BIBLE_TOOL_DEFS.find((t) => t.function.name === 'save_story_dna');
    expect(tool).toBeDefined();
    const structure = tool!.function.parameters.properties.structure as {
      properties: {
        type: { enum: string[] };
        beats: { minItems: number };
      };
    };
    expect(structure.properties.type.enum).toContain('process_asmr');
    expect(structure.properties.beats.minItems).toBe(2);
  });

  it('returns actionable error mentioning process_asmr for invalid structure.type', () => {
    const res = executeBibleTool(
      'save_story_dna',
      {
        story: {
          theme: 'Gà xào xả ớt',
          genre: 'cooking',
          setting: 'bếp',
          characters: [],
          initial_state: 'nguyên liệu sống',
          outcome: 'món hoàn thành',
        },
        structure: {
          type: 'recipe',
          beats: [
            { id: 'b1', phase: 'initial', summary: 'Chuẩn bị nguyên liệu' },
            { id: 'b2', phase: 'outcome', summary: 'Món ăn hoàn thành' },
          ],
        },
      },
      createRuntime(),
    );
    expect(res.success).toBe(false);
    expect(res.error).toContain('INVALID_STORY_STRUCTURE');
    expect(res.error).toContain('process_asmr');
  });

  it('lists missing story.outcome when outcome is omitted', () => {
    const res = executeBibleTool(
      'save_story_dna',
      {
        story: {
          theme: 'Gà xào xả ớt',
          genre: 'cooking',
          setting: 'bếp',
          characters: [],
          initial_state: 'nguyên liệu sống',
        },
        structure: {
          type: 'process_asmr',
          beats: [
            { id: 'b1', phase: 'initial', summary: 'Chuẩn bị nguyên liệu' },
            { id: 'b2', phase: 'outcome', summary: 'Món ăn hoàn thành' },
          ],
        },
      },
      createRuntime(),
    );
    expect(res.success).toBe(false);
    expect(res.error).toContain('STORY_DNA_CORE_FIELDS_REQUIRED');
    expect(res.error).toContain('story.outcome');
  });

  it('succeeds for a valid process_asmr payload with 3 beats', () => {
    const res = executeBibleTool(
      'save_story_dna',
      {
        story: {
          theme: 'Gà xào xả ớt',
          genre: 'cooking',
          setting: 'Căn bếp ấm cúng',
          characters: [
            { id: 'chef', name: 'Đầu bếp', role: 'protagonist', traits: 'tỉ mỉ, nhanh nhẹn' },
            { id: 'chicken', name: 'Thịt gà tươi', role: 'object', traits: 'thái miếng vừa ăn' },
          ],
          initial_state: 'Nguyên liệu tươi sẵn trên thớt gỗ',
          outcome: 'Đĩa gà xào xả ớt nóng hổi thơm lừng',
        },
        structure: {
          type: 'process_asmr',
          beats: [
            { id: 'b1', phase: 'initial', summary: 'Sơ chế gà và băm sả ớt' },
            { id: 'b2', phase: 'progression', summary: 'Phi thơm sả ớt rồi đảo gà lửa lớn' },
            { id: 'b3', phase: 'outcome', summary: 'Trình bày ra đĩa rắc rau thơm' },
          ],
        },
      },
      createRuntime(),
    );
    expect(res.success).toBe(true);
    expect(res.dna.structure.type).toBe('process_asmr');
  });
});
