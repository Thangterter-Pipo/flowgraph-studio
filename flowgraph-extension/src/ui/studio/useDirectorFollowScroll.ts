import {useCallback,useLayoutEffect,useRef,useState} from 'react';
export const DIRECTOR_FOLLOW_THRESHOLD=48;
export function nearChatBottom(el:Pick<HTMLElement,'scrollHeight'|'clientHeight'|'scrollTop'>):boolean{
 return Math.max(0,el.scrollHeight-el.clientHeight-el.scrollTop)<=DIRECTOR_FOLLOW_THRESHOLD;
}
/** Follow only while pinned. Coalesce DOM growth into a single animation
 * frame; never run repeated smooth-scroll animations during streaming. */
export function useDirectorFollowScroll(visible:boolean,projectId?:string){
 const streamRef=useRef<HTMLDivElement>(null),flowRef=useRef<HTMLDivElement>(null);
 const pinned=useRef(true),frame=useRef<number|null>(null);
 const savedTop=useRef(0),lastProject=useRef(projectId);
 const [following,setFollowing]=useState(true);
 const setPinned=useCallback((value:boolean)=>{
  if(pinned.current===value)return;
  pinned.current=value;setFollowing(value);
 },[]);
 const cancel=useCallback(()=>{
  if(frame.current!==null){cancelAnimationFrame(frame.current);frame.current=null;}
 },[]);
 const schedule=useCallback(()=>{
  if(!pinned.current||frame.current!==null)return;
  frame.current=requestAnimationFrame(()=>{
   frame.current=null;const el=streamRef.current;
   if(el&&pinned.current&&el.clientHeight>0)el.scrollTop=el.scrollHeight;
  });
 },[]);
 const onScroll=useCallback(()=>{
  const el=streamRef.current;if(!visible||!el||el.clientHeight===0)return;
  savedTop.current=el.scrollTop;
  const near=nearChatBottom(el);
  setPinned(near);if(!near)cancel();
 },[cancel,setPinned,visible]);
 const onWheel=useCallback((event:{deltaY:number;target:EventTarget|null})=>{
  const el=streamRef.current;if(!el||event.deltaY>=0)return;
  // Horizontal code/table scrollers may also own vertical wheel input.
  let child=event.target instanceof Element?event.target:null;
  while(child&&child!==el){
   if(child instanceof HTMLElement&&child.scrollHeight>child.clientHeight+1&&child.scrollTop>0&&/auto|scroll/.test(getComputedStyle(child).overflowY))return;
   child=child.parentElement;
  }
  if(el.scrollHeight>el.clientHeight+1){setPinned(false);cancel();}
 },[cancel,setPinned]);
 const resume=useCallback(()=>{
  setPinned(true);schedule();
 },[schedule,setPinned]);
 useLayoutEffect(()=>{
  if(lastProject.current!==projectId){lastProject.current=projectId;savedTop.current=0;setPinned(true);}
  if(!visible)return;
  const el=streamRef.current,flow=flowRef.current;if(!el||!flow)return;
  if(pinned.current)schedule();
  else el.scrollTop=savedTop.current;
  const ro=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;
  ro?.observe(el);ro?.observe(flow);
  const mo=!ro&&typeof MutationObserver==='function'?new MutationObserver(schedule):null;
  mo?.observe(flow,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['open']});
  return()=>{ro?.disconnect();mo?.disconnect();cancel();};
 },[visible,projectId,schedule,cancel,setPinned]);
 // React has already coalesced streamed updates in useDirectorStream.
 // Follow in the commit's layout phase, before the new trace/text is
 // painted. ResizeObserver/RAF still covers changes outside React (fonts,
 // opened details, viewport resize), while readers who unpin stay put.
 useLayoutEffect(()=>{
  const el=streamRef.current;
  if(visible&&pinned.current&&el&&el.clientHeight>0)el.scrollTop=el.scrollHeight;
 });
 return {streamRef,flowRef,following,onScroll,onWheel,resume};
}
