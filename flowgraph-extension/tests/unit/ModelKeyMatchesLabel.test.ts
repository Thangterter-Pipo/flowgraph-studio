import { describe, expect, it } from 'vitest';
import { resolveExecutorModelKey, modelKeyContradictsLabel } from '../../src/runtime/executors/modelKeyPolicy';
import { resolveFlowCapabilityRoute } from '../../src/adapters/google-flow/FlowCapabilityRouter';

// Live e2e 2026-10-31 01:48:52 (UTC+7): a Draft I2V node set to "Veo 3.1 - Fast"
// was submitted through the batch route with abra_i2v_8s (Omni). Flow answered
// PUBLIC_ERROR_UNUSUAL_ACTIVITY; the Flow-UI fallback then used veo_3_1_i2v_s_fast.
describe('never submit with a model other than the node model', () => {
  it('Draft keeps the node Veo model instead of forcing Omni', () => {
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'abra_i2v_8s', config: { model: 'Veo 3.1 - Fast', usageKey: 'veo_3_1_i2v_s_fast' } }))
      .toBe('veo_3_1_i2v_s_fast');
  });
  it('Draft still uses the cheap draft key when the node model is that family or unset', () => {
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'abra_i2v_8s', config: { model: 'Omni 1.1 Flash' } })).toBe('abra_i2v_3s');
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'abra_i2v_8s', config: {} })).toBe('abra_i2v_8s');
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'veo_3_1_t2v_fast', config: { model: 'Veo 3.1 - Fast' } })).toBe('veo_3_1_t2v_fast');
  });
  it('Draft with a Veo key but an Omni node keeps the node model', () => {
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'veo_3_1_t2v_fast', config: { model: 'Omni 1.1 Flash', usageKey: 'abra_t2v_8s' } })).toBe('abra_t2v_3s');
  });
  it('keeps the exact provider variant key aligned with Draft duration for Omni T2V and I2V', () => {
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'veo_3_1_t2v_fast', config: {
      model: 'Omni 1.2 Flash', usageKey: 'abra_t2v_6s', duration: '6 seconds',
    } })).toBe('abra_t2v_6s');
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'abra_i2v_8s', config: {
      model: 'Omni 1.2 Flash', usageKey: 'abra_i2v_10s', duration: '10 seconds',
    } })).toBe('abra_i2v_10s');
    expect(resolveExecutorModelKey({ isDraft: false, draftKey: 'veo_3_1_t2v_fast', config: {
      model: 'Omni 1.2 Flash', usageKey: 'abra_t2v_6s', duration: '6 seconds',
    } })).toBe('abra_t2v_6s');
  });
  it('preserves 15s Omni duration and never overrides a new Omni node with Veo Draft key', () => {
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'veo_3_1_t2v_fast', config: {
      model: 'Omni 1.2 Flash', duration: '15 seconds',
    } })).toBe('Omni 1.2 Flash');
    expect(resolveExecutorModelKey({ isDraft: true, draftKey: 'abra_i2v_8s', config: {
      model: 'Omni 1.2 Flash', duration: '3 seconds',
    } })).toBe('abra_i2v_3s');
  });
  it('detects key/label family contradictions', () => {
    expect(modelKeyContradictsLabel('abra_i2v_8s', 'Veo 3.1 - Fast')).toBe(true);
    expect(modelKeyContradictsLabel('veo_3_1_i2v_s_fast', 'Omni 1.1 Flash')).toBe(true);
    expect(modelKeyContradictsLabel('abra_i2v_8s', 'Omni 1.1 Flash')).toBe(false);
    expect(modelKeyContradictsLabel('abra_i2v_8s', undefined)).toBe(false);
  });
  it('router refuses the Omni batch route when the label is Veo', () => {
    const route = resolveFlowCapabilityRoute({ kind: 'i2v', modelKey: 'abra_i2v_8s', modelLabel: 'Veo 3.1 - Fast' });
    expect(route.primary).toBe('FLOW_UI');
    expect(route.fallback).toBeUndefined();
    const t2v = resolveFlowCapabilityRoute({ kind: 't2v', modelKey: 'abra_t2v_8s', modelLabel: 'Veo 3.1 - Lite' });
    expect(t2v.primary).toBe('FLOW_UI');
    const ok = resolveFlowCapabilityRoute({ kind: 'i2v', modelKey: 'abra_i2v_8s', modelLabel: 'Omni 1.1 Flash' });
    expect(ok.primary).toBe('BATCH_RPC');
  });
});
