/**
 * Live single Image-to-Video run — takes the existing live generated image
 * (mediaId: 0b3b6257-28e3-4b2b-94b4-1716461e77c8) from project 23e7d6d8...
 * and calls ImageToVideoExecutor via FLOW_UI transport with batchCount 1.
 */
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { buildExecutors } from '../../src/runtime/executors';
import { PollManager } from '../../src/runtime/PollManager';
import { mediaValue, textValue, type RuntimeValue } from '../../src/runtime/RuntimeValue';
import type { AccountStatus, FlowStatus } from '../../src/shared/bridge';

type SingleResult = {
  ok: boolean;
  projectId?: string;
  mediaId?: string;
  mediaType?: string;
  mediaProjectId?: string;
  hasPreviewUrl?: boolean;
  error?: string;
  code?: string;
  ms: number;
};

declare global {
  interface Window {
    __liveSingleI2v?: { run: (inputImageId?: string) => Promise<SingleResult> };
  }
}

async function bridge<T>(type: string): Promise<T> {
  const reply = await chrome.runtime.sendMessage({ type, requestId: `single-i2v:${type}:${Date.now()}`, payload: {} });
  if (!reply?.ok) throw Object.assign(new Error(reply?.error?.message || `${type} failed`), { code: reply?.error?.code });
  return reply.data as T;
}

window.__liveSingleI2v = {
  run: async (inputImageId?: string) => {
    const started = Date.now();
    try {
      const account = await bridge<AccountStatus>('FLOWGRAPH_ACCOUNT_STATUS');
      const flow = await bridge<FlowStatus>('FLOWGRAPH_FLOW_STATUS');
      if (account.state !== 'CONNECTED' || flow.state !== 'READY' || !flow.projectId) {
        return { ok: false, code: 'GATE_NOT_READY', error: `account=${account.state} flow=${flow.state}`, ms: Date.now() - started };
      }
      const projectId = flow.projectId;
      const targetImageId = inputImageId || '0b3b6257-28e3-4b2b-94b4-1716461e77c8';

      const adapter = new RealGoogleFlowAdapter();
      const poller = new PollManager(adapter);
      const executor = buildExecutors(adapter, poller).get('i2v');
      if (!executor) return { ok: false, code: 'NO_EXECUTOR', error: 'No i2v executor registered', ms: Date.now() - started };

      const context = new ExecutionContext({
        runId: `live-single-i2v-${Date.now()}`,
        workflowId: 'live-single-i2v',
        activeProject: { projectId, projectName: flow.title || 'Flow project', selectedAt: new Date().toISOString() },
        account,
        flow,
        qualityMode: 'DRAFT',
        transportPreference: 'FLOW_UI',
      });

      const imageMedia = mediaValue({
        type: 'IMAGE',
        provider: 'GOOGLE_FLOW',
        mediaId: targetImageId,
        projectId,
      });

      const nodeCtx = {
        nodeId: 'live-i2v',
        runId: context.runId,
        inputs: {
          prompt: textValue(`FlowGraph live I2V ${Date.now()} — steam rising gently from the ceramic cup, subtle camera push-in, photorealistic cinematic motion`),
          image: imageMedia,
        } as Record<string, RuntimeValue>,
        config: {
          usageKey: 'OMNI_FLASH',
          aspectRatio: '16:9',
          batchCount: '1',
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        context,
      };

      const validation = executor.validate(nodeCtx);
      if (validation && validation.valid === false) {
        return { ok: false, projectId, code: 'VALIDATION_FAILED', error: (validation.errors || []).join('; '), ms: Date.now() - started };
      }

      const result = await executor.execute(nodeCtx);
      for (const value of Object.values(result?.outputs ?? {})) {
        const v = value?.value as { mediaId?: string; type?: string; projectId?: string; previewUrl?: string } | undefined;
        if (!v?.mediaId) continue;
        return {
          ok: true,
          projectId,
          mediaId: v.mediaId,
          mediaType: String(v.type || value.type).toUpperCase(),
          mediaProjectId: v.projectId,
          hasPreviewUrl: typeof v.previewUrl === 'string' && v.previewUrl.length > 0,
          ms: Date.now() - started,
        };
      }
      return { ok: false, projectId, code: 'NO_MEDIA', error: 'Executor returned no media output', ms: Date.now() - started };
    } catch (error: unknown) {
      const e = error as { code?: string; message?: string } | undefined;
      return { ok: false, code: e?.code, error: String(e?.message || error).slice(0, 600), ms: Date.now() - started };
    }
  },
};
