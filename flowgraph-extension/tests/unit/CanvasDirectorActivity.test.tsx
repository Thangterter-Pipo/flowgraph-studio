// @vitest-environment happy-dom
import React from 'react';
import {render,screen,cleanup} from '@testing-library/react';
import {afterEach,describe,it,expect} from 'vitest';
import {CanvasDirectorActivity} from '../../src/ui/studio/CanvasDirectorActivity';
import type {FlowNode,NodeStatus} from '../../src/ui/studio/model';
afterEach(cleanup);
const n=(id:string,status:NodeStatus,title=id):FlowNode=>({id,position:{x:0,y:0},data:{id,title,status,kind:'prompt',config:{}}} as unknown as FlowNode);
describe('Canvas workflow activity',()=>{
 it('reports real completed nodes and current execution before director events',()=>{
  const {rerender}=render(<CanvasDirectorActivity runStatus="running" nodes={[n('6','success'),n('8','running','Kitchen'),n('10','queued')]}/>);
  expect(screen.getByText('Node 8 · Kitchen')).toBeTruthy();
  expect(screen.getByText('33%')).toBeTruthy();
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
  rerender(<CanvasDirectorActivity runStatus="running" nodes={[n('6','success'),n('8','success'),n('10','running','Reference Video')]}/>);
  expect(screen.getByText('Node 10 · Reference Video')).toBeTruthy();
  expect(screen.getByText('67%')).toBeTruthy();
 });
 it('does not count failed and skipped nodes as success',()=>{
  render(<CanvasDirectorActivity runStatus="running" nodes={[n('1','success'),n('2','failed'),n('3','skipped'),n('4','queued')]}/>);
  expect(screen.getByText('25%')).toBeTruthy();
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
 });
});
