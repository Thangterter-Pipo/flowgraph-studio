import {writeFileSync} from 'node:fs';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=tabs.find(t=>t.type==='page'&&t.url?.endsWith('/studio.html'));
if(!tab?.webSocketDebuggerUrl) throw Error('Live Chrome Studio missing');
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
let sequence=0;
const cd=(method,params={})=>new Promise((yes,no)=>{const id=++sequence,tm=setTimeout(()=>no(Error('CDP '+method+' timeout')),18000),fn=e=>{let m;try{m=JSON.parse(e.data)}catch{return};if(m.id!==id)return;clearTimeout(tm);ws.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(JSON.stringify(m.error||m.result?.exceptionDetails).slice(0,250)));else yes(m.result)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id,method,params}))});
const ev=async fn=>(await cd('Runtime.evaluate',{expression:'('+fn.toString()+')()',awaitPromise:true,returnByValue:true})).result?.value;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function install(){
  if(window.__directorMediaQa)return 'already';
  const state={requests:[],created:[],revoked:[],originSend:chrome.runtime.sendMessage,origCreate:URL.createObjectURL,origRevoke:URL.revokeObjectURL};
  window.__directorMediaQa=state;
  URL.createObjectURL=function(blob){const url=state.origCreate.call(URL,blob);state.created.push({url,type:blob.type,size:blob.size});return url;};
  URL.revokeObjectURL=function(url){state.revoked.push(url);return state.origRevoke.call(URL,url);};
  chrome.runtime.sendMessage=function(message,callback){
    if(message?.type==='FLOWGRAPH_PROXY_FETCH'&&message.payload?.body){
      let req;try{req=JSON.parse(message.payload.body)}catch{return state.originSend.apply(chrome.runtime,arguments)}
      const parts=req.messages?.find(m=>m.role==='user'&&Array.isArray(m.content))?.content||[];
      const images=parts.filter(p=>p.type==='image_url').map(p=>p.image_url?.url||'');
      const audios=parts.filter(p=>p.type==='input_audio').map(p=>p.input_audio);
      const item={model:req.model,parts:parts.length,images:images.length,imageLengths:images.map(x=>x.length),distinctImages:new Set(images).size,
        frameLabels:parts.filter(p=>p.type==='text').map(p=>p.text?.slice(0,140)).filter(x=>/Frame [123] @/.test(x)),
        audioFormats:audios.map(a=>a?.format),audioBase64Lengths:audios.map(a=>a?.data?.length),hasLocalToneEvidence:parts.some(p=>p.type==='text'&&/DỮ LIỆU ĐO TỪ PCM/.test(p.text)),
        requestChars:message.payload.body.length};
      state.requests.push(item);
      if(typeof callback==='function')return state.originSend.call(chrome.runtime,message,function(reply){const d=reply?.data||reply?.payload||{};item.httpStatus=d.status;item.ok=d.ok;callback(reply);});
    }
    return state.originSend.apply(chrome.runtime,arguments);
  };
  return 'installed';
}
function basics(){
  const p=window.__directorMediaQa;
  const key='flowgraph.workflow.v1.9952965e-0f72-465c-be42-1bdf0a383bb7.main';
  const wf=JSON.parse(localStorage.getItem(key)||'{}');
  return {
    projectId:JSON.parse(localStorage.getItem('flowgraph.activeProject')||'null')?.projectId,
    nodeCount:wf.nodes?.length||0,edgeCount:wf.edges?.length||0,
    assistantCount:document.querySelectorAll('.director-chat-assistant').length,
    requestCount:p?.requests.length||0,created:p?.created.length||0,revoked:p?.revoked.length||0,
    localStorageKeys:Object.keys(localStorage).length,
    localStorageSize:JSON.stringify(localStorage).length,
    errors:[...document.querySelectorAll('[role=alert]')].map(e=>e.textContent?.slice(0,200)),
  };
}
function preview(){
  const video=document.querySelector('.copilot-tray-chip video');
  const v=video;
  return {hasVideo:!!v,hasControls:v?.controls,srcIsBlob:v?.src.startsWith('blob:'),
    readyState:v?.readyState,videoWidth:v?.videoWidth,videoHeight:v?.videoHeight,duration:v?.duration,
    chipCount:document.querySelectorAll('.copilot-tray-chip').length,
    fileName:document.querySelector('.chip-filename')?.textContent?.trim()};
}
function compose(){
 const input=document.querySelector('.copilot-director-compact textarea');
 const prompt='MEDIA QA VIDEO: Chỉ dựa trên 3 frame trích từ file: nhận diện phương tiện và khung cảnh; nêu thay đổi vị trí/chuyển động NẾU có đủ bằng chứng. Không khẳng định đã xem toàn bộ chuyển động hay nghe âm thanh. Không gọi tool hoặc sửa workflow.';
 const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
 setter.call(input,prompt);input.dispatchEvent(new Event('input',{bubbles:true}));return true;
}
function send(){
 const b=[...document.querySelectorAll('.copilot-director-compact button')].find(x=>x.title==='Gửi');
 if(!b||b.disabled)return false;
 b.click();return true;
}
function answer(){
 const list=[...document.querySelectorAll('.director-chat-assistant')];
 return{count:list.length,last:list.at(-1)?.innerText?.slice(-1200)||'',busy:!!document.querySelector('.composer-round-submit.running')};
}
function finish(){
 const qa=window.__directorMediaQa;
 if(!qa)return {};
 const result={requests:qa.requests,created:qa.created,revoked:qa.revoked};
 chrome.runtime.sendMessage=qa.originSend;
 URL.createObjectURL=qa.origCreate;
 URL.revokeObjectURL=qa.origRevoke;
 delete window.__directorMediaQa;
 return result;
}
try{
 const hook=await ev(install);
 const before=await ev(basics);
 const dom=await cd('DOM.getDocument',{depth:2});
 const el=await cd('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'input[type=file]'});
 if(!el.nodeId)throw Error('File picker not available');
 await cd('DOM.setFileInputFiles',{nodeId:el.nodeId,files:['E:\\Flow_veo\\flowgraph-extension\\evidence\\P2_FINAL_CLEANED_VIDEO_20261113.mp4']});
 let video;
 for(let i=0;i<20;i++){await sleep(250);video=await ev(preview);if(video.readyState>=1)break}
 if(!video.hasVideo||!video.hasControls||!video.srcIsBlob)throw Error('No real video preview');
 await ev(compose);
 const clicked=await ev(send);
 if(!clicked)throw Error('Send disabled');
 let received;
 for(let i=0;i<65;i++){await sleep(1100);received=await ev(answer);if(received.count>before.assistantCount)break}
 const after=await ev(basics);
 const traces=await ev(finish);
 const last=received?.last||'';
 const packet=traces.requests?.find(x=>x.images===3);
 const checks={
  previewVideo:video.hasVideo&&video.hasControls&&video.readyState>=1&&video.videoWidth>0,
  threeFrames:packet?.images===3&&packet?.frameLabels?.length===3,
  threeDistinctJpegs:packet?.distinctImages===3,
  submittedRequest:packet?.ok===true,
  sceneRecognized:/xe|ô tô|oto|car|vehicle/i.test(last)&&/đêm|night|neon|đường|road/i.test(last),
  noGraphEdits:before.nodeCount===after.nodeCount&&before.edgeCount===after.edgeCount,
  urlCreatedAndRevoked:(traces.created?.length||0)>0&&traces.created.every(x=>traces.revoked.includes(x.url)),
  historyBounded:after.localStorageSize-before.localStorageSize<12000,
 };
 const report={at:new Date().toISOString(),file:'P2_FINAL_CLEANED_VIDEO_20261113.mp4',before,videoPreview:video,clicked,answer:last,after,
   gateway:{...packet},urlLifecycle:traces,checks,passed:Object.values(checks).filter(Boolean).length,total:Object.keys(checks).length};
 writeFileSync('evidence/DIRECTOR_MEDIA_VIDEO_PREVIEW_PAYLOAD_LIVE_20261113.json',JSON.stringify(report,null,2));
 console.log('RESULT',JSON.stringify({checks,passed:report.passed,total:report.total,videoPreview:video,answer:last,request:packet,urls:traces.created.length,reclaimed:traces.revoked.length},null,2));
 if(report.passed!==report.total)process.exitCode=1;
}finally{try{await ev(finish)}catch{}ws.close()}
