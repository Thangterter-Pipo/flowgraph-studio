import {writeFileSync} from 'node:fs';
const tab=(await(await fetch('http://127.0.0.1:9222/json/list')).json()).find(x=>x.type==='page'&&x.url?.endsWith('/studio.html'));
if(!tab?.webSocketDebuggerUrl)throw Error('Studio unavailable');
const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const cd=(method,params={})=>new Promise((yes,no)=>{const n=++id,tm=setTimeout(()=>no(Error('CDP timeout')),18000),fn=e=>{const m=JSON.parse(e.data);if(m.id!==n)return;clearTimeout(tm);ws.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(JSON.stringify(m.error||m.result.exceptionDetails).slice(0,230)));else yes(m.result)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id:n,method,params}))});
const ev=async fn=>(await cd('Runtime.evaluate',{expression:'('+fn.toString()+')()',awaitPromise:true,returnByValue:true})).result?.value;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function install(){
 const q={created:[],revoked:[],create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 window.__mediaMemoryQa=q;
 URL.createObjectURL=function(blob){const url=q.create.call(URL,blob);q.created.push({url,mime:blob.type,size:blob.size});return url;};
 URL.revokeObjectURL=function(url){q.revoked.push(url);return q.revoke.call(URL,url);};
 return true;
}
function remove(){document.querySelectorAll('.copilot-tray-chip .chip-remove-btn').forEach(b=>b.click());return true;}
function inspect(){
 const q=window.__mediaMemoryQa;
 let storage=0;
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);storage+=key.length+(localStorage.getItem(key)||'').length;}
 return{storageChars:storage,historyChars:(localStorage.getItem('flowgraph.director.chat.v1.9952965e-0f72-465c-be42-1bdf0a383bb7')||'').length,
  previewCount:document.querySelectorAll('.copilot-tray-chip').length,
  created:q?.created.length||0,revoked:q?.revoked.length||0,alerts:[...document.querySelectorAll('[role=alert]')].map(n=>n.textContent?.slice(0,200)),
  sendDisabled:[...document.querySelectorAll('.copilot-director-compact button')].find(x=>x.title==='Gửi')?.disabled};
}
async function dbState(){
 const list=await indexedDB.databases(),out=[];
 for(const entry of list) {
  if(!entry.name||!/flowgraph/i.test(entry.name))continue;
  const open=await new Promise((yes,no)=>{const req=indexedDB.open(entry.name,entry.version);req.onsuccess=()=>yes(req.result);req.onerror=()=>no(Error('IDB unavailable'))});
  const counts={};for(const name of [...open.objectStoreNames]){
   try{counts[name]=await new Promise((yes,no)=>{const t=open.transaction(name,'readonly'),rq=t.objectStore(name).count();rq.onsuccess=()=>yes(rq.result);rq.onerror=()=>no(Error('count failed'))})}catch{counts[name]='unknown'}
  }
  out.push({name:entry.name,stores:counts});open.close();
 }
 return out;
}
function injectLarge(){const kind='large';
 const inp=document.querySelector('input[type=file]');
 const f=new File([new Uint8Array(12)],kind==='large'?'oversized.mp4':'bad.exe',
  {type:kind==='large'?'video/mp4':'application/octet-stream'});
 if(kind==='large')Object.defineProperty(f,'size',{value:101*1024*1024});
 const dt=new DataTransfer();dt.items.add(f);
 Object.defineProperty(inp,'files',{configurable:true,value:dt.files});
 inp.dispatchEvent(new Event('change',{bubbles:true}));
 return true;
}
function injectUnsupported(){const kind='unsupported';
 const inp=document.querySelector('input[type=file]');
 const f=new File([new Uint8Array(12)],kind==='large'?'oversized.mp4':'bad.exe',
  {type:kind==='large'?'video/mp4':'application/octet-stream'});
 if(kind==='large')Object.defineProperty(f,'size',{value:101*1024*1024});
 const dt=new DataTransfer();dt.items.add(f);
 Object.defineProperty(inp,'files',{configurable:true,value:dt.files});
 inp.dispatchEvent(new Event('change',{bubbles:true}));
 return true;
}
function restore(){
 const input=document.querySelector('input[type=file]');
 if(input && Object.prototype.hasOwnProperty.call(input,'files'))delete input.files;
 const q=window.__mediaMemoryQa;if(!q)return{created:[],revoked:[]};
 URL.createObjectURL=q.create;URL.revokeObjectURL=q.revoke;delete window.__mediaMemoryQa;
 return{created:q.created,revoked:q.revoked};
}
const evidence={date:new Date().toISOString(),cycles:[]};
try{
 await ev(remove);await wait(250);
 await ev(install);
 evidence.before=await ev(inspect);evidence.databasesBefore=await ev(dbState);
 const doc=await cd('DOM.getDocument',{depth:2}),file=await cd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'input[type=file]'});
 for(let i=0;i<6;i++){
  await cd('DOM.setFileInputFiles',{nodeId:file.nodeId,files:['E:\\Flow_veo\\flowgraph-extension\\evidence\\P2_FINAL_CLEANED_VIDEO_20261113.mp4']});
  for(let n=0;n<12;n++){await wait(140);const state=await ev(inspect);if(state.previewCount)break}
  const held=await ev(inspect);
  await ev(remove);await wait(220);
  const removed=await ev(inspect);
  evidence.cycles.push({cycle:i+1,held,removed,urlReclaimed:removed.revoked===removed.created});
 }
 await ev(injectLarge);await wait(220);
 evidence.oversized=await ev(inspect);await ev(remove);await wait(160);
 await ev(injectUnsupported);await wait(220);
 evidence.unsupported=await ev(inspect);await ev(remove);await wait(170);
 evidence.after=await ev(inspect);evidence.databasesAfter=await ev(dbState);
 const traced=await ev(restore);
 evidence.urlSummary={created:traced.created.length,revoked:traced.revoked.length,
  exactMatch:traced.created.every(x=>traced.revoked.includes(x.url))};
 evidence.checks={
  sixCyclesReclaimed:evidence.cycles.length===6&&evidence.cycles.every(x=>x.urlReclaimed),
  allBlobUrlsReclaimed:evidence.urlSummary.exactMatch,
  noLocalStorageIncrease:evidence.after.storageChars<=evidence.before.storageChars+256,
  noHistoryGrowth:evidence.after.historyChars===evidence.before.historyChars,
  noIndexedDbWrites:JSON.stringify(evidence.databasesAfter)===JSON.stringify(evidence.databasesBefore),
  oversizedError:evidence.oversized.alerts.some(x=>x.includes('100 MB')),
  unsupportedError:evidence.unsupported.alerts.some(x=>x.includes('Định dạng không hỗ trợ')),
  noObjectUrlForBadFiles:evidence.after.created===evidence.cycles.length,
  noTemporaryChips:evidence.after.previewCount===0,
 };
 evidence.passed=Object.values(evidence.checks).filter(Boolean).length;evidence.total=Object.keys(evidence.checks).length;
 writeFileSync('evidence/DIRECTOR_MEDIA_LIVE_MEMORY_EDGES_20261113.json',JSON.stringify(evidence,null,2));
 console.log('RESULT',JSON.stringify({passed:evidence.passed,total:evidence.total,checks:evidence.checks,urls:evidence.urlSummary,storageCharsBefore:evidence.before.storageChars,storageCharsAfter:evidence.after.storageChars,databases:evidence.databasesAfter},null,2));
 if(evidence.passed!==evidence.total)process.exitCode=1;
}finally{try{await ev(restore)}catch{}ws.close()}
