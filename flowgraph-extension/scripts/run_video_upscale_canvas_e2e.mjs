import { writeFileSync } from 'node:fs';
const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7', mediaId='7c99c4d6-c431-49da-9390-f815d1a16011';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=tabs.filter(x=>x.type==='page'&&x.url?.includes('/studio.html')&&x.webSocketDebuggerUrl).at(-1);
if(!tab)throw Error('Studio tab not found');
const ws=new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;
const send=(method,params={},timeout=17000)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>reject(Error(method+' timeout')),timeout);const fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(timer);ws.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)reject(Error(JSON.stringify(m.error||m.result.exceptionDetails)));else resolve(m.result)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id,method,params}))});
const ev=async(expression,timeout)=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},timeout))?.result?.value;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const key='flowgraph.workflow.v1.'+projectId+'.main', backup=await ev('localStorage.getItem('+JSON.stringify(key)+')');
if(!backup)throw Error('Cannot locate workflow backup');
writeFileSync('evidence/UPSCALE_CANVAS_LIVE_QA_BACKUP_20261113.json',backup);
const original=JSON.parse(backup);const oldUp=original.nodes.find(n=>n.data.kind==='videoUpscale');
if(!oldUp)throw Error('VideoUpscale node not found');
const input={id:'qa-video-input',type:'flowNode',position:{x:120,y:180},data:{kind:'videoInput',title:'Video Input',subtitle:'Existing Flow video',tone:'blue',status:'idle',preview:'video',experimental:false,maturity:'RUNTIME_VERIFIED',capabilityLabel:'VERIFIED',capabilitySummary:'Existing media provider input',config:{mediaId,projectId,mediaType:'VIDEO'}}};
const upscale={...oldUp,id:'qa-video-upscale',position:{x:620,y:180},data:{...oldUp.data,status:'idle',cacheHit:false,config:{...oldUp.data.config,targetResolution:'1080p'}}};
delete upscale.data.runReceipt;delete upscale.data.result;delete upscale.data.errorMessage;delete upscale.data.errorCode;
const qa={...original,name:'FlowGraph QA · Video Upscale 1080p',nodes:[input,upscale],edges:[{id:'qa-video-to-upscale',source:'qa-video-input',sourceHandle:'video',target:'qa-video-upscale',targetHandle:'video',type:'default'}],savedAt:new Date().toISOString()};
const report={startedAt:new Date().toISOString(),kind:'videoUpscale',sourceMediaId:mediaId,samples:[],status:'INIT'};
try{
 const running=await ev("!!document.querySelector('button[aria-label=\\\"Dừng workflow\\\"]')");
 if(running)throw Error('User workflow is currently running; refusing to replace');
 await ev('localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(JSON.stringify(qa))+')');
 await send('Page.reload',{ignoreCache:true});await delay(2000);
 const loaded=await ev("(()=>({nodes:[...document.querySelectorAll('.react-flow__node')].map(x=>({id:x.dataset.id,text:x.innerText.slice(0,95)})),run:[...document.querySelectorAll('button[aria-label]')].filter(x=>/Chạy/.test(x.getAttribute('aria-label')||'')).map(x=>({label:x.getAttribute('aria-label'),disabled:x.disabled}))}))()");
 report.loaded=loaded;console.log('LOADED',JSON.stringify(loaded));
 if(loaded.nodes.length!==2||!loaded.nodes.some(x=>x.id==='qa-video-upscale'))throw Error('UI did not load isolated QA canvas');
 const clicked=await ev("(()=>{const x=document.querySelector('button[aria-label=\\\"Chạy\\\"]')||document.querySelector('button[aria-label=\\\"Chạy nhanh (Draft)\\\"]');if(!x||x.disabled)return false;x.click();return true})()");
 console.log('RUN_CLICKED',clicked);if(!clicked)throw Error('FlowGraph Run action missing/disabled');
 let progressed=false;
 for(let i=0;i<90;i++){
  await delay(2000);
  const state=await ev("(()=>({running:!!document.querySelector('button[aria-label=\\\"Dừng workflow\\\"]'),nodes:[...document.querySelectorAll('.react-flow__node')].map(x=>({id:x.dataset.id,text:x.innerText.slice(0,150),image:!!x.querySelector('img[src]'),video:!!x.querySelector('video[src]')})),alerts:[...document.querySelectorAll('[role=alert]')].map(x=>x.innerText.slice(0,240)),store:(()=>{const d=JSON.parse(localStorage.getItem("+JSON.stringify(key)+")||'{}');return d.nodes?.map(x=>({id:x.id,status:x.data?.status,mediaId:x.data?.result?.mediaId,preview:!!x.data?.result?.previewUrl,error:x.data?.errorMessage}))})()}))()");
  report.samples.push({at:new Date().toISOString(),...state});
  if(i%4===0||state.store?.some(x=>x.status==='failed'||x.status==='success'))console.log('POLL',i,JSON.stringify({running:state.running,store:state.store,alerts:state.alerts}));
  progressed ||=state.running||state.store?.some(x=>['queued','running','success','failed'].includes(x.status));
  const target=state.store?.find(x=>x.id==='qa-video-upscale');
  if(progressed&&(target?.status==='success'||target?.status==='failed')){report.status=target.status.toUpperCase();report.final=state;break}
 }
 if(report.status==='INIT')report.status='TIMEOUT';
}catch(e){report.status='ERROR';report.error=String(e);console.log('ERROR',String(e))}
finally{
 writeFileSync('evidence/LIVE_UI_VIDEO_UPSCALE_1080_20261113.json',JSON.stringify(report,null,2));
 try{
 await ev('localStorage.setItem('+JSON.stringify(key)+','+JSON.stringify(backup)+')');
 await send('Page.reload',{ignoreCache:true});await delay(1200);
 console.log('RESTORED',JSON.stringify(await ev("(()=>[...document.querySelectorAll('.react-flow__node')].map(x=>x.dataset.id))()")));
 }catch(e){console.log('RESTORE_ERROR',String(e))}
 ws.close();
 console.log('FINAL',report.status,JSON.stringify(report.final?.store||report.error||''));
 if(report.status!=='SUCCESS')process.exitCode=1;
}