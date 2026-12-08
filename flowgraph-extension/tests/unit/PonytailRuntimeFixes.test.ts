// @vitest-environment happy-dom
import React from 'react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { Blob as NodeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
  useUpdateNodeInternals: () => () => {},
}));

import { WorkflowRuntime, type RuntimeEvent } from '../../src/runtime/WorkflowRuntime';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { RuntimeError } from '../../src/runtime/RuntimeError';
import { fingerprintNode } from '../../src/runtime/CacheStore';
import type { NodeSpecForValidation } from '../../src/runtime/GraphValidator';
import type { GoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { mediaRefFromPayload, mediaValue, type RuntimeMediaRef } from '../../src/runtime/RuntimeValue';
import { InterpolationExecutor } from '../../src/runtime/executors/InterpolationExecutor';
import { ReferenceVideoExecutor } from '../../src/runtime/executors/ReferenceVideoExecutor';
import { ExtendVideoExecutor } from '../../src/runtime/executors/ExtendVideoExecutor';
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import {
  EXTEND_DEDUP_DONE_KEY,
  EXTEND_PRUNED_INDICES_KEY,
} from '../../src/runtime/stitch/ExtendPrefixDedup';
import {
  ASSET_ACCESS_THROTTLE_MS,
  AssetIndexedDb,
} from '../../src/runtime/assets/AssetIndexedDb';
import {
  PROVIDER_MEDIA_CACHE_MAX_ENTRIES,
  PROVIDER_MEDIA_LRU_TOUCH_THROTTLE_MS,
  readCachedProviderVideoBlob,
  resetProviderMediaCacheForTests,
  saveCachedProviderMedia,
  setProviderMediaMaxEntriesForTests,
} from '../../src/runtime/assets/ProviderMediaCache';
import {
  imageAssetLifecycle,
  saveImageArtifact,
} from '../../src/runtime/image/ImageArtifactStore';
import {
  saveStitchArtifact,
  stitchAssetLifecycle,
} from '../../src/runtime/stitch/StitchArtifactStore';
import * as artifactStore from '../../src/runtime/stitch/StitchArtifactStore';
import {
  buildRunModePlan,
  createRunReceipt,
  runNodeSignatures,
} from '../../src/ui/studio/workflowRunMode';
import { node as makeCanvasNode } from '../../src/ui/studio/model';
import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import {
  clearProjectDirectoryHandle,
  getProjectDirectoryHandle,
  saveProjectDirectoryHandle,
  type FileSystemDirectoryHandleLike,
} from '../../src/ui/studio/projectFolderSync';

const PROJECT = {
  projectId: 'proj-pt',
  projectName: 'Ponytail Test Project',
  selectedAt: '2026-12-08T00:00:00.000Z',
};
const ACCOUNT = { state: 'CONNECTED' as const, email: 't@example.com' };
const FLOW = { state: 'READY' as const, projectId: 'proj-pt' };

function makeSpec(kind: string, id: string, config: Record<string, string> = {}): NodeSpecForValidation {
  const ports = {
    prompt: {
      inputs: [],
      outputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const }],
    },
    t2i: {
      inputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const, required: true }],
      outputs: [{ id: 'image', label: 'Image', type: 'IMAGE' as const }],
    },
    i2v: {
      inputs: [
        { id: 'image', label: 'Start', type: 'IMAGE' as const, required: true },
        { id: 'prompt', label: 'Prompt', type: 'PROMPT' as const },
      ],
      outputs: [{ id: 'video', label: 'Video', type: 'VIDEO' as const }],
    },
    t2v: {
      inputs: [{ id: 'prompt', label: 'Prompt', type: 'PROMPT' as const, required: true }],
      outputs: [{ id: 'video', label: 'Video', type: 'VIDEO' as const }],
    },
  }[kind] ?? { inputs: [], outputs: [] };
  return { id, kind, inputs: ports.inputs, outputs: ports.outputs, config };
}

