/**
 * Live credit matrix — calls each credit-backed executor against the signed-in
 * Google Flow session from the Studio extension page.
 */
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { buildExecutors } from '../../src/runtime/executors';
import { PollManager } from '../../src/runtime/PollManager';
import { mediaValue, textValue, type RuntimeValue } from '../../src/runtime/RuntimeValue';
import type { NodeExecutor } from '../../src/engine/execution/NodeExecutor';
import type { AccountStatus, FlowStatus } from '../../src/shared/bridge';

type CaseResult = {
  kind: string;
  ok: boolean;
  mediaId?: string;
  mediaType?: string;
  previewUrl?: string;
  error?: string;
  code?: string;
  reason?: string;
  ms: number;
};

declare global {
  interface Window {
    __liveCreditMatrix?: {
      run: (opts?: { skipExpensiveVideo?: boolean }) => Promise<{
        projectId: string;
        results: CaseResult[];
        outputs: Record<string, { mediaId: string; type: string; previewUrl?: string }>;
      }>;
    };
  }
}

const PROMPT = `FlowGraph credit matrix ${Date.now()} — quiet ceramic cup on a wooden table, soft morning light, photorealistic, 35mm`;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function readGate(): Promise<{ account: any; flow: any; projectId?: string }> {
  const account = JSON.parse(localStorage.getItem('flowgraph.accountStatus') || 'null');
  const flow = JSON.parse(localStorage.getItem('flowgraph.flowStatus') || 'null');
  const active = JSON.parse(localStorage.getItem('flowgraph.activeProject') || 'null');
  return { account, flow, projectId: active?.projectId || flow?.projectId };
}

async function waitForReady(
  timeoutMs = 120_000,
): Promise<{ projectId: string; account: any; flow: any }> {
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
          projectName: gate.flow?.title || 'Live Credit Matrix',
          selectedAt: new Date().toISOString(),
        }),
      );
      return { projectId: liveProject, account: gate.account, flow: gate.flow };
    }
    await sleep(1500);
  }
  const gate = await readGate();
  throw new Error(
    `Studio gate not ready: account=${gate.account?.state} flow=${gate.flow?.state} project=${gate.projectId || 'none'}`,
  );
}

function extractMedia(
  outputs: Record<string, RuntimeValue> | undefined,
): { mediaId: string; type: string; previewUrl?: string } | null {
  if (!outputs) return null;
  for (const value of Object.values(outputs)) {
    if (!value || (value.type !== 'image' && value.type !== 'video' && value.type !== 'media'))
      continue;
    const v = value.value as { mediaId?: string; type?: string; previewUrl?: string };
    if (!v?.mediaId) continue;
    return {
      mediaId: v.mediaId,
      type: String(v.type || (value.type === 'video' ? 'VIDEO' : 'IMAGE')).toUpperCase(),
      previewUrl: v.previewUrl,
    };
  }
  return null;
}

function buildExecContext(
  kind: string,
  projectId: string,
  account: AccountStatus,
  flow: FlowStatus,
): ExecutionContext {
  return new ExecutionContext({
    runId: `live-run-${kind}`,
    workflowId: 'live-credit-matrix',
    activeProject: {
      projectId,
      projectName: 'Live Credit Matrix',
      selectedAt: new Date().toISOString(),
    },
    account,
    flow,
    qualityMode: 'DRAFT',
    // Live account currently rejects batchexecute; exercise the Flow UI path
    // that Studio already recommends for UNUSUAL_ACTIVITY / ogiZ0b [5].
    transportPreference: 'FLOW_UI',
  });
}

async function execCase(
  executors: ReadonlyMap<string, NodeExecutor>,
  kind: string,
  projectId: string,
  account: AccountStatus,
  flow: FlowStatus,
  config: Record<string, string>,
  inputs: Record<string, RuntimeValue>,
): Promise<CaseResult> {
  const started = Date.now();
  const executor = executors.get(kind);
  if (!executor) {
    return { kind, ok: false, error: `No executor registered for ${kind}`, ms: 0 };
  }
  const ctx = buildExecContext(kind, projectId, account, flow);
  const nodeCtx = {
    nodeId: `live-${kind}`,
    runId: ctx.runId,
    inputs,
    config,
    context: ctx,
  };
  try {
    const validation = executor.validate(nodeCtx);
    if (validation && validation.valid === false) {
      return {
        kind,
        ok: false,
        error: (validation.errors || []).join('; ') || 'validate failed',
        code: 'VALIDATION_FAILED',
        ms: Date.now() - started,
      };
    }
    const result = await executor.execute(nodeCtx);
    const media = extractMedia(result?.outputs);
    if (!media) {
      return {
        kind,
        ok: false,
        error: 'Executor returned no media output',
        ms: Date.now() - started,
      };
    }
    return {
      kind,
      ok: true,
      mediaId: media.mediaId,
      mediaType: media.type,
      previewUrl: media.previewUrl,
      ms: Date.now() - started,
    };
  } catch (error: any) {
    return {
      kind,
      ok: false,
      error: error?.message || String(error),
      code: error?.code,
      reason: error?.reason,
      ms: Date.now() - started,
    };
  }
}

