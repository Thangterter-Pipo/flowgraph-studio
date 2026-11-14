import{writeFileSync}from'node:fs';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=tabs.find(x=>x.type==='page'&&x.url?.endsWith('/studio.html'));if(!tab?.webSocketDebuggerUrl)throw Error('Studio missing');
const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let seq=0;
const cd=(method,params={})=>new Promise((yes,no)=>{const id=++seq,timer=setTimeout(()=>no(Error('CDP timeout '+method)),17000),fn=e=>{const msg=JSON.parse(e.data);if(msg.id!==id)return;clearTimeout(timer);ws.removeEventListener('message',fn);if(msg.error||msg.result?.exceptionDetails)no(Error(JSON.stringify(msg.error||msg.result.exceptionDetails).slice(0,180)));else yes(msg.result)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id,method,params}))});
const ev=async fn=>(await cd('Runtime.evaluate',{expression:'('+fn.toString()+')()',returnByValue:true,awaitPromise:true})).result?.value;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function install(){
 if(window.__qaAudio)throw Error('Already QA');
 const q={requests:[],create:[],revoke:[],origSend:chrome.runtime.sendMessage,origCreate:URL.createObjectURL,origRevoke:URL.revokeObjectURL};
 window.__qaAudio=q;
 URL.createObjectURL=function(b){const url=q.origCreate.call(URL,b);q.create.push({url,size:b.size,type:b.type});return url};
 URL.revokeObjectURL=function(url){q.revoke.push(url);return q.origRevoke.call(URL,url)};
 chrome.runtime.sendMessage=function(msg,callback){
  if(msg?.type==='FLOWGRAPH_PROXY_FETCH'&&msg.payload?.body){
   let request;try{request=JSON.parse(msg.payload.body)}catch{return q.origSend.apply(chrome.runtime,arguments)}
   const parts=request.messages?.find(x=>x.role==='user'&&Array.isArray(x.content))?.content||[];
   const audio=parts.filter(p=>p.type==='input_audio').map(p=>p.input_audio);
   const hints=parts.filter(p=>p.type==='text').map(p=>p.text||'');
   const meta={model:request.model,audioFormats:audio.map(a=>a?.format),base64Lengths:audio.map(a=>a?.data?.length),
      hasLocalPCM: hints.some(x=>x.includes('DỮ LIỆU ĐO TỪ PCM')),
      has440Hz:hints.some(x=>x.includes('440 Hz')),
      textSnippets:hints.map(x=>x.slice(0,260)).filter(x=>x.includes('DỮ LIỆU')),
      chars:msg.payload.body.length,images:parts.filter(p=>p.type==='image_url').length};
   q.requests.push(meta);
   if(typeof callback==='function')return q.origSend.call(chrome.runtime,msg,function(reply){const d=reply?.data||reply?.payload||{};meta.status=d.status;meta.ok=d.ok;callback(reply)});
  }
  return q.origSend.apply(chrome.runtime,arguments);
 };
 return true;
}
function restore(){
 const q=window.__qaAudio;if(!q)return{};
 const r={requests:q.requests,created:q.create,revoked:q.revoke};
 chrome.runtime.sendMessage=q.origSend;URL.createObjectURL=q.origCreate;URL.revokeObjectURL=q.origRevoke;
 delete window.__qaAudio;return r;
}
function clearChips(){for(const b of [...document.querySelectorAll('.copilot-tray-chip .chip-remove-btn')])b.click();return true;}
function state(){
 const key='flowgraph.workflow.v1.9952965e-0f72-465c-be42-1bdf0a383bb7.main';
 const w=JSON.parse(localStorage.getItem(key)||'{}');
 return{nodeCount:w.nodes?.length||0,edgeCount:w.edges?.length||0,
  assistantCount:document.querySelectorAll('.director-chat-assistant').length,
  storageLen:JSON.stringify(localStorage).length,
  alerts:[...document.querySelectorAll('[role=alert]')].map(x=>x.textContent?.slice(0,160))};
}
function preview(){
 const v=document.querySelector('.copilot-tray-chip audio');
 return{exists:!!v,controls:!!v?.controls,srcBlob:v?.src?.startsWith('blob:'),readyState:v?.readyState,duration:v?.duration};
}
function submit(){
 const input=document.querySelector('.copilot-director-compact textarea'),setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
 setter.call(input,'MEDIA QA AUDIO: Hãy phân loại tín hiệu WAV tôi gửi là tiếng bíp đơn âm 440 Hz hay giọng nói. Chỉ căn cứ audio thực hoặc phép đo PCM đi kèm; nếu chỉ dựa trên phép đo, nói rõ nguồn bằng chứng là phân tích sóng cục bộ, không được nói đã nghe. Không gọi công cụ, không sửa workflow.');
 input.dispatchEvent(new Event('input',{bubbles:true}));
 const btn=[...document.querySelectorAll('.copilot-director-compact button')].find(x=>x.title==='Gửi');
 if(!btn||btn.disabled)return false;btn.click();return true;
}
function getLast(){
 const key='flowgraph.director.chat.v1.9952965e-0f72-465c-be42-1bdf0a383bb7';
 const all=JSON.parse(localStorage.getItem(key)||'[]');
 return{count:document.querySelectorAll('.director-chat-assistant').length,
   reply:[...all].reverse().find(x=>x.role==='assistant')?.text?.slice(0,2500)||''};
}
const report={at:new Date().toISOString(),runs:[]};try{
 await ev(install);
 await ev(clearChips);
 const doc=await cd('DOM.getDocument',{depth:2});
 const chooser=await cd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'input[type=file]'});
 if(!chooser.nodeId)throw Error('No file picker');
 for(const filename of ['DIRECTOR_MEDIA_TEST_AUDIO_20261113.wav','DIRECTOR_MEDIA_TEST_AUDIO_20261113.mp3']){
  await ev(clearChips);await wait(180);
  const before=await ev(state);
  await cd('DOM.setFileInputFiles',{nodeId:chooser.nodeId,files:['E:\\Flow_veo\\flowgraph-extension\\evidence\\'+filename]});
  let player;for(let i=0;i<16;i++){await wait(250);player=await ev(preview);if(player.readyState>=1)break}
  await wait(220);
  const sent=await ev(submit);if(!sent)throw Error('Audio send disabled');
  let result;for(let i=0;i<56;i++){await wait(1100);result=await ev(getLast);if(result.count>before.assistantCount)break}
  const after=await ev(state);
  const proof=await ev(function(){return window.__qaAudio?.requests.at(-1)||null});
  const outcome={file:filename,before,player,submitted:sent,packet:proof,reply:result?.reply,after,
   checks:{
    hasPreview:player?.exists&&player?.controls&&player?.srcBlob&&player?.readyState>=1,
    payloadEncoded:proof?.audioFormats?.length===1&&proof.base64Lengths?.[0]>1000&&proof?.status===200,
    formatMatches:proof?.audioFormats?.[0]===filename.split('.').at(-1),
    sameGraph:before.nodeCount===after.nodeCount&&before.edgeCount===after.edgeCount,
    local440HzEvidence:proof?.hasLocalPCM===true&&proof?.has440Hz===true,
    responseGrounded:result?.reply?.includes('440') && /bíp|tone|đơn âm/i.test(result?.reply||''),
   }};
  report.runs.push(outcome);
  console.log('RUN',JSON.stringify({file:filename,player,packet:proof,reply:result?.reply?.slice(0,420),checks:outcome.checks},null,2));
 }
 await ev(clearChips);
 const trace=await ev(restore);report.trace=trace;report.passed=report.runs.reduce((s,x)=>s+Object.values(x.checks).filter(Boolean).length,0);report.total=report.runs.reduce((s,x)=>s+Object.keys(x.checks).length,0);
 report.allURLsReclaimed=trace.created.every(x=>trace.revoked.includes(x.url));
 writeFileSync('evidence/DIRECTOR_MEDIA_AUDIO_WAV_MP3_LIVE_20261113.json',JSON.stringify(report,null,2));
 console.log('SUMMARY',JSON.stringify({passed:report.passed,total:report.total,allURLsReclaimed:report.allURLsReclaimed},null,2));
 if(report.passed!==report.total||!report.allURLsReclaimed)process.exitCode=1;
}finally{try{await ev(restore)}catch{}ws.close()}
