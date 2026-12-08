import { redactSensitiveText } from '../../shared/security';

export const RUN_HISTORY_KEY = 'flowgraph.runHistory.v1';
export const RUN_HISTORY_CHANGED = 'flowgraph:run-history-changed';
export interface WorkflowScope { projectId?: string; workflowId?: string }

export function safeLogText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return redactSensitiveText(value)
    .replace(/\b(?:https?|blob|data):[^\s"'<>]+/gi, '[REDACTED_URL]')
    .slice(0, 4000);
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function matchesWorkflowScope(value: unknown, scope: WorkflowScope): boolean {
  return !!scope.projectId && !!scope.workflowId && object(value)
    && value.projectId === scope.projectId && value.workflowId === scope.workflowId;
}

export function parseRunHistory(raw: string | null): unknown[] {
  const parsed: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(parsed)) throw new Error('Invalid run history');
  return parsed;
}

export function scopedRunHistory(raw: string | null, scope: WorkflowScope): unknown[] {
  return parseRunHistory(raw).filter(value => matchesWorkflowScope(value, scope)
    && object(value) && typeof value.runId === 'string'
    && Array.isArray(value.nodeRuns) && value.nodeRuns.every(node => object(node) && typeof node.nodeId === 'string' && ['success','failed','skipped'].includes(String(node.status))) && typeof value.workflowName === 'string'
    && typeof value.startedAt === 'string' && typeof value.finishedAt === 'string'
    && ['success', 'failed', 'cancelled', 'paused'].includes(String(value.status)));
}

export function clearScopedRunHistory(raw: string | null, scope: WorkflowScope): string {
  if (!scope.projectId || !scope.workflowId) throw new Error('Missing workflow scope');
  return JSON.stringify(parseRunHistory(raw).filter(value => !matchesWorkflowScope(value, scope)));
}

export function logEventStatus(event: {state?: unknown; status?: unknown}): string {
  const state = event.state ?? event.status;
  return typeof state === 'string' && ['idle','queued','validating','running','paused','success','failed','skipped','cancelled','warning'].includes(state)
    ? state : 'unknown';
}
