import { describe, expect, it } from 'vitest';
import { scopedRunHistory, clearScopedRunHistory, logEventStatus, safeLogText } from '../../src/ui/studio/workflowLog';

const run = (projectId: string, workflowId: string, runId: string) => ({
  projectId, workflowId, runId, workflowName: 'Film', status: 'success',
  startedAt: '2026-12-01T00:00:00Z', finishedAt: '2026-12-01T00:01:00Z', nodeRuns: [],
});
const scope = { projectId: 'a', workflowId: 'main' };
const raw = JSON.stringify([run('a','main','r1'),run('b','main','r2'),run('a','other','r3'),{runId:'legacy'}]);
describe('Workflow execution log scope', () => {
  it('filters both project and workflow', () => expect(scopedRunHistory(raw, scope)).toEqual([run('a','main','r1')]));
  it('never assigns legacy or other projects to the current scope', () => expect(scopedRunHistory(raw, {})).toEqual([]));
  it('clears only the selected workflow and preserves other and legacy records', () => {
    expect(JSON.parse(clearScopedRunHistory(raw,scope))).toEqual(JSON.parse(raw).slice(1));
  });
  it('fails closed when scope or persisted JSON is invalid', () => {
    expect(() => clearScopedRunHistory(raw, {})).toThrow();
    expect(() => clearScopedRunHistory('{',scope)).toThrow();
  });
  it('rejects invalid node rows', () => expect(scopedRunHistory(JSON.stringify([{...run('a','main','r1'),nodeRuns:[null]}]),scope)).toEqual([]));
  it('normalizes runtime state and legacy status', () => {
    expect(logEventStatus({state:'failed',status:'running'})).toBe('failed');
    expect(logEventStatus({status:'warning'})).toBe('warning');
    expect(logEventStatus({})).toBe('unknown');
  });
  it('redacts auth and URLs before display or export', () => {
    const msg = safeLogText('Bearer abcdefghijklmnopqrstuvwxyz https://example.com/a?signature=secret sk-proj-abcdefghijklmnop');
    expect(msg).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(msg).not.toContain('https://');
    expect(msg).not.toContain('abcdefghijklmnop');
  });
});
