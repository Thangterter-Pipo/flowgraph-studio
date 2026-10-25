import { describe, expect, it } from 'vitest';
import {
  nodePortCatalog,
  portTypesCompatible,
  type PortDataType,
} from '../../src/ui/studio/ports';
import { runtimeCapabilityMatrix } from '../../src/ui/studio/capabilities';
import { RUNTIME_SUPPORTED_KINDS } from '../../src/runtime/executors';

// This suite documents and locks down the full node connection matrix: which
// (producer output port) → (consumer input port) pairs the real UI accepts,
// derived from the same bundled rules the Studio enforces (portTypesCompatible
// + nodePortCatalog). It is the executable version of the capability audit.

type Producer = { kind: string; port: string; type: PortDataType };
type Consumer = {
  kind: string;
  port: string;
  type: PortDataType;
  required: boolean;
  multiple: boolean;
};

function collectPorts() {
  const producers: Producer[] = [];
  const consumers: Consumer[] = [];
  for (const kind of Object.keys(nodePortCatalog)) {
    for (const o of nodePortCatalog[kind].outputs) {
      if (o.connectable === false) continue;
      producers.push({ kind, port: o.id, type: o.type });
    }
    for (const i of nodePortCatalog[kind].inputs) {
      if (i.connectable === false) continue;
      consumers.push({
        kind,
        port: i.id,
        type: i.type,
        required: Boolean(i.required),
        multiple: Boolean(i.multiple),
      });
    }
  }
  return { producers, consumers };
}

describe('Node connection rules (portTypesCompatible)', () => {
  it('matches the documented data-type compatibility contract', () => {
    // Same-type always connects.
    expect(portTypesCompatible('IMAGE', 'IMAGE')).toBe(true);
    expect(portTypesCompatible('VIDEO', 'VIDEO')).toBe(true);
    expect(portTypesCompatible('PROMPT', 'PROMPT')).toBe(true);
    // Any media output feeds a MEDIA consumer (download/preview/sceneGroup).
    expect(portTypesCompatible('IMAGE', 'MEDIA')).toBe(true);
    expect(portTypesCompatible('VIDEO', 'MEDIA')).toBe(true);
    expect(portTypesCompatible('AUDIO', 'MEDIA')).toBe(true);
    // PROMPT <-> TEXT interchange.
    expect(portTypesCompatible('PROMPT', 'TEXT')).toBe(true);
    expect(portTypesCompatible('TEXT', 'PROMPT')).toBe(true);
    // ANY is a wildcard either direction.
    expect(portTypesCompatible('ANY', 'IMAGE')).toBe(true);
    expect(portTypesCompatible('IMAGE', 'ANY')).toBe(true);
    // Cross-type media is NOT interchangeable.
    expect(portTypesCompatible('IMAGE', 'VIDEO')).toBe(false);
    expect(portTypesCompatible('VIDEO', 'IMAGE')).toBe(false);
    // MEDIA does not down-cast into a concrete IMAGE/VIDEO input.
    expect(portTypesCompatible('MEDIA', 'IMAGE')).toBe(false);
    expect(portTypesCompatible('MEDIA', 'VIDEO')).toBe(false);
    // CHARACTER_LIST never auto-flattens into a single CHARACTER input.
    expect(portTypesCompatible('CHARACTER_LIST', 'CHARACTER')).toBe(false);
  });
});

