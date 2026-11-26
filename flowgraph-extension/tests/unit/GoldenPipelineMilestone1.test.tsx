// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { portsForKind } from '../../src/ui/studio/ports';
import { buildRunModePlan, createRunReceipt } from '../../src/ui/studio/workflowRunMode';
import { RunModeControl } from '../../src/ui/studio/RunModeControl';
import { ProjectFolderControl } from '../../src/ui/studio/ProjectFolderControl';
import {
  saveProjectDirectoryHandle,
  type FileSystemDirectoryHandleLike,
  type FileSystemFileHandleLike,
} from '../../src/ui/studio/projectFolderSync';
import { WorkflowRuntime, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import type { RuntimeOutputs } from '../../src/engine/execution/NodeExecutor';

interface MemoryDirState {
  dirs: Map<string, MemoryDirState>;
  files: Map<string, Blob>;
}

function createMemoryDir(name = 'Phim_60s_Test'): FileSystemDirectoryHandleLike & { _state: MemoryDirState } {
  const makeDir = (dirName: string, state: MemoryDirState): FileSystemDirectoryHandleLike & { _state: MemoryDirState } => ({
    kind: 'directory',
    name: dirName,
    _state: state,
    async queryPermission() {
      return 'granted';
    },
    async requestPermission() {
      return 'granted';
    },
    async getDirectoryHandle(subName: string, options?: { create?: boolean }) {
      let child = state.dirs.get(subName);
      if (!child) {
        if (!options?.create) throw new Error(`Missing dir: ${subName}`);
        child = { dirs: new Map(), files: new Map() };
        state.dirs.set(subName, child);
      }
      return makeDir(subName, child);
    },
    async getFileHandle(fileName: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike> {
      if (!state.files.has(fileName) && !options?.create) {
        throw new Error(`Missing file: ${fileName}`);
      }
      return {
        kind: 'file',
        name: fileName,
        async getFile() {
          const b = state.files.get(fileName);
          if (!b) throw new Error(`Missing file content: ${fileName}`);
          return b;
        },
        async createWritable() {
          const chunks: BlobPart[] = [];
          return {
            async write(data: string | Blob | Uint8Array) {
              if (data instanceof Uint8Array) {
                const copy = new Uint8Array(data.byteLength);
                copy.set(data);
                chunks.push(copy);
              } else {
                chunks.push(data);
              }
            },
            async close() {
              state.files.set(fileName, new Blob(chunks));
            },
          };
        },
      };
    },
  });
  return makeDir(name, { dirs: new Map(), files: new Map() });
}

function toNodeSpecs(nodes: FlowNode[]) {
  return nodes.map((n) => {
    const portSpec = portsForKind(n.data.kind);
    return {
      id: n.id,
      kind: n.data.kind,
      config: n.data.config,
      inputs: portSpec.inputs.map((p) => ({
        id: p.id,
        label: p.label,
        type: p.type,
        required: p.required,
        multiple: p.multiple,
        configKey: p.configKey,
      })),
      outputs: portSpec.outputs.map((p) => ({
        id: p.id,
        label: p.label,
        type: p.type,
        required: p.required,
        multiple: p.multiple,
        configKey: p.configKey,
      })),
    };
  });
}

function buildGoldenSampleGraph(): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const n1 = node('n1', 'prompt', 0, 0, { config: { text: 'Wide cinema shot of detective in rain' } });
  const n2 = node('n2', 't2i', 300, 0, {
    config: { model: '🍌 Nano Banana 2', aspectRatio: '16:9', batchCount: '1', promptSource: 'Input' },
  });
  const n3 = node('n3', 'i2v', 600, 0, {
    config: { model: 'Veo 3.1 - Fast', aspectRatio: '16:9', duration: '8 seconds', resolution: '720p', batchCount: '1' },
  });
  const n4 = node('n4', 'videoConcat', 900, 0, { config: { outputFormat: 'mp4' } });
  const edges: FlowEdge[] = [
    { id: 'e1', source: 'n1', sourceHandle: 'prompt', target: 'n2', targetHandle: 'prompt' },
    { id: 'e1_v', source: 'n1', sourceHandle: 'prompt', target: 'n3', targetHandle: 'prompt' },
    { id: 'e2', source: 'n2', sourceHandle: 'image', target: 'n3', targetHandle: 'image' },
    { id: 'e3', source: 'n3', sourceHandle: 'video', target: 'n4', targetHandle: 'videos' },
  ];
  return { nodes: [n1, n2, n3, n4], edges };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Milestone 1 — Golden Pipeline keyframe gate, cross-account receipt & auto folder sync', () => {
  it('plans ONLY Stage <= 1 nodes in keyframes mode and reuses completed t2i receipts', () => {
    const projectId = 'proj-golden-1';
    const { nodes, edges } = buildGoldenSampleGraph();
    const initialPlan = buildRunModePlan('keyframes', nodes, edges, projectId);
    expect(initialPlan.blocked).toEqual([]);
    expect(initialPlan.run).toEqual(['n1', 'n2']);
    expect(initialPlan.run).not.toContain('n3');
    expect(initialPlan.run).not.toContain('n4');

    const sigs = initialPlan.signatures;
    const nodesWithDoneKeyframe = nodes.map((n) => {
      if (n.id === 'n1') {
        return {
          ...n,
          data: {
            ...n.data,
            status: 'success' as const,
            runReceipt: createRunReceipt(sigs.get('n1')!, {
              prompt: { type: 'text', value: 'Wide cinema shot of detective in rain' },
            }),
          },
        };
      }
      if (n.id === 'n2') {
        return {
          ...n,
          data: {
            ...n.data,
            status: 'success' as const,
            runReceipt: createRunReceipt(sigs.get('n2')!, {
              image: {
                type: 'image',
                value: {
                  provider: 'GOOGLE_FLOW',
                  projectId,
                  mediaId: 'img-kf-01',
                  type: 'IMAGE',
                  previewUrl: 'https://example.invalid/kf.png',
                },
              },
            }),
          },
        };
      }
      return n;
    });

    const cachedPlan = buildRunModePlan('keyframes', nodesWithDoneKeyframe, edges, projectId);
    expect(cachedPlan.blocked).toEqual([]);
    expect(cachedPlan.reuse).toEqual(['n1', 'n2']);
    expect(cachedPlan.run).toEqual([]);
  });

  it('halts WorkflowRuntime at pausedStage 1 with stopAfterImageStage=true without running Stage >= 2 (0 video credits)', async () => {
    const projectId = 'proj-runtime-kf';
    const { nodes, edges } = buildGoldenSampleGraph();
    const specs = toNodeSpecs(nodes);

    const generateSpy = vi.fn().mockResolvedValue({
      provider: 'GOOGLE_FLOW',
      projectId,
      mediaId: 'img-real-01',
      type: 'IMAGE',
      previewUrl: 'https://example.invalid/kf.png',
    });
    const adapter = {
      generate: generateSpy,
      poll: vi.fn(),
      cancel: vi.fn().mockResolvedValue(undefined),
    } as unknown as GoogleFlowAdapter;

    const runtime = new WorkflowRuntime(adapter);
    const events: RuntimeEvent[] = [];
    await runtime.run(
      specs,
      edges,
      {
        workflowId: 'main',
        activeProject: { projectId, projectName: 'Golden Film', selectedAt: '2026-11-26T00:00:00.000Z' },
        account: { state: 'CONNECTED', email: 'creator@example.com' },
        flow: { state: 'READY', projectId, url: `https://flow.google.com/project/${projectId}` },
        stopAfterImageStage: true,
      },
      (ev) => events.push(ev),
    );

    expect(generateSpy).toHaveBeenCalledTimes(1);
    expect(generateSpy.mock.calls[0]?.[0]?.kind).toBe('t2i');
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'n2' && e.state === 'success')).toBe(true);
    expect(events.some((e) => e.type === 'node' && (e.nodeId === 'n3' || e.nodeId === 'n4'))).toBe(false);
    expect(events.some((e) => e.type === 'run' && e.state === 'paused' && e.pausedStage === 1)).toBe(true);

    // Re-running with stopAfterImageStage=true even when Stage 1 is already completed must still NOT touch Stage 2.
    const eventsSecond: RuntimeEvent[] = [];
    const secondInitialOutputs = new Map<string, RuntimeOutputs>([
      ['n1', { prompt: { type: 'text', value: 'Wide cinema shot of detective in rain' } }],
      ['n2', { image: { type: 'image', value: { provider: 'GOOGLE_FLOW', projectId, mediaId: 'img-real-01', type: 'IMAGE', previewUrl: '' } } }],
    ]);
    await runtime.run(
      specs,
      edges,
      {
        workflowId: 'main',
        activeProject: { projectId, projectName: 'Golden Film', selectedAt: '2026-11-26T00:00:00.000Z' },
        account: { state: 'CONNECTED', email: 'creator@example.com' },
        flow: { state: 'READY', projectId, url: `https://flow.google.com/project/${projectId}` },
        initialCompleted: new Set(['n1', 'n2']),
        initialOutputs: secondInitialOutputs,
        stopAfterImageStage: true,
      },
      (ev) => eventsSecond.push(ev),
    );
    expect(generateSpy).toHaveBeenCalledTimes(1);
    expect(eventsSecond.some((e) => e.type === 'run' && e.state === 'paused' && e.pausedStage === 1)).toBe(true);
    expect(eventsSecond.some((e) => e.type === 'node' && (e.nodeId === 'n3' || e.nodeId === 'n4'))).toBe(false);
  });

  it('recognizes stitch-idb receipts on videoInput after cross-account handoff while rejecting them on generative video nodes', () => {
    const projectId = 'proj-account-b';
    const frozenVideoNode = node('v_handoff', 'videoInput', 0, 0, {
      config: {
        mediaId: 'stitch-idb:scene-01',
        mediaType: 'VIDEO',
        projectId,
      },
    });
    const fakeT2vNode = node('v_gen', 't2v', 300, 0, { config: { prompt: 'Bad spoofed output' } });
    const concatNode = node('v_concat', 'videoConcat', 600, 0, { config: { outputFormat: 'mp4' } });
    const edges: FlowEdge[] = [
      { id: 'e_v1', source: 'v_handoff', sourceHandle: 'video', target: 'v_concat', targetHandle: 'videos' },
    ];

    const basePlan = buildRunModePlan('continue', [frozenVideoNode, fakeT2vNode, concatNode], edges, projectId);
    const doneNodes: FlowNode[] = [
      {
        ...frozenVideoNode,
        data: {
          ...frozenVideoNode.data,
          status: 'success',
          runReceipt: createRunReceipt(basePlan.signatures.get('v_handoff')!, {
            video: {
              type: 'video',
              value: {
                provider: 'GOOGLE_FLOW',
                projectId,
                mediaId: 'stitch-idb:scene-01',
                type: 'VIDEO',
                previewUrl: '',
              },
            },
          }),
        },
      },
      {
        ...fakeT2vNode,
        data: {
          ...fakeT2vNode.data,
          status: 'success',
          runReceipt: createRunReceipt(basePlan.signatures.get('v_gen')!, {
            video: {
              type: 'video',
              value: {
                provider: 'GOOGLE_FLOW',
                projectId,
                mediaId: 'stitch-idb:spoofed',
                type: 'VIDEO',
                previewUrl: '',
              },
            },
          }),
        },
      },
      concatNode,
    ];

    const verifiedPlan = buildRunModePlan('continue', doneNodes, edges, projectId);
    expect(verifiedPlan.reuse).toContain('v_handoff');
    expect(verifiedPlan.reuse).not.toContain('v_gen');
    expect(verifiedPlan.run).toContain('v_gen');
    expect(verifiedPlan.run).toContain('v_concat');
  });

  it('exposes 1-click keyframe run option in RunModeControl menu', () => {
    const onRunKeyframes = vi.fn();
    render(
      <RunModeControl
        running={false}
        disabled={false}
        menuOpen
        onMenuChange={vi.fn()}
        onContinue={vi.fn()}
        onRunKeyframes={onRunKeyframes}
        onRestart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const kfBtn = screen.getByRole('menuitem', { name: /Tạo ảnh Keyframe trước/i });
    expect(kfBtn).toBeTruthy();
    fireEvent.click(kfBtn);
    expect(onRunKeyframes).toHaveBeenCalledTimes(1);
  });

  it('auto-syncs project.flowgraph.json to the bound project folder on completion checkpoint without stealing focus', async () => {
    const projectId = 'proj-autosync-1';
    const memDir = createMemoryDir('Phim_Auto_Sync');
    await saveProjectDirectoryHandle(projectId, memDir);

    const onFeedback = vi.fn();
    render(
      <ProjectFolderControl
        projectId={projectId}
        projectName="Phim 60s"
        workflowId="main"
        workflowName="Kịch bản chính"
        nodes={[node('n1', 'prompt', 0, 0, { config: { text: 'Scene 1 prompt' } })]}
        edges={[]}
        isGraphEditable
        runStatus="ready"
        onApplyHandoff={vi.fn()}
        onFeedback={onFeedback}
      />,
    );

    // Wait for indexedDB handle hydration to finish binding the folder
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: 'Phim_Auto_Sync' });
      expect(btn.classList.contains('is-bound')).toBe(true);
    });

    window.dispatchEvent(new CustomEvent('flowgraph:project-autosync-checkpoint', {
      detail: { checkpoint: 'complete', projectId },
    }));

    await waitFor(() => {
      expect(memDir._state.files.has('project.flowgraph.json')).toBe(true);
    }, { timeout: 3000 });
    expect(onFeedback).toHaveBeenCalledWith(expect.stringContaining('Đã tự động lưu dự án'));
  });
});
