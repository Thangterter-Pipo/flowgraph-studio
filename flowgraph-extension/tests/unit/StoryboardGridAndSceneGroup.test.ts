import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  StoryboardSplitterExecutor,
  computeStoryboardCellRects,
  detectOuterStoryboardBorderTrimFromPixels,
  detectUniformGutterTrimFromPixels,
} from '../../src/runtime/executors/StoryboardSplitterExecutor';
import { BUILTIN_TEMPLATES } from '../../src/ui/studio/workflowTemplates';
import { portsForKind } from '../../src/ui/studio/ports';
import { mediaValue } from '../../src/runtime/RuntimeValue';
import { auditPrompt } from '../../src/ui/studio/promptSkills/promptRules';
import { CORE_SYSTEM } from '../../src/agent/core/SYSTEM';
import { skillRegistry } from '../../src/agent/skills/registry';
import { compileVideoIntent } from '../../src/agent/planner/WorkflowPlanner';
import { generateWorkflowFromPrompt } from '../../src/ui/studio/CopilotGraphGenerator';
import type { NodeExecutionContext } from '../../src/engine/execution/NodeExecutor';

function createRgbaBuffer(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = fill(x, y);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return data;
}

/** Colorful textured 3x3 scene color unique to each cell (never neutral white/black). */
function scenePixelColor(
  x: number,
  y: number,
  contentX: number,
  contentY: number,
  contentW: number,
  contentH: number,
): [number, number, number] {
  const relX = Math.max(0, x - contentX);
  const relY = Math.max(0, y - contentY);
  const col = Math.min(2, Math.floor((relX * 3) / Math.max(1, contentW)));
  const row = Math.min(2, Math.floor((relY * 3) / Math.max(1, contentH)));
  const cellIndex = row * 3 + col;
  const palette: ReadonlyArray<[number, number, number]> = [
    [185, 72, 58],
    [54, 148, 112],
    [62, 108, 192],
    [198, 142, 48],
    [142, 72, 168],
    [48, 156, 174],
    [176, 86, 128],
    [98, 158, 62],
    [192, 112, 64],
  ];
  const [br, bg, bb] = palette[cellIndex];
  const wave = ((relX * 3 + relY * 5) % 21) - 10;
  return [
    Math.max(20, Math.min(235, br + wave)),
    Math.max(20, Math.min(235, bg - Math.floor(wave / 2))),
    Math.max(20, Math.min(235, bb + Math.floor(wave / 3))),
  ];
}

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

    it('enforces full-bleed edge-to-edge 3x3 prompt rules and forbids white borders & film-strip sprocket holes', () => {
      const tpl = BUILTIN_TEMPLATES.find((t) => t.id === STORYBOARD_ID)!;
      const promptNode = tpl.nodes.find((n) => n.id === 'sb9-grid-prompt')!;
      const prompt = String(promptNode.data.config.prompt ?? '');
      expect(prompt).toMatch(/full-bleed/i);
      expect(prompt).toMatch(/edge-to-edge/i);
      expect(prompt).toMatch(/100%/i);
      expect(prompt).toMatch(/no white borders/i);
      expect(prompt).toMatch(/no outer margins/i);
      expect(prompt).toMatch(/no padding/i);
      expect(prompt).toMatch(/no film-strip sprocket holes/i);
      expect(prompt).toMatch(/no black outer frame/i);
      expect(prompt).toMatch(/no paper background/i);
      expect(prompt).toMatch(/no rounded corners/i);
      expect(prompt).toMatch(/no text/i);
      expect(prompt).toMatch(/no numbers/i);
      expect(prompt).toMatch(/no watermarks/i);
      expect(prompt).not.toMatch(/contact sheet/i);
      expect(prompt).not.toMatch(/storyboard page/i);
      expect(prompt).not.toMatch(/framed panels/i);
      expect(auditPrompt(prompt).filter((i) => i.severity !== 'INFO')).toEqual([]);
    });
  });

  describe('AI Director & Planner Full-Bleed Borderless Prompt Rules', () => {
    it('encodes full-bleed borderless rules for T2I keyframes and Storyboard grids in CORE_SYSTEM and skills', () => {
      expect(CORE_SYSTEM).toMatch(/full-bleed edge-to-edge/i);
      expect(CORE_SYSTEM).toMatch(/white borders/i);
      expect(CORE_SYSTEM).toMatch(/film-strip sprocket holes/i);

      const promptSkill = skillRegistry['prompt-engineering'].instruction;
      expect(promptSkill).toMatch(/full-bleed edge-to-edge/i);
      expect(promptSkill).toMatch(/zero white borders/i);
      expect(promptSkill).toMatch(/film-strip sprocket holes/i);
      expect(promptSkill).toMatch(/contact sheet/i);

      const shotSkill = skillRegistry['shot-planning'].instruction;
      expect(shotSkill).toMatch(/full-bleed edge-to-edge/i);
      expect(shotSkill).toMatch(/no white borders/i);
    });

    it('generates borderless full-bleed master prompts in CopilotGraphGenerator 9-grid strategy', async () => {
      const { template } = await generateWorkflowFromPrompt('Cửu cung 9 ô cô gái tìm thấy tấm bưu thiếp trong mưa');
      const masterPrompt = String(
        template.nodes.find((n) => n.id === 'cp-prompt-master')?.data.config.prompt ?? '',
      );
      expect(masterPrompt).toMatch(/full-bleed edge-to-edge/i);
      expect(masterPrompt).toMatch(/no white borders/i);
      expect(masterPrompt).toMatch(/no film-strip sprocket holes/i);
      expect(masterPrompt).not.toMatch(/numbered panels/i);
      expect(auditPrompt(masterPrompt).filter((i) => i.severity !== 'INFO')).toEqual([]);
    });

    it('adds full-bleed borderless guidance to WorkflowPlanner still keyframes', () => {
      const plan = compileVideoIntent(
        {
          genre: 'narrative',
          durationSeconds: 8,
          aspectRatio: '16:9',
          style: 'cinematic photoreal',
          entities: [{ id: 'hero', description: 'Woman in charcoal wool coat', consistency: 'strict' }],
          shots: [
            {
              id: 's1',
              action: 'Woman reads an old postcard inside a rainy post office',
              durationSeconds: 8,
              entityIds: ['hero'],
              boundary: 'initial',
              strategy: 'keyframe_i2v',
            },
          ],
        },
        'proj-borderless',
      );
      const keyframePrompt = String(
        plan.nodes.find((n) => n.alias === 'shot0keyp')?.config.prompt ?? '',
      );
      expect(keyframePrompt).toMatch(/full-bleed edge-to-edge/i);
      expect(keyframePrompt).toMatch(/no white borders/i);
    });
  });

  describe('Defensive Outer-Border & Sprocket-Strip Trimming', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('trims thick white outer margins + AA gray seam + black film-strip sprocket borders on all 4 sides', () => {
      const width = 600;
      const height = 450;
      const whiteX = 18;
      const whiteY = 14;
      const aa = 1;
      const blackOuter = 3;
      const sprocket = 10;
      const blackInner = 3;
      const totalX = whiteX + aa + blackOuter + sprocket + blackInner; // 35px (5.8%)
      const totalY = whiteY + aa + blackOuter + sprocket + blackInner; // 31px (6.9%)

      const pixels = createRgbaBuffer(width, height, (x, y) => {
        const dx = Math.min(x, width - 1 - x);
        const dy = Math.min(y, height - 1 - y);
        const inXContent = dx >= totalX;
        const inYContent = dy >= totalY;
        if (inXContent && inYContent) {
          return scenePixelColor(x, y, totalX, totalY, width - 2 * totalX, height - 2 * totalY);
        }
        // White outer margin
        if (dx < whiteX || dy < whiteY) return [250, 249, 246];
        // 1px anti-aliased gray seam between white margin and black film strip
        if (dx < whiteX + aa || dy < whiteY + aa) return [132, 132, 130];
        // Outer solid black band of film strip
        if (dx < whiteX + aa + blackOuter || dy < whiteY + aa + blackOuter) return [14, 14, 15];
        // Sprocket perforation bands (periodic white rectangles inside black film strip)
        const inTopBottomSprocket = dy >= whiteY + aa + blackOuter && dy < whiteY + aa + blackOuter + sprocket;
        const inLeftRightSprocket = dx >= whiteX + aa + blackOuter && dx < whiteX + aa + blackOuter + sprocket;
        if (inTopBottomSprocket && x % 24 < 10) return [245, 245, 242];
        if (inLeftRightSprocket && y % 22 < 9) return [245, 245, 242];
        // Remainder of black film strip (pillars + inner black band)
        return [16, 15, 14];
      });

      const trim = detectOuterStoryboardBorderTrimFromPixels(pixels, width, height);
      expect(trim).toEqual({ top: totalY, bottom: totalY, left: totalX, right: totalX });

      const rects = computeStoryboardCellRects(width, height, '3x3', true, trim);
      expect(rects).toHaveLength(9);
      // Top-left panel starts cleanly at the inner scene edge (past white margin + sprocket strip)
      expect(rects[0].x).toBe(totalX);
      expect(rects[0].y).toBe(totalY);
      // Bottom-right panel ends cleanly at the inner scene boundary
      expect(rects[8].x + rects[8].width).toBe(width - totalX);
      expect(rects[8].y + rects[8].height).toBe(height - totalY);
    });

    it('trims top/bottom film-strip sprockets with edge codes while leaving clean sides at 0', () => {
      const width = 600;
      const height = 450;
      const whiteY = 10;
      const blackTop = 4;
      const edgeCode = 4; // dark band with sparse amber film edge numbers
      const sprocket = 10;
      const blackInner = 4;
      const totalY = whiteY + blackTop + edgeCode + sprocket + blackInner; // 32px (7.1%)

      const pixels = createRgbaBuffer(width, height, (x, y) => {
        const dy = Math.min(y, height - 1 - y);
        if (dy >= totalY) {
          return scenePixelColor(x, y, 0, totalY, width, height - 2 * totalY);
        }
        if (dy < whiteY) return [248, 248, 248];
        if (dy < whiteY + blackTop) return [12, 12, 12];
        if (dy < whiteY + blackTop + edgeCode) {
          // Sparse warm amber "KODAK 400" speckles on 85% black film stock
          return x % 40 < 4 ? [220, 165, 65] : [14, 14, 14];
        }
        if (dy < whiteY + blackTop + edgeCode + sprocket) {
          return x % 26 < 11 ? [242, 242, 240] : [14, 14, 14];
        }
        return [14, 14, 14];
      });

      const trim = detectOuterStoryboardBorderTrimFromPixels(pixels, width, height);
      expect(trim).toEqual({ top: totalY, bottom: totalY, left: 0, right: 0 });
    });

    it('handles 4K-scale outer borders wider than 48px while capping conservatively at 10% per edge', () => {
      const width = 2000;
      const height = 1200;
      const borderX = 120; // 6% (> legacy 48px cap)
      const borderY = 72;  // 6% (> legacy 48px cap)

      const pixels = createRgbaBuffer(width, height, (x, y) => {
        const dx = Math.min(x, width - 1 - x);
        const dy = Math.min(y, height - 1 - y);
        if (dx < borderX || dy < borderY) return [246, 246, 246];
        return scenePixelColor(x, y, borderX, borderY, width - 2 * borderX, height - 2 * borderY);
      });

      const trim = detectOuterStoryboardBorderTrimFromPixels(pixels, width, height);
      expect(trim).toEqual({ top: borderY, bottom: borderY, left: borderX, right: borderX });

      // Oversized 18% white frame must still be conservatively capped at 10%
      const oversized = createRgbaBuffer(300, 300, (x, y) => {
        const dx = Math.min(x, 299 - x);
        const dy = Math.min(y, 299 - y);
        if (dx < 54 || dy < 54) return [255, 255, 255];
        return scenePixelColor(x, y, 54, 54, 192, 192);
      });
      const capped = detectOuterStoryboardBorderTrimFromPixels(oversized, 300, 300);
      expect(capped).toEqual({ top: 30, bottom: 30, left: 30, right: 30 });
    });

    it('leaves full-bleed images completely untouched, including tricky dark skies, bright corners, and single noir windows', () => {
      const width = 450;
      const height = 360;

      // 1) Standard full-bleed colorful 3x3 storyboard
      const fullBleed = createRgbaBuffer(width, height, (x, y) =>
        scenePixelColor(x, y, 0, 0, width, height),
      );
      expect(detectOuterStoryboardBorderTrimFromPixels(fullBleed, width, height)).toEqual({
        top: 0, bottom: 0, left: 0, right: 0,
      });

      // 2) Full-bleed image where panel 1 (top-left) has a bright white wall & dark night blue sky across top
      const trickySkyAndCorner = createRgbaBuffer(width, height, (x, y) => {
        if (y < 60 && x < 150) return [252, 252, 252]; // bright white wall in cell 1 only
        if (y < 50) return [16, 28, 52]; // dark blue night sky across cells 2-3 (chroma = 36 > 24)
        return scenePixelColor(x, y, 0, 0, width, height);
      });
      expect(detectOuterStoryboardBorderTrimFromPixels(trickySkyAndCorner, width, height)).toEqual({
        top: 0, bottom: 0, left: 0, right: 0,
      });

      // 3) Full-bleed monochrome noir scene with 1 bright doorway touching the top edge (only 2 transitions, not periodic sprockets)
      const noirDoorway = createRgbaBuffer(width, height, (x, y) => {
        if (y < 40) {
          return x >= 190 && x <= 260 ? [245, 245, 245] : [20, 20, 20];
        }
        const grad = 45 + ((x * 2 + y * 3) % 140);
        return [grad, grad, grad];
      });
      expect(detectOuterStoryboardBorderTrimFromPixels(noirDoorway, width, height)).toEqual({
        top: 0, bottom: 0, left: 0, right: 0,
      });

      // Full-bleed cell rects must preserve outer image boundaries cleanly
      const rects = computeStoryboardCellRects(width, height, '3x3', true, { top: 0, bottom: 0, left: 0, right: 0 });
      expect(rects[0].x).toBe(0);
      expect(rects[0].y).toBe(0);
      expect(rects[8].x + rects[8].width).toBe(width);
      expect(rects[8].y + rects[8].height).toBe(height);
    });

    it('trims per-cell uniform white/black gutters and internal sprocket dividers while preserving full-bleed cells', () => {
      const w = 240;
      const h = 180;
      const borderedCell = createRgbaBuffer(w, h, (x, y) => {
        if (y < 6) return [250, 250, 250]; // white top gutter
        if (y >= h - 8) {
          // internal sprocket divider at bottom of cell
          return x % 20 < 8 ? [242, 242, 242] : [14, 14, 14];
        }
        if (x < 5 || x >= w - 5) return [12, 12, 12]; // thin black side gutters
        return [160, 92, 64];
      });
      expect(detectUniformGutterTrimFromPixels(borderedCell, w, h)).toEqual({
        top: 6, bottom: 8, left: 5, right: 5,
      });

      const cleanCell = createRgbaBuffer(w, h, (x, y) => scenePixelColor(x, y, 0, 0, w, h));
      expect(detectUniformGutterTrimFromPixels(cleanCell, w, h)).toEqual({
        top: 0, bottom: 0, left: 0, right: 0,
      });
    });

    it('executes end-to-end canvas slicing that strips white + sprocket borders before splitting into 9 clean panels', async () => {
      const srcW = 360;
      const srcH = 270;
      const whiteX = 12;
      const whiteY = 9;
      const filmX = 10;
      const filmY = 9;
      const totalX = whiteX + filmX; // 22px (6.1%)
      const totalY = whiteY + filmY; // 18px (6.7%)
      const srcPixels = createRgbaBuffer(srcW, srcH, (x, y) => {
        const dx = Math.min(x, srcW - 1 - x);
        const dy = Math.min(y, srcH - 1 - y);
        if (dx >= totalX && dy >= totalY) {
          return scenePixelColor(x, y, totalX, totalY, srcW - 2 * totalX, srcH - 2 * totalY);
        }
        if (dx < whiteX || dy < whiteY) return [252, 252, 252];
        if (dy >= whiteY + 2 && dy < totalY - 2 && x % 18 < 7) return [246, 246, 246];
        if (dx >= whiteX + 2 && dx < totalX - 2 && y % 16 < 6) return [246, 246, 246];
        return [12, 12, 12];
      });

      interface FakePixelSource {
        width: number;
        height: number;
        pixels: Uint8ClampedArray;
      }
      const uploadedBuffers: FakePixelSource[] = [];

      class FakeCanvas {
        width = 0;
        height = 0;
        pixels = new Uint8ClampedArray(0);

        getContext() {
          return {
            imageSmoothingQuality: 'high',
            drawImage: (
              source: FakePixelSource,
              sx: number, sy: number, sw: number, sh: number,
              dx: number, dy: number, dw: number, dh: number,
            ) => {
              if (this.pixels.length !== this.width * this.height * 4) {
                this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
              }
              for (let y = 0; y < dh; y += 1) {
                const srcRow = Math.min(source.height - 1, Math.max(0, Math.floor(sy + (y * sh) / dh)));
                for (let x = 0; x < dw; x += 1) {
                  const srcCol = Math.min(source.width - 1, Math.max(0, Math.floor(sx + (x * sw) / dw)));
                  const sIdx = (srcRow * source.width + srcCol) * 4;
                  const dIdx = ((dy + y) * this.width + (dx + x)) * 4;
                  this.pixels[dIdx] = source.pixels[sIdx];
                  this.pixels[dIdx + 1] = source.pixels[sIdx + 1];
                  this.pixels[dIdx + 2] = source.pixels[sIdx + 2];
                  this.pixels[dIdx + 3] = source.pixels[sIdx + 3];
                }
              }
            },
            getImageData: (x: number, y: number, w: number, h: number) => {
              const out = new Uint8ClampedArray(w * h * 4);
              for (let row = 0; row < h; row += 1) {
                const srcStart = ((y + row) * this.width + x) * 4;
                out.set(this.pixels.subarray(srcStart, srcStart + w * 4), row * w * 4);
              }
              return { data: out, width: w, height: h };
            },
          };
        }

        toDataURL() {
          const idx = uploadedBuffers.push({
            width: this.width,
            height: this.height,
            pixels: new Uint8ClampedArray(this.pixels),
          }) - 1;
          return `data:image/jpeg;base64,${Buffer.from(`shot-${idx}`).toString('base64')}`;
        }
      }

      class FakeImage {
        crossOrigin = '';
        naturalWidth = srcW;
        naturalHeight = srcH;
        width = srcW;
        height = srcH;
        pixels = srcPixels;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      }

      vi.stubGlobal('Image', FakeImage);
      vi.stubGlobal('document', {
        createElement: (tag: string) => {
          if (tag === 'canvas') return new FakeCanvas();
          throw new Error(`Unexpected tag ${tag}`);
        },
      });

      let count = 0;
      const adapter = {
        uploadImage: vi.fn(async ({ projectId }: { projectId: string }) => ({
          mediaId: `clean-shot-${++count}`,
          projectId,
          type: 'IMAGE' as const,
        })),
        resolvePreviewUrl: vi.fn(async () => 'https://example.com/bordered-grid.jpg'),
      };
      const executor = new StoryboardSplitterExecutor({ adapter });
      const res = await executor.execute(baseContext({
        inputs: {
          image: mediaValue({
            provider: 'GOOGLE_FLOW',
            type: 'IMAGE',
            mediaId: 'bordered-grid',
            projectId: 'proj-123',
            previewUrl: 'https://example.com/bordered-grid.jpg',
          }),
        },
        config: { gridFormat: '3x3', cleanBorders: 'true' },
      }));

      expect(Object.keys(res.outputs)).toHaveLength(9);
      expect(uploadedBuffers).toHaveLength(9);
      // Verify ZERO outer white border or black sprocket pixels leaked into ANY of the 9 output shots
      for (const shot of uploadedBuffers) {
        expect(shot.width).toBeGreaterThanOrEqual(100);
        expect(shot.height).toBeGreaterThanOrEqual(75);
        for (let i = 0; i < shot.pixels.length; i += 4) {
          const r = shot.pixels[i];
          const g = shot.pixels[i + 1];
          const b = shot.pixels[i + 2];
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const isBorderPixel = chroma < 10 && (lum < 25 || lum > 240);
          expect(isBorderPixel).toBe(false);
        }
      }
    });
  });
});
