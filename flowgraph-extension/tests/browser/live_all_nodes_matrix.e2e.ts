/**
 * Live All Nodes Matrix E2E Test Suite (3 Layers: A. Đơn node, B. Flow ngắn, C. Lỗi / biên).
 * Runs inside FlowGraph Studio against signed-in Google Flow session with real credits.
 */
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { buildExecutors } from '../../src/runtime/executors';
import { PollManager } from '../../src/runtime/PollManager';
import { mediaValue, textValue, type RuntimeValue, type RuntimeMediaRef } from '../../src/runtime/RuntimeValue';
import type { NodeExecutor } from '../../src/engine/execution/NodeExecutor';
import type { AccountStatus, FlowStatus } from '../../src/shared/bridge';
import { setMediaBlob } from '../../src/ui/studio/mediaStorage';
import { hydrateSecrets } from '../../src/shared/secretStore';

export interface TestCaseResult {
  layer: 'A' | 'B' | 'C';
  group: string;
  kind: string;
  title: string;
  ok: boolean;
  mediaId?: string;
  mediaType?: string;
  previewUrl?: string;
  textOutput?: string;
  error?: string;
  code?: string;
  reason?: string;
  ms: number;
  _rawOutputs?: Record<string, any>;
}

export interface MatrixProgress {
  layer: string;
  current: string;
  passed: number;
  failed: number;
  total: number;
}

declare global {
  interface Window {
    __liveAllNodesMatrix?: {
      run: (opts?: {
        mode?: 'full' | 'comprehensive' | 'zero-credit' | 'part1' | 'part2';
        zeroCreditOnly?: boolean;
        seedVideoIds?: [string, string];
        onProgress?: (p: MatrixProgress) => void;
      }) => Promise<{
        projectId: string;
        results: TestCaseResult[];
        outputs: Record<string, any>;
        summary: {
          total: number;
          passed: number;
          failed: number;
          creditNodesExercised: string[];
        };
      }>;
    };
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function readGate(): Promise<{ account: any; flow: any; projectId?: string }> {
  const account = JSON.parse(localStorage.getItem('flowgraph.accountStatus') || 'null');
  const flow = JSON.parse(localStorage.getItem('flowgraph.flowStatus') || 'null');
  const active = JSON.parse(localStorage.getItem('flowgraph.activeProject') || 'null');
  return { account, flow, projectId: active?.projectId || flow?.projectId };
}

async function waitForReady(timeoutMs = 60_000): Promise<{ projectId: string; account: any; flow: any }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const gate = await readGate();
    const liveProject = gate.flow?.projectId || gate.projectId;
    if (
      gate.account?.state === 'CONNECTED' &&
      liveProject &&
      gate.flow?.state &&
      gate.flow.state !== 'DISCONNECTED' &&
      gate.flow.state !== 'ERROR'
    ) {
      localStorage.setItem(
        'flowgraph.activeProject',
        JSON.stringify({
          projectId: liveProject,
          projectName: gate.flow?.title || 'Live Matrix',
          selectedAt: new Date().toISOString(),
        }),
      );
      return { projectId: liveProject, account: gate.account, flow: gate.flow };
    }
    await sleep(1000);
  }
  const gate = await readGate();
  throw new Error(`Studio gate not ready: account=${gate.account?.state} flow=${gate.flow?.state} project=${gate.projectId || 'none'}`);
}

function buildExecContext(kind: string, projectId: string, account: AccountStatus, flow: FlowStatus): ExecutionContext {
  return new ExecutionContext({
    runId: `matrix-${kind}-${Date.now()}`,
    workflowId: 'comprehensive-all-nodes-matrix',
    activeProject: {
      projectId,
      projectName: 'Live Credit Matrix',
      selectedAt: new Date().toISOString(),
    },
    account,
    flow,
    qualityMode: 'DRAFT',
    transportPreference: 'FLOW_UI',
  });
}