function makeAdapter(overrides: Partial<GoogleFlowAdapter> = {}): GoogleFlowAdapter {
  return {
    healthCheck: vi.fn(async () => ({ account: ACCOUNT, flow: FLOW })),
    listProjects: vi.fn(async () => ({ projects: [], source: 'runtime' as const })),
    createProject: vi.fn(async (title: string) => ({ projectId: 'new-1', projectTitle: title })),
    selectProject: vi.fn(async (projectId: string) => ({ projectId, selectedAt: new Date().toISOString() })),
    uploadImage: vi.fn(),
    generate: vi.fn(async (payload) => ({
      mediaId: `media-${payload.kind}-${payload.prompt?.slice(0, 6) ?? 'x'}`,
      type: payload.kind === 't2i' ? ('IMAGE' as const) : ('VIDEO' as const),
      projectId: payload.projectId,
      previewUrl: 'https://cdn.example/out',
      completedViaUi: true,
    })),
    waitForMedia: vi.fn(async () => ({ status: 'SUCCESSFUL' as const })),
    resolvePreviewUrl: vi.fn(async () => undefined),
    downloadMedia: vi.fn(async () => ({ ok: true, downloadId: 1, filename: 'out.mp4' })),
    cancel: vi.fn(async () => ({})),
    ...overrides,
  };
}

function makeValidMp4Blob(seedByte: number, byteLength = 2_048): Blob {
  const bytes = new Uint8Array(byteLength);
  bytes[0] = 0x00;
  bytes[1] = 0x00;
  bytes[2] = 0x00;
  bytes[3] = 0x18;
  bytes[4] = 0x66; // f
  bytes[5] = 0x74; // t
  bytes[6] = 0x79; // y
  bytes[7] = 0x70; // p
  bytes[8] = seedByte & 0xff;
  bytes[9] = (seedByte * 31) & 0xff;
  return new Blob([bytes], { type: 'video/mp4' });
}

beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('crypto', webcrypto);
  resetProviderMediaCacheForTests();
});

