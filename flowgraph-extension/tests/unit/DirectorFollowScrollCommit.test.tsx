// @vitest-environment happy-dom
import React from 'react';
import {afterEach,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {useDirectorFollowScroll} from '../../src/ui/studio/useDirectorFollowScroll';
function Harness({text}:{text:string}){
 const follow=useDirectorFollowScroll(true,'project');
 return <div data-testid="stream" ref={follow.streamRef} onScroll={follow.onScroll} onWheel={follow.onWheel}><div ref={follow.flowRef}>{text}</div></div>;
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('pins a newly committed partial trace before the next animation frame',()=>{
  vi.stubGlobal('ResizeObserver',class {observe(){}disconnect(){}});
  const v=render(<Harness text="streaming"/>);const stream=screen.getByTestId('stream');
  let height=1000,top=800;
  Object.defineProperties(stream,{scrollHeight:{get:()=>height},clientHeight:{get:()=>200},scrollTop:{get:()=>top,set:(n:number)=>{top=Math.min(n,height-200);}}});
  height=1110;v.rerender(<Harness text="streaming + partial tool trace"/>);
  expect(top).toBe(910);
  top=350;fireEvent.scroll(stream);height=1300;v.rerender(<Harness text="new token"/>);
  expect(top).toBe(350);
 });
