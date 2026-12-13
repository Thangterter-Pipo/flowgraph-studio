import { describe, expect, it } from 'vitest';
import { mayFallbackFromBatch, resolveFlowCapabilityRoute } from '../../src/adapters/google-flow/FlowCapabilityRouter';
import { FlowBatchProtocolError, FlowBatchRpcError } from '../../src/adapters/google-flow/batch/FlowBatchProtocol';
import { toFlowBatchBridgeError } from '../../src/background/swBatchGenerate';
import { FlowBatchPageTransportError } from '../../src/background/FlowBatchPageTransport';

describe('FlowCapabilityRouter', () => {
  it('routes T2I via UI while retaining captured Omni video paths', () => {
    expect(resolveFlowCapabilityRoute({ kind: 't2i', modelKey: 'NARWHAL' }).primary).toBe('FLOW_UI');
    expect(resolveFlowCapabilityRoute({ kind: 't2v', modelKey: 'abra_t2v_8s' }).primary).toBe('BATCH_RPC');
    expect(resolveFlowCapabilityRoute({ kind: 'i2v', modelKey: 'abra_i2v_8s' }).primary).toBe('BATCH_RPC');
    expect(resolveFlowCapabilityRoute({ kind: 'interpolation', modelKey: 'abra_i2v_8s' }).primary).toBe('BATCH_RPC');
    expect(resolveFlowCapabilityRoute({ kind: 'interpolation', modelKey: 'omni_flash_i2v_8s_first_last' }).primary).toBe('BATCH_RPC');
    expect(resolveFlowCapabilityRoute({ kind: 'reference', modelKey: 'abra_r2v_8s' }).primary).toBe('BATCH_RPC');
    expect(resolveFlowCapabilityRoute({ kind: 'imageUpscale', modelKey: 'GEM_PIX_2_UPSAMPLE_4K' }).primary).toBe('FLOW_UI');
  });

  it('routes plain Banana 2 and image-conditioned T2I to UI without retry/fallback', () => {
    for (const refs of [undefined, [], [{ mediaId: 'portrait-123' }]]) {
      const route = resolveFlowCapabilityRoute({
        kind: 't2i', modelKey: 'NARWHAL', modelLabel: 'Nano Banana 2', imageRefs: refs,
      });
      expect(route.primary).toBe('FLOW_UI');
      expect(route.fallback).toBeUndefined();
    }
    expect(mayFallbackFromBatch('BATCH_HTTP_ERROR')).toBe(false);
  });
  it('does not infer Veo positional payloads from Omni captures', () => {
    expect(resolveFlowCapabilityRoute({ kind: 'i2v', modelKey: 'veo_3_1_i2v_lite' }).primary).toBe('FLOW_UI');
    expect(resolveFlowCapabilityRoute({ kind: 'interpolation', modelKey: 'veo_3_1_fl_fast' }).primary).toBe('FLOW_UI');
    expect(resolveFlowCapabilityRoute({ kind: 'reference', modelKey: 'veo_3_1_r2v' }).primary).toBe('FLOW_UI');
  });

  it('routes Video Upscale to the live Flow editor, not legacy labs REST', () => {
    expect(resolveFlowCapabilityRoute({ kind: 'videoUpscale', modelKey: 'veo_3_1_upsampler_4k' }).primary).toBe('FLOW_UI');
  });

  it('only permits fallback for transport/protocol readiness failures', () => {
    expect(mayFallbackFromBatch('NO_AT_TOKEN')).toBe(true);
    expect(mayFallbackFromBatch('BATCH_HTTP_ERROR')).toBe(false);
    expect(mayFallbackFromBatch('BATCH_PROTOCOL_ERROR')).toBe(false);
    expect(mayFallbackFromBatch('BATCH_RPC_UNAVAILABLE')).toBe(true);
    expect(mayFallbackFromBatch('CAPTCHA_REQUIRED')).toBe(false);
    expect(mayFallbackFromBatch('INVALID_INPUT')).toBe(false);
    expect(mayFallbackFromBatch('PROVIDER_ERROR')).toBe(false);
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'BATCH_RPC_ERROR')).toBe(false);
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'BATCH_RPC_REJECTED')).toBe(false);
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'PUBLIC_ERROR_UNUSUAL_ACTIVITY')).toBe(false);
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'OTHER')).toBe(false);
  });

  it('does not let a conflicting ambiguous reason authorize fallback for NO_AT_TOKEN', () => {
    expect(mayFallbackFromBatch('NO_AT_TOKEN', 'BATCH_OUTCOME_UNKNOWN')).toBe(false);
    expect(mayFallbackFromBatch('NO_AT_TOKEN', 'BATCH_HTTP_ERROR')).toBe(false);
  });

  it('uses the verified image upscale UI path without batch fallback', () => {
    const route = resolveFlowCapabilityRoute({
      kind: 'imageUpscale',
      modelKey: 'GEM_PIX_2_UPSAMPLE_2K',
    });
    expect(route.primary).toBe('FLOW_UI');
    expect(route.fallback).toBeUndefined();
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'BATCH_RPC_ERROR')).toBe(false);
    expect(mayFallbackFromBatch('PROVIDER_ERROR', 'BATCH_RPC_REJECTED')).toBe(false);
  });

  it.each([5, 8, 13, 14])('does not retry or fall back on SPrCad RPC error [%i]', (code) => {
    const error = toFlowBatchBridgeError(new FlowBatchRpcError('SPrCad', [code]));
    expect(error.code).toBe('PROVIDER_ERROR');
    expect(error.reason).toBe('BATCH_RPC_ERROR');
    expect(error.retryable).toBe(false);
    expect(mayFallbackFromBatch(error.code!, error.reason)).toBe(false);
  });

  it('does not auto-submit again on an RPC unusual-activity refusal', () => {
    const detail = [7, null, [['type.googleapis.com/google.rpc.ErrorInfo', ['PUBLIC_ERROR_UNUSUAL_ACTIVITY']]]];
    const error = toFlowBatchBridgeError(new FlowBatchRpcError('SPrCad', detail));
    expect(error.code).toBe('PROVIDER_ERROR');
    expect(error.reason).toBe('PUBLIC_ERROR_UNUSUAL_ACTIVITY');
    expect(error.retryable).toBe(false);
    expect(mayFallbackFromBatch(error.code!, error.reason)).toBe(false);
  });

  it.each([
    ['NO_AT_TOKEN', true],
    ['NO_INJECTION_RESULT', false],
    ['BATCH_HTTP_ERROR', false],
  ] as const)('distinguishes pre-submit from ambiguous transport error %s', (code, safeToRetry) => {
    const mapped = toFlowBatchBridgeError(new FlowBatchPageTransportError(code, `Synthetic ${code}`));
    expect(mapped.code).toBe(code);
    expect(mapped.retryable).toBe(safeToRetry);
    expect(mayFallbackFromBatch(mapped.code!, mapped.reason)).toBe(safeToRetry);
  });

  it('keeps malformed or unknown post-dispatch outcomes non-retryable', () => {
    for (const thrown of [new FlowBatchProtocolError('Malformed response'), new Error('Transport returned no result')]) {
      const mapped = toFlowBatchBridgeError(thrown);
      expect(mapped.retryable).toBe(false);
      expect(mayFallbackFromBatch(mapped.code!, mapped.reason)).toBe(false);
    }
  });
});
