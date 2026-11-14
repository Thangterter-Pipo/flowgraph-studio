// @vitest-environment happy-dom
import {describe,it,expect,vi,beforeEach} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
const state=vi.hoisted(()=>({kind:'repair',accepted:vi.fn(),dispatch:vi.fn()}));
vi.mock('../../src/agent/FlowGraphAgent',()=>({FlowGraphAgent:class{
 constructor(private ctx:any,private callbacks:any){}
 async runPrompt(){
  this.callbacks.onStatusChange('running');
  const ok=await this.ctx.onRequestApproval({id:'fixture',kind:state.kind,title:'Approval fixture',summary:'Test scope',scenes:[],nodeCount:1,edgeCount:0,estimatedCredits:'fixture',graphSnapshot:{nodes:[],edges:[]}});
  state.accepted(ok);
  this.callbacks.onStatusChange('idle');
  return {success:true,summary:'done'};
 }
 abort(){}
}}));
vi.mock('../../src/ui/studio/copilot/useDockGesture',()=>({useDockGesture:()=>({panelRef:{current:null},side:'right',begin:()=>{}})}));
import {FloatingCopilotDock} from '../../src/ui/studio/FloatingCopilotDock';
describe('Approval UI must only resolve approval; dispatch belongs to tool runner',()=>{
 beforeEach(()=>{localStorage.clear();state.accepted.mockClear();state.dispatch.mockClear();});
 it.each(['repair','render','destructive'])('does not dispatch workflow on %s approval',async(kind)=>{
  state.kind=kind;
  render(<FloatingCopilotDock nodes={[]} edges={[]} setNodes={vi.fn()} setEdges={vi.fn()} activeProject={undefined} onApplyTemplate={vi.fn()} onFitView={vi.fn()} isCanvasLocked={false} onRunWorkflow={state.dispatch} onCancelRun={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Nhập yêu cầu cho AI Director'),{target:{value:'Test approval'}});
  fireEvent.keyDown(screen.getByLabelText('Nhập yêu cầu cho AI Director'),{key:'Enter'});
  const button=await screen.findByRole('button',{name:kind==='repair'?'Duyệt sửa prompt':kind==='render'?'Duyệt & Chạy':'Xóa canvas'});
  fireEvent.click(button);
  await waitFor(()=>expect(state.accepted).toHaveBeenCalledWith(true));
  expect(state.dispatch).not.toHaveBeenCalled();
 });
});