afterEach(() => {
  cleanup();
  resetProviderMediaCacheForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Finding #1 — Stage-1 gate stops before Stage 2 regardless of Stage-1 failures', () => {
  it('halts before Stage 2 with zero paid video calls when stopAfterImageStage=true and one Stage-1 branch fails', async () => {
    const generateCalls: Array<{ kind: string; prompt?: string }> = [];
    const adapter = makeAdapter({
      generate: vi.fn(async (payload) => {
        generateCalls.push({ kind: payload.kind, prompt: payload.prompt });
        if (payload.kind === 't2i' && payload.prompt === 'Branch A fail') {
          throw new RuntimeError('MEDIA_FAILED', 'Branch A keyframe failed');
        }
        return {
          mediaId: `ok-${payload.kind}-${generateCalls.length}`,
          type: payload.kind === 't2i' ? ('IMAGE' as const) : ('VIDEO' as const),
          projectId: payload.projectId,
          previewUrl: 'https://cdn.example/media',
          completedViaUi: true,
        };
      }),
    });
    const runtime = new WorkflowRuntime(adapter);
    const nodes = [
      makeSpec('prompt', 'pA', { prompt: 'Branch A fail' }),
      makeSpec('t2i', 'imgA', { model: 'Nano Banana 2', usageKey: 'NARWHAL' }),
      makeSpec('i2v', 'vidA', { model: 'Omni 1.2 Flash', usageKey: 'abra_i2v_8s' }),
      makeSpec('prompt', 'pB', { prompt: 'Branch B ok' }),
      makeSpec('t2i', 'imgB', { model: 'Nano Banana 2', usageKey: 'NARWHAL' }),
      makeSpec('i2v', 'vidB', { model: 'Omni 1.2 Flash', usageKey: 'abra_i2v_8s' }),
    ];
    const edges = [
      { id: 'e1', source: 'pA', sourceHandle: 'prompt', target: 'imgA', targetHandle: 'prompt' },
      { id: 'e2', source: 'imgA', sourceHandle: 'image', target: 'vidA', targetHandle: 'image' },
      { id: 'e3', source: 'pA', sourceHandle: 'prompt', target: 'vidA', targetHandle: 'prompt' },
      { id: 'e4', source: 'pB', sourceHandle: 'prompt', target: 'imgB', targetHandle: 'prompt' },
      { id: 'e5', source: 'imgB', sourceHandle: 'image', target: 'vidB', targetHandle: 'image' },
      { id: 'e6', source: 'pB', sourceHandle: 'prompt', target: 'vidB', targetHandle: 'prompt' },
    ];
    const events: RuntimeEvent[] = [];

    await expect(
      runtime.run(
        nodes,
        edges,
        {
          workflowId: 'wf-gate-1',
          activeProject: PROJECT,
          account: ACCOUNT,
          flow: FLOW,
          stopAfterImageStage: true,
        },
        (e) => events.push(e),
      ),
    ).rejects.toMatchObject({ code: 'MEDIA_FAILED' });

    expect(generateCalls.filter((c) => c.kind === 'i2v' || c.kind === 't2v')).toEqual([]);
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'imgB' && e.state === 'success')).toBe(true);
    expect(events.some((e) => e.type === 'run' && e.state === 'failed')).toBe(true);
    expect(events.some((e) => e.type === 'run' && (e.state === 'paused' || e.state === 'cancelled'))).toBe(false);
  });

  it('halts before Stage 2 with zero paid video calls when pauseAfterImageStage=true and Stage 1 has partial or full failure', async () => {
    const generateCalls: string[] = [];
    const adapter = makeAdapter({
      generate: vi.fn(async (payload) => {
        generateCalls.push(payload.kind);
        if (payload.kind === 't2i') {
          throw new RuntimeError('MEDIA_FAILED', 'All T2I failed');
        }
        return {
          mediaId: 'unexpected-video',
          type: 'VIDEO' as const,
          projectId: payload.projectId,
          completedViaUi: true,
        };
      }),
    });
    const runtime = new WorkflowRuntime(adapter);
    const nodes = [
      makeSpec('prompt', 'p1', { prompt: 'Keyframe shot' }),
      makeSpec('t2i', 'img1', { model: 'Nano Banana 2', usageKey: 'NARWHAL' }),
      makeSpec('i2v', 'vid1', { model: 'Omni 1.2 Flash', usageKey: 'abra_i2v_8s' }),
      makeSpec('prompt', 'p2', { prompt: 'Independent T2V shot' }),
      makeSpec('t2v', 'vid2', { model: 'Veo 3.1 - Lite', usageKey: 'veo_3_1_t2v_lite' }),
    ];
    const edges = [
      { id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 'img1', targetHandle: 'prompt' },
      { id: 'e2', source: 'img1', sourceHandle: 'image', target: 'vid1', targetHandle: 'image' },
      { id: 'e3', source: 'p1', sourceHandle: 'prompt', target: 'vid1', targetHandle: 'prompt' },
      { id: 'e4', source: 'p2', sourceHandle: 'prompt', target: 'vid2', targetHandle: 'prompt' },
    ];
    const events: RuntimeEvent[] = [];

    await expect(
      runtime.run(
        nodes,
        edges,
        {
          workflowId: 'wf-gate-2',
          activeProject: PROJECT,
          account: ACCOUNT,
          flow: FLOW,
          pauseAfterImageStage: true,
        },
        (e) => events.push(e),
      ),
    ).rejects.toMatchObject({ code: 'MEDIA_FAILED' });

    expect(generateCalls).toEqual(['t2i']);
    expect(events.some((e) => e.type === 'run' && e.state === 'failed')).toBe(true);
  });
});

