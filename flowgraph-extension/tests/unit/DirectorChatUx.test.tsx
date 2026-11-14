// @vitest-environment happy-dom
import React from 'react';
import {afterEach,describe,it,expect,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {useDirectorFollowScroll,nearChatBottom} from '../../src/ui/studio/useDirectorFollowScroll';
import {DirectorChatContent} from '../../src/ui/studio/DirectorChatContent';
import {DirectorExecutionTrace} from '../../src/ui/studio/DirectorExecutionTrace';
import type {AgentStep} from '../../src/agent/types';
function Harness({text,visible=true}:{text:string;visible?:boolean}){
 const follow=useDirectorFollowScroll(visible,'project');
 return <><div data-testid="stream" hidden={!visible} ref={follow.streamRef} onScroll={follow.onScroll} onWheel={follow.onWheel}><div ref={follow.flowRef}>{text}</div></div>{!follow.following&&<button onClick={follow.resume}>Latest</button>}</>;
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});
describe('Director chat follow & content UX',()=>{
 it('follows content growth at the bottom, pauses while reading, and resumes explicitly',async()=>{
  let callback:ResizeObserverCallback|undefined;
  vi.stubGlobal('ResizeObserver',class {constructor(cb:ResizeObserverCallback){callback=cb;}observe(){}disconnect(){}});
  const v=render(<Harness text="initial"/>);
  const stream=screen.getByTestId('stream');let height=1000,top=0;
  Object.defineProperties(stream,{scrollHeight:{get:()=>height,configurable:true},clientHeight:{get:()=>200,configurable:true},scrollTop:{get:()=>top,set:(v:number)=>{top=Math.max(0,Math.min(height-200,v));},configurable:true}});
  const growth=async(h:number,text:string)=>{height=h;v.rerender(<Harness text={text}/>);act(()=>callback?.([],{} as ResizeObserver));};
  await growth(1100,'token one');
  await waitFor(()=>expect(top).toBe(900));
  await growth(1300,'tool result');
  await waitFor(()=>expect(top).toBe(1100));
  top=400;fireEvent.scroll(stream);expect(screen.getByText('Latest')).toBeTruthy();
  await growth(1500,'more tokens');
  await new Promise(r=>setTimeout(r,50));expect(top).toBe(400);
  fireEvent.click(screen.getByText('Latest'));await waitFor(()=>expect(top).toBe(1300));
  await growth(1600,'final');await waitFor(()=>expect(top).toBe(1400));
  expect(screen.queryByText('Latest')).toBeNull();
 });
 it('cancels queued follow when the reader wheels upward',async()=>{
  let callback:ResizeObserverCallback|undefined;vi.stubGlobal('ResizeObserver',class {constructor(cb:ResizeObserverCallback){callback=cb;}observe(){}disconnect(){}});
  render(<Harness text="initial"/>);const stream=screen.getByTestId('stream');let top=800;
  Object.defineProperties(stream,{scrollHeight:{get:()=>1200},clientHeight:{get:()=>200},scrollTop:{get:()=>top,set:(v:number)=>{top=v}}});
  act(()=>callback?.([],{} as ResizeObserver));fireEvent.wheel(stream,{deltaY:-100});
  await new Promise(r=>setTimeout(r,60));expect(top).toBe(800);
  expect(screen.getByText('Latest')).toBeTruthy();
 });
 it('preserves manual scroll position across panel visibility changes',async()=>{
  const v=render(<Harness text="history"/>);
  const stream=screen.getByTestId('stream');let top=0;
  Object.defineProperties(stream,{scrollHeight:{get:()=>1000},clientHeight:{get:()=>stream.hidden?0:200},scrollTop:{get:()=>top,set:(v:number)=>{top=v;}}});
  await waitFor(()=>expect(top).toBe(1000));
  top=300;fireEvent.scroll(stream);expect(screen.getByText('Latest')).toBeTruthy();
  v.rerender(<Harness text="history" visible={false}/>);top=0;fireEvent.scroll(stream);
  v.rerender(<Harness text="new content" visible/>);
  expect(top).toBe(300);expect(screen.getByText('Latest')).toBeTruthy();
 });
 it('accepts fractional pixel positions at the bottom',()=>{expect(nearChatBottom({scrollHeight:1000,clientHeight:200,scrollTop:799.3})).toBe(true);expect(nearChatBottom({scrollHeight:1000,clientHeight:200,scrollTop:700})).toBe(false);});
 it('copies exact code including blank lines, not fence or language',async()=>{
  const clipboard={writeText:vi.fn().mockResolvedValue(undefined)};
  Object.defineProperty(navigator,'clipboard',{value:clipboard,configurable:true});
  render(<DirectorChatContent text={'~~~'.replace(/~/g,String.fromCharCode(96))+'ts\nconst x=1;\n\n\n  const y=2;\n'+String.fromCharCode(96).repeat(3)}/>);
  fireEvent.click(screen.getByRole('button',{name:'Copy code'}));
  await waitFor(()=>expect(clipboard.writeText).toHaveBeenCalledWith('const x=1;\n\n\n  const y=2;'));
  await waitFor(()=>expect(screen.getByText('Đã sao chép')).toBeTruthy());
 });
 it('does not falsely report clipboard success',async()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:vi.fn().mockRejectedValue(new Error('denied'))},configurable:true});
  render(<DirectorChatContent text={String.fromCharCode(96).repeat(3)+'\nconst x=1;\n'+String.fromCharCode(96).repeat(3)}/>);
  fireEvent.click(screen.getByRole('button',{name:'Copy code'}));await waitFor(()=>expect(screen.getByText('Sao chép thất bại')).toBeTruthy());
 });
 it('keeps the tool detail identity through running to finished and shows elapsed duration',()=>{
  const call:AgentStep={id:'1',timestamp:1000,type:'tool_call',title:'tool',toolName:'validate_graph',toolArgs:{nodeId:'6'}};
  const done:AgentStep={id:'2',timestamp:4000,type:'tool_result',title:'result',toolName:'validate_graph',toolResult:{valid:true,errorCount:0}};
  const v=render(<DirectorExecutionTrace steps={[call]} status="running" active/>);
  const row=v.container.querySelector('details')!;row.open=true;expect(row.open).toBe(true);
  v.rerender(<DirectorExecutionTrace steps={[call,done]} status="success" active/>);
  expect(v.container.querySelector('details')).toBe(row);expect(row.open).toBe(true);expect(screen.getByText('3s')).toBeTruthy();
  expect(screen.getByText('Hoàn thành')).toBeTruthy();expect(row.textContent).toContain('"valid": true');row.open=false;expect(row.open).toBe(false);
 });
});