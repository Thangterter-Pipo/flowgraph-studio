import { describe, expect, it } from 'vitest';
import { durationOptions, deriveRegistryConfig, modelFamilyOptions } from '../../src/ui/studio/flowModelRegistry';
import { resolveExecutorModelKey, resolveVideoDurationSeconds } from '../../src/runtime/executors/modelKeyPolicy';
import { resolveFlowCapabilityRoute } from '../../src/adapters/google-flow/FlowCapabilityRouter';

describe('Omni 1.2 Flash live Length slider and safe transport', () => {
  const durations = Array.from({ length: 13 }, (_, i) => `${i + 3} seconds`);
  it.each(['t2v','i2v','interpolation','reference'])('%s exposes Length 3..15s without fake credit price', kind => {
    const conf = { model: 'Omni 1.2 Flash', serviceTier: 'SERVICE_TIER_INTERMEDIATE' };
    expect(modelFamilyOptions(kind, conf)).toContain('Omni 1.2 Flash');
    expect(durationOptions(kind, conf)).toEqual(durations);
    const three = deriveRegistryConfig(kind, { ...conf, duration: '3s' });
    const fifteen = deriveRegistryConfig(kind, { ...conf, duration: '15 seconds' });
    expect(three.duration).toBe('3 seconds');
    expect(fifteen.duration).toBe('15 seconds');
    expect(three.estimatedCredits).toBe('Unavailable');
    expect(fifteen.estimatedCredits).toBe('Unavailable');
  });
  it.each(['t2v','i2v','interpolation','reference'] as const)('%s routes through live composer before Generate', kind => {
    expect(resolveFlowCapabilityRoute({ kind, modelKey:'abra_t2v_3s', modelLabel:'Omni 1.2 Flash' }).primary).toBe('FLOW_UI');
  });
  it('preserves selected duration in Draft for both minimum and maximum', () => {
    expect(resolveVideoDurationSeconds({ isDraft:true, config:{model:'Omni 1.2 Flash', duration:'3 seconds'} })).toBe(3);
    expect(resolveVideoDurationSeconds({ isDraft:true, config:{model:'Omni 1.2 Flash', duration:'15 seconds'} })).toBe(15);
    expect(resolveExecutorModelKey({isDraft:true,draftKey:'abra_i2v_8s',config:{model:'Omni 1.2 Flash',duration:'15s'}})).toBe('abra_i2v_15s');
  });
});