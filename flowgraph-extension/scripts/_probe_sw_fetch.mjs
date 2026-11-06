const EXT='doibgbebcgbecadimjcclbbhpaodijdp';
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
async function connect(wsUrl){const ws=new WebSocket(wsUrl);await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true})});let id=1;async function call(method,params={},limit=20000){const my=id++;const p=new Promise((res,rej)=>{const tm=setTimeout(()=>rej(new Error('timeout '+method)),limit);function h(e){const m=JSON.parse(e.data);if(m.id!==my)return;clearTimeout(tm);ws.removeEventListener('message',h);if(m.error)rej(new Error(m.error.message));else res(m.result)}ws.addEventListener('message',h)});ws.send(JSON.stringify({id:my,method,params}));return p}return{ws,call}}
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const studio=tabs.find(t=>String(t.url||'').includes('studio.html'));
if(!studio){console.log('NO_STUDIO');process.exit(1)}
const {ws,call}=await connect(studio.webSocketDebuggerUrl);
await call('Runtime.enable',{});
const r=await call('Runtime.evaluate',{expression:`(async()=>{
  try{
    const u=chrome.runtime.getURL('background/service-worker.js');
    const res=await fetch(u);
    const text=await res.text();
    return {status:res.status, ok:res.ok, len:text.length, head:text.slice(0,120), ctype:res.headers.get('content-type')};
  }catch(e){return{error:String(e)}}
})()`,awaitPromise:true,returnByValue:true});
console.log(JSON.stringify(r.result?.value??r,null,2));
const swi=await call('Runtime.evaluate',{expression:`(async()=>{
  try{
    if(!navigator.serviceWorker) return {no:'navigator.serviceWorker'};
    const regs=await navigator.serviceWorker.getRegistrations();
    return {regs:regs.map(r=>({scope:r.scope,active:!!r.active,installing:!!r.installing,waiting:!!r.waiting,scriptURL:r.active?.scriptURL||r.installing?.scriptURL||null}))};
  }catch(e){return{error:String(e)}}
})()`,awaitPromise:true,returnByValue:true});
console.log('regs', JSON.stringify(swi.result?.value??swi,null,2));
ws.close();
