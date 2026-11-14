import {writeFileSync} from 'node:fs';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=tabs.find(t=>t.type==='page'&&t.url?.endsWith('/studio.html'));
if(!tab?.webSocketDebuggerUrl)throw Error('Studio Chrome not available');
const w=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(r=>w.addEventListener('open',r,{once:true}));
let seq=0;const call=(method,params={})=>new Promise((yes,no)=>{const id=++seq,tm=setTimeout(()=>no(Error(method+' timed out')),18000),fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(tm);w.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(JSON.stringify(m.error||m.result.exceptionDetails).slice(0,240)));else yes(m.result)};w.addEventListener('message',fn);w.send(JSON.stringify({id,method,params}))});
const ev=async x=>(await call('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true})).result?.value;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const prompt="HÃY TRIỂN KHAI THỰC TẾ VÀO CANVAS FLOWGRAPH đang trống. File Markdown đính kèm là brief chính xác. Dựng 15 giây gồm 4 cảnh 3s/4s/4s/4s, dọc 9:16, 24fps, stylized cinematic 3D animation. THAO TÁC THẬT BẰNG TOOL build_workflow NGAY LƯỢT NÀY (không chỉ trả kịch bản), mode append. Tạo 4 Prompt (mỗi prompt tiếng Anh mô tả chi tiết hành động/camera/âm thanh theo từng beat và chứa CHARACTER LOCK/SETTING/PROP LOCK/SCREEN LOCK/CONTINUITY/NEGATIVE PROMPT từ file) nối 4 T2V (model='Omni 1.2 Flash', duration='3 seconds' cho cảnh 1, '4 seconds' cho cảnh 2-4, aspectRatio='9:16 (Portrait)', targetResolution='720p') rồi cả 4 T2V.video nối vào một videoConcat.videos với expectedClipCount='4', transition='hard cut'; nối đầu ra videoConcat.video sang Output Preview.media và Download.media (fileName='everyday-chaos-not-spicy-at-all-15s'). Tổng 11 nodes, 10 edges, sắp 4 hàng rõ ràng. Bimo luôn camera-left, Naya camera-right; đúng 1 bát sambal, Bimo tay phải cầm gà lớn tay trái có ly, Naya tay phải cầm miếng gà nhỏ. Naya nhúng nhẹ cảnh 1, Bimo nhúng sâu/cắn rồi mới cay cảnh 2, hoảng và uống nước cảnh 3, Naya nhúng còn sâu hơn và Bimo nhìn camera cảnh 4. Không thoại/subtitle/logo/watermark, giữ đồng nhất 2 nhân vật, bát, gà, ly và style. Có thể gọi get_available_nodes rồi build_workflow, validate_graph để bảo đảm. Tuyệt đối CHƯA render ở lượt này, tôi sẽ chạy UI sau khi graph tạo xong. Không sửa Google Flow. Native 4K nếu chưa hỗ trợ, ưu tiên bản nháp 720p và báo 4K cần hậu kỳ; không bịa. Chỉ báo thành công nếu canvas có đủ 11 nodes/10 edges.";
const state=async()=>ev("(()=>{const k='flowgraph.workflow.v1.9952965e-0f72-465c-be42-1bdf0a383bb7.main',w=JSON.parse(localStorage.getItem(k)||'{}');return{nodes:w.nodes?.map(n=>({id:n.id,kind:n.data.kind,title:n.data.title,status:n.data.status,config:n.data.config})),edges:w.edges?.map(e=>({source:e.source,target:e.target,sourceHandle:e.sourceHandle,targetHandle:e.targetHandle})),domNodes:document.querySelectorAll('.react-flow__node').length,assistant:[...document.querySelectorAll('.director-chat-assistant')].at(-1)?.innerText?.slice(-850),feedback:document.querySelector('.director-chat-progress')?.innerText?.slice(0,200),dialogs:[...document.querySelectorAll('[role=dialog]')].map(x=>x.innerText?.slice(0,200)),file:document.querySelector('.copilot-tray-chip')?.innerText?.slice(0,100)}})()");
let report={at:new Date().toISOString(),prompt,events:[]};
try{
 const before=await state();
 if(before.domNodes>0)throw Error('Existing canvas not empty; preserving user work');
 report.before={domNodes:before.domNodes,edges:before.edges?.length};
 const doc=await call('DOM.getDocument',{depth:2});
 const file=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'input[type=file]'});
 if(!file.nodeId)throw Error('Director attachment input not found');
 await call('DOM.setFileInputFiles',{nodeId:file.nodeId,files:['E:\\Flow_veo\\flowgraph-extension\\evidence\\everyday_chaos_input_20261114.md']});
 for(let i=0;i<18;i++){await sleep(180);const s=await state();if(s.file?.includes('everyday_chaos_input'))break}
 await ev("(()=>{const t=document.querySelector('.copilot-director-compact textarea'),p=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;p.call(t,"+JSON.stringify(prompt)+");t.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
 await sleep(300);
 const clicked=await ev("(()=>{const b=[...document.querySelectorAll('.copilot-director-compact button')].find(x=>x.title==='Gửi');if(!b||b.disabled)return{ok:false,disabled:b?.disabled};b.click();return{ok:true}})()");
 console.log('SEND',JSON.stringify(clicked));if(!clicked.ok)throw Error('Send disabled');
 let final;
 for(let i=0;i<70;i++){
  await sleep(1400);const s=await state();
  report.events.push({second:Math.round((i+1)*1.4),nodes:s.nodes?.length,edges:s.edges?.length,domNodes:s.domNodes,feedback:s.feedback,dialogs:s.dialogs,answer:s.assistant?.slice(-220)});
  if(i%5===0||s.nodes?.length===11||s.dialogs?.length)console.log('POLL',JSON.stringify(report.events.at(-1)));
  if(s.nodes?.length===11){final=s;break}
 }
 final??=await state();report.after=final;report.result=final.nodes?.length===11&&final.edges?.length===10?'GRAPH_BUILT':'NOT_VERIFIED';
 console.log('RESULT',JSON.stringify({result:report.result,nodeCount:final.nodes?.length,edgeCount:final.edges?.length,kinds:final.nodes?.map(x=>x.kind),assistant:final.assistant,dialogs:final.dialogs},null,2));
 if(report.result!=='GRAPH_BUILT')process.exitCode=1;
}catch(e){report.error=String(e);console.log('ERROR',String(e));process.exitCode=1;}finally{writeFileSync('evidence/EVERYDAY_CHAOS_AI_DIRECTOR_BUILD_20261114.json',JSON.stringify(report,null,2));w.close()}