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

  it('shows inline AI conversation by default (no obsolete collapsed launcher)', () => {
    renderDock();
    expect(screen.getByLabelText('Hội thoại AI Director')).not.toHaveAttribute('hidden');
    expect(screen.getByLabelText('Thu gọn khung AI Director')).toBeInTheDocument();
    expect(screen.queryByLabelText('Mở AI Director')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it('restores the compact conversation even when a legacy collapse key is set', () => {
    localStorage.setItem(KEY, 'true');
    renderDock();
    expect(screen.getByLabelText('Hội thoại AI Director')).not.toHaveAttribute('hidden');
    expect(screen.getByLabelText('Thu gọn khung AI Director')).toBeInTheDocument();
  });
  it('toggles the visible conversation without hiding the compact composer', () => {
    localStorage.setItem('flowgraph.copilotDockPosition.v1', 'bottom');
    renderDock();
    fireEvent.click(screen.getByLabelText('Ẩn hội thoại AI Director'));
    expect(screen.getByLabelText('Hiện hội thoại AI Director')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhập yêu cầu cho AI Director')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Hiện hội thoại AI Director'));
    expect(screen.getByLabelText('Ẩn hội thoại AI Director')).toBeInTheDocument();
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
