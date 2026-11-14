import {inputPort,outputPort,portTypesCompatible} from '../../src/ui/studio/ports';
import type {Graph} from '../types';
export function inspectGraph(g:Graph){
 const ids=new Set(g.nodes.map(n=>n.id)),byId=new Map(g.nodes.map(n=>[n.id,n]));
 const incoming=new Map(g.nodes.map(n=>[n.id,0])),outgoing=new Map(g.nodes.map(n=>[n.id,[] as string[]]));
 const issues:string[]=[],keys=new Set<string>();
 for(const e of g.edges){
  const key=JSON.stringify([e.source,e.sourceHandle,e.target,e.targetHandle]);if(keys.has(key))issues.push('duplicate-edge');keys.add(key);
  const a=byId.get(e.source),b=byId.get(e.target);if(!a||!b){issues.push('dangling-edge');continue;}
  const o=outputPort(a.data.kind,e.sourceHandle),i=inputPort(b.data.kind,e.targetHandle);
  if(!o||!i||!portTypesCompatible(o.type,i.type))issues.push('incompatible-port');
  outgoing.get(e.source)!.push(e.target);incoming.set(e.target,incoming.get(e.target)!+1);
 }
 const queue=[...incoming].filter(([,n])=>n===0).map(([id])=>id);let visited=0;
 while(queue.length){const id=queue.shift()!;visited++;for(const target of outgoing.get(id)??[]){const n=incoming.get(target)!-1;incoming.set(target,n);if(!n)queue.push(target);}}
 const dag=visited===ids.size&&ids.size===g.nodes.length;
 const sinks=g.nodes.filter(n=>n.data.kind==='download').map(n=>n.id);
 const reaches=(id:string,target:string,seen=new Set<string>()):boolean=>{if(id===target)return true;if(seen.has(id))return false;seen.add(id);return (outgoing.get(id)??[]).some(x=>reaches(x,target,seen));};
 return {dag,issues,uniqueIds:ids.size===g.nodes.length,allReachDelivery:sinks.length===1&&g.nodes.every(n=>reaches(n.id,sinks[0]))};
}
