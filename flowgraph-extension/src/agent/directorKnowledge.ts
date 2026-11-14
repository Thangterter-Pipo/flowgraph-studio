import { composeDirectorContext } from './context/ContextComposer';
import { palette } from '../ui/studio/model';
import { nodePortCatalog } from '../ui/studio/ports';
import { runtimeCapabilityMatrix, capabilityFor } from '../ui/studio/capabilities';
import { flowModelVariants } from '../ui/studio/flowModelRegistry';

/** Runtime-derived node and model knowledge, avoiding stale fixed node counts. */
export function buildProviderKnowledge(): string {
  const runnable = new Set(runtimeCapabilityMatrix.filter(row => row.executor).map(row => row.kind));
  const nodes = palette.filter(p => runnable.has(p.kind) && !p.paletteDisabled).map(spec => {
    const ports = nodePortCatalog[spec.kind] ?? { inputs: [], outputs: [] };
    const input = ports.inputs.map(p =>
      p.id + ':' + p.type + '('
      + (p.required ? 'required' : 'optional') + ',' + (p.multiple ? 'multi' : 'single')
      + (p.connectable===false ? ',DISABLED' : '')
      + (p.configKey ? ',config=' + p.configKey : '') + ')').join(';');
    const output = ports.outputs.map(p => p.id + ':' + p.type
      + (p.connectable===false ? '(DISABLED)' : '')).join(';');
    const cap = capabilityFor(spec.kind);
    return spec.kind + ' [' + spec.group + '; ' + cap.maturity
      + (spec.experimental?' EXPERIMENTAL':'') + '] ' + spec.title
      + '; IN=[' + input + ']; OUT=[' + output + ']; config=' + JSON.stringify(spec.config)
      + '; constraints=' + cap.summary;
  });
  const modes = ['image-gen','t2v','i2v','r2v','interpolation','extend','edit','upsample'] as const;
  const modelSummary = modes.map(mode => {
    const variants=flowModelVariants.filter(v => v.mode === mode);
    const families=[...new Set(variants.map(v => v.familyName))];
    return mode + ': ' + (families.map(family => {
      const v=variants.filter(v=>v.familyName===family);
      const durations=[...new Set(v.map(x=>x.durationSeconds).filter((x):x is number=>typeof x==='number'))].sort((a,b)=>a-b);
      const range=durations.length>7 ? durations[0]+'–'+durations[durations.length-1]+'s'
        : durations.length ? durations.join('/')+'s' : 'duration via provider';
      return family+' ('+range+')';
    }).join(', ') || 'no verified model');
  });
  return [
    'CURRENT EXECUTABLE NODE CATALOG ('+nodes.length+' kinds, read from actual runtime):',
    ...nodes,
    'MODEL PROFILES FROM INSTALLED REGISTRY:', ...modelSummary,
    'Model availability and entitlement must be verified; never invent costs.',
  ].join('\n');
}

/** Compatibility for callers that explicitly request the complete catalog. Not used in the live agent context. */
export function buildDirectorSystemPrompt(): string {
  return [composeDirectorContext('Tạo workflow video').systemPrompt, buildProviderKnowledge(),
    'Describe consistency constraints; never claim 100% perfect fidelity.'].join('\n\n');
}
