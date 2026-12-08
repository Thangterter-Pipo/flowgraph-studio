// @vitest-environment happy-dom
import React, { type ComponentProps } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { node, type FlowEdge, type FlowNode } from '../../src/ui/studio/model';
import { friendlyError } from '../../src/ui/studio/errorCopy';
import { DirectorExecutionTrace } from '../../src/ui/studio/DirectorExecutionTrace';
import {
  retryFailedNodeRun,
  type RunWorkflowExecutionContext,
} from '../../src/ui/studio/runWorkflowExecution';
import {
  BUILTIN_TEMPLATES,
  loadAllTemplates,
  saveCustomTemplate,
} from '../../src/ui/studio/workflowTemplates';
import {
  applyQuickBriefToValues,
  extractTemplateVariables,
  resolveTemplateWithVariables,
  validateTemplateAspectRatio,
  validateTemplateDuration,
} from '../../src/ui/studio/videoTemplateVariables';
import { TemplatesModal } from '../../src/ui/studio/TemplatesModal';
import { MediaLibrary } from '../../src/ui/studio/MediaLibrary';
import { markBatchRefused } from '../../src/ui/studio/batchTransportFallback';

const reactFlowMock = vi.hoisted(() => ({
  nodes: [] as FlowNode[],
  edges: [] as FlowEdge[],
}));

vi.mock('@xyflow/react', () => ({
  Handle: ({
    id,
    type,
    position,
    className,
    title,
    onMouseDown,
    onClick,
  }: {
    id?: string;
    type: string;
    position: string;
    className?: string;
    title?: string;
    onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
    onClick?: React.MouseEventHandler<HTMLDivElement>;
  }) => (
    <div
      data-testid={`handle-${type}-${id}`}
      data-handleid={id}
      data-handletype={type}
      data-position={position}
      className={className}
      title={title}
      onMouseDown={onMouseDown}
      onClick={onClick}
    />
  ),
  Position: { Left: 'left', Right: 'right' },
  useUpdateNodeInternals: () => () => {},
  useReactFlow: () => ({
    getNodes: () => reactFlowMock.nodes,
    getEdges: () => reactFlowMock.edges,
  }),
}));

import WorkflowNode from '../../src/ui/studio/WorkflowNode';
import {
  COMPATIBLE_MENU_MIN_TOP_PX,
  CompatibleNodesMenu,
  computeCompatibleMenuBounds,
} from '../../src/ui/studio/nodes/base/CompatibleNodesMenu';