async function runNode(
  executors: ReadonlyMap<string, NodeExecutor>,
  layer: 'A' | 'B' | 'C',
  group: string,
  kind: string,
  title: string,
  projectId: string,
  account: AccountStatus,
  flow: FlowStatus,
  config: Record<string, any>,
  inputs: Record<string, RuntimeValue>,
): Promise<TestCaseResult> {
  const start = Date.now();
  const executor = executors.get(kind);
  if (!executor) {
    return {
      layer,
      group,
      kind,
      title,
      ok: false,
      error: `No executor registered for kind: ${kind}`,
      ms: 0,
    };
  }

  const ctx = buildExecContext(kind, projectId, account, flow);
  const nodeCtx = {
    nodeId: `node-${kind}`,
    runId: ctx.runId,
    inputs,
    config,
    context: ctx,
  };

  try {
    const validation = executor.validate(nodeCtx);
    if (validation && validation.valid === false) {
      return {
        layer,
        group,
        kind,
        title,
        ok: false,
        error: (validation.errors || []).join('; ') || 'Validation failed',
        code: 'VALIDATION_FAILED',
        ms: Date.now() - start,
      };
    }

    const out = await executor.execute(nodeCtx);
    let mediaId: string | undefined;
    let mediaType: string | undefined;
    let previewUrl: string | undefined;
    let textOut: string | undefined;

    // Check outputs
    if (out.outputs) {
      for (const val of Object.values(out.outputs)) {
        if (!val) continue;
        if (Array.isArray(val)) {
          const first = val.find((item) => item?.value?.mediaId);
          if (first?.value?.mediaId) {
            mediaId = first.value.mediaId;
            mediaType = first.value.type || 'IMAGE';
            previewUrl = first.value.previewUrl;
            break;
          }
          continue;
        }
        if (val.type === 'image' || val.type === 'video' || val.type === 'media') {
          const m = val.value as any;
          if (m?.mediaId) {
            mediaId = m.mediaId;
            mediaType = m.type || (val.type === 'video' ? 'VIDEO' : 'IMAGE');
            previewUrl = m.previewUrl;
            break;
          }
        } else if (val.type === 'text') {
          textOut = String(val.value);
        } else if (val.type === 'file') {
          textOut = String(val.value);
        }
      }
    }

    if (!mediaId && out.result && typeof out.result === 'object') {
      const resObj = out.result as any;
      if (resObj.mediaId) {
        mediaId = resObj.mediaId;
        mediaType = resObj.type?.toUpperCase();
        previewUrl = resObj.previewUrl;
      } else if (resObj.text) {
        textOut = String(resObj.text);
      }
    }

    return {
      layer,
      group,
      kind,
      title,
      ok: true,
      mediaId,
      mediaType,
      previewUrl,
      textOutput: textOut,
      ms: Date.now() - start,
      _rawOutputs: out.outputs,
    };
  } catch (err: any) {
    return {
      layer,
      group,
      kind,
      title,
      ok: false,
      error: err?.message || String(err),
      code: err?.code,
      reason: err?.reason,
      ms: Date.now() - start,
    };
  }
}

// Generate real 256x256 JPEG data URI for local upload test (avoids Flow rejecting 1x1 empty pixel)
function createRealSampleImageDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#1e3a8a');
    grad.addColorStop(0.5, '#0ea5e9');
    grad.addColorStop(1, '#f59e0b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(128, 128, 60, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas.toDataURL('image/jpeg', 0.92);
}

