import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return store.size;
      },
      clear() {
        store.clear();
      },
      getItem(k: string) {
        return store.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        store.set(String(k), String(v));
      },
      removeItem(k: string) {
        store.delete(k);
      },
      key(i: number) {
        return Array.from(store.keys())[i] ?? null;
      },
    } satisfies Storage,
  });
}
import {
  downloadFileName,
  registerProjectFolderMediaSaver,
  sanitizePathSegment,
  saveMediaToDisk,
} from '../../src/ui/studio/mediaDownload';
import {
  activateProjectFolderMediaSaver,
  clearProjectDirectoryHandle,
  loadProjectFromDirectoryForHandoff,
  saveProjectDirectoryHandle,
  syncProjectToDirectory,
  type FileSystemDirectoryHandleLike,
  type FileSystemFileHandleLike,
} from '../../src/ui/studio/projectFolderSync';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { portsForKind } from '../../src/ui/studio/ports';
import { validateGraph, type NodeSpecForValidation } from '../../src/runtime/GraphValidator';
import { WorkflowRuntime } from '../../src/runtime/WorkflowRuntime';
import { VideoConcatExecutor } from '../../src/runtime/executors/VideoConcatExecutor';
import { VideoInputExecutor } from '../../src/runtime/executors/VideoInputExecutor';
import { isStitchArtifact, saveStitchArtifact } from '../../src/runtime/stitch/StitchArtifactStore';
import { readFilmBible, updateFilmBible } from '../../src/agent/filmBible';
import { setMediaBlob } from '../../src/ui/studio/mediaStorage';

interface MemoryDirState {
  dirs: Map<string, MemoryDirState>;
  files: Map<string, Blob>;
}

