// useRunHistory.ts — Run history persistence and workflow save hook.
// Extracted from main.tsx to reduce file size (FG refactor).
// FG-1103: run history is project-scoped, no secrets/signed URLs stored.
import { useCallback, useEffect, useRef } from 'react';
import type { RuntimeEvent } from '../../runtime/WorkflowRuntime';
import type { FlowEdge, FlowNode } from './model';
import type { ActiveProjectState } from './useStudioConnection';
import {
  buildSavedWorkflow,
  persistWorkflow,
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

interface DirtyWorkflowSnapshot {
  nodes: FlowNode[];
  edges: FlowEdge[];
  workflowId: string;
  workflowName: string;
  projectBinding: { projectId: string; projectName: string };
}

interface HydratedBaseline {
  projectId: string;
  projectName: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  workflowId: string;
  workflowName: string;
}

export function useWorkflowPersistence(
  nodes: FlowNode[],
  edges: FlowEdge[],
  workflowId: string,
  workflowName: string,
  projectBinding: { projectId: string; projectName: string } | undefined,
  hydratedProjectId: string | undefined,
  autoSave: boolean,
  onPersistError?: (message: string) => void,
): { save: () => boolean; exportJson: () => void } {
  const bindingProjectId = projectBinding?.projectId;
  const bindingProjectName = projectBinding?.projectName ?? '';
  const persistableHydratedId = resolveHydratedProjectId(
    bindingProjectId,
    hydratedProjectId,
  );

  const dirtySnapshotRef = useRef<DirtyWorkflowSnapshot | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hydratedBaselineRef = useRef<HydratedBaseline | null>(null);
  const onPersistErrorRef = useRef(onPersistError);
  useEffect(() => {
    onPersistErrorRef.current = onPersistError;
  }, [onPersistError]);

  const flushDirtySnapshot = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pending = dirtySnapshotRef.current;
    if (!pending) return;
    const ok = persistWorkflow(
      pending.nodes,
      pending.edges,
      pending.workflowId,
      pending.workflowName,
      pending.projectBinding,
    );
    if (!ok) {
      onPersistErrorRef.current?.('Không thể tự động lưu workflow vào bộ nhớ trình duyệt (localStorage đầy). Hãy xuất file .json hoặc dọn bộ nhớ trong Cài đặt.');
      return;
    }
    dirtySnapshotRef.current = null;
    if (hydratedBaselineRef.current?.projectId === pending.projectBinding.projectId) {
      hydratedBaselineRef.current = {
        projectId: pending.projectBinding.projectId,
        projectName: pending.projectBinding.projectName,
        nodes: pending.nodes,
        edges: pending.edges,
        workflowId: pending.workflowId,
        workflowName: pending.workflowName,
      };
    }
  }, []);

  const save = useCallback(() => {
    const saved = persistWorkflowIfHydrated(
      nodes,
      edges,
      workflowId,
      workflowName,
      projectBinding,
      persistableHydratedId,
    );
    if (!saved && persistableHydratedId) {
      onPersistErrorRef.current?.('Không thể lưu workflow vào bộ nhớ trình duyệt (localStorage đầy). Hãy xuất file .json hoặc dọn lịch sử chạy trong Cài đặt.');
      return false;
    }
    if (saved && persistableHydratedId) {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (dirtySnapshotRef.current?.projectBinding.projectId === persistableHydratedId) {
        dirtySnapshotRef.current = null;
      }
      hydratedBaselineRef.current = {
        projectId: persistableHydratedId,
        projectName: bindingProjectName,
        nodes,
        edges,
        workflowId,
        workflowName,
      };
    }
    return saved;
  }, [nodes, edges, workflowId, workflowName, projectBinding, persistableHydratedId, bindingProjectName]);

  // Flush any pending dirty snapshot immediately on project switch, unmount, or tab close.
  useEffect(() => {
    if (!autoSave) return;
    const handleUnload = () => {
      flushDirtySnapshot();
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      flushDirtySnapshot();
    };
  }, [autoSave, bindingProjectId, flushDirtySnapshot]);

  // Debounce canvas edits to a single write after AUTOSAVE_DEBOUNCE_MS without
  // writing synchronously on every 16ms drag frame cleanup.
  useEffect(() => {
    if (!persistableHydratedId) {
      hydratedBaselineRef.current = null;
      return;
    }
    const base = hydratedBaselineRef.current;
    if (!base || base.projectId !== persistableHydratedId) {
      hydratedBaselineRef.current = {
        projectId: persistableHydratedId,
        projectName: bindingProjectName,
        nodes,
        edges,
        workflowId,
        workflowName,
      };
      return;
    }
    const isDirty =
      base.nodes !== nodes ||
      base.edges !== edges ||
      base.workflowId !== workflowId ||
      base.workflowName !== workflowName ||
      base.projectName !== bindingProjectName;
    if (!isDirty) {
      if (dirtySnapshotRef.current?.projectBinding.projectId === persistableHydratedId) {
        dirtySnapshotRef.current = null;
      }
      return;
    }
    if (!autoSave) return;

    dirtySnapshotRef.current = {
      nodes,
      edges,
      workflowId,
      workflowName,
      projectBinding: {
        projectId: persistableHydratedId,
        projectName: bindingProjectName,
      },
    };
    const timer = setTimeout(() => {
      debounceTimerRef.current = null;
      flushDirtySnapshot();
    }, AUTOSAVE_DEBOUNCE_MS);
    debounceTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (debounceTimerRef.current === timer) {
        debounceTimerRef.current = null;
      }
    };
  }, [
    autoSave,
    nodes,
    edges,
    workflowId,
    workflowName,
    bindingProjectName,
    persistableHydratedId,
    flushDirtySnapshot,
  ]);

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
