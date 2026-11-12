import {build} from 'esbuild';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const t=tabs.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));if(!t)throw Error('Studio missing');
const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const send=expr=>new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>reject(Error('CDP timeout')),20000);ws.addEventListener('message',function h(e){const m=JSON.parse(e.data);if(m.id!==key)return;clearTimeout(timer);ws.removeEventListener('message',h);resolve(m.result?.result?.value??m.result?.exceptionDetails)});ws.send(JSON.stringify({id:key,method:'Runtime.evaluate',params:{expression:expr,returnByValue:true}}))});
const backup=await send("(()=>{const key='flowgraph.workflow.v1.9952965e-0f72-465c-be42-1bdf0a383bb7.main';const data=localStorage.getItem(key);const backup='flowgraph.wm.before-image-run.'+Date.now();if(data)localStorage.setItem(backup,data);return{backup,bytes:data?.length,id:window.__wmImageImportStatus?.id}})()");
const compiled=await build({entryPoints:['tests/browser/watermark_image_canvas_workflow.ts'],bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
const apply=await send('(()=>{'+compiled.outputFiles[0].text+';return{applied:true,at:new Date().toISOString()}})()');
ws.close();console.log(JSON.stringify({backup,apply},null,2));