window.__liveCreditMatrix = {
  run: async (opts = {}) => {
    const { projectId, account, flow } = await waitForReady();
    void account;
    void flow;

    const adapter = new RealGoogleFlowAdapter();
    const poller = new PollManager(adapter);
    const executors = buildExecutors(adapter, poller);
    const results: CaseResult[] = [];
    const outputs: Record<string, { mediaId: string; type: string; previewUrl?: string }> = {};

    (window as any).__liveCreditMatrixState = {
      running: true,
      done: false,
      payload: { ok: true, value: { results, outputs } },
    };

    const save = (r: CaseResult) => {
      results.push(r);
      if (r.ok && r.mediaId) {
        outputs[r.kind] = {
          mediaId: r.mediaId,
          type: r.mediaType || 'MEDIA',
          previewUrl: r.previewUrl,
        };
      }
      (window as any).__liveCreditMatrixState = {
        running: true,
        done: false,
        payload: { ok: true, value: { results, outputs } },
      };
    };

    const run = (
      kind: string,
      config: Record<string, string>,
      inputs: Record<string, RuntimeValue>,
    ) =>
      execCase(
        executors,
        kind,
        projectId,
        account as AccountStatus,
        flow as FlowStatus,
        config,
        inputs,
      );

    // 1) Text-to-Image — usageKey satisfies validate without forcing a Flow UI
    // modelLabel (chip rename / VIDEO↔IMAGE remount makes hard labels fragile).
    save(
      await run(
        't2i',
        {
          usageKey: 'NARWHAL',
          aspectRatio: '16:9',
          batchCount: '1',
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        { prompt: textValue(PROMPT) },
      ),
    );

    const image = outputs.t2i
      ? mediaValue({
          type: 'IMAGE',
          provider: 'GOOGLE_FLOW',
          mediaId: outputs.t2i.mediaId,
          projectId,
          previewUrl: outputs.t2i.previewUrl,
        })
      : null;

    // 2) Image-to-Video
    if (image) {
      save(
        await run(
          'i2v',
          {
            usageKey: 'OMNI_FLASH',
            aspectRatio: '16:9',
            batchCount: '1',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { prompt: textValue(PROMPT), image },
        ),
      );
    } else {
      save({ kind: 'i2v', ok: false, error: 'Skipped — no t2i media', ms: 0 });
    }

    // 3) Interpolation
    if (image) {
      save(
        await run(
          'interpolation',
          {
            usageKey: 'OMNI_FLASH',
            aspectRatio: '16:9',
            batchCount: '1',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { prompt: textValue(PROMPT), startImage: image, endImage: image },
        ),
      );
    } else {
      save({ kind: 'interpolation', ok: false, error: 'Skipped — no t2i media', ms: 0 });
    }

    // 4) Reference
    if (image) {
      save(
        await run(
          'reference',
          {
            usageKey: 'OMNI_FLASH',
            aspectRatio: '16:9 (Landscape)',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { prompt: textValue(PROMPT), references: image },
        ),
      );
    } else {
      save({ kind: 'reference', ok: false, error: 'Skipped — no t2i media', ms: 0 });
    }

    // 5) Text-to-Video
    if (!opts.skipExpensiveVideo) {
      save(
        await run(
          't2v',
          {
            usageKey: 'OMNI_FLASH',
            aspectRatio: '16:9 (Landscape)',
            resolution: '720p',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { prompt: textValue(PROMPT) },
        ),
      );
    } else {
      save({ kind: 't2v', ok: false, error: 'Skipped by opts.skipExpensiveVideo', ms: 0 });
    }

    const videoOut = outputs.i2v || outputs.t2v || outputs.interpolation || outputs.reference;
    const video = videoOut
      ? mediaValue({
          type: 'VIDEO',
          provider: 'GOOGLE_FLOW',
          mediaId: videoOut.mediaId,
          projectId,
          previewUrl: videoOut.previewUrl,
        })
      : null;

    // 6) Extend
    if (video) {
      save(
        await run(
          'extend',
          {
            usageKey: 'VEO_FAST',
            aspectRatio: '16:9 (Landscape)',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { prompt: textValue(PROMPT), video },
        ),
      );
    } else {
      save({ kind: 'extend', ok: false, error: 'Skipped — no video media', ms: 0 });
    }

    // 7) Image upscale (after video nodes; recovers /edit via dedicated path)
    if (image) {
      save(
        await run(
          'imageUpscale',
          {
            targetResolution: '2K',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { image },
        ),
      );
    } else {
      save({ kind: 'imageUpscale', ok: false, error: 'Skipped — no t2i media', ms: 0 });
    }

    // 8) Video upscale
    if (video) {
      save(
        await run(
          'videoUpscale',
          {
            targetResolution: '1080p',
            serviceTier: 'SERVICE_TIER_INTERMEDIATE',
          },
          { video },
        ),
      );
    } else {
      save({ kind: 'videoUpscale', ok: false, error: 'Skipped — no video media', ms: 0 });
    }

    // 9) Stitch / Timeline (videoConcat)
    if (video) {
      save(
        await run(
          'videoConcat',
          {
            fps: '24',
            transition: 'cut',
          },
          { video },
        ),
      );
    } else {
      save({ kind: 'videoConcat', ok: false, error: 'Skipped — no video media', ms: 0 });
    }

    (window as any).__liveCreditMatrixState = {
      running: false,
      done: true,
      payload: { ok: true, value: { results, outputs } },
    };

    return { projectId, results, outputs };
  },
};
