// @vitest-environment happy-dom
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';
import { SidepanelView } from '../../src/ui/sidepanel/Sidepanel';
import { createSidepanelController } from '../../src/ui/sidepanel/controller';

afterEach(cleanup);
const projects = [
  { projectId: 'id-older', projectTitle: 'Zebra', creationTime: '2025-01-01T00:00:00Z' },
  { projectId: 'id-newer', projectTitle: 'Aurora', creationTime: '2026-01-01T00:00:00Z' },
  { projectId: 'id-middle', projectTitle: 'Bravo', creationTime: '2025-06-01T00:00:00Z' },
];
async function setup() {
  const controller = createSidepanelController({
    healthCheck: async () => ({ account: { state: 'CONNECTED', email: 'example@sample.test' }, flow: { state: 'READY', projectId: 'id-newer' } }),
    listProjects: async () => ({ projects, source: 'runtime' }),
    selectProject: async projectId => ({ projectId, selectedAt: '' }),
  }, async () => true);
  await controller.refresh();
  await controller.loadProjects();
  const view = render(React.createElement(SidepanelView, { state: controller.getSnapshot(), controller, lastRun: null }));
  return { view, controller };
}
function titles() {
  return within(screen.getByRole('list', {name:'Danh sách dự án'}))
    .getAllByRole('button', {name:/Chọn dự án/}).map(button => button.getAttribute('aria-label'));
}
describe('Sidepanel project discovery', () => {
  it('filters projects by name and ID, and clears a no-match search', async () => {
    await setup();
    const search = screen.getByRole('searchbox', {name:'Tìm dự án theo tên hoặc ID'});
    fireEvent.change(search, {target:{value:'Bravo'}});
    expect(titles()).toEqual(['Chọn dự án Bravo']);
    fireEvent.change(search, {target:{value:'id-newer'}});
    expect(titles()).toEqual(['Chọn dự án Aurora']);
    fireEvent.change(search, {target:{value:'not-found'}});
    expect(screen.getByText('Không tìm thấy dự án')).toBeTruthy();
    fireEvent.click(screen.getByText('Xóa tìm kiếm'));
    expect(titles()).toHaveLength(3);
  });
  it('sorts by newest, oldest and Vietnamese name', async () => {
    await setup();
    const sort = screen.getByRole('combobox', {name:'Sắp xếp dự án'});
    expect(titles()).toEqual(['Chọn dự án Aurora','Chọn dự án Bravo','Chọn dự án Zebra']);
    fireEvent.change(sort, {target:{value:'oldest'}});
    expect(titles()).toEqual(['Chọn dự án Zebra','Chọn dự án Bravo','Chọn dự án Aurora']);
    fireEvent.change(sort, {target:{value:'name'}});
    expect(titles()).toEqual(['Chọn dự án Aurora','Chọn dự án Bravo','Chọn dự án Zebra']);
  });
  it('renders skeleton while the first project list is pending', async () => {
    const controller = createSidepanelController({
      healthCheck: async () => ({ account: {state:'CONNECTED'}, flow: {state:'READY',projectId:'id-newer'} }),
      listProjects: () => new Promise(() => {}),
      selectProject: async projectId => ({projectId,selectedAt:''}),
    }, async () => false);
    await controller.refresh();
    void controller.loadProjects();
    const view = render(React.createElement(SidepanelView, {state:controller.getSnapshot(),controller,lastRun:null}));
    expect(view.container.querySelectorAll('.sp-skeleton-card')).toHaveLength(4);
  });
});
