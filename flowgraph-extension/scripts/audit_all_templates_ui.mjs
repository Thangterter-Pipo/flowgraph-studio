import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root='http://127.0.0.1:9222';
const tabs=await(await fetch(root+'/json/list')).json();
const current=tabs.find(t=>t.type==='page'&&t.url?.startsWith('chrome-extension://')&&/\/(sidepanel|studio)\.html/.test(t.url));
const extId=process.env.FLOWGRAPH_EXTENSION_ID || current?.url?.match(/^chrome-extension:\/\/([^/]+)/)?.[1];
if(!extId)throw Error('FlowGraph extension tab is required to locate the installed extension ID.');
const url='chrome-extension://'+extId+'/studio.html';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let tab, ws;
const result={at:new Date().toISOString(),source:'FlowGraph Studio Chrome tab via CDP, no generation or credit',status:'BLOCKED',results:[]};
try {
 tab=await(await fetch(root+'/json/new?'+encodeURIComponent(url),{method:'PUT'})).json();
 if(!tab.webSocketDebuggerUrl)throw Error('No Studio CDP websocket');
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
 let seq=0;
 const call=(expression)=>new Promise((resolve,reject)=>{const id=++seq;const tm=setTimeout(()=>reject(Error('CDP Runtime.evaluate timeout')),17000);const handler=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;ws.removeEventListener('message',handler);clearTimeout(tm);if(m.error||m.result?.exceptionDetails)reject(Error(JSON.stringify(m.error||m.result.exceptionDetails)));else resolve(m.result?.result?.value)};ws.addEventListener('message',handler);ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))});
 let ready=false;
 for(let i=0;i<80;i++){if(await call("Boolean(document.querySelector('button[aria-label=\\\"Mẫu quy trình\\\"]'))")){ready=true;break;}await sleep(250)}
 if(!ready)throw Error('Studio template button not present');
 await call("(()=>{const b=[...document.querySelectorAll('button')].find(x=>/Làm việc Cục bộ|Offline/i.test(x.textContent||''));if(b)b.click();return Boolean(b)})()");
 for(let i=0;i<20;i++){if(await call("!document.querySelector('.palette-node[aria-disabled=\"true\"]')"))break;await sleep(250)}
 await call("document.querySelector('button[aria-label=\\\"Mẫu quy trình\\\"]').click();true");
 let modal=false;
 for(let i=0;i<60;i++){if(await call("Boolean(document.querySelector('[role=\\\"dialog\\\"][aria-label=\\\"Templates Library\\\"]'))")){modal=true;break;}await sleep(250)}
 if(!modal)throw Error('Template modal not visible');
 const count=await call("document.querySelectorAll('.tpl-card-showcase').length");
 for(let i=0;i<count;i++){
   const row=await call("(async()=>{const c=document.querySelectorAll('.tpl-card-showcase')["+i+"];const title=c.querySelector('h3')?.textContent?.trim();const text=c.querySelector('.tpl-node-count')?.textContent||'';const n=Number(text.match(/\\d+/)?.[0]||-1);c.click();await new Promise(r=>setTimeout(r,80));const t=[...document.querySelectorAll('.tpl-inspector-tab')].find(b=>/Xem cấu trúc/i.test(b.textContent||''));if(t&&t.getAttribute('aria-expanded')!=='true'){t.click();await new Promise(r=>setTimeout(r,60));}return {title,expectedNodes:n,inspectorTitle:document.querySelector('.tpl-inspector-panel h3')?.textContent?.trim(),inspectorNodes:document.querySelectorAll('.tpl-node-flow-list .tpl-flow-item').length,canApply:!document.querySelector('.tpl-primary-apply-btn')?.disabled}})()");
   result.results.push({...row,ok:row.title===row.inspectorTitle&&row.expectedNodes===row.inspectorNodes&&row.canApply});
 }
 result.status='COMPLETE';
} catch(error){result.results.push({ok:false,error:String(error?.message||error)});}
finally{
 result.count=result.results.length;result.passed=result.results.filter(x=>x.ok).length;result.failed=result.results.filter(x=>!x.ok).length;
 const out=resolve('evidence/TEMPLATE_LIVE_STUDIO_UI_AUDIT.json');mkdirSync(resolve('evidence'),{recursive:true});
 writeFileSync(out,JSON.stringify(result,null,2)); console.log(JSON.stringify({out,...result},null,2));
 try{ws?.close()}catch{}
 if(tab?.id){try{await fetch(root+'/json/close/'+tab.id)}catch{}}
 if(result.status!=='COMPLETE'||result.failed>0||result.count<12)process.exitCode=1;
}