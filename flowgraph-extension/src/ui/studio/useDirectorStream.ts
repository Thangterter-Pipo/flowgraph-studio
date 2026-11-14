import {useCallback,useEffect,useRef,useState} from 'react';
import type {AgentStreamUpdate} from '../../agent/streamTypes';
type Draft=AgentStreamUpdate&{messageId:string};
export function useDirectorStream(){
 const [draft,setDraft]=useState<Draft|null>(null);
 const pending=useRef<Draft|null>(null),frame=useRef<number|null>(null);
 const cancel=useCallback(()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;pending.current=null;},[]);
 const clear=useCallback(()=>{cancel();setDraft(null);},[cancel]);
 const push=useCallback((messageId:string,update:AgentStreamUpdate)=>{
  pending.current={...update,messageId};
  if(frame.current===null)frame.current=requestAnimationFrame(()=>{frame.current=null;const next=pending.current;pending.current=null;if(next)setDraft(next);});
 },[]);
 useEffect(()=>cancel,[cancel]);
 return {draft,push,clear};
}
