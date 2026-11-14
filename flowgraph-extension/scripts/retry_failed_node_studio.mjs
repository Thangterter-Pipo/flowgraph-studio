import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const targetId=process.argv[2]||'r2v-gen';
const path=resolve('evidence','RETRY_UI_'+targetId+'.json');
mkdirSync('evidence',{recursive:true});
const report={nodeId:targetId,at:new Date().toISOString(),samples:[],state:'INITIAL'};
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=tabs.find(t=>t.type==='page'&&t.url?.includes('/studio.html'));
if(!tab?.webSocketDebuggerUrl)throw Error('Studio missing');
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
let seq=0;
const ev=(expression,timeoutMs=15000)=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>reject(Error('CDP timeout')),timeoutMs);const fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(timer);ws.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)reject(Error(JSON.stringify(m.error||m.result.exceptionDetails)));else resolve(m.result?.result?.value)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))});
const sampleExpr="(()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('flowgraph.workflow.v1.')&&k.endsWith('.main')&&k.includes('9952965e'));const w=key?JSON.parse(localStorage.getItem(key)):null;const n=w?.nodes?.find(x=>x.id==="+JSON.stringify(targetId)+");const dom=document.querySelector('.react-flow__node[data-id="+JSON.stringify(targetId)+"]');return {runButtonDisabled:document.querySelector('button[aria-label=\"Chạy\"]')?.disabled,stopVisible:!!document.querySelector('button[aria-label=\"Dừng workflow\"]'),nodeStatus:n?.data?.status,mediaId:n?.data?.result?.mediaId,previewUrl:Boolean(n?.data?.result?.previewUrl),error:n?.data?.errorMessage,download:w?.nodes?.find(x=>x.data?.kind==='download')?.data?.status,alerts:[...document.querySelectorAll('[role=\"alert\"]')].map(x=>x.innerText.slice(0,250)),nodeText:dom?.innerText.slice(0,270),mediaElements:dom?.querySelectorAll('video,img').length,last:window.__lastLiveEvent}})()";
const save=()=>writeFileSync(path,JSON.stringify(report,null,2));
try{
  let before=await ev(sampleExpr);
  console.log('BEFORE',JSON.stringify(before));report.before=before;
  if(before.nodeStatus!=='failed')throw Error('Target is not a failed node; do not retry.');
  let clicked;
  if (process.argv.includes('--flow-ui')) {
    const open=await ev("(()=>{const b=document.querySelector('button[aria-label=\\\"Tùy chọn chạy\\\"]');if(!b||b.disabled)return false;b.click();return true})()");
    if(!open)throw Error('FlowGraph run dropdown unavailable');
    await new Promise(r=>setTimeout(r,250));
    clicked=await ev("(()=>{const b=document.querySelector('.run-flow-ui-btn');if(!b||b.disabled)return {ok:false,reason:'Flow UI run option missing'};b.click();return {ok:true}})()");
  } else {
    clicked=await ev("(()=>{const root=document.querySelector('.react-flow__node[data-id="+JSON.stringify(targetId)+"]');const b=[...(root?.querySelectorAll('button')||[])].find(x=>x.innerText.trim()==='Thử lại');if(!b||b.disabled)return {ok:false,reason:'Retry button not found/enabled'};b.click();return {ok:true}})()");
  }
  console.log('CLICKED',JSON.stringify(clicked));if(!clicked.ok)throw Error(clicked.reason);
  report.state='RUNNING';
  let sawProgress=false;
  for(let i=0;i<135;i++){
    await new Promise(r=>setTimeout(r,2000));
    const x=await ev(sampleExpr);
    sawProgress=sawProgress||x.stopVisible||x.nodeStatus==='running'||x.nodeStatus==='queued'||x.nodeStatus==='success';
    report.samples.push({time:new Date().toISOString(),...x});
    if(i%5===0||x.error||x.mediaId)console.log('POLL',JSON.stringify({i,status:x.nodeStatus,mediaId:x.mediaId,error:x.error,alerts:x.alerts,download:x.download}));
    save();
    if(sawProgress&&x.nodeStatus==='success'){report.state='SUCCESS';break;}
    if(sawProgress&&x.nodeStatus==='failed'){report.state='FAILED';break;}
  }
  if(report.state==='RUNNING')report.state='TIMEOUT';
  report.after=await ev(sampleExpr);
  console.log('FINAL',JSON.stringify({state:report.state,after:report.after}));
}catch(e){report.state='BLOCKED';report.error=String(e);console.log('ERROR',report.error)}
finally{report.finishedAt=new Date().toISOString();save();ws.close();if(report.state!=='SUCCESS')process.exitCode=1}