import { build } from 'esbuild';
const compiled=await build({entryPoints:['tests/browser/native_stitch_download_existing.e2e.ts'],bundle:true,write:false,format:'iife',platform:'browser',target:'chrome110',logLevel:'silent'});
const text=compiled.outputFiles[0].text;
const ts=await(await fetch('http://127.0.0.1:9222/json')).json();
const t=ts.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));
if(!t)throw Error('Studio not available');
const ws=new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
let id=53;
async function call(method,params) {
 const n=id++;
 const p=new Promise((resolve,reject)=>{const tm=setTimeout(()=>reject(Error('CDP timed out')),100000);
 ws.addEventListener('message',function listener(e){const m=JSON.parse(e.data);if(m.id!==n)return;clearTimeout(tm);ws.removeEventListener('message',listener);m.error?reject(Error(m.error.message)):resolve(m.result?.result?.value??m.result?.exceptionDetails?.text)})});
 ws.send(JSON.stringify({id:n,method,params}));return p;
}
try{
 await call('Runtime.evaluate',{expression:text+'; Boolean(window.__nativeStitchDownloadE2E)',returnByValue:true});
 const result=await call('Runtime.evaluate',{expression:"window.__nativeStitchDownloadE2E.run().then(value=>({ok:true,value})).catch(err=>({ok:false,error:String(err.message||err)}))",awaitPromise:true,returnByValue:true});
 console.log(JSON.stringify(result));
}finally{ws.close()}