window.__liveAllNodesMatrix = {
  run: async (opts) => {
    const mode = opts?.mode ?? (opts?.zeroCreditOnly ? 'zero-credit' : 'full');
    const zeroCreditOnly = mode === 'zero-credit';
    const isComprehensive = mode === 'comprehensive';
    const runLayerA = mode !== 'part2';
    const runStoryboardInPart2 = mode === 'part2';
    const runLayerB = mode !== 'part1' && !isComprehensive;
    const runLayerC = mode !== 'part1';
    const runLayerBC = runLayerB || runLayerC;
    const seedVideoIds = opts?.seedVideoIds ?? [
      '3bb94fca-4c7a-4a73-a89e-ce16012fd940',
      '5f69ced3-65ff-4988-9d55-b5e6435081d4',
    ];
    const { projectId, account, flow } = await waitForReady();
    await hydrateSecrets();
    const adapter = new RealGoogleFlowAdapter();
    const poller = new PollManager(adapter);
    const executors = buildExecutors(adapter, poller);

    const results: TestCaseResult[] = [];
    const savedPart1 = mode === 'part2'
      ? JSON.parse(localStorage.getItem('flowgraph.matrixPart1Outputs') || '{}')
      : {};
    const outputs: Record<string, any> = { ...savedPart1 };
    const creditNodes: string[] = [];

    const reportItem = (r: TestCaseResult) => {
      const { _rawOutputs, ...clean } = r;
      void _rawOutputs;
      results.push(clean);
      if (clean.ok && clean.mediaId && !outputs[clean.kind]) {
        outputs[clean.kind] = {
          mediaId: clean.mediaId,
          type: clean.mediaType || 'MEDIA',
          previewUrl: clean.previewUrl,
        };
      }
      if (['t2i', 'imageUpscale', 't2v', 'i2v', 'extend', 'interpolation', 'reference', 'videoUpscale'].includes(clean.kind) && clean.ok) {
        creditNodes.push(clean.kind);
      }
      try {
        fetch('http://127.0.0.1:3085/progress', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(clean),
        }).catch(() => {});
      } catch {}
      (window as any).__liveAllNodesMatrixState = {
        running: true,
        done: false,
        results,
        outputs,
        last: clean,
      };
    };

    const BASE_PROMPT = `Cinematic photorealistic wooden cup on rustic desk, morning sunlight ray, 35mm photography ${Date.now()}`;

    // =========================================================================
    // LAYER A: TEST ĐƠN NODE (TẤT CẢ 19 NODE THEO CATALOG)
    // =========================================================================

    let enhancedPrompt = BASE_PROMPT;
    let secondLiveImageRef: RuntimeValue | null = null;
    if (runLayerA) {
    // 1. Nhóm Input
    // 1.1 Prompt
    reportItem(
      await runNode(
        executors,
        'A',
        '1. Input',
        'prompt',
        'Prompt Node: Output text từ config',
        projectId,
        account,
        flow,
        { prompt: BASE_PROMPT },
        {},
      ),
    );

    // 2. Nhóm AI / Enhance
    // 2.1 Gemini Enhance
    const geminiRes = await runNode(
      executors,
      'A',
      '2. AI / Enhance',
      'gemini',
      'Gemini Enhance: AI Gateway prompt enhancement',
      projectId,
      account,
      flow,
      { style: 'CINEMATIC' },
      { prompt: textValue(BASE_PROMPT) },
    );
    reportItem(geminiRes);
    if (geminiRes.ok && geminiRes.textOutput) enhancedPrompt = geminiRes.textOutput;

    // 3. Nhóm Image
    // 3.1 Text to Image (Real Credit)
    const t2iRes = await runNode(
      executors,
      'A',
      '3. Image',
      't2i',
      'Text to Image: Sinh ảnh thật từ Google Flow (Narwhal)',
      projectId,
      account,
      flow,
      {
        usageKey: 'NARWHAL',
        aspectRatio: '16:9',
        batchCount: '1',
        serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      },
      { prompt: textValue(enhancedPrompt) },
    );
    reportItem(t2iRes);

    // 3.1b Text to Image Batch x2 + Image Collection Select (Comprehensive mode)
    let batchImagesCollection: any = null;
    if (isComprehensive && !zeroCreditOnly) {
      const t2iBatchRes = await runNode(
        executors,
        'A',
        '3. Image',
        't2i',
        'Text to Image Batch x2: Sinh 2 ảnh thật và kiểm tra collection',
        projectId,
        account,
        flow,
        {
          usageKey: 'NARWHAL',
          aspectRatio: '16:9',
          batchCount: '2',
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        { prompt: textValue(`Minimalist glass teapot pouring amber tea on stone table, soft daylight, 35mm ${Date.now()}`) },
      );
      batchImagesCollection = Array.isArray(t2iBatchRes._rawOutputs?.images)
        ? t2iBatchRes._rawOutputs.images
        : null;
      if (t2iBatchRes.ok && (!batchImagesCollection || batchImagesCollection.length < 2)) {
        reportItem({
          ...t2iBatchRes,
          ok: false,
          error: `Batch x2 expected >= 2 images, got ${batchImagesCollection?.length ?? 0}`,
        });
      } else {
        reportItem(t2iBatchRes);
      }

      if (batchImagesCollection && batchImagesCollection.length >= 2) {
        const selectRes = await runNode(
          executors,
          'A',
          '5. Utility & Character',
          'imageSelect',
          'Image Select Node (Batch x2): Chọn ảnh thứ 2 (index=1)',
          projectId,
          account,
          flow,
          { index: '1' },
          { images: batchImagesCollection },
        );
        reportItem(selectRes);
        if (selectRes.ok && selectRes._rawOutputs?.image) {
          secondLiveImageRef = selectRes._rawOutputs.image;
        }
      }
    }
    }

    const liveImageRef = outputs.t2i
      ? mediaValue({
          type: 'IMAGE',
          provider: 'GOOGLE_FLOW',
          mediaId: outputs.t2i.mediaId,
          projectId,
          previewUrl: outputs.t2i.previewUrl,
        })
      : null;

    if (runLayerA) {
    // 1.2 Image Input (Nhóm 1 - kiểm tra với ảnh thật vừa tạo)
    if (liveImageRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '1. Input',
          'imageInput',
          'Image Input Node: Đọc & xác thực IMAGE MediaRef',
          projectId,
          account,
          flow,
          {
            mediaId: outputs.t2i.mediaId,
            mediaType: 'IMAGE',
            projectId,
          },
          {},
        ),
      );
    } else {
      reportItem({
        layer: 'A',
        group: '1. Input',
        kind: 'imageInput',
        title: 'Image Input Node',
        ok: false,
        error: 'Skipped: t2i chưa tạo được image MediaRef',
        ms: 0,
      });
    }

    // 3.2 Image Upscale (Real Credit)
    if (liveImageRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '3. Image',
          'imageUpscale',
          'Image Upscale: 2K Image Upsampling',
          projectId,
          account,
          flow,
          {
            targetResolution: '2K',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { image: liveImageRef },
        ),
      );
    } else {
      reportItem({
        layer: 'A',
        group: '3. Image',
        kind: 'imageUpscale',
        title: 'Image Upscale',
        ok: false,
        error: 'Skipped: t2i image unavailable',
        ms: 0,
      });
    }

    // 3.3 Storyboard 9-Grid (run in part2 when splitting runs to stay within 600s foreground limit)
    if (mode !== 'part1') {
      if (liveImageRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '3. Image',
            'storyboardSplit',
            'Storyboard 9-Grid Splitter: Cắt 9 frame và upload',
            projectId,
            account,
            flow,
            { gridFormat: '3x3', cleanBorders: true },
            { image: liveImageRef },
          ),
        );
      } else {
        reportItem({
          layer: 'A',
          group: '3. Image',
          kind: 'storyboardSplit',
          title: 'Storyboard 9-Grid Splitter',
          ok: false,
          error: 'Skipped: t2i image unavailable',
          ms: 0,
        });
      }
    }
    // 3.4 Image Watermark Remove (0 credit)
    if (isComprehensive && liveImageRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '3. Image',
          'imageWatermarkRemove',
          'Image Watermark Remove (Local 0 cr): Xử lý ảnh cục bộ',
          projectId,
          account,
          flow,
          { processing: 'Local', preserveOriginal: 'true' },
          { image: liveImageRef },
        ),
      );
    }
    }

    // 4. Nhóm Video
    let t2vRes: TestCaseResult | null = null;
    let i2vRes: TestCaseResult | null = null;
    if (runLayerA && !zeroCreditOnly) {
      // 4.1 Text to Video (Real Credit)
      t2vRes = await runNode(
        executors,
        'A',
        '4. Video',
        't2v',
        'Text to Video: Sinh video từ prompt (Omni Flash 720p)',
        projectId,
        account,
        flow,
        {
          usageKey: 'OMNI_FLASH',
          aspectRatio: '16:9 (Landscape)',
          resolution: '720p',
          durationSeconds: 4,
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        { prompt: textValue(enhancedPrompt) },
      );
      reportItem(t2vRes);

      // 4.2 Image to Video (Real Credit)
      if (liveImageRef) {
        i2vRes = await runNode(
          executors,
          'A',
          '4. Video',
          'i2v',
          'Image to Video: Sinh video từ ảnh tĩnh (Omni Flash)',
          projectId,
          account,
          flow,
          {
            usageKey: 'OMNI_FLASH',
            aspectRatio: '16:9',
            batchCount: '1',
            durationSeconds: 4,
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { prompt: textValue(enhancedPrompt), image: liveImageRef },
        );
        reportItem(i2vRes);
      } else {
        reportItem({
          layer: 'A',
          group: '4. Video',
          kind: 'i2v',
          title: 'Image to Video',
          ok: false,
          error: 'Skipped: t2i image unavailable',
          ms: 0,
        });
      }

      // 4.4 Start - End Frame (Interpolation - Real Credit)
      if (liveImageRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '4. Video',
            'interpolation',
            'Start - End Frame (Interpolation): Nối 2 frame thành video',
            projectId,
            account,
            flow,
            {
              usageKey: 'OMNI_FLASH',
              aspectRatio: '16:9',
              batchCount: '1',
              durationSeconds: 4,
              serviceTier: 'SERVICE_TIER_INTERMEDIATE',
            },
            {
              prompt: textValue('Smooth camera motion transition between frames'),
              startImage: liveImageRef,
              endImage: secondLiveImageRef || liveImageRef,
            },
          ),
        );
      } else {
        reportItem({
          layer: 'A',
          group: '4. Video',
          kind: 'interpolation',
          title: 'Start - End Frame',
          ok: false,
          error: 'Skipped: live image unavailable',
          ms: 0,
        });
      }

      // 4.5 Reference Images Video (Real Credit)
      if (liveImageRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '4. Video',
            'reference',
            'Reference Images Video: Video tham chiếu phong cách',
            projectId,
            account,
            flow,
            {
              usageKey: 'OMNI_FLASH',
              aspectRatio: '16:9 (Landscape)',
              durationSeconds: 4,
              serviceTier: 'SERVICE_TIER_INTERMEDIATE',
            },
            { prompt: textValue(enhancedPrompt), references: liveImageRef },
          ),
        );
      } else {
        reportItem({
          layer: 'A',
          group: '4. Video',
          kind: 'reference',
          title: 'Reference Images Video',
          ok: false,
          error: 'Skipped: live image unavailable',
          ms: 0,
        });
      }
    }

    // Select the best available video output for downstream nodes (or seeded existing project videos in zero-credit retest)
    const fallbackVideoRef = zeroCreditOnly && seedVideoIds[0]
      ? mediaValue({
          type: 'VIDEO',
          provider: 'GOOGLE_FLOW',
          mediaId: seedVideoIds[0],
          projectId,
        })
      : null;
    const liveVideoRef = outputs.t2v || outputs.i2v || outputs.interpolation || outputs.reference
      ? mediaValue({
          type: 'VIDEO',
          provider: 'GOOGLE_FLOW',
          mediaId: (outputs.t2v || outputs.i2v || outputs.interpolation || outputs.reference).mediaId,
          projectId,
          previewUrl: (outputs.t2v || outputs.i2v || outputs.interpolation || outputs.reference).previewUrl,
        })
      : fallbackVideoRef;

    // 1.3 Video Input (Nhóm 1 - kiểm tra với video thật)
    if (runLayerA) {
    if (liveVideoRef) {
      const vidObj = liveVideoRef.value as RuntimeMediaRef;
      reportItem(
        await runNode(
          executors,
          'A',
          '1. Input',
          'videoInput',
          'Video Input Node: Đọc & xác thực VIDEO MediaRef',
          projectId,
          account,
          flow,
          {
            mediaId: vidObj.mediaId,
            mediaType: 'VIDEO',
            projectId,
          },
          {},
        ),
      );
    } else {
      reportItem({
        layer: 'A',
        group: '1. Input',
        kind: 'videoInput',
        title: 'Video Input Node',
        ok: false,
        error: 'Skipped: live video unavailable',
        ms: 0,
      });
    }

    // 4.3 Extend / Edit Video & 4.6 Video Upscale (skip in zeroCreditOnly)
    if (runLayerA && !zeroCreditOnly) {
      if (liveVideoRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '4. Video',
            'extend',
            'Extend / Edit Video: Mở rộng video tiếp nối',
            projectId,
            account,
            flow,
            {
              usageKey: 'VEO_FAST',
              mode: 'Extend Forward',
              aspectRatio: '16:9 (Landscape)',
              serviceTier: 'SERVICE_TIER_INTERMEDIATE',
            },
            { prompt: textValue('Continue seamless forward motion'), video: liveVideoRef },
          ),
        );
      } else {
        reportItem({
          layer: 'A',
          group: '4. Video',
          kind: 'extend',
          title: 'Extend / Edit Video',
          ok: false,
          error: 'Skipped: live video unavailable',
          ms: 0,
        });
      }

      // 4.6 Video Upscale (Real Credit / Migration Hold)
      if (liveVideoRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '4. Video',
            'videoUpscale',
            'Video Upscale: 1080p Video Upsampling',
            projectId,
            account,
            flow,
            {
              targetResolution: '1080p',
              serviceTier: 'SERVICE_TIER_INTERMEDIATE',
            },
            { video: liveVideoRef },
          ),
        );
      } else {
        reportItem({
          layer: 'A',
          group: '4. Video',
          kind: 'videoUpscale',
          title: 'Video Upscale',
          ok: false,
          error: 'Skipped: live video unavailable',
          ms: 0,
        });
      }
    }

    // 4.7 Video Last Frame
    if (liveVideoRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '4. Video',
          'videoLastFrame',
          'Video Last Frame: Trích xuất frame cuối video làm IMAGE',
          projectId,
          account,
          flow,
          {},
          { video: liveVideoRef },
        ),
      );
    } else {
      reportItem({
        layer: 'A',
        group: '4. Video',
        kind: 'videoLastFrame',
        title: 'Video Last Frame',
        ok: false,
        error: 'Skipped: live video unavailable',
        ms: 0,
      });
    }

    // 4.8 Stitch / Timeline (videoConcat)
    const stitchInputs =
      isComprehensive && outputs.t2v?.mediaId && outputs.i2v?.mediaId && outputs.t2v.mediaId !== outputs.i2v.mediaId
        ? [
            mediaValue({
              type: 'VIDEO',
              provider: 'GOOGLE_FLOW',
              mediaId: outputs.t2v.mediaId,
              projectId,
              previewUrl: outputs.t2v.previewUrl,
            }),
            mediaValue({
              type: 'VIDEO',
              provider: 'GOOGLE_FLOW',
              mediaId: outputs.i2v.mediaId,
              projectId,
              previewUrl: outputs.i2v.previewUrl,
            }),
          ]
        : liveVideoRef;
    if (liveVideoRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '4. Video',
          'videoConcat',
          Array.isArray(stitchInputs)
            ? 'Stitch / Timeline (2 clips): Nối 2 video thật thành WebM artifact'
            : 'Stitch / Timeline: Nối chuỗi video thành WebM artifact',
          projectId,
          account,
          flow,
          { fps: '24', transition: 'cut' },
          { video: stitchInputs as any },
        ),
      );
    } else {
      reportItem({
        layer: 'A',
        group: '4. Video',
        kind: 'videoConcat',
        title: 'Stitch / Timeline',
        ok: false,
        error: 'Skipped: live video unavailable',
        ms: 0,
      });
    }

    // 4.9 Video Watermark Remove (Local 0 credit)
    if (isComprehensive) {
      if (liveVideoRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '4. Video',
            'videoWatermarkRemove',
            'Video Watermark Remove (Local 0 cr): Xử lý watermark video FDnCNN',
            projectId,
            account,
            flow,
            { processing: 'Local', preserveOriginal: 'true' },
            { video: liveVideoRef },
          ),
        );
      } else {
        reportItem({
          layer: 'A',
          group: '4. Video',
          kind: 'videoWatermarkRemove',
          title: 'Video Watermark Remove',
          ok: false,
          error: 'Skipped: live video unavailable',
          ms: 0,
        });
      }
    }

    // 5. Utility (Character Creation has been retired).
    // 5.2 Upload Image
    const localMediaKey = `local-test-${Date.now()}`;
    await setMediaBlob(localMediaKey, createRealSampleImageDataUrl());
    reportItem(
      await runNode(
        executors,
        'A',
        '5. Utility & Character',
        'uploadImage',
        'Upload Image: Tải ảnh cục bộ lên Google Flow project',
        projectId,
        account,
        flow,
        { mediaId: localMediaKey },
        {},
      ),
    );

    // 5.3 Media Input
    if (liveImageRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '5. Utility & Character',
          'mediaInput',
          'Media Input: Định tuyến MediaRef tổng quát',
          projectId,
          account,
          flow,
          {
            mediaId: outputs.t2i.mediaId,
            mediaType: 'IMAGE',
            projectId,
          },
          {},
        ),
      );
    }

    // 5.4 Preview Node
    if (liveImageRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '5. Utility & Character',
          'preview',
          'Preview Node: Xác thực tính hiển thị của media',
          projectId,
          account,
          flow,
          {},
          { media: liveImageRef },
        ),
      );
    }

    // 5.5 Download Node
    const downloadSourceRef = isComprehensive && (outputs.videoConcat || outputs.videoLastFrame)
      ? mediaValue({
          type: (outputs.videoConcat ? 'VIDEO' : 'IMAGE') as 'VIDEO' | 'IMAGE',
          provider: 'GOOGLE_FLOW',
          mediaId: (outputs.videoConcat || outputs.videoLastFrame).mediaId,
          projectId,
          previewUrl: (outputs.videoConcat || outputs.videoLastFrame).previewUrl,
        })
      : liveImageRef;
    if (downloadSourceRef) {
      reportItem(
        await runNode(
          executors,
          'A',
          '5. Utility & Character',
          'download',
          isComprehensive
            ? 'Download Node (Real Chrome Download): Tải xuống file thực tế'
            : 'Download Node: Xác nhận action tải xuống của provider',
          projectId,
          account,
          flow,
          isComprehensive
            ? { autoDownload: 'true', fileName: 'FlowGraph_Matrix_Verified' }
            : { autoDownload: false },
          { media: downloadSourceRef },
        ),
      );
    }

    // 5.6 Image Collection Select Node (if not already run in comprehensive batch)
    if (liveImageRef && !isComprehensive) {
      reportItem(
        await runNode(
          executors,
          'A',
          '5. Utility & Character',
          'imageSelect',
          'Image Select Node: Chọn ảnh từ bộ sưu tập',
          projectId,
          account,
          flow,
          { index: '0' },
          { images: [liveImageRef] as any },
        ),
      );
    }
    } // end if (runLayerA)

    if (mode === 'part1') {
      try {
        localStorage.setItem('flowgraph.matrixPart1Outputs', JSON.stringify(outputs));
      } catch {}
    }

    if (runStoryboardInPart2) {
      if (liveImageRef) {
        reportItem(
          await runNode(
            executors,
            'A',
            '3. Image',
            'storyboardSplit',
            'Storyboard 9-Grid Splitter: Cắt 9 frame và upload',
            projectId,
            account,
            flow,
            { gridFormat: '3x3', cleanBorders: true },
            { image: liveImageRef },
          ),
        );
      }
    }

    // =========================================================================
    // LAYER B: TEST FLOW NGẮN LIÊN HOÀN (PIPELINE E2E)
    // =========================================================================
    if (runLayerB) {

    // Flow B1: Prompt → Gemini Enhance → Text to Image
    const flowB1Prompt = await runNode(
      executors,
      'B',
      'Flow B1',
      'prompt',
      'B1.1: Prompt khởi tạo',
      projectId,
      account,
      flow,
      { prompt: 'Crystal lotus blooming on a frozen lake at twilight' },
      {},
    );
    reportItem(flowB1Prompt);

    const flowB1Gemini = await runNode(
      executors,
      'B',
      'Flow B1',
      'gemini',
      'B1.2: Gemini Enhance mở rộng prompt',
      projectId,
      account,
      flow,
      { style: 'FANTASY' },
      { prompt: textValue(flowB1Prompt.textOutput || '') },
    );
    reportItem(flowB1Gemini);

    const flowB1T2I = await runNode(
      executors,
      'B',
      'Flow B1',
      't2i',
      'B1.3: Text to Image sinh ảnh từ Gemini enhanced prompt',
      projectId,
      account,
      flow,
      {
        usageKey: 'NARWHAL',
        aspectRatio: '16:9',
        batchCount: '1',
        serviceTier: 'SERVICE_TIER_INTERMEDIATE',
      },
      { prompt: textValue(flowB1Gemini.textOutput || flowB1Prompt.textOutput || '') },
    );
    reportItem(flowB1T2I);

    if (!zeroCreditOnly) {
      // Flow B2: Image Input → Image to Video
      if (liveImageRef) {
        const flowB2ImageInput = await runNode(
          executors,
          'B',
          'Flow B2',
          'imageInput',
          'B2.1: Image Input nạp ảnh nguồn',
          projectId,
          account,
          flow,
          { mediaId: outputs.t2i.mediaId, mediaType: 'IMAGE', projectId },
          {},
        );
        reportItem(flowB2ImageInput);

        const flowB2I2V = await runNode(
          executors,
          'B',
          'Flow B2',
          'i2v',
          'B2.2: Image to Video chuyển động từ Image Input',
          projectId,
          account,
          flow,
          { usageKey: 'OMNI_FLASH', aspectRatio: '16:9', batchCount: '1', durationSeconds: 4 },
          { prompt: textValue('Subtle camera slow pan right'), image: liveImageRef },
        );
        reportItem(flowB2I2V);
      }

      // Flow B3: Prompt → Text to Video
      const flowB3Prompt = await runNode(
        executors,
        'B',
        'Flow B3',
        'prompt',
        'B3.1: Prompt khởi tạo cho T2V',
        projectId,
        account,
        flow,
        { prompt: 'Gentle raindrops falling into quiet puddle, ripples expanding, cinematic slow motion' },
        {},
      );
      reportItem(flowB3Prompt);

      const flowB3T2V = await runNode(
        executors,
        'B',
        'Flow B3',
        't2v',
        'B3.2: Text to Video trực tiếp từ prompt',
        projectId,
        account,
        flow,
        {
          usageKey: 'OMNI_FLASH',
          aspectRatio: '16:9 (Landscape)',
          resolution: '720p',
          durationSeconds: 4,
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        { prompt: textValue(flowB3Prompt.textOutput || '') },
      );
      reportItem(flowB3T2V);

      // Flow B4: Video Input → Extend/Edit Video
      if (liveVideoRef) {
        const flowB4VidInput = await runNode(
          executors,
          'B',
          'Flow B4',
          'videoInput',
          'B4.1: Video Input nạp video',
          projectId,
          account,
          flow,
          { mediaId: (liveVideoRef.value as any).mediaId, mediaType: 'VIDEO', projectId },
          {},
        );
        reportItem(flowB4VidInput);

        const flowB4Extend = await runNode(
          executors,
          'B',
          'Flow B4',
          'extend',
          'B4.2: Extend Video tiếp nối video input',
          projectId,
          account,
          flow,
          { usageKey: 'VEO_FAST', mode: 'Extend Forward', aspectRatio: '16:9 (Landscape)' },
          { prompt: textValue('Continuous cinematic movement'), video: liveVideoRef },
        );
        reportItem(flowB4Extend);
      }
    }

    // Flow B5: Videos → Stitch / Timeline (đa clip thật)
    const clipA = outputs.t2v
      ? mediaValue({
          type: 'VIDEO',
          provider: 'GOOGLE_FLOW',
          mediaId: outputs.t2v.mediaId,
          projectId,
          previewUrl: outputs.t2v.previewUrl,
        })
      : (zeroCreditOnly && seedVideoIds[0]
          ? mediaValue({ type: 'VIDEO', provider: 'GOOGLE_FLOW', mediaId: seedVideoIds[0], projectId })
          : liveVideoRef);
    const clipB = outputs.i2v
      ? mediaValue({
          type: 'VIDEO',
          provider: 'GOOGLE_FLOW',
          mediaId: outputs.i2v.mediaId,
          projectId,
          previewUrl: outputs.i2v.previewUrl,
        })
      : (zeroCreditOnly && seedVideoIds[1]
          ? mediaValue({ type: 'VIDEO', provider: 'GOOGLE_FLOW', mediaId: seedVideoIds[1], projectId })
          : liveVideoRef);
    if (clipA && clipB) {
      const flowB5Stitch = await runNode(
        executors,
        'B',
        'Flow B5',
        'videoConcat',
        'B5.1: Stitch Timeline ghép nối 2 clip video thật thành WebM',
        projectId,
        account,
        flow,
        { fps: '24', transition: 'cut' },
        { video: [clipA, clipB] as any },
      );
      reportItem(flowB5Stitch);
    }

    } // end if (runLayerB)

    // =========================================================================
    // LAYER C: TEST LỖI / BIÊN (VALIDATION, COMPATIBILITY, FAIL-CLOSED)
    // =========================================================================
    if (runLayerC) {

    // C1: Thiếu input bắt buộc (Prompt rỗng cho T2I) -> Bắt buộc VALIDATION_FAILED
    const c1Res = await runNode(
      executors,
      'C',
      'Boundary C1',
      't2i',
      'Test C1: T2I không có prompt (phải chặn ngay, 0 credit)',
      projectId,
      account,
      flow,
      { usageKey: 'NARWHAL' },
      {},
    );
    reportItem({
      ...c1Res,
      ok: !c1Res.ok && (c1Res.code === 'VALIDATION_FAILED' || c1Res.error?.includes('requires a prompt')),
      error: c1Res.ok ? 'FAIL: T2I cho phép chạy mà không có prompt' : `PASS [Blocked]: ${c1Res.error}`,
    });

    // C2: Sai loại input (Truyền VIDEO vào Image input của I2V)
    if (liveVideoRef) {
      const c2Res = await runNode(
        executors,
        'C',
        'Boundary C2',
        'i2v',
        'Test C2: Truyền VIDEO vào port Image của I2V (phải từ chối)',
        projectId,
        account,
        flow,
        { usageKey: 'OMNI_FLASH' },
        { prompt: textValue('Test mismatch'), image: liveVideoRef as any },
      );
      reportItem({
        ...c2Res,
        ok: !c2Res.ok && (c2Res.code === 'VALIDATION_FAILED' || c2Res.code === 'INVALID_INPUT' || c2Res.error?.includes('IMAGE')),
        error: c2Res.ok ? 'FAIL: I2V chấp nhận VIDEO input' : `PASS [Blocked]: ${c2Res.error}`,
      });
    }

    // C3: Lạc Project (Foreign Project Isolation) trên Image to Video
    if (liveImageRef) {
      const foreignImage = mediaValue({
        type: 'IMAGE',
        provider: 'GOOGLE_FLOW',
        mediaId: 'foreign-img-id',
        projectId: 'foreign-project-uuid-9999',
        previewUrl: '',
      });
      const c3Res = await runNode(
        executors,
        'C',
        'Boundary C3',
        'i2v',
        'Test C3: Ảnh từ foreign project đưa vào I2V (phải chặn PROJECT_ISOLATION)',
        projectId,
        account,
        flow,
        { usageKey: 'OMNI_FLASH' },
        { prompt: textValue('Foreign isolation test'), image: foreignImage },
      );
      reportItem({
        ...c3Res,
        ok: !c3Res.ok && (c3Res.code === 'PROJECT_ISOLATION' || c3Res.code === 'VALIDATION_FAILED' || /project|foreign/i.test(c3Res.error || '')),
        error: c3Res.ok ? 'FAIL: I2V chấp nhận ảnh foreign project' : `PASS [Blocked]: ${c3Res.error}`,
      });
    }

    // C4: Sai loại media trong Video Input (mediaType = "IMAGE" trong VideoInputExecutor)
    const c4Res = await runNode(
      executors,
      'C',
      'Boundary C4',
      'videoInput',
      'Test C4: Khai báo mediaType=IMAGE trong VideoInput (phải chặn)',
      projectId,
      account,
      flow,
      { mediaId: 'some-id', mediaType: 'IMAGE', projectId },
      {},
    );
    reportItem({
      ...c4Res,
      ok: !c4Res.ok && (c4Res.code === 'VALIDATION_FAILED' || c4Res.error?.includes('VIDEO')),
      error: c4Res.ok ? 'FAIL: VideoInput cho phép mediaType=IMAGE' : `PASS [Blocked]: ${c4Res.error}`,
    });

    // C5: Sai loại input trên Start-End Frame (Truyền VIDEO vào startImage của Interpolation)
    if (liveVideoRef && liveImageRef) {
      const c5Res = await runNode(
        executors,
        'C',
        'Boundary C5',
        'interpolation',
        'Test C5: Truyền VIDEO vào Start Image của Interpolation (phải từ chối)',
        projectId,
        account,
        flow,
        { usageKey: 'OMNI_FLASH' },
        { prompt: textValue('Mismatch test'), startImage: liveVideoRef as any, endImage: liveImageRef },
      );
      reportItem({
        ...c5Res,
        ok: !c5Res.ok && (c5Res.code === 'VALIDATION_FAILED' || c5Res.code === 'INVALID_INPUT' || /IMAGE/i.test(c5Res.error || '')),
        error: c5Res.ok ? 'FAIL: Interpolation chấp nhận VIDEO cho Start Image' : `PASS [Blocked]: ${c5Res.error}`,
      });
    }

    // C6: AI Gateway lỗi model / auth (kiểm tra message rõ ràng, không retry loop vô ích)
    const c6Res = await runNode(
      executors,
      'C',
      'Boundary C6',
      'gemini',
      'Test C6: AI Gateway model không hợp lệ / không có key (trả lỗi rõ ràng, 0 retry loop)',
      projectId,
      account,
      flow,
      { style: 'CINEMATIC', model: 'invalid-nonexistent-model-xyz' },
      { prompt: textValue('Test gateway error handling') },
    );
    reportItem({
      ...c6Res,
      ok: !c6Res.ok && Boolean(c6Res.error && c6Res.error.includes('AI Gateway')),
      error: c6Res.ok ? 'FAIL: Gateway không báo lỗi cho model không tồn tại' : `PASS [Error Handled]: ${c6Res.error}`,
    });

    // C7 (when zeroCreditOnly / video credits exhausted): verify prompt-warning-button maps cleanly to INSUFFICIENT_CREDITS without retry loop
    if (zeroCreditOnly) {
      const c7Res = await runNode(
        executors,
        'C',
        'Boundary C7',
        't2v',
        'Test C7: Kiểm chứng prompt-warning-button khi thiếu tín dụng (trả INSUFFICIENT_CREDITS, 0 retry)',
        projectId,
        account,
        flow,
        {
          usageKey: 'OMNI_FLASH',
          aspectRatio: '16:9 (Landscape)',
          resolution: '720p',
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        { prompt: textValue('Credit warning guard verification test') },
      );
      reportItem({
        ...c7Res,
        ok: !c7Res.ok && c7Res.code === 'INSUFFICIENT_CREDITS',
        error: c7Res.ok
          ? 'UNEXPECTED_PASS: Video generated (account still has credits!)'
          : c7Res.code === 'INSUFFICIENT_CREDITS'
            ? `PASS [INSUFFICIENT_CREDITS]: ${c7Res.error}`
            : `FAIL [code=${c7Res.code}]: ${c7Res.error}`,
      });
    }
    } // end if (runLayerC)

    const passedCount = results.filter((r) => r.ok).length;
    const failedCount = results.filter((r) => !r.ok).length;

    const payload = {
      projectId,
      results,
      outputs,
      summary: {
        total: results.length,
        passed: passedCount,
        failed: failedCount,
        creditNodesExercised: Array.from(new Set(creditNodes)),
      },
    };

    try {
      fetch('http://127.0.0.1:3085/done', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    } catch {}

    (window as any).__liveAllNodesMatrixState = {
      running: false,
      done: true,
      payload,
    };

    return payload;
  },
};
