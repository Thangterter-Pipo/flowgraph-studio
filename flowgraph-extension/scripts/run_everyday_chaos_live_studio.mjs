import {mkdirSync,writeFileSync} from 'node:fs';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=tabs.find(t=>t.type==='page'&&t.url?.endsWith('/studio.html'));
if(!tab?.webSocketDebuggerUrl)throw Error('FlowGraph Studio browser tab unavailable');
const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const cdp=(method,params={})=>new Promise((yes,no)=>{const id=++seq,tm=setTimeout(()=>no(Error('CDP '+method+' timeout')),16000),fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(tm);ws.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(JSON.stringify(m.error||m.result.exceptionDetails).slice(0,280)));else yes(m.result)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id,method,params}))});
const ev=async(expression)=>{const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});return result.result?.value};
const key='flowgraph.workflow.v1.9952965e-0f72-465c-be42-1bdf0a383bb7.main';
const stateExpr="(()=>{const w=JSON.parse(localStorage.getItem("+JSON.stringify(key)+")||'{}');const b=document.querySelector('button[aria-label=\"Chạy\"]');return{nodeCount:w.nodes?.length,edgeCount:w.edges?.length,nodes:w.nodes?.map(n=>({id:n.id,kind:n.data.kind,status:n.data.status,mediaId:n.data.result?.mediaId,receiptMediaId:n.data.runReceipt?.outputs?.video?.value?.mediaId||n.data.runReceipt?.outputs?.media?.value?.mediaId,error:n.data.errorMessage?.slice(0,180),duration:n.data.config?.duration,aspect:n.data.config?.aspectRatio,model:n.data.config?.model})),running:!!document.querySelector('button[aria-label=\"Dừng workflow\"]'),button:{disabled:b?.disabled,text:b?.innerText},alerts:[...document.querySelectorAll('[role=alert]')].map(x=>x.innerText?.slice(0,260)),dialogs:[...document.querySelectorAll('[role=dialog]')].map(x=>x.innerText?.slice(0,300)),bodyEnd:document.body.innerText?.slice(-260),runHistory:JSON.parse(localStorage.getItem('flowgraph.runHistory.v1')||'[]').length}})()";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const report={projectId:'9952965e-0f72-465c-be42-1bdf0a383bb7',startedAt:new Date().toISOString(),source:'REAL Studio click Run, provider allowed by user',samples:[],status:'INIT'};
const dest='evidence/EVERYDAY_CHAOS_REAL_RUN_20261114.json';
mkdirSync('evidence',{recursive:true});const save=()=>writeFileSync(dest,JSON.stringify(report,null,2));
try{
 const before=await ev(stateExpr);report.before=before;
 if(before.nodeCount!==11||before.edgeCount!==10)throw Error('Workflow not 11 nodes /10 edges, refusing to run incomplete graph');
 const t2v=before.nodes.filter(x=>x.kind==='t2v');
 if(t2v.length!==4||t2v.some((x,i)=>x.duration!==(i?'4 seconds':'3 seconds')||!/9:16/.test(x.aspect||'')))throw Error('Clip durations or vertical aspect not as requested');
 if(before.running)throw Error('Workflow already running, avoid duplicate credit charge');
 if(before.button.disabled)throw Error('Run button disabled');
 const clicked=await ev("(()=>{const btn=document.querySelector('button[aria-label=\"Chạy\"]');if(!btn||btn.disabled)return false;btn.click();return true})()");
 report.clicked=clicked;save();console.log('RUN_CLICKED',JSON.stringify({clicked,nodes:before.nodeCount,edges:before.edgeCount,model:t2v[0].model}));
 if(!clicked)throw Error('Run button did not respond');
 let prev='';
 for(let i=0;i<270;i++){
  await sleep(1700);
  const st=await ev(stateExpr);
  const stats={sec:Math.round((i+1)*1.7),running:st.running,
    success:st.nodes?.filter(n=>n.status==='success').length,
    failed:st.nodes?.filter(n=>n.status==='failed').length,
    queued:st.nodes?.filter(n=>n.status==='queued'||n.status==='running').length,
    nodeStatus:st.nodes?.map(n=>({id:n.id,kind:n.kind,status:n.status,mediaId:n.mediaId||undefined,error:n.error||undefined})),
    alerts:st.alerts,dialogs:st.dialogs,runButtonDisabled:st.button.disabled,runHistory:st.runHistory};
  report.samples.push(stats);
  if(i===0||i%8===0||JSON.stringify(stats.nodeStatus)!==prev||stats.alerts?.length){
   console.log('POLL',JSON.stringify({sec:stats.sec,running:stats.running,success:stats.success,failed:stats.failed,queued:stats.queued,nodes:stats.nodeStatus,alerts:stats.alerts,dialogs:stats.dialogs}));
   prev=JSON.stringify(stats.nodeStatus);
  }
  if(i%4===0)save();
  if(st.dialogs?.some(x=>/xác nhận chạy lại|phê duyệt/i.test(x))){
   report.status='APPROVAL_REQUIRED';report.final=st;break;
  }
  if(i>=3&&!st.running&&!st.button.disabled&&stats.queued===0){
    report.status=stats.failed||stats.alerts?.length?'FAILED':'FINISHED';report.final=st;break;
  }
 }
 if(report.status==='INIT'){report.status='TIMEOUT';report.final=await ev(stateExpr)}
 try{const cap=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});if(cap?.data){report.screenshot='evidence/EVERYDAY_CHAOS_REAL_RUN_20261114.png';writeFileSync(report.screenshot,Buffer.from(cap.data,'base64'))}}catch(err){report.screenshotError=String(err)}
 console.log('FINAL',JSON.stringify({status:report.status,final:report.final,shot:report.screenshot},null,2).slice(0,14000));
 if(report.status!=='FINISHED')process.exitCode=1;
}catch(err){report.status='ERROR';report.error=String(err);console.log('ERROR',String(err));process.exitCode=1}
finally{report.finishedAt=new Date().toISOString();save();ws.close()}