describe('Finding #3 — qualityMode separates cache/signatures and clamps DRAFT across all Stage-2 video executors', () => {
  it('separates fingerprintNode, WorkflowRuntime cache, and runNodeSignatures between DRAFT and MASTER', async () => {
    const base = {
      nodeKind: 't2v',
      config: { model: 'Veo 3.1 - Fast', resolution: '1080p', duration: '8 seconds' },
      prompt: 'Ocean sunset',
      upstreamMediaIds: [],
      projectId: PROJECT.projectId,
    };
    const fpDefault = fingerprintNode(base);
    const fpMaster = fingerprintNode({ ...base, qualityMode: 'MASTER' });
    const fpDraft = fingerprintNode({ ...base, qualityMode: 'DRAFT' });
    expect(fpDefault).toBe(fpMaster);
    expect(fpDraft).not.toBe(fpMaster);

    // WorkflowRuntime does not replay a DRAFT cache hit during a MASTER run
    const generate = vi.fn(async (payload) => ({
      mediaId: `vid-${payload.targetResolution}`,
      type: 'VIDEO' as const,
      projectId: payload.projectId,
      previewUrl: 'https://cdn.example/v.mp4',
      completedViaUi: true,
    }));
    const runtime = new WorkflowRuntime(makeAdapter({ generate }));
    const nodes = [
      makeSpec('prompt', 'p', { prompt: 'Ocean sunset' }),
      makeSpec('t2v', 'v', { model: 'Veo 3.1 - Fast', usageKey: 'veo_3_1_t2v_fast', resolution: '1080p', duration: '8 seconds' }),
    ];
    const edges = [{ id: 'e', source: 'p', sourceHandle: 'prompt', target: 'v', targetHandle: 'prompt' }];

    await runtime.run(nodes, edges, { workflowId: 'w', activeProject: PROJECT, account: ACCOUNT, flow: FLOW, qualityMode: 'DRAFT' }, () => {});
    await runtime.run(nodes, edges, { workflowId: 'w', activeProject: PROJECT, account: ACCOUNT, flow: FLOW, qualityMode: 'MASTER' }, () => {});
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[0][0].targetResolution).toBe('720p');
    expect(generate.mock.calls[1][0].targetResolution).toBe('1080p');

    // runNodeSignatures & buildRunModePlan separate DRAFT vs MASTER while keeping default 'MASTER'
    const cNode = makeCanvasNode('v', 't2v', 0, 0, { config: { prompt: 'Ocean sunset', resolution: '1080p' } });
    cNode.data.status = 'success';
    const draftSig = runNodeSignatures([cNode], [], PROJECT.projectId, 'DRAFT').get('v')!;
    const masterSig = runNodeSignatures([cNode], [], PROJECT.projectId).get('v')!;
    expect(draftSig).not.toBe(masterSig);
    expect(runNodeSignatures([cNode], [], PROJECT.projectId, 'MASTER').get('v')).toBe(masterSig);

    cNode.data.runReceipt = createRunReceipt(draftSig, {
      video: {
        type: 'video',
        value: { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'vid-draft', projectId: PROJECT.projectId },
      },
    });
    expect(buildRunModePlan('continue', [cNode], [], PROJECT.projectId, { qualityMode: 'DRAFT' }).reuse).toEqual(['v']);
    expect(buildRunModePlan('continue', [cNode], [], PROJECT.projectId, { qualityMode: 'MASTER' }).run).toEqual(['v']);
    expect(buildRunModePlan('continue', [cNode], [], PROJECT.projectId).run).toEqual(['v']);
  });

  it('applies DRAFT 720p resolution and short duration clamping across Interpolation, Reference, and Extend executors', async () => {
    const submitted: Array<Record<string, unknown>> = [];
    const adapter = makeAdapter({
      generate: vi.fn(async (payload) => {
        submitted.push(payload as unknown as Record<string, unknown>);
        return {
          mediaId: `vid-${payload.kind}`,
          type: 'VIDEO' as const,
          projectId: payload.projectId,
          completedViaUi: true,
        };
      }),
    });
    const draftCtx = new ExecutionContext({
      runId: 'run-draft',
      workflowId: 'wf-draft',
      activeProject: PROJECT,
      account: ACCOUNT,
      flow: FLOW,
      qualityMode: 'DRAFT',
    });
    const imgA = mediaRefFromPayload({ mediaId: 'img-a', type: 'IMAGE', projectId: PROJECT.projectId });
    const imgB = mediaRefFromPayload({ mediaId: 'img-b', type: 'IMAGE', projectId: PROJECT.projectId });
    const vidIn = mediaRefFromPayload({ mediaId: 'vid-src', type: 'VIDEO', projectId: PROJECT.projectId });

    await new InterpolationExecutor({ adapter }).execute({
      runId: 'run-draft',
      nodeId: 'interp-1',
      inputs: { startImage: imgA, endImage: imgB },
      config: { prompt: 'Morph A to B', duration: '12 seconds', resolution: '1080p' },
      context: draftCtx,
    });
    await new ReferenceVideoExecutor({ adapter }).execute({
      runId: 'run-draft',
      nodeId: 'ref-1',
      inputs: { references: [imgA, imgB] },
      config: { prompt: 'Character walk', duration: '12 seconds', targetResolution: '1080p' },
      context: draftCtx,
    });
    await new ExtendVideoExecutor({ adapter }).execute({
      runId: 'run-draft',
      nodeId: 'ext-1',
      inputs: { video: vidIn },
      config: { prompt: 'Continue walk', mode: 'Edit Video', duration: '12 seconds', resolution: '1080p' },
      context: draftCtx,
    });

    expect(submitted).toHaveLength(3);
    for (const call of submitted) {
      expect(call.targetResolution).toBe('720p');
      expect(call.durationSeconds).toBe(4);
    }
  });
});

