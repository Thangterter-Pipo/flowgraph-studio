/**
 * Live single Text-to-Image run — one credit-backed call, batchCount 1, from the Studio page.
 */
import { RealGoogleFlowAdapter } from '../../src/adapters/google-flow/GoogleFlowAdapter';
import { ExecutionContext } from '../../src/runtime/ExecutionContext';
import { buildExecutors } from '../../src/runtime/executors';
import { PollManager } from '../../src/runtime/PollManager';
import { textValue, type RuntimeValue } from '../../src/runtime/RuntimeValue';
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
    __liveSingleT2i?: { run: () => Promise<SingleResult> };
  }
}

async function bridge<T>(type: string): Promise<T> {
  const reply = await chrome.runtime.sendMessage({ type, requestId: `single-t2i:${type}:${Date.now()}`, payload: {} });
  if (!reply?.ok) throw Object.assign(new Error(reply?.error?.message || `${type} failed`), { code: reply?.error?.code });
  return reply.data as T;
}

window.__liveSingleT2i = {
  run: async () => {
    const started = Date.now();
    try {
      const account = await bridge<AccountStatus>('FLOWGRAPH_ACCOUNT_STATUS');
      const flow = await bridge<FlowStatus>('FLOWGRAPH_FLOW_STATUS');
      if (account.state !== 'CONNECTED' || flow.state !== 'READY' || !flow.projectId) {
        return { ok: false, code: 'GATE_NOT_READY', error: `account=${account.state} flow=${flow.state}`, ms: Date.now() - started };
      }
      const projectId = flow.projectId;
      const adapter = new RealGoogleFlowAdapter();
      const executor = buildExecutors(adapter, new PollManager(adapter)).get('t2i');
      if (!executor) return { ok: false, code: 'NO_EXECUTOR', error: 'No t2i executor registered', ms: Date.now() - started };

      const context = new ExecutionContext({
        runId: `live-single-t2i-${Date.now()}`,
        workflowId: 'live-single-t2i',
        activeProject: { projectId, projectName: flow.title || 'Flow project', selectedAt: new Date().toISOString() },
        account,
        flow,
        qualityMode: 'DRAFT',
        transportPreference: 'FLOW_UI',
      });
      const nodeCtx = {
        nodeId: 'live-t2i',
        runId: context.runId,
        inputs: { prompt: textValue(`FlowGraph single run ${Date.now()} — quiet ceramic cup on a wooden table, soft morning light, photorealistic, 35mm`) } as Record<string, RuntimeValue>,
        config: { usageKey: 'NARWHAL', aspectRatio: '16:9', batchCount: '1', serviceTier: 'SERVICE_TIER_INTERMEDIATE' },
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
