import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Live 2026-10-31 00:10: after an extension/Studio reload the node's "Thử lại"
// did nothing: runtime.retryNode threw "No run session to retry." and the
// catch swallowed it. A Flow refusal is also non-retryable for the runtime's
// automatic retry, which threw "has no retryable failure". The user's explicit
// "Thử lại" must still work: it continues the workflow (succeeded upstream
// nodes are reused by run receipt; downstream re-runs after the node).
const src = readFileSync(resolve(__dirname, '../../src/ui/studio/runWorkflowExecution.ts'), 'utf8');
const body = src.slice(src.indexOf('export async function retryFailedNodeRun'));

describe('node "Thử lại" never silently does nothing', () => {
  it('falls back to a scoped node-only run when the runtime cannot retry in place', () => {
    expect(body).toMatch(/No run session to retry\|has no retryable failure/);
    expect(body).toContain('retryNodeScope(nodes, edges, nodeId)');
    expect(body).toContain('getRuntime(runtimeRef).run(buildSpecs(scope.nodes, scope.edges)');
    expect(body).not.toContain("new CustomEvent('flowgraph:run-workflow'");
  });
});