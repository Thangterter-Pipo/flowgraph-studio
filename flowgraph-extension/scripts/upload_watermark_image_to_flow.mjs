import sharp from 'sharp';
import {readFileSync} from 'node:fs';
const file='E:/Flow_veo/evidence/gwr-demo-before.webp';
const source=await sharp(readFileSync(file)).jpeg({quality:94}).toBuffer();
const base64=source.toString('base64');
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const studio=tabs.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));
if(!studio)throw Error('Studio unavailable');
const ws=new WebSocket(studio.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
const projectId='9952965e-0f72-465c-be42-1bdf0a383bb7';
const code=`(()=>{window.__wmImageUploadStatus={state:'uploading'};chrome.runtime.sendMessage({type:'FLOWGRAPH_MEDIA_UPLOAD',requestId:'wm-image-'+Date.now(),payload:{projectId:'${projectId}',mimeType:'image/jpeg',fileName:'gemini-watermark-fixture.jpg',imageBytesBase64:${JSON.stringify(base64)}}}).then(r=>{window.__wmImageUploadStatus={state:r?.ok?'success':'failed',mediaId:r?.data?.mediaId,projectId:r?.data?.projectId,type:r?.data?.type,error:r?.error?.code,message:r?.error?.message?.slice(0,140)}}).catch(e=>window.__wmImageUploadStatus={state:'error',message:String(e)});return{sent:true,bytes:${source.length}}})()`;
let id=0;
const send=expr=>new Promise((resolve,reject)=>{const my=++id;const timeout=setTimeout(()=>reject(Error('CDP timeout '+my)),15000);ws.addEventListener('message',function on(e){const m=JSON.parse(e.data);if(m.id!==my)return;clearTimeout(timeout);ws.removeEventListener('message',on);resolve(m.result?.result?.value??m.result?.exceptionDetails)});ws.send(JSON.stringify({id:my,method:'Runtime.evaluate',params:{expression:expr,returnByValue:true}}))});
console.log('SENT',JSON.stringify(await send(code)));
let result;
for(let i=0;i<55;i++){
 await new Promise(r=>setTimeout(r,1200));
 result=await send('window.__wmImageUploadStatus');
 if(['success','failed','error'].includes(result?.state))break;
}
ws.close();
console.log('RESULT',JSON.stringify(result,null,2));if(result?.state!=='success')process.exitCode=2;