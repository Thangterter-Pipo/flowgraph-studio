import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
const title=process.argv.slice(2).filter(arg=>arg!=='--flow-ui').join(' ') || 'Pure Text → Video (Direct T2V)';
const root='http://127.0.0.1:9222';
const tabs=await(await fetch(root+'/json/list')).json();
const tab=tabs.find(t=>t.type==='page'&&t.url?.includes('/studio.html'));
if(!tab)throw Error('FlowGraph Studio tab missing');
const safe=title.replace(/[^\p{L}\p{N}]+/gu,'_').slice(0,48);
const path=resolve('evidence','LIVE_STUDIO_'+safe+'.json');
const log=resolve('evidence','LIVE_STUDIO_'+safe+'.log');
mkdirSync('evidence',{recursive:true});
const report={startedAt:new Date().toISOString(),title,tabId:tab.id,actions:[],samples:[],status:'INIT'};
const save=()=>writeFileSync(path,JSON.stringify(report,null,2));
const note=(stage,details)=>{report.actions.push({time:new Date().toISOString(),stage,details});appendFileSync(log,JSON.stringify({time:new Date().toISOString(),stage,details})+'\n');console.log(stage,JSON.stringify(details));save();};
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
let id=0;
const call=(method,params={},max=20000)=>new Promise((r,j)=>{const n=++id;const tm=setTimeout(()=>{ws.removeEventListener('message',handler);j(Error(method+' timeout'))},max);const handler=e=>{const m=JSON.parse(e.data);if(m.id!==n)return;clearTimeout(tm);ws.removeEventListener('message',handler);if(m.error)j(Error(m.error.message));else r(m.result)};ws.addEventListener('message',handler);ws.send(JSON.stringify({id:n,method,params}))});
const ev=async (expression)=>{const x=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(JSON.stringify(x.exceptionDetails));return x.result?.value};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const stateExpr="(()=>({nodes:[...document.querySelectorAll('.react-flow__node')].map(n=>({id:n.getAttribute('data-id'),cls:n.querySelector('.flow-card-stitch')?.className,text:n.innerText?.slice(0,165),image:!!n.querySelector('img[src]'),video:!!n.querySelector('video[src]')})),running:!!document.querySelector('button[aria-label=\\\"Dừng workflow\\\"]'),runButtonDisabled:document.querySelector('button[aria-label=\\\"Chạy nhanh (Draft)\\\"]')?.disabled,alerts:[...document.querySelectorAll('[role=alert]')].map(x=>x.innerText.slice(0,500)),dialogs:[...document.querySelectorAll('[role=dialog]')].map(x=>x.innerText.slice(0,280)),history:JSON.parse(localStorage.getItem('flowgraph.runHistory.v1')||'[]').length}))()";
try{
let start=await ev(stateExpr);
note('INITIAL',{title,nodes:start.nodes.length,running:start.running,runButtonDisabled:start.runButtonDisabled,dialogs:start.dialogs});
if(start.runButtonDisabled)throw Error('FlowGraph Run disabled before test; project gate is blocked');
const open=await ev("(()=>{const x=document.querySelector('button[aria-label=\\\"Mẫu quy trình\\\"]');if(!x)return false;x.click();return true})()");
if(!open)throw Error('FlowGraph Mẫu UI button missing');
await sleep(400);
for(let z=0;z<60;z++){if(await ev("document.querySelectorAll('.tpl-card-showcase').length")>0)break;await sleep(300)}
const choose="(()=>{const c=[...document.querySelectorAll('.tpl-card-showcase')].find(n=>n.querySelector('h3')?.textContent?.trim()?.includes("+JSON.stringify(title)+"));if(!c)return {ok:false,titles:[...document.querySelectorAll('.tpl-card-showcase h3')].map(n=>n.textContent)};const b=c.querySelector('button.tpl-launch-btn');if(!b||b.disabled)return {ok:false,why:'apply disabled'};b.click();return {ok:true,count:c.querySelector('.tpl-node-count')?.textContent}})()";
const selection=await ev(choose);note('TEMPLATE_SELECTED',selection);
if(!selection.ok)throw Error('Cannot select requested template');
await sleep(450);
let confirm=await ev("(()=>{const x=document.querySelector('.fg-confirm-submit');if(!x)return null;const label=x.innerText;x.click();return label})()");
if(confirm)note('REPLACE_CANVAS_CONFIRMED',{button:confirm});
await sleep(1400);
const loaded=await ev(stateExpr);
note('LOADED',{nodes:loaded.nodes.length,runDisabled:loaded.runButtonDisabled,alerts:loaded.alerts,dialog:loaded.dialogs.slice(0,1)});
if(loaded.runButtonDisabled)throw Error('FlowGraph Run disabled after loading template');
const clicked=(process.argv.includes('--flow-ui')||process.env.FLOW_UI==='1')
 ? await (async()=>{const open=await ev("(()=>{const x=document.querySelector('button[aria-label=\\\"Tùy chọn chạy\\\"]');if(!x||x.disabled)return false;x.click();return true})()");if(!open)return false;await sleep(250);return await ev("(()=>{const x=document.querySelector('.run-flow-ui-btn');if(!x||x.disabled)return false;x.click();return true})()")})()
 : await ev("(()=>{const x=document.querySelector('button[aria-label=\\\"Chạy nhanh (Draft)\\\"]')||document.querySelector('button[aria-label=\\\"Chạy\\\"]');if(!x||x.disabled)return false;x.click();return true})()");
if(!clicked)throw Error('FlowGraph Chạy button not click-able');
note('RUN_CLICKED',{via:(process.argv.includes('--flow-ui')||process.env.FLOW_UI==='1')?'FlowGraph Studio → Run via Flow UI':'FlowGraph Studio button'});
let everRunning=false;
let prev='';
for(let i=0;i<180;i++){
  await sleep(2000);
  const st=await ev(stateExpr);
  everRunning=everRunning||st.running;
  const counts={nodeCount:st.nodes.length,success:st.nodes.filter(n=>/success/.test(n.cls)||/hoàn thành|thành công/i.test(n.text||'')).length,failed:st.nodes.filter(n=>/error/.test(n.cls)||/thất bại|lỗi:/i.test(n.text||'')).length,running:st.running,disabled:st.runButtonDisabled,alerts:st.alerts,dialogs:st.dialogs,images:st.nodes.filter(n=>n.image).length,videos:st.nodes.filter(n=>n.video).length};
  report.samples.push({time:new Date().toISOString(),...counts,nodes:st.nodes});
  if(JSON.stringify(counts)!==prev && (i===0||i%3===0||counts.alerts.length||counts.failed)){note('POLL',counts);prev=JSON.stringify(counts)}
  else save();
  if(st.dialogs.some(d=>/xác nhận chạy lại|chạy workflow/i.test(d))&&!st.running){
    report.status='CONFIRMATION_BLOCKED';break;
  }
  if(i>2&&!st.running&&!st.runButtonDisabled){report.status=counts.alerts.length||counts.failed?'FAILED':'FINISHED';break;}
}
if(report.status==='INIT')report.status='TIMEOUT';
const final=await ev(stateExpr);
report.final={...final};
try{const snap=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false},18000);if(snap?.data){const filepath=resolve('evidence','LIVE_STUDIO_'+safe+'.png');writeFileSync(filepath,Buffer.from(snap.data,'base64'));report.screenshot=filepath}}catch(e){report.screenshotError=String(e)}
note('FINAL',{status:report.status,nodes:final.nodes.length,alerts:final.alerts,mediaSurfaces:{images:final.nodes.filter(n=>n.image).length,videos:final.nodes.filter(n=>n.video).length}});
if(report.status!=='FINISHED')process.exitCode=1;
}catch(e){report.status='BLOCKED';report.error=String(e);note('ERROR',{error:String(e)});process.exitCode=1;}finally{report.finishedAt=new Date().toISOString();save();ws.close()}