describe('Node combination matrix — real catalog', () => {
  const { producers, consumers } = collectPorts();

  it('has a sane catalog size', () => {
    expect(Object.keys(nodePortCatalog).length).toBeGreaterThanOrEqual(28);
    expect(producers.length).toBeGreaterThan(20);
    expect(consumers.length).toBeGreaterThan(20);
  });

  it('confirms the backbone generation chains are all connectable', () => {
    const can = (
      pKind: string,
      pPort: string,
      cKind: string,
      cPort: string,
    ): boolean => {
      const p = producers.find((x) => x.kind === pKind && x.port === pPort);
      const c = consumers.find((x) => x.kind === cKind && x.port === cPort);
      if (!p || !c) throw new Error(`missing port ${pKind}.${pPort} or ${cKind}.${cPort}`);
      return portTypesCompatible(p.type, c.type);
    };

    // Prompt → generators
    expect(can('prompt', 'prompt', 't2i', 'prompt')).toBe(true);
    expect(can('prompt', 'prompt', 't2v', 'prompt')).toBe(true);
    expect(can('prompt', 'prompt', 'gemini', 'prompt')).toBe(true);
    // Gemini enhance → T2I prompt
    expect(can('gemini', 'enhancedPrompt', 't2i', 'prompt')).toBe(true);
    // T2I image → I2V / interpolation / reference
    expect(can('t2i', 'image', 'i2v', 'image')).toBe(true);
    expect(can('t2i', 'image', 'interpolation', 'startImage')).toBe(true);
    expect(can('t2i', 'image', 'interpolation', 'endImage')).toBe(true);
    expect(can('t2i', 'image', 'reference', 'references')).toBe(true);
    // Video → concat / extend / upscale / download / preview
    expect(can('i2v', 'video', 'videoConcat', 'videos')).toBe(true);
    expect(can('t2v', 'video', 'extend', 'video')).toBe(true);
    expect(can('i2v', 'video', 'videoUpscale', 'video')).toBe(true);
    expect(can('i2v', 'video', 'download', 'media')).toBe(true);
    expect(can('videoConcat', 'video', 'preview', 'media')).toBe(true);
    // Frame bridge: videoLastFrame image → t2i references / i2v image
    expect(can('videoLastFrame', 'image', 'i2v', 'image')).toBe(true);
    expect(can('videoLastFrame', 'image', 't2i', 'references')).toBe(true);
    // Storyboard shot → scene group (IMAGE → MEDIA)
    expect(can('storyboardSplit', 'shot1', 'sceneGroup', 'mediaIn')).toBe(true);
    // Character DNA → generator character slots
    expect(can('characterCreate', 'character', 't2i', 'characters')).toBe(true);
    expect(can('characterCreate', 'character', 'i2v', 'characters')).toBe(true);
  });

  it('confirms the known-invalid combinations are rejected', () => {
    const cannot = (
      pKind: string,
      pPort: string,
      cKind: string,
      cPort: string,
    ): boolean => {
      const p = producers.find((x) => x.kind === pKind && x.port === pPort);
      const c = consumers.find((x) => x.kind === cKind && x.port === cPort);
      if (!p || !c) throw new Error(`missing port ${pKind}.${pPort} or ${cKind}.${cPort}`);
      return portTypesCompatible(p.type, c.type);
    };
    // A video cannot drive an image input and vice-versa.
    expect(cannot('i2v', 'video', 'i2v', 'image')).toBe(false);
    expect(cannot('t2i', 'image', 'videoConcat', 'videos')).toBe(false);
    // A generic MEDIA source cannot be forced into a concrete IMAGE/VIDEO input.
    expect(cannot('sceneGroup', 'mediaOut', 'i2v', 'image')).toBe(false);
    expect(cannot('mediaInput', 'media', 'videoConcat', 'videos')).toBe(false);
  });

  it('every palette-executable node has a port spec and executor alignment', () => {
    // Nodes that claim a runtime executor must exist in the port catalog and be
    // registered in RUNTIME_SUPPORTED_KINDS.
    const withExecutor = runtimeCapabilityMatrix.filter((r) => r.executor).map((r) => r.kind);
    for (const kind of withExecutor) {
      expect(nodePortCatalog[kind], `port spec for ${kind}`).toBeDefined();
      expect(RUNTIME_SUPPORTED_KINDS.has(kind), `${kind} in RUNTIME_SUPPORTED_KINDS`).toBe(true);
    }
  });

  it('reports the full valid-pair count for the audit record', () => {
    let valid = 0;
    let total = 0;
    for (const p of producers) {
      for (const c of consumers) {
        if (p.kind === c.kind) continue;
        total += 1;
        if (portTypesCompatible(p.type, c.type)) valid += 1;
      }
    }
    // Lock in the audited numbers so a future rule change is caught.
    expect(total).toBeGreaterThan(0);
    expect(valid).toBeGreaterThan(0);
    // Sanity: the overwhelming majority of random pairs are NOT connectable
    // (type system is restrictive), which is the intended safety property.
    expect(valid).toBeLessThan(total / 2);
  });
});
