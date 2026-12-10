// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React from 'react';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  captureAndPersistCanvasPreview,
  isLegacyStockPreviewSrc,
  type TemplateSamplePackage,
} from '../../src/ui/studio/templatePreviewMedia';
import { getMediaBlob } from '../../src/ui/studio/mediaStorage';
import * as StitchArtifactStore from '../../src/runtime/stitch/StitchArtifactStore';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { BUILTIN_TEMPLATES, saveCustomTemplate } from '../../src/ui/studio/workflowTemplates';
import { TemplateSampleShowcase } from '../../src/ui/studio/TemplateMediaPreview';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { SettingsModalDialog } from '../../src/ui/studio/SettingsModalDialog';
import { DEFAULT_SETTINGS } from '../../src/ui/studio/SettingsModal';
import { AGENT_TOOLS } from '../../src/agent/FlowGraphAgentTools';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Template sample preview capture, showcase UI, and live-run contracts', () => {
  it('prefers terminal video output over intermediate t2i frame and persists playable video + poster to IndexedDB', async () => {
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'video') {
        const videoEl = el as HTMLVideoElement;
        Object.defineProperty(videoEl, 'videoWidth', { value: 1280, configurable: true });
        Object.defineProperty(videoEl, 'videoHeight', { value: 720, configurable: true });
        let srcVal = '';
        Object.defineProperty(videoEl, 'src', {
          get: () => srcVal,
          set: (v: string) => {
            srcVal = v;
            queueMicrotask(() => {
              videoEl.onloadeddata?.(new Event('loadeddata'));
            });
          },
          configurable: true,
        });
      }
      if (tagName.toLowerCase() === 'canvas') {
        const canvasEl = el as HTMLCanvasElement;
        vi.spyOn(canvasEl, 'getContext').mockReturnValue({
          drawImage: vi.fn(),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(canvasEl, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/POSTERFRAME');
      }
      return el;
    }) as typeof document.createElement);

    const terminalVideoDataUrl = 'data:video/mp4;base64,AAAAIGZ0eXBpc29t';
    const nodes: FlowNode[] = [
      node('n-t2i', 't2i', 0, 0, {
        title: '01 · Intermediate Frame',
        result: { type: 'image', previewUrl: 'data:image/png;base64,INTERMEDIATE_IMAGE' },
      }),
      node('n-i2v', 'i2v', 300, 0, {
        title: '02 · Clip I2V',
        config: { aspectRatio: '16:9' },
        result: { type: 'video', previewUrl: 'data:video/mp4;base64,INTERMEDIATE_VIDEO' },
      }),
      node('n-concat', 'videoConcat', 600, 0, {
        title: '03 · Terminal Stitch',
        config: { aspectRatio: '9:16' },
        result: { type: 'video', previewUrl: terminalVideoDataUrl },
      }),
      node('n-dl', 'download', 900, 0, {
        title: '04 · Download',
      }),
    ];
    const edges: FlowEdge[] = [
      { id: 'e1', source: 'n-t2i', sourceHandle: 'image', target: 'n-i2v', targetHandle: 'image' },
      { id: 'e2', source: 'n-i2v', sourceHandle: 'video', target: 'n-concat', targetHandle: 'videos' },
      { id: 'e3', source: 'n-concat', sourceHandle: 'video', target: 'n-dl', targetHandle: 'media' },
    ];

    const captured = await captureAndPersistCanvasPreview(nodes, 'terminal-video-test', edges);
    expect(captured).toBeDefined();
    expect(captured?.kind).toBe('video');
    expect(captured?.aspect).toBe('9/16');
    expect(captured?.src).toMatch(/^idb:tpl-preview:/);
    expect(captured?.poster).toMatch(/^idb:tpl-preview:.*:poster$/);

    const storedVideo = await getMediaBlob(captured!.src.slice(4));
    const storedPoster = await getMediaBlob(captured!.poster!.slice(4));
    expect(storedVideo).toBe(terminalVideoDataUrl);
    expect(storedPoster).toBe('data:image/jpeg;base64,/9j/POSTERFRAME');
  });

  it('captures stitch-idb terminal artifacts from IndexedDB even without a live blob previewUrl', async () => {
    const projectId = 'proj-stitch-capture';
    const stitchBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const stitchBlob = new Blob([stitchBytes], { type: 'video/webm' });
    const stitchId = 'stitch-idb:test-terminal-artifact';
    vi.spyOn(StitchArtifactStore, 'loadStitchArtifact').mockResolvedValue({
      blob: stitchBlob,
      duration: 8,
      width: 1280,
      height: 720,
    });

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'video') {
        const videoEl = el as HTMLVideoElement;
        Object.defineProperty(videoEl, 'src', {
          get: () => '',
          set: () => {
            queueMicrotask(() => videoEl.onerror?.(new Event('error')));
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    const nodes: FlowNode[] = [
      node('s-img', 't2i', 0, 0, {
        result: { type: 'image', previewUrl: 'data:image/png;base64,UPSTREAM' },
      }),
      node('s-concat', 'videoConcat', 300, 0, {
        title: 'Stitch Output',
        config: { aspectRatio: '16:9' },
        result: { type: 'video', mediaId: stitchId, projectId, previewUrl: '' },
      }),
    ];

    const captured = await captureAndPersistCanvasPreview(nodes, 'stitch-idb-test');
    expect(captured?.kind).toBe('video');
    expect(captured?.src).toMatch(/^idb:tpl-preview:/);
    const savedVideo = await getMediaBlob(captured!.src.slice(4));
    expect(savedVideo).toMatch(/^data:video\/webm;base64,/);

    // saveCustomTemplate must leave nodes sanitized and not freeze the upstream T2I image
    const saved = saveCustomTemplate({
      title: 'Custom Stitch Video',
      description: 'Video workflow',
      category: 'custom',
      templateKind: 'workflow',
      tags: ['Custom'],
      nodes,
      edges: [],
    });
    expect(saved.preview?.kind).toBe('video');
    expect(saved.nodes[0].data.result).toBeUndefined();
  });

  it('flags flat legacy stock filenames while allowing scoped live-run template-previews/<id>/ paths', () => {
    expect(isLegacyStockPreviewSrc('template-previews/tpl-character-sheet-studio.jpg')).toBe(true);
    expect(isLegacyStockPreviewSrc('template-previews/tpl-professional-film60-character-lock.mp4')).toBe(true);
    expect(isLegacyStockPreviewSrc('template-previews/tpl-pro-image-studio-2k/sample-output.webp')).toBe(false);
  });

  it('renders verified sample metadata, reference strip, and compare views across before-after, variants, storyboard, and continuity modes', () => {
    const onZoom = vi.fn();
    const baseMeta = {
      models: ['Omni 1.2 Flash', 'Veo 3.1 - Lite'],
      durationSec: 16,
      aspectRatio: '16:9',
      resolution: '1280×720',
      creditsUsed: 40,
      verifiedAt: '2026-12-06T12:00:00.000Z',
      runId: 'run-verified-1',
      source: 'flowgraph-live-run' as const,
    };

    const verifiedSample: TemplateSamplePackage = {
      thumbnail: { kind: 'image', src: 'template-previews/x/thumb.webp', alt: 'Thumb', aspect: '16/9' },
      preview: { kind: 'video', src: 'template-previews/x/out.mp4', poster: 'template-previews/x/poster.jpg', alt: 'Out', aspect: '16/9' },
      referenceAssets: [
        { role: 'reference', label: 'Hero Ref A', media: { kind: 'image', src: 'template-previews/x/ref-a.webp', alt: 'Hero Ref A' } },
      ],
      sampleOutput: { kind: 'video', src: 'template-previews/x/out.mp4', poster: 'template-previews/x/poster.jpg', alt: 'Out', aspect: '16/9' },
      compare: {
        mode: 'variants',
        label: 'So sánh 2 biến thể Batch',
        items: [
          { role: 'variant', label: 'Biến thể 0 (Đã chọn)', media: { kind: 'image', src: 'template-previews/x/v0.webp', alt: 'V0' } },
          { role: 'variant', label: 'Biến thể 1', media: { kind: 'image', src: 'template-previews/x/v1.webp', alt: 'V1' } },
        ],
      },
      metadata: baseMeta,
    };

    const { rerender, container } = render(
      <TemplateSampleShowcase sample={verifiedSample} onOpenLightbox={onZoom} />,
    );
    expect(container.textContent).toContain('Omni 1.2 Flash');
    expect(container.textContent).toContain('40 credits · Verified');
    expect(container.textContent).toContain('Hero Ref A');
    expect(container.textContent).toContain('Biến thể 0 (Đã chọn)');
    expect(container.textContent).toContain('Biến thể 1');

    // Unverified credits (null) must NEVER display "Verified"
    rerender(
      <TemplateSampleShowcase
        sample={{
          ...verifiedSample,
          metadata: { ...baseMeta, creditsUsed: null },
          compare: {
            mode: 'before-after',
            label: 'So sánh Trước / Sau Upscale',
            items: [
              { role: 'before', label: 'Trước', resolution: '640×360', media: { kind: 'image', src: 'template-previews/x/before.webp', alt: 'Before' } },
              { role: 'after', label: 'Sau 2K', resolution: '2560×1440', media: { kind: 'image', src: 'template-previews/x/after.webp', alt: 'After' } },
            ],
          },
        }}
        onOpenLightbox={onZoom}
      />,
    );
    expect(container.textContent).not.toContain('Verified');
    expect(container.textContent).toContain('Credits chưa xác minh');
    expect(screen.getByRole('slider', { name: /So sánh Trước và Sau/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Song song/i }));
    expect(container.querySelector('.tpl-compare-grid.is-2col')).toBeTruthy();

    // Storyboard grid + final video
    rerender(
      <TemplateSampleShowcase
        sample={{
          ...verifiedSample,
          compare: {
            mode: 'storyboard-video',
            label: 'Lưới Storyboard 3×3 & Video hoàn chỉnh',
            items: [
              { role: 'storyboard', label: 'Lưới 3×3 (4K)', media: { kind: 'image', src: 'template-previews/x/grid.webp', alt: 'Grid' } },
              { role: 'sample-output', label: 'Video hoàn chỉnh', media: { kind: 'video', src: 'template-previews/x/film.mp4', poster: 'template-previews/x/poster.jpg', alt: 'Film' } },
            ],
          },
        }}
        onOpenLightbox={onZoom}
      />,
    );
    expect(container.textContent).toContain('Lưới 3×3 (4K)');
    expect(container.querySelector('.tpl-compare-grid video')).toBeTruthy();
  });

  it('displays integrated tpl-pro-image-studio-2k sample in TemplatesModal without claiming Verified credits when creditsUsed is null', () => {
    const img2k = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-image-studio-2k')!;
    expect(img2k.sample?.metadata.source).toBe('flowgraph-live-run');

    const { container } = render(
      <TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: img2k.title }));

    const inspector = container.querySelector('.tpl-inspector-panel')!;
    expect(inspector.querySelector('.tpl-inspector-media img')?.getAttribute('src')).toContain(
      'template-previews/tpl-pro-image-studio-2k/sample-output.webp',
    );
    expect(inspector.textContent).toContain('1536×2752');
    expect(inspector.textContent).toContain('Nano Banana Pro');
    expect(inspector.textContent).toContain('Credits chưa xác minh');
    expect(inspector.textContent).not.toContain('Verified');

    const batchTpl = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-image-batch-select')!;
    expect(batchTpl.sample?.metadata.source).toBe('flowgraph-live-run');
    fireEvent.click(screen.getByRole('button', { name: batchTpl.title }));
    expect(inspector.textContent).toContain('0 credits · Verified');
    expect(inspector.textContent).toContain('Biến thể 0 (Đã chọn)');
    expect(inspector.textContent).toContain('Biến thể 1');
  });

  it('validates all built-in templates with live-run sample packages on disk have valid byte budgets, zero orphan files, and honest empty states for uncaptured templates', () => {
    const publicDir = resolve(__dirname, '../../public');
    expect(BUILTIN_TEMPLATES).toHaveLength(20);
    const referencedRelPaths = new Set<string>();
    const withSamples = BUILTIN_TEMPLATES.filter((tpl) => tpl.sample !== undefined);
    const withoutSamples = BUILTIN_TEMPLATES.filter((tpl) => tpl.sample === undefined);
    expect(withSamples).toHaveLength(16);
    expect(withoutSamples.map((tpl) => tpl.id).sort()).toEqual([
      'tpl-pro-local-image-watermark-clean',
      'tpl-pro-local-video-watermark-clean',
      'tpl-pro-photo-to-video-8s',
      'tpl-pro-vn-reality-drama-12scene-9x16',
    ]);
    for (const tpl of withoutSamples) {
      expect(tpl.preview, `uncaptured built-in ${tpl.id} must omit fake preview media`).toBeUndefined();
    }

    for (const tpl of withSamples) {
      expect(tpl.sample, `missing sample on built-in template ${tpl.id}`).toBeDefined();
      const sample = tpl.sample!;
      expect(sample.metadata.source).toBe('flowgraph-live-run');
      expect(sample.metadata.runId.trim().length).toBeGreaterThan(0);
      expect(sample.metadata.models.length).toBeGreaterThan(0);

      const thumbAbs = resolve(publicDir, sample.thumbnail.src);
      expect(existsSync(thumbAbs), `missing thumbnail: ${sample.thumbnail.src}`).toBe(true);
      expect(statSync(thumbAbs).size, `${tpl.id} thumb exceeds 150 KB`).toBeLessThanOrEqual(150 * 1024);

      const allPaths = [
        sample.thumbnail.src,
        sample.preview.src,
        sample.preview.poster,
        sample.sampleOutput.src,
        sample.sampleOutput.poster,
        ...sample.referenceAssets.flatMap((a) => [a.media.src, a.media.poster]),
        ...(sample.compare?.items.flatMap((a) => [a.media.src, a.media.poster]) ?? []),
      ].filter((p): p is string => typeof p === 'string' && p.length > 0);
      for (const rel of allPaths) {
        expect(rel.startsWith(`template-previews/${tpl.id}/`), `${tpl.id}: ${rel}`).toBe(true);
        const abs = resolve(publicDir, rel);
        expect(existsSync(abs), `missing on disk: ${rel}`).toBe(true);
        if (rel.endsWith('.mp4')) {
          expect(statSync(abs).size, `${tpl.id} video exceeds 6 MB: ${rel}`).toBeLessThanOrEqual(6 * 1024 * 1024);
        }
        referencedRelPaths.add(rel);
      }
    }

    // Ensure zero old stock/unreferenced files remain under public/template-previews
    const previewsRoot = resolve(publicDir, 'template-previews');
    const walkFiles = (dir: string, acc: string[] = []): string[] => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walkFiles(full, acc);
        else acc.push(full);
      }
      return acc;
    };
    const allDiskFiles = walkFiles(previewsRoot).map((abs) =>
      abs.slice(publicDir.length + 1).replace(/\\/g, '/'),
    );
    const orphans = allDiskFiles.filter((rel) => !referencedRelPaths.has(rel));
    expect(orphans, `unreferenced files under public/template-previews: ${orphans.join(', ')}`).toEqual([]);
  });

  it('derives the AI Director tool count dynamically from AGENT_TOOLS in SettingsModalDialog', () => {
    render(
      <SettingsModalDialog
        open
        onClose={vi.fn()}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Hệ thống & Log/i }));
    expect(screen.getByText(new RegExp(`mở toàn bộ ${AGENT_TOOLS.length} công cụ`))).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('37 công cụ');
  });
});
