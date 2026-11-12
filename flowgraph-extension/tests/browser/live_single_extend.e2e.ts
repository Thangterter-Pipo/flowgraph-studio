/// <reference types="chrome" />
/**
 * Live single Extend Video run — takes the existing live generated video
 * (e.g. mediaId: fde3fd13-cc76-4c76-aea6-38236f7e9b0f) from project 23e7d6d8...
 * and calls ExtendVideoExecutor via FLOW_UI transport.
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
    __liveSingleExtend?: { run: (inputVideoId?: string) => Promise<SingleResult> };
  }
}

async function bridge<T>(type: string): Promise<T> {
  const reply = await chrome.runtime.sendMessage({ type, requestId: `single-extend:${type}:${Date.now()}`, payload: {} });
  if (!reply?.ok) throw Object.assign(new Error(reply?.error?.message || `${type} failed`), { code: reply?.error?.code });
  return reply.data as T;
}

window.__liveSingleExtend = {
  run: async (inputVideoId?: string) => {
    const started = Date.now();
    try {
      const account = await bridge<AccountStatus>('FLOWGRAPH_ACCOUNT_STATUS');
      const flow = await bridge<FlowStatus>('FLOWGRAPH_FLOW_STATUS');
      if (account.state !== 'CONNECTED' || flow.state !== 'READY' || !flow.projectId) {
        return { ok: false, code: 'GATE_NOT_READY', error: `account=${account.state} flow=${flow.state}`, ms: Date.now() - started };
      }
      const projectId = flow.projectId;
      const targetVideoId = inputVideoId || 'fde3fd13-cc76-4c76-aea6-38236f7e9b0f';

      const adapter = new RealGoogleFlowAdapter();
      const poller = new PollManager();
      const executor = buildExecutors(adapter, poller).get('extend');
      if (!executor) return { ok: false, code: 'NO_EXECUTOR', error: 'No extend executor registered', ms: Date.now() - started };

      const context = new ExecutionContext({
        runId: `live-single-extend-${Date.now()}`,
        workflowId: 'live-single-extend',
        activeProject: { projectId, projectName: flow.title || 'Flow project', selectedAt: new Date().toISOString() },
        account,
        flow,
        qualityMode: 'DRAFT',
        transportPreference: 'FLOW_UI',
      });

      const videoMedia = mediaValue({
        type: 'VIDEO',
        provider: 'GOOGLE_FLOW',
        mediaId: targetVideoId,
        projectId,
      });

      const nodeCtx = {
        nodeId: 'live-extend',
        runId: context.runId,
        inputs: {
          prompt: textValue(`FlowGraph live extend ${Date.now()} — camera pans right revealing fresh coffee beans scattered on the rustic table, cinematic 4k`),
          video: videoMedia,
        } as Record<string, RuntimeValue>,
        config: {
          usageKey: 'VEO_FAST',
          aspectRatio: '16:9 (Landscape)',
          serviceTier: 'SERVICE_TIER_INTERMEDIATE',
        },
        context,
      };

      const validation = executor.validate(nodeCtx);
      if (validation && validation.valid === false) {
        return { ok: false, projectId, code: 'VALIDATION_FAILED', error: (validation.errors || []).join('; '), ms: Date.now() - started };
      }

      const result = await executor.execute(nodeCtx);
      const outputs = result?.outputs as Record<string, RuntimeValue> | undefined;
      for (const val of Object.values(outputs ?? {})) {
        if (!val || (val.type !== 'video' && val.type !== 'media')) continue;
        const v = val.value as { mediaId?: string; type?: string; projectId?: string; previewUrl?: string } | undefined;
        if (!v?.mediaId) continue;
        return {
          ok: true,
          projectId,
          mediaId: v.mediaId,
          mediaType: String(v.type || val.type).toUpperCase(),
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
