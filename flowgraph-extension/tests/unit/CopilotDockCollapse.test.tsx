// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';

// The dock constructs a FlowGraphAgent and binds gesture listeners; stub both so
// the test exercises only the collapse-state / persistence behavior.
vi.mock('../../src/agent/FlowGraphAgent', () => ({
  FlowGraphAgent: class {
    setApprovalHandler() {}
    cancel() {}
  },
}));
vi.mock('../../src/ui/studio/copilot/useDockGesture', () => ({
  useDockGesture: () => ({ panelRef: { current: null }, side: 'right', begin: () => {} }),
}));

import { FloatingCopilotDock } from '../../src/ui/studio/FloatingCopilotDock';

const KEY = 'flowgraph.copilotDock.collapsed';

function renderDock() {
  return render(
    <FloatingCopilotDock
      nodes={[]}
      edges={[]}
      setNodes={vi.fn()}
      setEdges={vi.fn()}
      activeProject={undefined}
      onApplyTemplate={vi.fn()}
      onFitView={vi.fn()}
      isCanvasLocked={false}
      onRunWorkflow={vi.fn()}
      onCancelRun={vi.fn()}
    />,
  );
}

describe('FloatingCopilotDock compact composer conversation visibility', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('locks to bottom dock at max height with no side/collapse controls', () => {
    localStorage.setItem('flowgraph.copilotDockPosition.v1', 'right');
    const { container } = renderDock();
    const host = container as HTMLElement;
    expect(host.dataset.copilotDock).toBe('bottom');
    expect(Number.parseInt(host.style.getPropertyValue('--copilot-height'), 10)).toBeGreaterThanOrEqual(900);
    expect(screen.getByLabelText('Hội thoại AI Director')).not.toHaveAttribute('hidden');
    expect(screen.getByLabelText('Thu gọn lịch sử hội thoại')).toBeInTheDocument();
    expect(screen.queryByLabelText('Vị trí khung AI Director')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Thu gọn khung AI Director')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mở AI Director')).not.toBeInTheDocument();
  });

  it('restores the compact conversation at bottom even when legacy keys are set', () => {
    localStorage.setItem(KEY, 'true');
    localStorage.setItem('flowgraph.copilotDockPosition.v1', 'left');
    const { container } = renderDock();
    const host = container as HTMLElement;
    expect(host.dataset.copilotDock).toBe('bottom');
    expect(screen.getByLabelText('Hội thoại AI Director')).not.toHaveAttribute('hidden');
    expect(screen.getByLabelText('Thu gọn lịch sử hội thoại')).toBeInTheDocument();
  });

  it('toggles visible conversation without hiding composer and restores max height when reopened', () => {
    const { container } = renderDock();
    const host = container as HTMLElement;
    const separator = screen.getByRole('separator', { name: 'Thay đổi kích thước khung AI Director' });
    const initialMax = Number(separator.getAttribute('aria-valuemax'));
    fireEvent.keyDown(separator, { key: 'ArrowDown' });
    expect(Number.parseInt(host.style.getPropertyValue('--copilot-height'), 10)).toBe(initialMax - 20);

    fireEvent.click(screen.getByLabelText('Ẩn hội thoại AI Director'));
    expect(screen.getByLabelText('Hiện hội thoại AI Director')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhập yêu cầu cho AI Director')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Hiện hội thoại AI Director'));
    expect(screen.getByLabelText('Ẩn hội thoại AI Director')).toBeInTheDocument();
    expect(host.style.getPropertyValue('--copilot-height')).toBe(`${initialMax}px`);
  });
});

describe('FloatingCopilotDock dynamic gateway models', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());
  it('loads cached gateway models, filters by search, persists selection and syncs with settings events', () => {
    localStorage.setItem('flowgraph.aiModels.v1', JSON.stringify(['ag/gemini-3.8-flash-high','ag/claude-sonnet-4-6','a/gpt-6-astra','ag/claude-opus-5-5','ag/gemini-3.1-pro-high','ag/gemini-3.7-flash-high','ag/claude-sonnet-5-5']));
    renderDock();
    const trigger = screen.getByLabelText('Chọn mô hình AI');
    fireEvent.click(trigger);
    const search = screen.getByLabelText('Tìm mô hình AI');
    fireEvent.change(search, { target: { value: 'opus-5-5' } });
    fireEvent.click(screen.getByRole('option', { name: 'ag/claude-opus-5-5' }));
    expect(JSON.parse(localStorage.getItem('flowgraph.settings.v1') || '{}').aiModel).toBe('ag/claude-opus-5-5');
    act(function () { window.dispatchEvent(new CustomEvent('flowgraph:settings-updated', { detail: { aiModel: 'ag/gemini-3.8-flash-high' } })); });
    expect(trigger.textContent).toContain('gemini-3.8-flash-high');
  });
});