beforeEach(() => {
  localStorage.clear();
  reactFlowMock.nodes = [];
  reactFlowMock.edges = [];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Wave 2 — Multi-Port <Handle> Separation, Drag-vs-Click & CompatibleNodesMenu', () => {
  it.each([
    ['interpolation', ['startImage', 'endImage', 'prompt']],
    ['i2v', ['image', 'references', 'prompt']],
    ['t2i', ['references', 'prompt']],
    ['videoConcat', ['videos', 'prompt']],
    ['reference', ['references', 'prompt']],
  ])('separates input Handle top coordinates cleanly on multi-input %s node', (kind, expectedIds) => {
    const n = node(`n-${kind}`, kind, 0, 0);
    const { container } = render(
      <WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    const anchors = [...container.querySelectorAll<HTMLElement>('.single-port-anchor.in')];
    expect(anchors.map((a) => a.dataset.portId)).toEqual(expectedIds);
    const tops = anchors.map((a) => a.style.top);
    // Every input handle MUST have a distinct top coordinate (no stacking all at 50%).
    expect(new Set(tops).size).toBe(expectedIds.length);
    for (const id of expectedIds) {
      const handle = screen.getByTestId(`handle-target-${id}`);
      expect(handle.getAttribute('title')).toContain('Cổng vào:');
    }
  });

  it('allows wire drag without opening menu when pointer moves > 5px, while single click opens CompatibleNodesMenu', () => {
    const t2i = node('src-1', 't2i', 0, 0);
    const interp = node('dst-1', 'interpolation', 300, 0);
    reactFlowMock.nodes = [t2i, interp];

    render(
      <WorkflowNode {...({ id: t2i.id, data: t2i.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );

    const outHandle = screen.getByTestId('handle-source-image');
    // Simulate drag gesture (mousedown at x=10 -> click at x=45): must NOT open menu.
    fireEvent.mouseDown(outHandle, { clientX: 10, clientY: 10 });
    fireEvent.click(outHandle, { clientX: 45, clientY: 12 });
    expect(screen.queryByRole('dialog')).toBeNull();

    // Simulate single click (mousedown at x=10 -> click at x=11): MUST open menu.
    fireEvent.mouseDown(outHandle, { clientX: 10, clientY: 10 });
    fireEvent.click(outHandle, { clientX: 11, clientY: 10 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('lists BOTH startImage and endImage of interpolation in CompatibleNodesMenu and closes only on outside click or Escape', () => {
    const t2i = node('img-1', 't2i', 0, 0, { title: 'Ảnh Keyframe' });
    const interp = node('interp-1', 'interpolation', 300, 0, { title: 'Chuyển cảnh' });
    reactFlowMock.nodes = [t2i, interp];

    const onClose = vi.fn();
    const onConnect = vi.fn();
    render(
      <CompatibleNodesMenu
        side="out"
        portId="image"
        nodeId={t2i.id}
        nodeKind="t2i"
        nodeTitle="Ảnh Keyframe"
        position={{ x: 200, y: 12 }}
        onClose={onClose}
        onConnect={onConnect}
        onDisconnect={vi.fn()}
      />,
    );

    const menu = screen.getByRole('dialog');
    // Must clamp top >= 64px so it never overlaps topbar
    expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(COMPATIBLE_MENU_MIN_TOP_PX);

    // Must NOT close abruptly on mouseLeave
    fireEvent.mouseLeave(menu);
    expect(onClose).not.toHaveBeenCalled();

    // Both Start and End ports of interpolation must appear
    const connectEndBtn = screen.getByRole('button', { name: 'Nối Chuyển cảnh (endImage)' });
    expect(screen.getByRole('button', { name: 'Nối Chuyển cảnh (startImage)' })).toBeInTheDocument();
    fireEvent.click(connectEndBtn);
    expect(onConnect).toHaveBeenCalledWith('img-1', 'image', 'interp-1', 'endImage');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes CompatibleNodesMenu on Escape and outside click, and clamps bounds on short viewports', () => {
    const bounds = computeCompatibleMenuBounds('out', { x: 100, y: 5 }, { width: 900, height: 420 });
    expect(bounds.top).toBeGreaterThanOrEqual(64);
    expect(bounds.top + bounds.maxHeight).toBeLessThanOrEqual(420);

    const onClose = vi.fn();
    render(
      <CompatibleNodesMenu
        side="in"
        portId="endImage"
        nodeId="interp-1"
        nodeKind="interpolation"
        nodeTitle="Start - End Frame"
        position={{ x: 50, y: 10 }}
        onClose={onClose}
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('hides .node-error-banner when collapsed and has zero dead showAdvancedSettings code', () => {
    const n = node('fail-1', 't2i', 0, 0);
    n.data.status = 'failed';
    n.data.errorCode = 'UI_NOT_READY';
    n.data.errorMessage = 'Trang chưa sẵn sàng';

    render(
      <WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn node' }));
    expect(screen.queryByRole('alert')).toBeNull();

    const workflowNodeSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/WorkflowNode.tsx'), 'utf8');
    expect(workflowNodeSrc).not.toContain('showAdvancedSettings');
  });
});

describe('Wave 2 — Zoom 45% 6-State Status Indicators', () => {
  it.each([
    {
      name: 'running even when an old result.mediaId already exists',
      patch: {
        status: 'running' as const,
        result: { type: 'image' as const, mediaId: 'old-media-123', previewUrl: '', projectId: 'p1' },
      },
      expectedState: 'running',
      expectedLabel: 'Đang tạo',
    },
    {
      name: 'success (freshly created)',
      patch: {
        status: 'success' as const,
        cacheHit: false,
        result: { type: 'image' as const, mediaId: 'new-media-123', previewUrl: '', projectId: 'p1' },
      },
      expectedState: 'success',
      expectedLabel: 'Hoàn tất',
    },
    {
      name: 'cacheHit: true (distinct from fresh success)',
      patch: {
        status: 'success' as const,
        cacheHit: true,
        result: { type: 'image' as const, mediaId: 'cached-media-123', previewUrl: '', projectId: 'p1' },
      },
      expectedState: 'cache',
      expectedLabel: 'Cache',
    },
    {
      name: 'queued',
      patch: { status: 'queued' as const },
      expectedState: 'queued',
      expectedLabel: 'Đang chờ',
    },
    {
      name: 'skipped',
      patch: { status: 'skipped' as const },
      expectedState: 'skipped',
      expectedLabel: 'Bỏ qua',
    },
    {
      name: 'error',
      patch: { status: 'failed' as const, errorCode: 'TIMEOUT', errorMessage: 'Timed out' },
      expectedState: 'error',
      expectedLabel: 'Lỗi',
    },
  ])('renders top status bar and legible Vietnamese badge for $name', ({ patch, expectedState, expectedLabel }) => {
    const n = node(`st-${expectedState}`, 't2i', 0, 0);
    Object.assign(n.data, patch);
    const { container } = render(
      <WorkflowNode {...({ id: n.id, data: n.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    const card = container.querySelector<HTMLElement>('.flow-card-stitch');
    expect(card?.dataset.nodeStatus).toBe(expectedState);
    expect(container.querySelector(`.node-status-bar.status-${expectedState}`)).toBeTruthy();
    expect(screen.getByText(expectedLabel)).toBeInTheDocument();
  });

  it('keeps storyboardSplit top chrome clipped, body unpinned from 16:9 ratio, and Shot 1–9 handles clear of header across idle/running/success/failed states', () => {
    const css = readFileSync(resolve(__dirname, '../../src/ui/studio/professional-workspace.css'), 'utf8');
    expect(css).toContain('.flow-card-stitch .flow-card-top-chrome');
    expect(css).toMatch(/\.flow-card-top-chrome\s*\{[^}]*overflow:\s*hidden;/s);
    expect(css).toMatch(/\.storyboardSplit\.has-media-surface\s+\.flow-card-body[\s\S]*flex:\s*1 1 auto;[\s\S]*margin:\s*10px 14px 12px;/);

    const idleNode = node('sb-idle', 'storyboardSplit', 0, 0);
    const { container, rerender } = render(
      <WorkflowNode {...({ id: idleNode.id, data: idleNode.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    const card = container.querySelector<HTMLElement>('.flow-card-stitch.storyboardSplit')!;
    expect(card.style.minHeight).toBe('416px');
    expect(card.style.minWidth).toBe('336px');
    const previewContainer = container.querySelector<HTMLElement>('.media-preview-container')!;
    expect(previewContainer.style.aspectRatio).toBe('');
    const outAnchors = Array.from(container.querySelectorAll<HTMLElement>('.single-port-anchor.out'));
    expect(outAnchors).toHaveLength(9);
    expect(outAnchors[0].style.top).toBe('19%');
    expect(outAnchors[8].style.top).toBe('91%');

    const runningNode = node('sb-run', 'storyboardSplit', 0, 0, { status: 'running' });
    rerender(
      <WorkflowNode {...({ id: runningNode.id, data: runningNode.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    expect(container.querySelector('.flow-card-top-chrome > .node-status-bar.status-running')).toBeTruthy();
    expect(container.querySelector('.flow-card-top-chrome > .flow-card-header')).toBeTruthy();
    expect(screen.getByText('Đang tạo ảnh…')).toBeInTheDocument();

    const successNode = node('sb-ok', 'storyboardSplit', 0, 0, {
      status: 'success',
      result: {
        type: 'image',
        mediaId: 'sb-media-1',
        previewUrl: 'data:image/png;base64,grid',
        shotPreviews: Array.from({ length: 9 }, (_, i) => ({
          shotIndex: i + 1,
          previewUrl: `data:image/png;base64,shot${i + 1}`,
          mediaId: `shot-${i + 1}`,
        })),
      },
    });
    rerender(
      <WorkflowNode {...({ id: successNode.id, data: successNode.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    expect(container.querySelectorAll('.storyboard-shot-tile')).toHaveLength(9);
    expect(screen.getByText(/9 khung cảnh đã tách/i)).toBeInTheDocument();

    const failedNode = node('sb-err', 'storyboardSplit', 0, 0, {
      status: 'failed',
      errorCode: 'MEDIA_FAILED',
      errorMessage: 'Storyboard upload failed',
    });
    rerender(
      <WorkflowNode {...({ id: failedNode.id, data: failedNode.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />,
    );
    expect(container.querySelector('.flow-card-top-chrome > .node-status-bar.status-error')).toBeTruthy();
    expect(container.querySelector('.node-error-banner')).toBeTruthy();
  });
});

describe('Wave 2 — Selective Retry & 100% Vietnamese Localization', () => {
  it('offers selective node retry alongside Open Flow tab for CAPTCHA and dedicated 1080p guidance for 4K Quota', () => {
    const captcha = friendlyError('reCAPTCHA required', 'CAPTCHA_REQUIRED');
    expect(captcha.action?.kind).toBe('REFRESH_FLOW');
    expect(captcha.actionLabel).toBe('Mở tab Flow');
    expect(captcha.secondaryAction?.kind).toBe('RETRY');
    expect(captcha.secondaryActionLabel).toBe('Thử lại riêng node này');

    const quota4k = friendlyError('FLOW_GENERATION_FAILED[QUOTA]: Upsampler 4K quota limit exceeded', 'PROVIDER_ERROR');
    expect(quota4k.message).toContain('4K');
    expect(quota4k.message).toContain('1080p');
    expect(quota4k.action?.kind).toBe('RETRY');
    expect(quota4k.secondaryAction?.kind).toBe('DOWNGRADE_1080P');
    expect(quota4k.secondaryActionLabel).toContain('1080p');
  });

  it('renders Nhảy tới node and Thử lại actions on DirectorExecutionTrace error/warning steps', () => {
    const focused: string[] = [];
    const retried: string[] = [];
    const onFocus = (e: Event) => focused.push((e as CustomEvent).detail.nodeId);
    const onRetry = (e: Event) => retried.push((e as CustomEvent).detail.nodeId);
    window.addEventListener('flowgraph:focus-node', onFocus);
    window.addEventListener('flowgraph:retry-node', onRetry);

    try {
      render(
        <DirectorExecutionTrace
          steps={[
            {
              id: 's1',
              type: 'tool_call',
              toolName: 'run_autonomous_qc',
              title: 'qc',
              timestamp: 1000,
              toolArgs: { nodeId: 'scene-4' },
            },
            {
              id: 's2',
              type: 'tool_result',
              toolName: 'run_autonomous_qc',
              title: 'qc-res',
              timestamp: 2000,
              toolResult: { success: false, error: 'QC_FAILED', nodeId: 'scene-4' },
            },
          ]}
          status="error"
          active
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /Nhảy tới node/i }));
      fireEvent.click(screen.getByRole('button', { name: /Thử lại/i }));
      expect(focused).toEqual(['scene-4']);
      expect(retried).toEqual(['scene-4']);
    } finally {
      window.removeEventListener('flowgraph:focus-node', onFocus);
      window.removeEventListener('flowgraph:retry-node', onRetry);
    }
  });

  it('forwards qualityMode, transportPreference and flowUiPipeline in both retryFailedNodeRun branches and reports precondition errors', async () => {
    markBatchRefused(localStorage);

    // 1. Precondition failure when canvas is locked MUST surface error (never silent)
    const setRunErrorLocked = vi.fn();
    const setRunFeedbackLocked = vi.fn();
    const setRunStatusLocked = vi.fn();
    await retryFailedNodeRun(
      {
        nodes: [],
        edges: [],
        setNodes: vi.fn(),
        connection: { isCanvasUnlocked: false, runBlockReason: { code: 'GATE_LOCKED', message: 'Chưa mở khóa canvas' } },
        settings: { flowUiPipeline: true },
        qualityMode: 'DRAFT',
        activeWorkflowId: 'wf-1',
        setRunStatus: setRunStatusLocked,
        setRunError: setRunErrorLocked,
        setRunFeedback: setRunFeedbackLocked,
        runtimeRef: { current: null },
        runGenerationRef: { current: undefined },
        runEpochRef: { current: 0 },
      } as unknown as RunWorkflowExecutionContext,
      'n1',
    );
    expect(setRunStatusLocked).toHaveBeenCalledWith('error');
    expect(setRunErrorLocked).toHaveBeenCalledWith(expect.objectContaining({ code: 'GATE_LOCKED' }));
    expect(setRunFeedbackLocked).toHaveBeenCalledWith('Chưa mở khóa canvas');

    // 2. Branch 1 (retryNode) + Branch 2 (fallback run) both receive full options
    const pNode = node('p1', 'prompt', 0, 0, { config: { prompt: 'A red fox' } });
    const tNode = node('t1', 't2i', 200, 0);
    tNode.data.status = 'failed';
    const edges: FlowEdge[] = [{ id: 'e1', source: 'p1', sourceHandle: 'prompt', target: 't1', targetHandle: 'prompt' }];

    const retryNode = vi.fn().mockRejectedValueOnce(new Error('No run session to retry.'));
    const run = vi.fn().mockResolvedValue(undefined);
    await retryFailedNodeRun(
      {
        nodes: [pNode, tNode],
        edges,
        setNodes: vi.fn(),
        connection: { isCanvasUnlocked: true, activeProject: { projectId: 'proj-1' } },
        settings: { flowUiPipeline: true },
        qualityMode: 'DRAFT',
        activeWorkflowId: 'wf-1',
        setRunStatus: vi.fn(),
        setRunError: vi.fn(),
        setRunFeedback: vi.fn(),
        setValidationIssues: vi.fn(),
        runtimeRef: { current: { retryNode, run } },
        runGenerationRef: { current: undefined },
        runEpochRef: { current: 0 },
      } as unknown as RunWorkflowExecutionContext,
      't1',
    );

    expect(retryNode).toHaveBeenCalledWith(
      't1',
      expect.any(Array),
      edges,
      expect.objectContaining({
        qualityMode: 'DRAFT',
        transportPreference: 'FLOW_UI',
        flowUiPipeline: true,
      }),
      expect.any(Function),
    );
    expect(run).toHaveBeenCalledWith(
      expect.any(Array),
      edges,
      expect.objectContaining({
        qualityMode: 'DRAFT',
        transportPreference: 'FLOW_UI',
        flowUiPipeline: true,
      }),
      expect.any(Function),
    );
  });

  it('uses 100% Vietnamese labels on WorkflowNode comboboxes/controls and MediaLibrary uploading state', () => {
    const t2v = node('v1', 't2v', 0, 0);
    render(<WorkflowNode {...({ id: t2v.id, data: t2v.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    expect(screen.getByRole('combobox', { name: 'Model' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Thời lượng' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Tỷ lệ' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Độ phân giải' })).toBeInTheDocument();
    cleanup();

    const concat = node('c1', 'videoConcat', 0, 0);
    render(<WorkflowNode {...({ id: concat.id, data: concat.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    const transitionCombo = screen.getByRole('combobox', { name: 'Chuyển cảnh' });
    fireEvent.click(transitionCombo);
    expect(screen.getByRole('option', { name: 'Mờ chồng (0.5s)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Cắt thẳng' })).toBeInTheDocument();
    fireEvent.click(transitionCombo);
    const fpsCombo = screen.getByRole('combobox', { name: 'FPS đầu ra' });
    fireEvent.click(fpsCombo);
    const fpsUpdate = vi.fn();
    window.addEventListener('flowgraph:update-config', fpsUpdate);
    try {
      fireEvent.click(screen.getByRole('option', { name: '60 FPS' }));
      expect(fpsUpdate).toHaveBeenCalledWith(expect.objectContaining({ detail: { nodeId: concat.id, key: 'fps', value: '60' } }));
    } finally { window.removeEventListener('flowgraph:update-config', fpsUpdate); }
    cleanup();

    const cancelNode = node('x1', 'cancelGeneration', 0, 0);
    render(<WorkflowNode {...({ id: cancelNode.id, data: cancelNode.data, selected: false } as ComponentProps<typeof WorkflowNode>)} />);
    expect(screen.getByText('Hủy tác vụ')).toBeInTheDocument();
    cleanup();

    render(
      <MediaLibrary
        enabled
        state="uploading"
        recent={[]}
        onSelect={vi.fn()}
        onPickImageFile={vi.fn()}
        onDropFiles={vi.fn()}
      />,
    );
    expect(screen.getByText('Đang tải lên…')).toBeInTheDocument();
  });
});

describe('Wave 2 — TemplatesModal Quick Brief, Live Preview, Validation & Custom Node Sync', () => {
  it('propagates #tpl-quick-brief into applied canvas nodes and Live Prompt Preview (never dropped)', () => {
    const apply = vi.fn().mockReturnValue(true);
    const close = vi.fn();
    render(<TemplatesModal isOpen onClose={close} onApplyTemplate={apply} />);

    const briefInput = screen.getByLabelText('Mô tả ngắn cho AI tự điền mẫu') as HTMLTextAreaElement;
    fireEvent.change(briefInput, {
      target: { value: 'Thám tử mèo đen mặc áo khoác dài giữa trời mưa Tokyo' },
    });

    // Live Prompt Preview updates immediately with the typed brief
    const livePreview = screen.getByLabelText('Xem trước Prompt trực tiếp');
    expect(livePreview.textContent).toContain('Thám tử mèo đen mặc áo khoác dài giữa trời mưa Tokyo');

    // Clicking "Nạp vào canvas" carries the brief directly into the applied node prompts
    fireEvent.click(screen.getByRole('button', { name: /Nạp vào canvas/i }));
    expect(apply).toHaveBeenCalledOnce();
    const appliedTemplate = apply.mock.calls[0][0];
    const promptNode = appliedTemplate.nodes.find((n: FlowNode) => n.data.kind === 'prompt');
    expect(promptNode.data.config.prompt).toContain('Thám tử mèo đen mặc áo khoác dài giữa trời mưa Tokyo');
  });

  it('validates tỷ_lệ and thời_lượng formats clearly in videoTemplateVariables and TemplatesModal', () => {
    expect(validateTemplateAspectRatio('16:9')).toBeNull();
    expect(validateTemplateAspectRatio('21:9')).toMatch(/tỷ lệ chưa hợp lệ/i);
    expect(validateTemplateDuration('30s')).toBeNull();
    expect(validateTemplateDuration('abc')).toMatch(/thời lượng chưa hợp lệ/i);
    expect(validateTemplateDuration('999s')).toMatch(/3s đến 300s/i);

    const storyTpl = BUILTIN_TEMPLATES.find((t) => t.id === 'tpl-pro-ugc-ad-32s')!;
    expect(storyTpl).toBeDefined();
    const storyVars = extractTemplateVariables(storyTpl);
    const expectedKey = (['chủ_đề', 'câu_chuyện', 'bối_cảnh', 'nhân_vật'] as const).find((key) =>
      storyVars.includes(key),
    );
    expect(expectedKey).toBeDefined();
    const mapped = applyQuickBriefToValues(storyTpl, {}, 'Cuộc đua xe bay trên mây');
    expect(mapped.appliedToKey).toBe(expectedKey);
    const resolved = resolveTemplateWithVariables(storyTpl, storyTpl.defaultValues ?? {}, 'Cuộc đua xe bay trên mây');
    expect(resolved.promptTemplate ?? resolved.nodes.map((n) => n.data.config.prompt ?? '').join('\n')).toContain(
      'Cuộc đua xe bay trên mây',
    );

    render(<TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />);
    // Select Video mẫu so quick tỷ_lệ & thời_lượng inputs are displayed
    fireEvent.click(screen.getByRole('button', { name: /Video mẫu/i }));

    const ratioInput = screen.getByLabelText('Nhập tỷ lệ khung hình');
    fireEvent.change(ratioInput, { target: { value: '21:9' } });
    expect(ratioInput.getAttribute('aria-invalid')).toBe('true');
    const ratioErrorId = ratioInput.getAttribute('aria-describedby');
    expect(ratioErrorId).toBeTruthy();
    expect(document.getElementById(ratioErrorId!)?.textContent).toMatch(/Định dạng tỷ lệ chưa hợp lệ/i);

    const durationInput = screen.getByLabelText('Nhập thời lượng video');
    fireEvent.change(durationInput, { target: { value: 'abc' } });
    expect(durationInput.getAttribute('aria-invalid')).toBe('true');
    const durationErrorId = durationInput.getAttribute('aria-describedby');
    expect(durationErrorId).toBeTruthy();
    expect(document.getElementById(durationErrorId!)?.textContent).toMatch(/Định dạng thời lượng chưa hợp lệ/i);
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toMatch(/Định dạng thời lượng chưa hợp lệ/i);
  });

  it('does not call resolveTemplateWithVariables inside card list render loop and syncs nodes when editing custom promptTemplate', () => {
    const modalSrc = readFileSync(resolve(__dirname, '../../src/ui/studio/TemplatesModal.tsx'), 'utf8');
    const cardLoopSection = modalSrc.slice(
      modalSrc.indexOf('filtered.map((rawTpl) =>'),
      modalSrc.indexOf('/* Right Inspector:'),
    );
    // Only lazy invocation inside onClick is allowed; never eagerly per card render
    expect(cardLoopSection.indexOf('resolveTemplateWithVariables')).toBeGreaterThan(
      cardLoopSection.indexOf('onClick={(e) =>'),
    );

    // Create custom template and edit its promptTemplate -> nodes must synchronize!
    const custom = saveCustomTemplate({
      title: 'Mẫu Tùy Chỉnh Sync',
      description: 'desc',
      category: 'custom',
      templateKind: 'video',
      tags: ['Custom'],
      promptTemplate: 'Prompt cũ về {nhân_vật}',
      variables: ['nhân_vật'],
      nodes: [
        node('cp-1', 'prompt', 0, 0, { config: { prompt: 'Prompt cũ về {nhân_vật}' } }),
        node('cp-2', 't2v', 300, 0),
      ],
      edges: [{ id: 'ce-1', source: 'cp-1', sourceHandle: 'prompt', target: 'cp-2', targetHandle: 'prompt' }],
    });

    render(<TemplatesModal isOpen onClose={vi.fn()} onApplyTemplate={vi.fn(() => true)} />);
    fireEvent.click(screen.getByRole('button', { name: /Của tôi/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Mẫu Tùy Chỉnh Sync' }));
    fireEvent.click(screen.getByRole('button', { name: /Sửa/i }));

    const promptTextarea = screen.getByDisplayValue('Prompt cũ về {nhân_vật}');
    fireEvent.change(promptTextarea, { target: { value: 'Prompt mới điện ảnh tại {bối_cảnh}' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu Thay Đổi/i }));

    const reloaded = loadAllTemplates().find((t) => t.id === custom.id);
    expect(reloaded?.promptTemplate).toBe('Prompt mới điện ảnh tại {bối_cảnh}');
    expect(reloaded?.nodes[0].data.config.prompt).toBe('Prompt mới điện ảnh tại {bối_cảnh}');
    expect(reloaded?.variables).toEqual(['bối_cảnh']);
  });
});
