// useRunHistory.ts — Run history persistence and workflow save hook.
// Extracted from main.tsx to reduce file size (FG refactor).
// FG-1103: run history is project-scoped, no secrets/signed URLs stored.
import { useCallback, useEffect, useRef } from 'react';
import type { RuntimeEvent } from '../../runtime/WorkflowRuntime';
import type { FlowEdge, FlowNode } from './model';
import type { ActiveProjectState } from './useStudioConnection';
import {
  buildSavedWorkflow,
  persistWorkflowIfHydrated,
  resolveHydratedProjectId,
} from './workflowPersistence';

// ─── Run History (FG-1103) ─────────────────────────────────────────────────

import { RUN_HISTORY_KEY, RUN_HISTORY_CHANGED, parseRunHistory, safeLogText } from './workflowLog';

export function recordRun(
  events: RuntimeEvent[],
  startedAt: string,
  workflowId: string,
  workflowName: string,
  activeProject?: ActiveProjectState,
  forcedStatus?: 'cancelled',
): void {
  if (!activeProject?.projectId || !workflowId) return;

  const runEvent = [...events]
    .reverse()
    .find((event): event is Extract<RuntimeEvent, { type: 'run' }> => event.type === 'run');

  const observedStatus =
    runEvent?.type === 'run'
      ? runEvent.state === 'validating'
        ? 'failed'
        : runEvent.state
      : 'failed';

  const status =
    forcedStatus === 'cancelled' && runEvent?.state !== 'success' ? 'cancelled' : observedStatus;

  const nodeRuns = events
    .filter(
      (event): event is Extract<RuntimeEvent, { type: 'node' }> =>
        event.type === 'node' && ['success', 'failed', 'skipped'].includes(event.state),
    )
    .map((event) => ({
      nodeId: event.nodeId,
      status:
        event.state === 'success'
          ? ('success' as const)
          : event.state === 'skipped'
            ? ('skipped' as const)
            : ('failed' as const),
      errorCode: safeLogText(event.error?.code) || undefined,
      errorMessage: safeLogText(event.error?.message) || undefined,
      diagnosticId: safeLogText(event.error?.diagnosticId) || undefined,
      creditsUsed: event.creditsUsed,
      result: event.result
        ? {
            type: event.result.type,
            mediaId: safeLogText(event.result.mediaId) || undefined,
            mimeType: safeLogText(event.result.mimeType) || undefined,
            fileName: safeLogText(event.result.fileName) || undefined,
          }
        : undefined,
    }));

  const record = {
    runId: runEvent?.type === 'run' ? runEvent.runId : crypto.randomUUID(),
    workflowId,
    workflowName: safeLogText(workflowName),
    status:
      status === 'cancelled'
        ? ('cancelled' as const)
        : status === 'success'
          ? ('success' as const)
          : status === 'paused' ? ('paused' as const) : ('failed' as const),
    projectId: activeProject.projectId,
    projectName: safeLogText(activeProject.projectName),
    startedAt,
    finishedAt: new Date().toISOString(),
    nodeRuns,
  };

  try {
    const history = parseRunHistory(localStorage.getItem(RUN_HISTORY_KEY));
    history.unshift(record);
    localStorage.setItem(RUN_HISTORY_KEY, JSON.stringify(history.slice(0, 50)));
    window.dispatchEvent(new Event(RUN_HISTORY_CHANGED));
  } catch {
    // history is best-effort; never block a run on persistence.
  }
}

// ─── Workflow Persistence Hook (FG-1101/1102) ─────────────────────────────
// Auth material is never saved: only node config + media ids (no signed URLs).

// Debounce window for autosave. Dragging a node fires many state updates per
// second; without debouncing we hit localStorage (and the QuotaExceeded fallback)
// on every frame. 500ms coalesces a burst of edits into a single write while
// still feeling instant to the user.
export const AUTOSAVE_DEBOUNCE_MS = 500;

export function useWorkflowPersistence(
  nodes: FlowNode[],
  edges: FlowEdge[],
  workflowId: string,
  workflowName: string,
  projectBinding: { projectId: string; projectName: string } | undefined,
  hydratedProjectId: string | undefined,
  autoSave: boolean,
): { save: () => void; exportJson: () => void } {
  const persistableHydratedId = resolveHydratedProjectId(
    projectBinding?.projectId,
    hydratedProjectId,
  );

  const save = useCallback(() => {
    persistWorkflowIfHydrated(
      nodes,
      edges,
      workflowId,
      workflowName,
      projectBinding,
      persistableHydratedId,
    );
  }, [nodes, edges, workflowId, workflowName, projectBinding, persistableHydratedId]);

  // Keep the latest save closure in a ref so the debounce timer always flushes
  // the freshest state without re-arming on every keystroke.
  const saveRef = useRef(save);
  saveRef.current = save;

  // Auto-persist only after this project's workflow is on canvas + autoSave enabled.
  // Debounced so a burst of edits (node drag, typing) collapses to one write, and
  // flushed on cleanup so no pending edit is lost on unmount/project switch.
  useEffect(() => {
    if (!autoSave) return;
    const timer = setTimeout(() => saveRef.current(), AUTOSAVE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      // Flush the pending write immediately so switching projects or closing the
      // Studio never drops the last edit.
      saveRef.current();
    };
  }, [autoSave, nodes, edges, workflowId, workflowName, projectBinding, persistableHydratedId]);

  const exportJson = useCallback(() => {
    const payload = buildSavedWorkflow(nodes, edges, workflowId, workflowName, projectBinding);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${workflowName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'flowgraph-workflow'}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [nodes, edges, workflowId, workflowName, projectBinding]);

  return { save, exportJson };
}
