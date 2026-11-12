import {describe,expect,it} from 'vitest';
import {resolveVariant,deriveRegistryConfig,variantsForNode} from '../../src/ui/studio/flowModelRegistry';
describe('Omni 1.2 Flash I2V canvas preflight regression',()=>{
 for(const s of [3,4,8,15]){
  it(`resolves direct I2V at ${s}s with same provider usage key as interpolation`,()=>{
   const config={model:'Omni 1.2 Flash',duration:`${s}s`,aspectRatio:'16:9',
     resolution:'720p',serviceTier:'SERVICE_TIER_INTERMEDIATE'};
   const direct=resolveVariant('i2v',config);
   const interpolate=resolveVariant('interpolation',config);
   expect(direct?.mode).toBe('i2v');
   expect(interpolate?.mode).toBe('interpolation');
   expect(direct?.usageKey).toBe(`abra_i2v_${s}s`);
   expect(interpolate?.usageKey).toBe(direct?.usageKey);
   expect(variantsForNode('i2v',config).some(v=>v.usageKey===direct?.usageKey)).toBe(true);
   expect(deriveRegistryConfig('i2v',config).model).toBe('Omni 1.2 Flash');
  });
 }
});
