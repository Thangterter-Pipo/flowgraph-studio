import { describe, it, expect, vi } from 'vitest';
import { StoryboardSplitterExecutor } from '../../src/runtime/executors/StoryboardSplitterExecutor';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { portsForKind } from '../../src/ui/studio/ports';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

describe('Storyboard 9-Grid Pipeline', () => {
  const baseContext = (overrides: Partial<NodeExecutionContext> = {}): NodeExecutionContext => ({
    runId: 'run-1',
    nodeId: 'node-test',
    inputs: {},
    config: {},
    context: {
      runId: 'run-1',
      workflowId: 'wf-1',
      activeProject: { projectId: 'proj-123', projectName: 'Test Project', selectedAt: '2026-10-03' },
      account: { email: 'test@example.com' } as any,
      flow: { ready: true } as any,
      throwIfAborted: vi.fn(),
      failures: new Map(),
      fail: vi.fn(),
      failureFor: vi.fn(),
      aborted: false,
    } as any,
    ...overrides,
  } as NodeExecutionContext);

  describe('StoryboardSplitterExecutor', () => {
    it('fails validation when image input is missing', () => {
      const executor = new StoryboardSplitterExecutor();
      const res = executor.validate(baseContext({ inputs: {}, config: {} }));
      expect(res.valid).toBe(false);
      expect(res.errors[0]).toContain('requires an IMAGE input');
    });

    it('fails validation when input is not an IMAGE type', () => {
      const executor = new StoryboardSplitterExecutor();
      const res = executor.validate(baseContext({
        inputs: {
          image: { type: 'video', value: { type: 'VIDEO', mediaId: 'v-1' } } as any,
        },
      }));
      expect(res.valid).toBe(false);
      expect(res.errors[0]).toContain('only accepts IMAGE inputs');
    });

    const fakeImage = {
      provider: 'GOOGLE_FLOW' as const,
      type: 'IMAGE' as const,
      mediaId: 'source-grid',
      projectId: 'proj-123',
      previewUrl: 'https://example.com/grid.jpg',
    };
    const jpeg = 'data:image/jpeg;base64,ZmFrZQ==';
    function mockAdapter() {
      let number = 0;
      return {
        uploadImage: vi.fn(async ({ projectId, imageBytesBase64 }: { projectId: string; imageBytesBase64: string }) => ({
          mediaId: 'uploaded-shot-' + (++number),
          projectId,
          type: 'IMAGE' as const,
        })),
        resolvePreviewUrl: vi.fn(async () => fakeImage.previewUrl),
      };
    }

    it.each([['3x3', 9], ['2x2', 4]] as const)(
      'uploads %s storyboard panels as %i real project IMAGE refs',
      async (format, count) => {
        const adapter = mockAdapter();
        const slicer = vi.fn(async () => Array.from({ length: count }, () => jpeg));
        const executor = new StoryboardSplitterExecutor({ adapter, imageSlicer: slicer });
        const context = baseContext({
          inputs: { image: mediaValue(fakeImage) },
          config: { gridFormat: format, cleanBorders: 'true' },
        });
        expect(executor.validate(context).valid).toBe(true);
        const out = await executor.execute(context);
        expect(slicer).toHaveBeenCalledWith(fakeImage.previewUrl, format, true, undefined);
        expect(adapter.uploadImage).toHaveBeenCalledTimes(count);
        expect(Object.keys(out.outputs)).toHaveLength(count);
        for (let i = 1; i <= count; i++) {
          const media = out.outputs['shot' + i].value as any;
          expect(media.mediaId).toBe('uploaded-shot-' + i);
          expect(media.projectId).toBe('proj-123');
          expect(media.type).toBe('IMAGE');
          expect(adapter.uploadImage.mock.calls[i - 1][0].imageBytesBase64).toBe('ZmFrZQ==');
        }
        expect(out.result?.mediaId).toBe('uploaded-shot-1');
      },
    );

    it('fails closed rather than publishing #shot synthetic refs when image crop fails', async () => {
      const adapter = mockAdapter();
      const executor = new StoryboardSplitterExecutor({
        adapter,
        imageSlicer: vi.fn(async () => { throw new Error('CORS blocked'); }),
      });
      await expect(executor.execute(baseContext({ inputs: { image: mediaValue(fakeImage) } })))
        .rejects.toThrow('CORS blocked');
      expect(adapter.uploadImage).not.toHaveBeenCalled();
    });

    it('does not return a partial set if provider returns the wrong project or an empty ID', async () => {
      const adapter = mockAdapter();
      adapter.uploadImage.mockResolvedValueOnce({ mediaId: '', projectId: 'foreign', type: 'IMAGE' });
      const executor = new StoryboardSplitterExecutor({
        adapter,
        imageSlicer: async () => Array.from({ length: 9 }, () => jpeg),
      });
      await expect(executor.execute(baseContext({ inputs: { image: mediaValue(fakeImage) } })))
        .rejects.toThrow('not verified');
    });

    it('rejects images from another Flow project before any upload', async () => {
      const adapter = mockAdapter();
      const executor = new StoryboardSplitterExecutor({
        adapter,
        imageSlicer: async () => Array.from({ length: 9 }, () => jpeg),
      });
      await expect(executor.execute(baseContext({
        inputs: { image: mediaValue({ ...fakeImage, projectId: 'other-project' }) },
      }))).rejects.toThrow('different Google Flow project');
      expect(adapter.uploadImage).not.toHaveBeenCalled();
    });

  });

  describe('Builtin Pro Storyboard 9-Grid Template', () => {
    const STORYBOARD_ID = 'tpl-pro-storyboard-9grid-film';

    it('contains the professional Storyboard 9-Grid pipeline template', () => {
      const tpl = BUILTIN_TEMPLATES.find((t) => t.id === STORYBOARD_ID);
      expect(tpl).toBeDefined();
      expect(tpl?.title).toMatch(/Storyboard/i);
      expect(tpl?.templateKind).toBe('workflow');
    });

    it('splits a 4K-upscaled 3x3 T2I grid (never a raw T2I) and stitches the clips', () => {
      const tpl = BUILTIN_TEMPLATES.find((t) => t.id === STORYBOARD_ID)!;
      const splits = tpl.nodes.filter((n) => n.data.kind === 'storyboardSplit');
      expect(splits).toHaveLength(1);
      expect(String(splits[0].data.config.gridFormat ?? '3x3')).toBe('3x3');
      const feeders = tpl.edges.filter((e) => e.target === splits[0].id);
      expect(feeders).toHaveLength(1);
      const feeder = tpl.nodes.find((n) => n.id === feeders[0].source)!;
      expect(feeder.data.kind).toBe('imageUpscale');
      const upscaleFeeders = tpl.edges.filter((e) => e.target === feeder.id);
      expect(upscaleFeeders.map((e) => tpl.nodes.find((n) => n.id === e.source)?.data.kind)).toEqual(['t2i']);
      expect(tpl.nodes.some((n) => n.data.kind === 'videoConcat')).toBe(true);
    });

    it('wires the storyboardSplit pipeline nodes directly with 100% valid port handles', () => {
      const tpl = BUILTIN_TEMPLATES.find((t) => t.id === STORYBOARD_ID)!;
      expect(tpl.nodes.some((n) => n.data.kind === 'sceneGroup')).toBe(false);
      for (const edge of tpl.edges) {
        const sourceNode = tpl.nodes.find((n) => n.id === edge.source)!;
        const targetNode = tpl.nodes.find((n) => n.id === edge.target)!;
        expect(sourceNode).toBeDefined();
        expect(targetNode).toBeDefined();

        const sourcePorts = portsForKind(sourceNode.data.kind);
        const targetPorts = portsForKind(targetNode.data.kind);

        const hasSource = sourcePorts.outputs.some((p) => p.id === edge.sourceHandle);
        const hasTarget = targetPorts.inputs.some((p) => p.id === edge.targetHandle);

        expect(hasSource, `Missing output handle ${edge.sourceHandle} on ${sourceNode.data.kind}`).toBe(true);
        expect(hasTarget, `Missing input handle ${edge.targetHandle} on ${targetNode.data.kind}`).toBe(true);
      }
    });
  });
});