describe('Finding #4 & #14 — Fail-closed Extend dedup guard and zero-base64 Blob pipeline in VideoConcatExecutor', () => {
  it('fails closed instead of falling back to NativeStitchBridge with unpruned [parent, mergedChild] when EXTEND_DEDUP did not complete', async () => {
    await saveCachedProviderMedia(PROJECT.projectId, 'src-parent', makeValidMp4Blob(1));
    await saveCachedProviderMedia(PROJECT.projectId, 'ext-merged', makeValidMp4Blob(2));

    const nativeConcat = vi.fn();
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo: vi.fn() } as unknown as GoogleFlowAdapter,
      nativeBridge: { executeConcat: nativeConcat },
      browserStitch: async () => {
        // Fails BEFORE EXTEND_DEDUP_DONE_KEY callback fires
        throw new RuntimeError('TIMEOUT', 'Browser Stitch timed out during SOURCE_PROBE');
      },
    });
    const extendedRef: RuntimeMediaRef = {
      provider: 'GOOGLE_FLOW',
      type: 'VIDEO',
      mediaId: 'ext-merged',
      projectId: PROJECT.projectId,
      segments: [
        { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'src-parent', projectId: PROJECT.projectId },
        { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'ext-merged', projectId: PROJECT.projectId },
      ],
    };

    await expect(
      exec.execute({
        runId: 'r-dedup',
        nodeId: 'concat-dedup',
        inputs: { videos: [mediaValue(extendedRef)] },
        config: { transition: 'cut', fps: '24' },
        context: { activeProject: PROJECT } as unknown as ExecutionContext,
      }),
    ).rejects.toMatchObject({
      code: 'MEDIA_FAILED',
      reason: 'EXTEND_DEDUP_INCOMPLETE',
    });
    expect(nativeConcat).not.toHaveBeenCalled();
  });

  it('allows NativeStitchBridge fallback with lazily materialized base64 ONLY after EXTEND_DEDUP completes on a standalone continuation', async () => {
    await saveCachedProviderMedia(PROJECT.projectId, 'src-parent', makeValidMp4Blob(11));
    await saveCachedProviderMedia(PROJECT.projectId, 'ext-standalone', makeValidMp4Blob(22));
    vi.spyOn(artifactStore, 'saveStitchArtifact').mockResolvedValue('stitch-idb:fallback-ok');
    vi.spyOn(artifactStore, 'stitchArtifactUrl').mockResolvedValue('blob:fallback-ok');

    const nativeConcat = vi.fn(async (clips: Array<{ mediaId: string; source: string }>) => {
      expect(clips.map((c) => c.mediaId)).toEqual(['src-parent', 'ext-standalone']);
      expect(clips.every((c) => c.source.startsWith('data:video/mp4;base64,'))).toBe(true);
      return {
        blob: makeValidMp4Blob(99),
        duration: 16,
        width: 1280,
        height: 720,
        sha256: 'abc',
        fps: 24,
        codec: 'h264',
        file_size_bytes: 2048,
        file_path: 'out.mp4',
        resolution: '1280x720',
        executionMode: 'AUTO_FALLBACK_FFMPEG' as const,
      };
    });
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo: vi.fn() } as unknown as GoogleFlowAdapter,
      nativeBridge: { executeConcat: nativeConcat },
      browserStitch: async (_sources, cfg) => {
        // EXTEND_DEDUP completed and proved 0 parents were merged (standalone continuation)
        const sink = cfg[EXTEND_PRUNED_INDICES_KEY];
        if (Array.isArray(sink)) sink.length = 0;
        const done = cfg[EXTEND_DEDUP_DONE_KEY];
        if (typeof done === 'function') (done as () => void)();
        throw new RuntimeError('TIMEOUT', 'Timed out later during encode');
      },
    });
    const extendedRef: RuntimeMediaRef = {
      provider: 'GOOGLE_FLOW',
      type: 'VIDEO',
      mediaId: 'ext-standalone',
      projectId: PROJECT.projectId,
      segments: [
        { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'src-parent', projectId: PROJECT.projectId },
        { provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: 'ext-standalone', projectId: PROJECT.projectId },
      ],
    };

    const out = await exec.execute({
      runId: 'r-dedup-ok',
      nodeId: 'concat-dedup-ok',
      inputs: { videos: [mediaValue(extendedRef)] },
      config: { transition: 'cut', fps: '24' },
      context: { activeProject: PROJECT } as unknown as ExecutionContext,
    });
    expect(nativeConcat).toHaveBeenCalledOnce();
    expect((out.outputs.video.value as RuntimeMediaRef).mediaId).toBe('stitch-idb:fallback-ok');
  });

  it('passes revocable blob: URLs from readCachedProviderVideoBlob into OfflineStitchEngine with zero base64 strings and revokes all URLs in finally', async () => {
    await saveCachedProviderMedia(PROJECT.projectId, 'clip-1', makeValidMp4Blob(0x10, 4_096));
    await saveCachedProviderMedia(PROJECT.projectId, 'clip-2', makeValidMp4Blob(0x20, 4_096));

    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      const u = origCreate(obj);
      createdUrls.push(u);
      return u;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u: string) => {
      revokedUrls.push(u);
      origRevoke(u);
    });
    vi.spyOn(artifactStore, 'saveStitchArtifact').mockResolvedValue('stitch-idb:blob-stitch');
    vi.spyOn(artifactStore, 'stitchArtifactUrl').mockResolvedValue('blob:final-preview');

    const captureStitchVideo = vi.fn();
    let seenSources: string[] = [];
    const exec = new VideoConcatExecutor({
      adapter: { captureStitchVideo } as unknown as GoogleFlowAdapter,
      browserStitch: async (sources) => {
        seenSources = [...sources];
        return { blob: makeValidMp4Blob(0x77), duration: 16, width: 1280, height: 720 };
      },
    });

    await exec.execute({
      runId: 'r-blob',
      nodeId: 'concat-blob',
      inputs: {
        videos: ['clip-1', 'clip-2'].map((id) =>
          mediaValue({ provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: id, projectId: PROJECT.projectId }),
        ),
      },
      config: { transition: 'crossfade' },
      context: { activeProject: PROJECT } as unknown as ExecutionContext,
    });

    expect(captureStitchVideo).not.toHaveBeenCalled();
    expect(seenSources).toHaveLength(2);
    expect(seenSources.every((s) => s.startsWith('blob:'))).toBe(true);
    expect(createdUrls).toHaveLength(2);
    expect(revokedUrls).toEqual(createdUrls);

    // Compact SHA-256 sourceOwners check still rejects identical MP4 bytes under distinct mediaIds
    const identicalBlob = makeValidMp4Blob(0x55, 2_048);
    await saveCachedProviderMedia(PROJECT.projectId, 'dup-a', identicalBlob);
    await saveCachedProviderMedia(PROJECT.projectId, 'dup-b', identicalBlob);
    await expect(
      exec.execute({
        runId: 'r-dup',
        nodeId: 'concat-dup',
        inputs: {
          videos: ['dup-a', 'dup-b'].map((id) =>
            mediaValue({ provider: 'GOOGLE_FLOW', type: 'VIDEO', mediaId: id, projectId: PROJECT.projectId }),
          ),
        },
        config: { transition: 'cut' },
        context: { activeProject: PROJECT } as unknown as ExecutionContext,
      }),
    ).rejects.toThrow(/identical source bytes/);
  });
});

