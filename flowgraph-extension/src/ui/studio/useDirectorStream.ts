import {useCallback,useEffect,useRef,useState} from 'react';
import type {AgentStreamUpdate} from '../../agent/streamTypes';
type Draft=AgentStreamUpdate&{messageId:string};
function mergeDraft(prev:Draft|null,next:Draft):Draft{
 // Never wipe already-streamed prose for the same message when an intermediate
 // round-start, overload retry, or tool-only frame emits an empty text snapshot.
 if(prev&&prev.messageId===next.messageId&&!next.text.trim()&&prev.text.trim()){
  return {...next,text:prev.text};
 }
 return next;
}
export function useDirectorStream(){
 const [draft,setDraft]=useState<Draft|null>(null);
 const pending=useRef<Draft|null>(null),frame=useRef<number|null>(null);
 const cancel=useCallback(()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;pending.current=null;},[]);
 const clear=useCallback(()=>{cancel();setDraft(null);},[cancel]);
 const push=useCallback((messageId:string,update:AgentStreamUpdate)=>{
  const incoming:Draft={...update,messageId};
  pending.current=mergeDraft(pending.current,incoming);
  if(frame.current===null)frame.current=requestAnimationFrame(()=>{frame.current=null;const next=pending.current;pending.current=null;if(next)setDraft(prev=>mergeDraft(prev,next));});
 },[]);
 useEffect(()=>cancel,[cancel]);
 return {draft,push,clear};
}
