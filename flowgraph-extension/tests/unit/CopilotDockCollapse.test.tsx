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

describe('FloatingCopilotDock collapse persistence', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('is collapsed by default (no stored preference)', () => {
    renderDock();
    // Collapsed branch shows only the compact launcher, not the full panel.
    expect(screen.getByLabelText('Mở AI Director')).toBeInTheDocument();
    // Persists the default so the choice is remembered.
    expect(localStorage.getItem(KEY)).toBe('true');
  });

  it('stays expanded when the stored preference is "false"', () => {
    localStorage.setItem(KEY, 'false');
    renderDock();
    // Expanded: the collapsed launcher is absent.
    expect(screen.queryByLabelText('Mở AI Director')).not.toBeInTheDocument();
  });

  it('expanding the dock writes the preference back', () => {
    renderDock();
    fireEvent.click(screen.getByLabelText('Mở AI Director'));
    expect(localStorage.getItem(KEY)).toBe('false');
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
