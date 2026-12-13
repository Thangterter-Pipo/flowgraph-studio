// @vitest-environment happy-dom
import React from 'react';
import {describe,it,expect,afterEach,vi} from 'vitest';
import {render,cleanup,screen,fireEvent} from '@testing-library/react';
import {DirectorExecutionTrace,pairDirectorSteps,publicToolFields} from '../../src/ui/studio/DirectorExecutionTrace';
import {DirectorChatContent} from '../../src/ui/studio/DirectorChatContent';
import type {AgentStep} from '../../src/agent/types';
const step=(id:string,type:AgentStep['type'],toolName?:string,toolResult?:unknown):AgentStep=>({id,type,toolName,title:'Internal data',timestamp:1700000000000+(Number(id)||0)*1000,toolResult,toolArgs:{nodeId:'6',token:'SECRET_FIXTURE',prompt:'PRIVATE_PROMPT',mediaUrl:'https://example.invalid/private'}});
afterEach(cleanup);
describe('Director execution conversation surface',()=>{
 it('pairs actual calls and results, not a false completion when result failed',()=>{
  const steps=[step('1','tool_call','run_autonomous_qc'),step('2','tool_result','run_autonomous_qc',{success:false,error:'QC_NO_CAPTURE_BLOB',token:'SECRET_FIXTURE'}),step('3','tool_call','prepare_master')];
  expect(pairDirectorSteps(steps)).toHaveLength(2);
  const {container}=render(<DirectorExecutionTrace steps={steps} status="running" active/>);
  expect(screen.getByText('1/2 tool đã phản hồi')).toBeTruthy();
  expect(screen.getByText('Có lỗi')).toBeTruthy();
  expect(screen.getByText('Đang chạy')).toBeTruthy();
  expect(container.textContent).not.toContain('SECRET_FIXTURE');
  expect(container.textContent).not.toContain('PRIVATE_PROMPT');
  expect(container.textContent).toContain('QC_NO_CAPTURE_BLOB');
  fireEvent.click(screen.getByRole('button',{name:/Hoạt động của AI/}));
  expect(screen.queryByText('Có lỗi')).toBeNull();
 });
 it('retains warning disposition and excludes hidden thought',()=>{
  const steps=[step('1','thought'),step('2','tool_call','prepare_master'),step('3','tool_result','prepare_master',{success:true,qualityDisposition:'SIGN_OFF_OVERRIDE'})];
  render(<DirectorExecutionTrace steps={steps} status="success" active/>);
  expect(screen.getByText('Cần xem xét')).toBeTruthy();
  expect(screen.queryByText('Internal data')).toBeNull();
  expect(publicToolFields({apiKey:'HIDDEN',nodeId:'6',error:'https://example.invalid/signed',receipt:{sha256:'abc',blob:'base64'}})).toEqual({nodeId:'6',receipt:{sha256:'abc'},error:'TOOL_ERROR'});
 });
 it('displays bounded structured build diagnostics without exposing raw messages',()=>{
  expect(publicToolFields({success:false,error:'WORKFLOW_VALIDATION_FAILED',errors:[{code:'MISSING_REQUIRED_INPUT',message:'PRIVATE_PROMPT'},{code:'https://example.invalid/token'}]})).toEqual({success:false,errorCount:2,errorCodes:['MISSING_REQUIRED_INPUT'],error:'WORKFLOW_VALIDATION_FAILED'});
  expect(publicToolFields({success:true,buildable:false,scriptReport:{status:'BLOCKED',issues:[{code:'CONTINUOUS_TIME_JUMP',detail:'PRIVATE_PROMPT'}]}})).toEqual({success:true,buildable:false,scriptGate:'BLOCKED',scriptIssueCount:1,scriptIssueCodes:['CONTINUOUS_TIME_JUMP']});
 expect(publicToolFields({intent:{entities:[{description:'PRIVATE_PROMPT'}],shots:[{}]}})).toEqual({entityCount:1,shotCount:1});
 });
 it('retains bounded planner blocker codes and known paths, never raw diagnostic text',()=>{
  const result=publicToolFields({success:false,error:'INVALID_ENTITY_DNA',message:'entities[0].dna.face: PRIVATE_PROMPT https://example.invalid/SECRET_FIXTURE',blockingIssues:['INVALID_SCREENPLAY: screenplay.initialState[0].key: PRIVATE_PROMPT','INVALID_ENTITY_DNA@cat: SECRET_FIXTURE']});
  expect(result.diagnosticPaths).toEqual(['entities[0].dna.face','screenplay.initialState[0].key']);
  expect(result.blockingIssues).toEqual(['INVALID_SCREENPLAY','INVALID_ENTITY_DNA']);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE_PROMPT|SECRET_FIXTURE|https:/);
  expect(publicToolFields(result)).toEqual(result);
 });
 it('retains safe coded errors and error codes across trace sanitization',()=>{
  const output=publicToolFields({success:false,error:'UNVERIFIED_REFERENCE:cat',errors:[{code:'MISSING_REQUIRED_INPUT',message:'PRIVATE_PROMPT'}]});
  expect(output.error).toBe('UNVERIFIED_REFERENCE');
  expect(publicToolFields(output)).toEqual(output);
 });
 it('renders tables, quotes, ordered lists and dividers as typed blocks',()=>{
  const {container}=render(<DirectorChatContent text={'# Kết quả\n\n| Cảnh | Trạng thái |\n|---|---|\n| 3 | **PASS** |\n\n> Chỉ kiểm tra\n\n1. Đọc canvas\n2. Xác minh\n\n---\n\n*Ghi chú*'}/>);
  expect(screen.getByRole('table')).toBeTruthy();expect(screen.getByRole('columnheader',{name:'Cảnh'})).toBeTruthy();
  expect(screen.getByText('PASS')).toBeTruthy();
  expect(container.querySelector('blockquote')?.textContent).toBe('Chỉ kiểm tra');
  expect(container.querySelectorAll('ol li')).toHaveLength(2);
  expect(container.querySelector('hr')).toBeTruthy();expect(container.querySelector('em')?.textContent).toBe('Ghi chú');
 });
 it('re-runs the AI prompt instead of dispatching flowgraph:run-workflow on agent/planner error Retry clicks',()=>{
  const runWorkflowSpy=vi.fn();
  const retryPromptSpy=vi.fn();
  window.addEventListener('flowgraph:run-workflow',runWorkflowSpy);
  try{
   const steps:AgentStep[]=[
    {id:'e1',type:'error',title:'Tác vụ gặp lỗi',timestamp:1700000001000,details:'HTTP 503'},
   ];
   render(<DirectorExecutionTrace steps={steps} status="error" active fallbackNodeId="old-failed-node" onRetryPrompt={retryPromptSpy}/>);
   const btn=screen.getByRole('button',{name:/Thử lại prompt/i});
   fireEvent.click(btn);
   expect(retryPromptSpy).toHaveBeenCalledTimes(1);
   expect(runWorkflowSpy).not.toHaveBeenCalled();
  }finally{
   window.removeEventListener('flowgraph:run-workflow',runWorkflowSpy);
  }
 });
 it('hides empty 0-tool success trace and localizes remove_node/save_story_dna labels',()=>{
  const {container,rerender}=render(<DirectorExecutionTrace steps={[{id:'s1',type:'success',title:'Done',timestamp:1700000001000}]} status="success" active={false}/>);
  expect(container.firstChild).toBeNull();
  rerender(<DirectorExecutionTrace steps={[step('1','tool_call','remove_node'),step('2','tool_result','remove_node',{success:true}),step('3','tool_call','save_story_dna'),step('4','tool_result','save_story_dna',{success:true})]} status="success" active={false}/>);
  expect(screen.getByText('Xóa node')).toBeTruthy();
  expect(screen.getByText('Lưu Story DNA')).toBeTruthy();
 });
});
