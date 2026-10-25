import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
const compiled=await build({entryPoints:['tests/browser/cooking_stitch_existing.e2e.ts'],bundle:true,write:false,
  format:'iife',platform:'browser',target:'chrome110',logLevel:'silent'});
const code=compiled.outputFiles[0].text;
const tabs=await(await fetch('http://127.0.0.1:9222/json')).json();
const tab=tabs.find(t=>t.type==='page'&&t.url?.includes('/studio.html'));
if(!tab)throw Error('Studio tab unavailable');
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
let id=402;
async function call(method,params,limit=180000) {
 const my=id++;
 const p=new Promise((resolve,reject)=>{const tm=setTimeout(()=>reject(new Error('CDP timeout '+method)),limit);
 ws.addEventListener('message',function handle(e){const m=JSON.parse(e.data);if(m.id!==my)return;clearTimeout(tm);ws.removeEventListener('message',handle);if(m.error)reject(Error(m.error.message));else resolve(m.result);})});
 ws.send(JSON.stringify({id:my,method,params}));return p;
}
try {
 await call('Page.bringToFront',{});
 await call('Emulation.setFocusEmulationEnabled',{enabled:true});
 const init=await call('Runtime.evaluate',{expression:code+';Boolean(window.__filmStitchE2E)',returnByValue:true},20000);
 if(!init.result?.value)throw Error('Browser test harness not injected');
 const result=await call('Runtime.evaluate',{expression:"window.__filmStitchE2E.run().then(value=>({ok:true,value})).catch(e=>({ok:false,error:String(e?.message||e).slice(0,400)}))",returnByValue:true,awaitPromise:true},190000);
 const o=result.result?.value??result.exceptionDetails;
 console.log(JSON.stringify({injected:true,result:o}));
 writeFileSync('../evidence/COOKING_NATIVE_STITCH_E2E_RESULT_20261024.json',JSON.stringify({at:new Date().toISOString(),result:o},null,2));
}finally{ws.close()}
