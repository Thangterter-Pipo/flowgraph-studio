// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { AUTOSAVE_DEBOUNCE_MS, useWorkflowPersistence } from '../../src/ui/studio/useRunHistory';
import {
  readSavedWorkflow,
  workflowStorageKey,
} from '../../src/ui/studio/workflowPersistence';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';

interface HookProps {
  nodes: FlowNode[];
  edges: FlowEdge[];
  workflowId: string;
  workflowName: string;
  projectBinding: { projectId: string; projectName: string } | undefined;
  hydratedProjectId: string | undefined;
  autoSave: boolean;
}

describe('useWorkflowPersistence autosave debounce & project-switch flush', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('exposes a debounce window that is neither instant nor sluggish', () => {
    expect(AUTOSAVE_DEBOUNCE_MS).toBeGreaterThanOrEqual(200);
    expect(AUTOSAVE_DEBOUNCE_MS).toBeLessThanOrEqual(1000);
  });

  it('produces 0 immediate localStorage writes across 10 rapid 16ms drag frames until the 500ms debounce fires', () => {
    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    const initialNodes = [node('drag-1', 'prompt', 0, 0, { config: { prompt: 'Hero shot' } })];
    const edges: FlowEdge[] = [];

    const { rerender } = renderHook(
      (props: HookProps) =>
        useWorkflowPersistence(
          props.nodes,
          props.edges,
          props.workflowId,
          props.workflowName,
          props.projectBinding,
          props.hydratedProjectId,
          props.autoSave,
        ),
      {
        initialProps: {
          nodes: initialNodes,
          edges,
          workflowId: 'main',
          workflowName: 'Project A · FlowGraph',
          projectBinding: { projectId: 'proj-a', projectName: 'Project A' },
          hydratedProjectId: 'proj-a',
          autoSave: true,
        },
      },
    );

    expect(setItemSpy).not.toHaveBeenCalled();

    // Simulate 10 rapid 60fps (16ms) drag frames with fresh inline projectBinding objects
    // matching Studio's real render behavior.
    for (let frame = 1; frame <= 10; frame += 1) {
      act(() => {
        vi.advanceTimersByTime(16);
      });
      rerender({
        nodes: [node('drag-1', 'prompt', frame * 20, frame * 10, { config: { prompt: 'Hero shot' } })],
        edges,
        workflowId: 'main',
        workflowName: 'Project A · FlowGraph',
        projectBinding: { projectId: 'proj-a', projectName: 'Project A' },
        hydratedProjectId: 'proj-a',
        autoSave: true,
      });
    }

    // Zero synchronous writes during the 60fps drag burst!
    expect(setItemSpy).toHaveBeenCalledTimes(0);

    // Just before 500ms elapses since the 10th frame, still 0 writes.
    act(() => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 10);
    });
    expect(setItemSpy).toHaveBeenCalledTimes(0);

    // Once the full 500ms window elapses, exactly 1 coalesced write with frame 10's position.
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    const saved = readSavedWorkflow('proj-a', 'main');
    expect(saved?.nodes).toHaveLength(1);
    expect(saved?.nodes[0].position).toEqual({ x: 200, y: 100 });
  });

  it('flushes Project A last edit immediately when switching to Project B mid-debounce without leaking to Project B', () => {
    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    const edges: FlowEdge[] = [];
    const nodesA0 = [node('node-a', 'prompt', 10, 10, { config: { prompt: 'A initial' } })];
    const nodesAEdited = [node('node-a', 'prompt', 320, 180, { config: { prompt: 'A edited' } })];
    const nodesB0 = [node('node-b', 't2i', 40, 40, { config: { prompt: 'B initial' } })];

    const { rerender } = renderHook(
      (props: HookProps) =>
        useWorkflowPersistence(
          props.nodes,
          props.edges,
          props.workflowId,
          props.workflowName,
          props.projectBinding,
          props.hydratedProjectId,
          props.autoSave,
        ),
      {
        initialProps: {
          nodes: nodesA0,
          edges,
          workflowId: 'main',
          workflowName: 'Project A',
          projectBinding: { projectId: 'proj-a', projectName: 'Project A' },
          hydratedProjectId: 'proj-a',
          autoSave: true,
        } as HookProps,
      },
    );

    // Edit Project A and advance only 120ms (< 500ms debounce).
    rerender({
      nodes: nodesAEdited,
      edges,
      workflowId: 'main',
      workflowName: 'Project A',
      projectBinding: { projectId: 'proj-a', projectName: 'Project A' },
      hydratedProjectId: 'proj-a',
      autoSave: true,
    });
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(setItemSpy).toHaveBeenCalledTimes(0);

    // Studio's real project-switch render: active project changes to proj-b and
    // hydratedProjectId resets to undefined during render BEFORE proj-b nodes hydrate.
    rerender({
      nodes: nodesAEdited,
      edges,
      workflowId: 'main',
      workflowName: 'Project A',
      projectBinding: { projectId: 'proj-b', projectName: 'Project B' },
      hydratedProjectId: undefined,
      autoSave: true,
    });

    // Project A's last edit must be flushed immediately!
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(setItemSpy.mock.calls[0][0]).toBe(workflowStorageKey('proj-a', 'main'));
    expect(readSavedWorkflow('proj-a', 'main')?.nodes[0].data.config.prompt).toBe('A edited');
    expect(readSavedWorkflow('proj-a', 'main')?.nodes[0].position).toEqual({ x: 320, y: 180 });
    expect(localStorage.getItem(workflowStorageKey('proj-b', 'main'))).toBeNull();

    // Now Project B finishes hydrating on canvas.
    rerender({
      nodes: nodesB0,
      edges,
      workflowId: 'main',
      workflowName: 'Project B',
      projectBinding: { projectId: 'proj-b', projectName: 'Project B' },
      hydratedProjectId: 'proj-b',
      autoSave: true,
    });

    // Advancing past the debounce window must NOT write Project A's nodes to Project B.
    act(() => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS * 2);
    });
    expect(localStorage.getItem(workflowStorageKey('proj-b', 'main'))).toBeNull();
    expect(readSavedWorkflow('proj-a', 'main')?.nodes[0].id).toBe('node-a');
  });

  it('flushes pending dirty edits on unmount before the debounce timer fires', () => {
    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    const nodes0 = [node('n1', 'prompt', 0, 0, { config: { prompt: 'Start' } })];
    const nodes1 = [node('n1', 'prompt', 55, 75, { config: { prompt: 'Unsaved before close' } })];

    const { rerender, unmount } = renderHook(
      (props: HookProps) =>
        useWorkflowPersistence(
          props.nodes,
          props.edges,
          props.workflowId,
          props.workflowName,
          props.projectBinding,
          props.hydratedProjectId,
          props.autoSave,
        ),
      {
        initialProps: {
          nodes: nodes0,
          edges: [],
          workflowId: 'main',
          workflowName: 'WF',
          projectBinding: { projectId: 'proj-unmount', projectName: 'Unmount Proj' },
          hydratedProjectId: 'proj-unmount',
          autoSave: true,
        },
      },
    );

    rerender({
      nodes: nodes1,
      edges: [],
      workflowId: 'main',
      workflowName: 'WF',
      projectBinding: { projectId: 'proj-unmount', projectName: 'Unmount Proj' },
      hydratedProjectId: 'proj-unmount',
      autoSave: true,
    });
    expect(setItemSpy).toHaveBeenCalledTimes(0);

    unmount();

    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(readSavedWorkflow('proj-unmount', 'main')?.nodes[0].data.config.prompt).toBe(
      'Unsaved before close',
    );
  });
});