describe('Finding #18 — AssetIndexedDb throttled reads, 120-entry true LRU cache, WorkflowNode leases, and closed folder DB handles', () => {
  it('verifies AssetIndexedDb integrity without rewriting the Blob on every read, throttling lastAccessedAt updates to 5 minutes', async () => {
    let nowMs = Date.parse('2026-12-08T00:00:00.000Z');
    vi.spyOn(Date, 'now').mockImplementation(() => nowMs);

    const store = new AssetIndexedDb('pt-asset-db', 'assets', 'image', 'image-idb:');
    const txModes: IDBTransactionMode[] = [];
    const origOpen = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementation((name: string, version?: number) => {
      const req = origOpen(name, version);
      req.addEventListener('success', () => {
        const db = req.result;
        const origTx = db.transaction.bind(db);
        db.transaction = ((storeNames: string | Iterable<string>, mode?: IDBTransactionMode) => {
          txModes.push(mode ?? 'readonly');
          return origTx(storeNames, mode);
        }) as typeof db.transaction;
      });
      return req;
    });

    const id = await store.save('proj-1', new Blob(['png-bytes'], { type: 'image/png' }));
    txModes.length = 0;

    // 4 consecutive reads within the 5-minute window perform 0 readwrite transactions
    for (let i = 0; i < 4; i += 1) {
      nowMs += 30_000;
      const rec = await store.read(id, 'proj-1');
      expect(rec.blob.size).toBe(9);
    }
    expect(txModes).toEqual(['readonly', 'readonly', 'readonly', 'readonly']);

    // Advancing past ASSET_ACCESS_THROTTLE_MS triggers exactly 1 readwrite update
    txModes.length = 0;
    nowMs += ASSET_ACCESS_THROTTLE_MS;
    const touched = await store.read(id, 'proj-1');
    expect(txModes).toEqual(['readonly', 'readwrite']);
    expect(touched.manifest.lastAccessedAt).toBe(nowMs);
  });

  it('raises ProviderMediaCache MAX_ENTRIES to 120 and performs true LRU eviction via throttled savedAt touches', async () => {
    expect(PROVIDER_MEDIA_CACHE_MAX_ENTRIES).toBe(120);
    let nowMs = Date.parse('2026-12-08T01:00:00.000Z');
    vi.spyOn(Date, 'now').mockImplementation(() => nowMs);

    setProviderMediaMaxEntriesForTests(3);
    await saveCachedProviderMedia('p', 'shot-1', makeValidMp4Blob(1));
    nowMs += 1_000;
    await saveCachedProviderMedia('p', 'shot-2', makeValidMp4Blob(2));
    nowMs += 1_000;
    await saveCachedProviderMedia('p', 'shot-3', makeValidMp4Blob(3));

    // Advance past 60s throttle and read shot-1 so shot-2 becomes least-recently-used
    nowMs += PROVIDER_MEDIA_LRU_TOUCH_THROTTLE_MS + 1_000;
    expect(await readCachedProviderVideoBlob('p', 'shot-1')).not.toBeNull();

    nowMs += 1_000;
    await saveCachedProviderMedia('p', 'shot-4', makeValidMp4Blob(4));

    expect(await readCachedProviderVideoBlob('p', 'shot-1')).not.toBeNull();
    expect(await readCachedProviderVideoBlob('p', 'shot-2')).toBeNull();
    expect(await readCachedProviderVideoBlob('p', 'shot-3')).not.toBeNull();
    expect(await readCachedProviderVideoBlob('p', 'shot-4')).not.toBeNull();
  });

  it('acquires and releases scoped Stitch and Image artifact URL leases in WorkflowNode without pinning $legacy URLs', async () => {
    vi.stubGlobal('IntersectionObserver', class {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) { this.cb = cb; }
      observe() { this.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver); }
      disconnect() {}
      unobserve() {}
    });
    const stitchId = await saveStitchArtifact('proj-ui', {
      blob: new Blob(['webm'], { type: 'video/webm' }),
      duration: 4,
      width: 1280,
      height: 720,
    });
    const imageId = await saveImageArtifact('proj-ui', new Blob(['png'], { type: 'image/png' }));

    const videoNode = makeCanvasNode('n-vid', 'videoConcat', 0, 0);
    videoNode.data.status = 'success';
    videoNode.data.result = { type: 'video', mediaId: stitchId, projectId: 'proj-ui', previewUrl: '' };

    const mountedVideo = render(
      React.createElement(WorkflowNode, {
        id: videoNode.id,
        data: videoNode.data,
        selected: false,
      } as ComponentProps<typeof WorkflowNode>),
    );
    await waitFor(() => {
      expect(stitchAssetLifecycle.refCount(stitchId, 'proj-ui')).toBe(1);
      expect(mountedVideo.container.querySelector('video')?.getAttribute('src')).toMatch(/^blob:/);
    });
    expect(stitchAssetLifecycle.releaseUnreferencedLegacyUrls('proj-ui', new Set())).toBe(0);
    mountedVideo.unmount();
    await waitFor(() => expect(stitchAssetLifecycle.refCount(stitchId, 'proj-ui')).toBe(0));

    const imgDownloadNode = makeCanvasNode('n-img-dl', 'download', 0, 0);
    imgDownloadNode.data.status = 'success';
    imgDownloadNode.data.result = { type: 'image', mediaId: imageId, projectId: 'proj-ui', previewUrl: '' };

    const mountedImage = render(
      React.createElement(WorkflowNode, {
        id: imgDownloadNode.id,
        data: imgDownloadNode.data,
        selected: false,
      } as ComponentProps<typeof WorkflowNode>),
    );
    await waitFor(() => {
      expect(imageAssetLifecycle.refCount(imageId, 'proj-ui')).toBeGreaterThanOrEqual(1);
      expect(mountedImage.container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
    });
    expect(imageAssetLifecycle.releaseUnreferencedLegacyUrls('proj-ui', new Set())).toBe(0);
    mountedImage.unmount();
    await waitFor(() => expect(imageAssetLifecycle.refCount(imageId, 'proj-ui')).toBe(0));
  });

  it('always closes opened IndexedDB handles in projectFolderSync save/get/clear', async () => {
    let openCount = 0;
    let closeCount = 0;
    const origOpen = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementation((name: string, version?: number) => {
      const req = origOpen(name, version);
      req.addEventListener('success', () => {
        openCount += 1;
        const db = req.result;
        const origClose = db.close.bind(db);
        db.close = () => {
          closeCount += 1;
          origClose();
        };
      });
      return req;
    });

    const fakeHandle = { kind: 'directory', name: 'FilmFolder' } as unknown as FileSystemDirectoryHandleLike;
    await saveProjectDirectoryHandle('proj-close', fakeHandle);
    await clearProjectDirectoryHandle('proj-close');
    expect(await getProjectDirectoryHandle('proj-close')).toBeNull();

    expect(openCount).toBe(3);
    expect(closeCount).toBe(3);
  });
});
