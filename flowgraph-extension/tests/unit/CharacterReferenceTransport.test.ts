import { describe, expect, it } from 'vitest';
import { resolveFlowCapabilityRoute, mayFallbackFromBatch } from '../../src/adapters/google-flow/FlowCapabilityRouter';

describe('Character reference T2I route safety', () => {
  const base = { kind: 't2i' as const, modelKey: 'NARWHAL', modelLabel: 'Nano Banana Pro' };

  it('routes an image-conditioned character scene directly through Flow UI', () => {
    const route = resolveFlowCapabilityRoute({
      ...base,
      imageRefs: [{ mediaId: '0259948a-5b66-4c47-8745-6a1a625e92d9', imageUsageType: 'IMAGE_USAGE_TYPE_ASSET' }],
    });
    expect(route.primary).toBe('FLOW_UI');
    expect(route.fallback).toBeUndefined();
  });

  it('uses the safe UI path for prompt-only T2I as well as reference T2I', () => {
    expect(resolveFlowCapabilityRoute(base).primary).toBe('FLOW_UI');
    expect(resolveFlowCapabilityRoute({ ...base, imageRefs: [] }).primary).toBe('FLOW_UI');
  });

  it('keeps explicit Flow UI selection on the same path', () => {
    expect(resolveFlowCapabilityRoute({
      ...base, imageRefs: [{ mediaId: 'face' }], transportPreference: 'FLOW_UI',
    }).primary).toBe('FLOW_UI');
  });

  it('never automatically resubmits an HTTP 400 through a different transport', () => {
    expect(mayFallbackFromBatch('BATCH_HTTP_ERROR')).toBe(false);
  });
});
