// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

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
    expect(screen.getByLabelText('Hội thoại AI Director')).toBeInTheDocument();
    expect(screen.getByLabelText('Ẩn hội thoại AI Director')).toBeInTheDocument();
    expect(screen.queryByLabelText('Mở AI Director')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it('restores the compact conversation even when a legacy collapse key is set', () => {
    localStorage.setItem(KEY, 'true');
    renderDock();
    expect(screen.getByLabelText('Ẩn hội thoại AI Director')).toBeInTheDocument();
  });
  it('toggles the visible conversation without hiding the compact composer', () => {
    renderDock();
    fireEvent.click(screen.getByLabelText('Ẩn hội thoại AI Director'));
    expect(screen.getByLabelText('Hiện hội thoại AI Director')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhập yêu cầu cho AI Director')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Hiện hội thoại AI Director'));
    expect(screen.getByLabelText('Ẩn hội thoại AI Director')).toBeInTheDocument();
  });
});

const GENRE_KEY = 'flowgraph.copilotDock.genre';

describe('FloatingCopilotDock genre selector (B1)', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem(KEY, 'false'); });
  afterEach(() => localStorage.clear());

  it('renders the genre select with a free-form default and genre options', () => {
    renderDock();
    const select = screen.getByLabelText('Thể loại video') as HTMLSelectElement;
    expect(select).toBeInTheDocument();
    const optionLabels = Array.from(select.options).map((o) => o.textContent);
    expect(optionLabels).toContain('Thể loại: Tự do');
    expect(optionLabels).toContain('Quảng cáo / Sản phẩm');
    expect(optionLabels).toContain('Phim điện ảnh');
  });

  it('persists the selected genre to localStorage', () => {
    renderDock();
    const select = screen.getByLabelText('Thể loại video') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'ads' } });
    expect(localStorage.getItem(GENRE_KEY)).toBe('ads');
  });

  it('restores a previously selected genre', () => {
    localStorage.setItem(GENRE_KEY, 'cinema');
    renderDock();
    const select = screen.getByLabelText('Thể loại video') as HTMLSelectElement;
    expect(select.value).toBe('cinema');
  });
});
