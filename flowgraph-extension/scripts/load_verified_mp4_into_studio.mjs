import {createServer} from 'node:http';
import {createReadStream,statSync} from 'node:fs';
const file='C:/Users/thang/Downloads/flowgraph-real-ai-video-e2e.mp4';
const size=statSync(file).size;
if(size!==2027549)throw Error('Input MP4 changed.');
const server=createServer((req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','chrome-extension://doibgbebcgbecadimjcclbbhpaodijdp');
 res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
 if(req.url!=='/verified-flow-video.mp4'){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':size});createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(3081,'127.0.0.1',resolve));
try {
 const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
 const studio=tabs.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));
 if(!studio)throw Error('No Studio tab');
 const ws=new WebSocket(studio.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 const pageScript=`(()=> {
  window.__wmImportStatus={state:'started'};
  (async()=>{
   const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7';
   const response=await fetch('http://127.0.0.1:3081/verified-flow-video.mp4');
   if(!response.ok)throw Error('HTTP '+response.status);
   const source=new Blob([await response.arrayBuffer()],{type:'video/mp4'});
   if(source.size!==2027549)throw Error('Wrong bytes '+source.size);
   const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('flowgraph-stitch-artifacts-v1',1);q.onupgradeneeded=()=>q.result.createObjectStore('artifacts');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
   const id='stitch-idb:'+crypto.randomUUID();
   await new Promise((resolve,reject)=>{const tx=db.transaction('artifacts','readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.objectStore('artifacts').add({blob:source,duration:3.029333,width:1280,height:720,projectId},id)});
   db.close();
   const key='flowgraph.workflow.v1.'+projectId+'.main';
   const raw=localStorage.getItem(key);
   if(!raw)throw Error('No workflow saved to bind media');
   const wf=JSON.parse(raw);
   const input=wf.nodes.find(n=>n.data?.kind==='videoInput');
   if(!input)throw Error('No videoInput node in current workflow');
   input.data.config.mediaId=id; input.data.config.projectId=projectId; input.data.config.mediaType='VIDEO';
   const backup='flowgraph.wm.before-local-bind.'+Date.now();
   localStorage.setItem(backup,raw);
   localStorage.setItem(key,JSON.stringify(wf));
   window.__wmImportStatus={state:'saved',id,sourceBytes:source.size,backup};
  })().catch(e=>{window.__wmImportStatus={state:'error',message:String(e)}});return {dispatched:true}
 })()`;
 const send=(id,expression)=>new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('CDP timeout '+id)),20000);
  ws.addEventListener('message',function on(e){let m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(timeout);ws.removeEventListener('message',on);resolve(m.result?.result?.value??m.result?.exceptionDetails)});
  ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
 });
 console.log('DISPATCH',JSON.stringify(await send(1,pageScript)));
 let state;
 for(let i=0;i<30;i++){
  await new Promise(r=>setTimeout(r,350));
  state=await send(i+2,'window.__wmImportStatus');
  if(state?.state==='saved'||state?.state==='error')break;
 }
 console.log('RESULT',JSON.stringify(state,null,2));
 ws.close();
 if(state?.state!=='saved')process.exitCode=1;
}finally{server.close()}