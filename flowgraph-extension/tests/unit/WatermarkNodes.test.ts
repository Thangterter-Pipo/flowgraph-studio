import { describe, expect, it, vi } from 'vitest';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';
import { ImageWatermarkRemoveExecutor } from '../../src/runtime/executors/ImageWatermarkRemoveExecutor';
import { VideoWatermarkRemoveExecutor } from '../../src/runtime/executors/VideoWatermarkRemoveExecutor';
import { RUNTIME_SUPPORTED_KINDS } from '../../src/runtime/executors';
import { portsForKind } from '../../src/ui/studio/ports';
import { capabilityFor, runtimeCapabilityMatrix } from '../../src/ui/studio/capabilities';

const projectId = 'test-project-a';
const makeContext = (kind: 'IMAGE' | 'VIDEO', key: 'image' | 'video', id = 'source-id', sourceProject = projectId): NodeExecutionContext => ({
  runId: 'wm-run', nodeId: 'wm-node', config: {},
  inputs: { [key]: { type: kind.toLowerCase(), value: { provider:'GOOGLE_FLOW', mediaId:id, projectId:sourceProject, type:kind } } } as any,
  context: {
    activeProject: { projectId },
    throwIfAborted: vi.fn(),
    aborted: false,
  } as any,
});

describe('Watermark node contracts', () => {
  it('registers distinct IMAGE and VIDEO executors with matching typed graph ports', () => {
    expect(RUNTIME_SUPPORTED_KINDS.has('imageWatermarkRemove')).toBe(true);
    expect(RUNTIME_SUPPORTED_KINDS.has('videoWatermarkRemove')).toBe(true);
    expect(portsForKind('imageWatermarkRemove').inputs[0]).toMatchObject({ id: 'image', type:'IMAGE', required: true });
    expect(portsForKind('imageWatermarkRemove').outputs[0]).toMatchObject({ id:'image', type:'IMAGE' });
    expect(portsForKind('videoWatermarkRemove').inputs[0]).toMatchObject({ id:'video', type:'VIDEO', required: true });
    expect(portsForKind('videoWatermarkRemove').outputs[0]).toMatchObject({ id:'video', type:'VIDEO' });
  });

  it('sets LOCAL capability based on on-canvas evidence without provider claims', () => {
    for (const kind of ['imageWatermarkRemove','videoWatermarkRemove']) {
      expect(capabilityFor(kind)).toMatchObject({ maturity:'RUNTIME_LOCAL', experimental:false, label:'LOCAL' });
      expect(runtimeCapabilityMatrix.find(row => row.kind===kind)).toMatchObject({ runtime:'RUNTIME_LOCAL', executor:true });
    }
  });

  it('fails closed for missing, cross-project and wrong-type image inputs', () => {
    const executor = new ImageWatermarkRemoveExecutor({ resolvePreviewUrl: vi.fn() } as any);
    const valid = makeContext('IMAGE','image');
    expect(executor.validate(valid).valid).toBe(true);
    expect(executor.validate({ ...valid, inputs:{} }).valid).toBe(false);
    expect(executor.validate(makeContext('VIDEO','image')).valid).toBe(false);
    expect(executor.validate(makeContext('IMAGE','image','source','foreign-project')).valid).toBe(false);
  });

  it('fails closed for missing, cross-project and wrong-type video inputs', () => {
    const executor = new VideoWatermarkRemoveExecutor({ waitForMedia:vi.fn(),captureStitchVideo:vi.fn() } as any);
    const valid = makeContext('VIDEO','video');
    expect(executor.validate(valid).valid).toBe(true);
    expect(executor.validate({ ...valid, inputs:{} }).valid).toBe(false);
    expect(executor.validate(makeContext('IMAGE','video')).valid).toBe(false);
    expect(executor.validate(makeContext('VIDEO','video','source','foreign-project')).valid).toBe(false);
  });
});
