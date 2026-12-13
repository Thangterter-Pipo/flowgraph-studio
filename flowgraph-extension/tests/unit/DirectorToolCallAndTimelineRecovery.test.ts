import { describe, expect, it } from 'vitest';
import { extractTextToolCalls } from '../../src/agent/textToolCalls';
import { lockedTotalDurationSeconds, reconcileTimelineDuration } from '../../src/agent/planner/timelineReconcile';
import { parseVideoIntent } from '../../src/agent/planner/workflowIntentParser';

describe('text-format tool call recovery', () => {
  const tools = ['plan_video_workflow', 'validate_graph'];

  it('recovers a complete Qwen-style XML tool call with typed parameters', () => {
    const content = [
      'Kịch bản: Mèo chef kho cá.',
      '<tool_call>',
      '<function=plan_video_workflow>',
      '<parameter=autoBuild>',
      'True',
      '</parameter>',
      '<parameter=buildMode>',
      'replace',
      '</parameter>',
      '<parameter=intent>',
      '{"genre":"cooking","durationSeconds":8,"aspectRatio":"9:16","entities":[],"shots":[{"id":"s1","action":"Stir","durationSeconds":8,"entityIds":[],"boundary":"initial"}]}',
      '</parameter>',
      '</function>',
      '</tool_call>',
    ].join('\n');
    const out = extractTextToolCalls(content, tools);
    expect(out.calls).toHaveLength(1);
    expect(out.calls[0].name).toBe('plan_video_workflow');
    const args = JSON.parse(out.calls[0].arguments);
    expect(args.autoBuild).toBe(true);
    expect(args.buildMode).toBe('replace');
    expect(args.intent.shots[0].id).toBe('s1');
    expect(out.remainingContent).toBe('Kịch bản: Mèo chef kho cá.');
  });

  it('recovers Hermes JSON blocks and ignores unknown tools or truncated blocks', () => {
    expect(extractTextToolCalls('<tool_call>{"name":"validate_graph","arguments":{}}</tool_call>', tools).calls).toHaveLength(1);
    expect(extractTextToolCalls('<tool_call>{"name":"trigger_render","arguments":{}}</tool_call>', tools).calls).toHaveLength(0);
    const truncated = '<tool_call>\n<function=plan_video_workflow>\n<parameter=intent>\n{"genre":"cooking"';
    const out = extractTextToolCalls(truncated, tools);
    expect(out.calls).toHaveLength(0);
    expect(out.remainingContent).toContain('<function=plan_video_workflow>');
  });
});

describe('timeline duration reconcile', () => {
  const base = {
    genre: 'cooking asmr',
    aspectRatio: '9:16',
    entities: [],
    crossfadeSeconds: 0.5,
    shots: [6, 7, 8, 8, 7].map((d, i) => ({
      id: `shot_0${i + 1}`,
      action: `Beat ${i + 1}`,
      durationSeconds: d,
      entityIds: [],
      boundary: i === 0 ? 'initial' : 'crossfade',
    })),
  };

  it('aligns an AI arithmetic slip (declared 35s vs computed 34s) when the user did not lock a duration', () => {
    const intent = { ...base, durationSeconds: 35 };
    expect(() => parseVideoIntent(intent)).toThrow(/TIMELINE_DURATION_MISMATCH/);
    const res = reconcileTimelineDuration(intent);
    expect(res.reconciled).toEqual({ declaredSeconds: 35, computedSeconds: 34 });
    expect(parseVideoIntent(res.intent).durationSeconds).toBe(34);
  });

  it('never overrides a user-locked total duration or large gaps', () => {
    const intent = { ...base, durationSeconds: 35 };
    const lock = { constraints: [{ category: 'duration', value: '35s', locked: true }] };
    expect(lockedTotalDurationSeconds(lock)).toBe(35);
    expect(reconcileTimelineDuration(intent, lockedTotalDurationSeconds(lock)).reconciled).toBeUndefined();
    expect(reconcileTimelineDuration({ ...base, durationSeconds: 90 }).reconciled).toBeUndefined();
  });
});