function createMemoryDirectoryHandle(name = 'Tap_01_Hanh_Dong'): FileSystemDirectoryHandleLike & {
  _state: MemoryDirState;
} {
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
            async write(data: Blob | Uint8Array | string) {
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

const ACC_A_PROJECT = '11111111-1111-4111-8111-111111111111';
const ACC_B_PROJECT = '22222222-2222-4222-8222-222222222222';
const VID_S1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const VID_S2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const IMG_KF3 = 'bbbbbbbb-0000-4000-8000-000000000003';
const VID_S3_ACC_B = 'cccccccc-0000-4000-8000-000000000003';

function toValidationSpecs(nodes: FlowNode[]): NodeSpecForValidation[] {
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

describe('Project Folder Storage & Cross-Account Google Handoff', () => {
  beforeEach(() => {
    localStorage.clear();
    registerProjectFolderMediaSaver(null);
  });

  afterEach(async () => {
    registerProjectFolderMediaSaver(null);
    await clearProjectDirectoryHandle(ACC_A_PROJECT);
    await clearProjectDirectoryHandle(ACC_B_PROJECT);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sanitizes Windows reserved names, organizes Downloads fallback subfolders, and writes directly to Project Folder when attached', async () => {
    expect(sanitizePathSegment('CON')).toBe('_CON');
    expect(sanitizePathSegment('nul.txt')).toBe('_nul.txt');
    expect(sanitizePathSegment('Tap 01: Hanh Dong?.')).toBe('Tap 01_ Hanh Dong_');
    expect(downloadFileName({ base: 'clip', type: 'video' })).toBe('clip.mp4');
    expect(
      downloadFileName({
        base: 'scene_01',
        type: 'video',
        subfolder: 'FlowGraph/../Tap 01/scenes',
      }),
    ).toBe('FlowGraph/Tap 01/scenes/scene_01.mp4');

    // Fallback: organized subfolder inside Chrome Downloads when no folder handle is bound
    const downloadCalls: Array<{ filename: string; url: string }> = [];
    const mockDownloadsApi = {
      download: vi.fn(async (opts: { url: string; filename: string }) => {
        downloadCalls.push({ url: opts.url, filename: opts.filename });
        return 42;
      }),
      search: vi.fn(async () => [{ id: 42, state: 'complete', filename: downloadCalls.at(-1)?.filename }]),
    };

    const fallbackRes = await saveMediaToDisk(
      {
        url: 'https://example.test/scene1.mp4',
        filename: 'scene_01.mp4',
        projectName: 'Phim Hành Động: Tập 1',
        category: 'scenes',
      },
      mockDownloadsApi,
      5,
    );
    expect(fallbackRes.ok).toBe(true);
    expect(downloadCalls[0]?.filename).toBe('FlowGraph/Phim Hành Động_ Tập 1/scenes/scene_01.mp4');

    // Bound Project Folder: writes directly to <Folder>/scenes/scene_01.mp4 without calling chrome.downloads
    const memDir = createMemoryDirectoryHandle('Phim_Hanh_Dong');
    await saveProjectDirectoryHandle(ACC_A_PROJECT, memDir);
    activateProjectFolderMediaSaver();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], { type: 'video/mp4' }))),
    );

    const directRes = await saveMediaToDisk(
      {
        url: 'blob:local-clip-1',
        filename: 'scene_01.mp4',
        projectId: ACC_A_PROJECT,
        projectName: 'Phim Hành Động',
        category: 'scenes',
      },
      mockDownloadsApi,
      5,
    );
    expect(directRes).toEqual({
      ok: true,
      downloadId: 1,
      filename: 'Phim_Hanh_Dong/scenes/scene_01.mp4',
      target: 'project-folder',
    });
    expect(mockDownloadsApi.download).toHaveBeenCalledTimes(1);
    const savedFile = await memDir._state.dirs.get('scenes')?.files.get('scene_01.mp4');
    expect(savedFile?.size).toBe(8);
  });

  it('syncs Project Folder cleanly and continues a 3-scene workflow on Google Account B with 0 credits wasted on completed scenes', async () => {
    // Prepare Film Bible + Character portrait on Account A
    updateFilmBible(ACC_A_PROJECT, {
      section: 'project',
      expectedRevision: 0,
      fields: { title: 'Đêm Mưa Sài Gòn', genre: 'Hành động', aspectRatio: '16:9' },
    });
    const charLocalId = 'local-char-minh-a';
    await setMediaBlob(charLocalId, 'data:image/png;base64,iVBORw0KGgo=');
    updateFilmBible(ACC_A_PROJECT, {
      section: 'characters',
      expectedRevision: 1,
      id: 'char_minh',
      fields: { name: 'Minh', description: 'Áo khoác gió đen', referenceMediaId: charLocalId },
    });

    // Build 3-scene workflow on Account A:
    // - Scene 1 & Scene 2: rendered MP4s complete
    // - Scene 3: Keyframe T2I done (PNG ready), Video I2V pending/not rendered yet
    // - Timeline VideoConcat joins [Scene 1, Scene 2, Scene 3]
    const n1Prompt = node('p1', 'prompt', 0, 0, {
      title: 'Prompt Cảnh 1',
      status: 'success',
      config: { prompt: 'Wide night street rain' },
    });
    const n1Video = node('s1', 't2v', 250, 0, {
      title: 'Cảnh 1 Mở Đầu',
      status: 'success',
      config: { prompt: 'Wide night street rain', signedPreviewUrl: 'https://secret.signed/leak-token' },
      result: {
        type: 'video',
        mediaId: VID_S1,
        projectId: ACC_A_PROJECT,
        previewUrl: 'https://secret.signed/video1?token=abc',
        mimeType: 'video/mp4',
      },
    });
    const n2Prompt = node('p2', 'prompt', 0, 180, {
      title: 'Prompt Cảnh 2',
      status: 'success',
      config: { prompt: 'Close up character' },
    });
    const n2Kf = node('kf2', 't2i', 200, 180, {
      title: 'Keyframe Cảnh 2',
      status: 'success',
      config: { prompt: 'Portrait of Minh' },
      result: { type: 'image', mediaId: 'kf2-acc-a', projectId: ACC_A_PROJECT, previewUrl: '', mimeType: 'image/png' },
    });
    const n2Video = node('s2', 'i2v', 420, 180, {
      title: 'Cảnh 2 Cận Cảnh',
      status: 'success',
      config: { prompt: 'Minh turns around' },
      result: { type: 'video', mediaId: VID_S2, projectId: ACC_A_PROJECT, previewUrl: '', mimeType: 'video/mp4' },
    });
    const n3Prompt = node('p3', 'prompt', 0, 360, {
      title: 'Prompt Cảnh 3',
      status: 'success',
      config: { prompt: 'Rooftop jump' },
    });
    const n3Kf = node('kf3', 't2i', 200, 360, {
      title: 'Keyframe Cảnh 3',
      status: 'success',
      config: { prompt: 'Minh on rooftop edge' },
      result: { type: 'image', mediaId: IMG_KF3, projectId: ACC_A_PROJECT, previewUrl: '', mimeType: 'image/png' },
    });
    const n3Video = node('s3', 'i2v', 420, 360, {
      title: 'Cảnh 3 Cao Trào',
      status: 'idle',
      config: { prompt: 'Minh leaps across rooftop', model: 'Veo 3.1 - Fast', aspectRatio: '16:9', durationSeconds: '8' },
    });
    const concatNode = node('concat', 'videoConcat', 760, 180, {
      title: 'Ghép Phim Master',
      status: 'idle',
      config: { outputFormat: 'mp4', fps: '24', transition: 'cut' },
    });

    const nodes = [n1Prompt, n1Video, n2Prompt, n2Kf, n2Video, n3Prompt, n3Kf, n3Video, concatNode];
    const edges: FlowEdge[] = [
      { id: 'e-p1-s1', source: 'p1', sourceHandle: 'prompt', target: 's1', targetHandle: 'prompt' },
      { id: 'e-p2-kf2', source: 'p2', sourceHandle: 'prompt', target: 'kf2', targetHandle: 'prompt' },
      { id: 'e-kf2-s2', source: 'kf2', sourceHandle: 'image', target: 's2', targetHandle: 'image' },
      { id: 'e-p2-s2', source: 'p2', sourceHandle: 'prompt', target: 's2', targetHandle: 'prompt' },
      { id: 'e-p3-kf3', source: 'p3', sourceHandle: 'prompt', target: 'kf3', targetHandle: 'prompt' },
      { id: 'e-kf3-s3', source: 'kf3', sourceHandle: 'image', target: 's3', targetHandle: 'image' },
      { id: 'e-p3-s3', source: 'p3', sourceHandle: 'prompt', target: 's3', targetHandle: 'prompt' },
      { id: 'e-s1-c', source: 's1', sourceHandle: 'video', target: 'concat', targetHandle: 'videos' },
      { id: 'e-s2-c', source: 's2', sourceHandle: 'video', target: 'concat', targetHandle: 'videos' },
      { id: 'e-s3-c', source: 's3', sourceHandle: 'video', target: 'concat', targetHandle: 'videos' },
    ];

    const folder = createMemoryDirectoryHandle('Dem_Mua_Sai_Gon');
    const mp4Clip1 = new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 1, 2])], { type: 'video/mp4' });
    const mp4Clip2 = new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 3, 4])], { type: 'video/mp4' });
    const pngBytes = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 5, 6])], { type: 'image/png' });

    const syncRes = await syncProjectToDirectory(
      folder,
      {
        projectId: ACC_A_PROJECT,
        projectName: 'Đêm Mưa Sài Gòn (Acc A)',
        workflowId: 'main',
        workflowName: 'Đêm Mưa Sài Gòn',
        nodes,
        edges,
      },
      {
        resolveMediaBlob: async ({ node: n }) => {
          if (n.id === 's1') return { blob: mp4Clip1, duration: 4, width: 1280, height: 720 };
          if (n.id === 's2') return { blob: mp4Clip2, duration: 5, width: 1280, height: 720 };
          if (n.id === 'kf2' || n.id === 'kf3') return { blob: pngBytes };
          return null;
        },
      },
    );

    expect(syncRes.videosSaved).toBe(2);
    expect(syncRes.imagesSaved).toBe(2);
    expect(syncRes.charactersSaved).toBe(1);

    // Ensure zero secrets / signed URLs leaked into project.flowgraph.json
    const manifestText = await (await folder._state.files.get('project.flowgraph.json')!.text());
    expect(manifestText).not.toContain('secret.signed');
    expect(manifestText).not.toContain('leak-token');
    expect(manifestText).not.toContain('runReceipt');

    // Now switch to Google Account B (brand new Project ID) and restore from Project Folder!
    const handoff = await loadProjectFromDirectoryForHandoff(folder, ACC_B_PROJECT, {
      targetProjectName: 'Đêm Mưa Sài Gòn (Acc B)',
      probeVideoMetadata: async () => ({ duration: 4, width: 1280, height: 720 }),
    });

    expect(handoff.frozenVideoCount).toBe(2);
    expect(handoff.stagedImageCount).toBe(2);
    expect(handoff.characterReuploads).toHaveLength(1);
    expect(handoff.characterReuploads[0]?.name).toBe('Minh');

    const migratedBible = readFilmBible(ACC_B_PROJECT);
    expect(migratedBible.project.title).toBe('Đêm Mưa Sài Gòn');
    expect(migratedBible.characters[0]?.referenceMediaId).toMatch(/^local-char-/);

    const byId = new Map(handoff.nodes.map((n) => [n.id, n]));
    expect(byId.get('s1')?.data.kind).toBe('videoInput');
    expect(isStitchArtifact(byId.get('s1')?.data.config.mediaId)).toBe(true);
    expect(byId.get('s2')?.data.kind).toBe('videoInput');
    expect(byId.get('kf3')?.data.kind).toBe('imageInput');
    expect(byId.get('kf3')?.data.config.localOnly).toBeUndefined(); // Still feeds unrendered Scene 3!
    expect(byId.get('kf2')?.data.config.localOnly).toBe('true'); // Scene 2 already frozen -> skips upload!

    // Graph must validate 100% cleanly on Account B without INVALID_EDGE_HANDLE or PROJECT_ISOLATION
    const validation = validateGraph(toValidationSpecs(handoff.nodes), handoff.edges, {
      activeProject: { projectId: ACC_B_PROJECT },
    });
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    // Execute full workflow on Account B:
    // Verify 0 credit waste: uploadImage only called once (for kf3), generate only called once (for s3),
    // and VideoConcat receives [s1_acc_a_bytes, s2_acc_a_bytes, s3_acc_b_generated].
    const generateCalls: Array<{ kind: string; projectId: string; prompt?: string }> = [];
    const uploadCalls: Array<{ projectId: string; fileName?: string }> = [];
    const concatReceivedSources: string[] = [];

    const mockAdapter = {
      uploadImage: vi.fn(async (req: { projectId: string; fileName?: string }) => {
        uploadCalls.push({ projectId: req.projectId, fileName: req.fileName });
        return { mediaId: 'uploaded-kf3-on-acc-b', projectId: req.projectId, type: 'IMAGE' as const };
      }),
      generate: vi.fn(async (req: { kind: string; projectId: string; prompt?: string }) => {
        generateCalls.push({ kind: req.kind, projectId: req.projectId, prompt: req.prompt });
        return {
          mediaId: VID_S3_ACC_B,
          projectId: req.projectId,
          type: 'VIDEO' as const,
          completedViaUi: true,
          previewUrl: 'https://flow-content.google/video/s3-b',
        };
      }),
      pollUntilComplete: vi.fn(async () => ({
        status: 'SUCCESSFUL',
        media: { mediaId: VID_S3_ACC_B, projectId: ACC_B_PROJECT, type: 'VIDEO', previewUrl: 'https://flow-content.google/video/s3-b' },
      })),
      waitForMedia: vi.fn(async () => ({
        status: 'SUCCESSFUL',
        media: { mediaId: VID_S3_ACC_B, projectId: ACC_B_PROJECT, type: 'VIDEO', previewUrl: 'https://flow-content.google/video/s3-b' },
      })),
      resolvePreviewUrl: vi.fn(async () => 'https://flow-content.google/video/s3-b'),
      downloadMedia: vi.fn(),
      cancel: vi.fn(),
    };

    const customConcat = new VideoConcatExecutor({
      adapter: mockAdapter as unknown as NonNullable<ConstructorParameters<typeof VideoConcatExecutor>[0]>['adapter'],
      browserStitch: vi.fn(async (sources: string[]) => {
        concatReceivedSources.push(...sources);
        return {
          blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/mp4' }),
          duration: 17,
          width: 1280,
          height: 720,
        };
      }),
    });

    const rt = new WorkflowRuntime(mockAdapter as unknown as ConstructorParameters<typeof WorkflowRuntime>[0]);
    (rt as unknown as { executors: Map<string, unknown> }).executors.set('videoConcat', customConcat);

    const events: Array<{ type: string; state?: string; nodeId?: string }> = [];
    await rt.run(
      toValidationSpecs(handoff.nodes),
      handoff.edges,
      {
        workflowId: 'main',
        activeProject: { projectId: ACC_B_PROJECT, projectName: 'Acc B', selectedAt: new Date().toISOString() },
        account: { state: 'CONNECTED' },
        flow: { state: 'READY', projectId: ACC_B_PROJECT },
      },
      (ev) => {
        if (ev.type === 'node' || ev.type === 'run') events.push(ev);
      },
    );

    expect(uploadCalls).toHaveLength(1);
    expect(uploadCalls[0]?.projectId).toBe(ACC_B_PROJECT);
    expect(generateCalls).toHaveLength(1);
    expect(generateCalls[0]?.projectId).toBe(ACC_B_PROJECT);
    expect(concatReceivedSources).toHaveLength(3);
    expect(events.some((e) => e.type === 'node' && e.nodeId === 'concat' && e.state === 'success')).toBe(true);
    expect(events.some((e) => e.type === 'run' && e.state === 'success')).toBe(true);

    // Direct VideoInputExecutor stitch-idb check passes standalone as well
    const stId = await saveStitchArtifact(ACC_B_PROJECT, { blob: mp4Clip1, duration: 4, width: 1280, height: 720 });
    const vIn = new VideoInputExecutor();
    const vOut = await vIn.execute({
      runId: 'test-run',
      nodeId: 'test-vin',
      config: { mediaId: stId, projectId: ACC_B_PROJECT, mediaType: 'VIDEO' },
      inputs: {},
      context: {
        activeProject: { projectId: ACC_B_PROJECT },
        throwIfAborted: () => {},
        signal: new AbortController().signal,
      } as never,
    });
    expect(vOut.result?.mediaId).toBe(stId);
    expect(vOut.result?.previewUrl).toMatch(/^blob:/);
  });
});
