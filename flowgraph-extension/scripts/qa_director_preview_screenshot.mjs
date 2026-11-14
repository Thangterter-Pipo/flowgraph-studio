import{writeFileSync}from'node:fs';
const t=(await(await fetch('http://127.0.0.1:9222/json/list')).json()).find(t=>t.type==='page'&&t.url?.endsWith('/studio.html'));if(!t?.webSocketDebuggerUrl)throw Error('Studio tab unavailable');
const w=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>w.addEventListener('open',r,{once:true}));
let seq=0;const call=(method,params={})=>new Promise((yes,no)=>{const id=++seq,tm=setTimeout(()=>no(Error('CDP timeout')),18000),fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(tm);w.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(JSON.stringify(m.error||m.result.exceptionDetails)));else yes(m.result)};w.addEventListener('message',fn);w.send(JSON.stringify({id,method,params}))});
const ev=async f=>(await call('Runtime.evaluate',{expression:'('+f.toString()+')()',returnByValue:true})).result?.value;
function remove(){document.querySelectorAll('.copilot-tray-chip .chip-remove-btn').forEach(b=>b.click());return true;}
function metrics(){const v=document.querySelector('.copilot-tray-chip video');const r=v?.getBoundingClientRect();return{hasVideo:!!v,readyState:v?.readyState,videoWidth:v?.videoWidth,videoHeight:v?.videoHeight,duration:v?.duration,bounds:r?{x:r.x,y:r.y,width:r.width,height:r.height}:null,controls:v?.controls,srcBlob:v?.src?.startsWith('blob:')}}
try{
 await ev(remove);await new Promise(r=>setTimeout(r,200));
 // QA synthetic FileList overrides are transient; restore native descriptor
 // before CDP file chooser so the browser presents the real MP4 File.
 await ev(function(){const input=document.querySelector('input[type=file]');delete input.files;return true;});
 const doc=await call('DOM.getDocument',{depth:2}),input=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'input[type=file]'});
 await call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:['E:\\Flow_veo\\flowgraph-extension\\evidence\\P2_FINAL_CLEANED_VIDEO_20261113.mp4']});
 let metric;for(let i=0;i<25;i++){await new Promise(r=>setTimeout(r,180));metric=await ev(metrics);if(metric.readyState>=2)break}
 const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
 const out='evidence/DIRECTOR_MEDIA_VIDEO_PREVIEW_CHROME_20261113.png';
 writeFileSync(out,Buffer.from(shot.data,'base64'));
 console.log(JSON.stringify({path:out,bytes:Buffer.from(shot.data,'base64').length,metric},null,2));
 await ev(remove);
}finally{w.close()}
