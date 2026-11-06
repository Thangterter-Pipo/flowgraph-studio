// @vitest-environment happy-dom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';

// E2E 2026-10-30: the sidepanel mounted while still CHECKING (no projectId yet), so the
// footer "Mở Studio" stayed disabled after the Flow project became READY and was shown
// as "Đang chọn".
describe('Sidepanel footer Mở Studio', () => {
  it('enables the footer button once the current Flow project arrives after mount', async () => {
    const controller = createSidepanelController({
      healthCheck: async () => ({ account: { state: 'CONNECTED', email: 'a@example.com' }, flow: { state: 'READY', projectId: 'p-1234' } }),
      listProjects: async () => ({ projects: [{ projectId: 'p-1234', projectTitle: 'Aurora' }], source: 'runtime' }),
      selectProject: async (projectId) => ({ projectId, selectedAt: '' }),
    }, async () => false);
    const initial = controller.getSnapshot();
    const view = render(React.createElement(SidepanelView, { state: initial, controller, lastRun: null }));
    await controller.refresh(); await controller.loadProjects();
    view.rerender(React.createElement(SidepanelView, { state: controller.getSnapshot(), controller, lastRun: null }));
    const footer = view.container.querySelector('button.sp-studio') as HTMLButtonElement | null;
    expect(footer).not.toBeNull();
    expect(footer!.disabled).toBe(false);
  });
});