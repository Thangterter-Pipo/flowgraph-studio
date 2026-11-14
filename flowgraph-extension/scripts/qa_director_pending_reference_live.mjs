import fs from 'node:fs';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const t=tabs.find(t=>t.type==='page'&&t.url?.includes('/studio.html'));if(!t)throw Error('NO_STUDIO');
const w=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>w.addEventListener('open',r,{once:true}));
let seq=0;const logs=[];const report={at:new Date().toISOString(),logs};
const call=(method,params={})=>new Promise((yes,no)=>{const id=++seq,tm=setTimeout(()=>no(Error(method+' timeout')),10000),fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(tm);w.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(method+' failed'));else yes(m.result);};w.addEventListener('message',fn);w.send(JSON.stringify({id,method,params}));});
const ev=async x=>(await call('Runtime.evaluate',{expression:typeof x==='function'?'('+x.toString()+')()':x,returnByValue:true,awaitPromise:true})).result?.value;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const snap=()=>{const p=JSON.parse(localStorage.getItem('flowgraph.activeProject')||'{}').projectId;const g=JSON.parse(localStorage.getItem('flowgraph.workflow.v1.'+p+'.main')||'{}');const t=document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]');const d=document.querySelector('.copilot-director-compact');return {project:!!p,script:document.querySelector('script[type=module]')?.getAttribute('src'),nodes:(g.nodes||[]).map(n=>({id:n.id,kind:n.data.kind,status:n.data.status})),edges:(g.edges||[]).map(e=>({source:e.source,target:e.target,sourceHandle:e.sourceHandle,targetHandle:e.targetHandle})),dom:document.querySelectorAll('.react-flow__node').length,composer:!!t,draft:!!t?.value?.trim(),running:!!d?.querySelector('button[title="Dừng"]'),approval:!!document.querySelector('.copilot-approval-card'),answerCount:document.querySelectorAll('.director-chat-assistant:not(.director-chat-draft)').length};};
try{
 await call('Page.bringToFront');await call('Runtime.enable');
 w.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.consoleAPICalled'&&m.params.args?.[0]?.value==='[FlowGraph][Director][Workflow]'){const item={level:m.params.type,fields:Object.fromEntries((m.params.args[1]?.preview?.properties||[]).map(x=>[x.name,x.value]))};logs.push(item);console.log('WORKFLOW_LOG',JSON.stringify(item));}});
 const before=await ev(snap);report.before=before;const bundle=fs.readFileSync('dist/studio.html','utf8').match(/assets\/studio-[^"']+\.js/)?.[0];
 console.log('BEFORE',JSON.stringify({nodes:before.nodes.length,edges:before.edges.length,dom:before.dom,script:before.script,bundle,composer:before.composer}));
 if(!before.project||!before.script?.includes(bundle)||!before.composer||before.draft||before.running||before.approval||before.nodes.length!==23||before.edges.length!==30)throw Error('UNSAFE_OR_UNEXPECTED_UI');
 if(!['2','4'].every(id=>before.nodes.some(n=>n.id===id&&n.kind==='t2i'&&n.status==='idle')))throw Error('PENDING_SOURCES_NOT_FOUND');
 const fixture=JSON.parse(fs.readFileSync('tests/fixtures/director-workflow-missing-ref-20261115.json','utf8'));
 const intent={...fixture.intent,entities:fixture.intent.entities.map((e,i)=>({...e,referenceNodeId:i?'4':'2'})),shots:fixture.intent.shots.map(s=>({id:s.id,action:s.action,durationSeconds:s.durationSeconds,entityIds:s.entityIds,boundary:s.boundary}))};
 const prompt='Chỉ lập kế hoạch kiểm tra kỹ thuật, chỉ đọc canvas, tuyệt đối KHÔNG sửa canvas, KHÔNG build, KHÔNG render. Hãy gọi plan_video_workflow đúng một lần với intent JSON sau, giữ nguyên referenceNodeId 2 và 4 là T2I idle có prompt đã tồn tại; đây là dependency chưa tạo ảnh, không phải media đã xác minh. Chỉ báo kết quả plan và kết thúc. '+JSON.stringify(intent);
 const set=await ev('('+((q)=>{const t=document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]');if(!t||t.disabled||t.value.trim())return false;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,q);t.dispatchEvent(new Event('input',{bubbles:true}));return true;}).toString()+')('+JSON.stringify(prompt)+')');
 if(!set)throw Error('COMPOSER_UNAVAILABLE');await sleep(350);
 const sent=await ev(()=>{const b=document.querySelector('.copilot-director-compact button[title="Gửi"]');if(!b||b.disabled)return false;b.click();return true;});if(!sent)throw Error('SEND_UNAVAILABLE');console.log('SENT_UI',true);
 let last;
 for(let i=0;i<48;i++){
  await sleep(1800);last=await ev(snap);if(i%5===0)console.log('POLL',JSON.stringify({running:last.running,nodes:last.nodes.length,edges:last.edges.length,logCount:logs.length}));
  if(JSON.stringify(last.nodes)!==JSON.stringify(before.nodes)||JSON.stringify(last.edges)!==JSON.stringify(before.edges)||last.approval)throw Error('UNEXPECTED_MUTATION');
  if(!last.running&&logs.length>0){report.after=last;break;}
 }
 const plan=logs.filter(l=>l.fields.tool==='plan_video_workflow');
 // Chrome console object previews may omit properties. Read the actual tool
 // result in UI state before deciding whether this live acceptance check passed.
 const receipt=await ev(()=>{const el=document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]');let fiber=el?.[Object.keys(el).find(k=>k.startsWith('__reactFiber$'))];while(fiber){for(let h=fiber.memoizedState,i=0;h&&i<150;h=h.next,i++){const entries=h.memoizedState;if(Array.isArray(entries)&&entries.some(x=>x?.type==='tool_result'&&x.toolName==='plan_video_workflow'))return entries.filter(x=>x?.type==='tool_result'&&x.toolName==='plan_video_workflow').map(x=>{const r=x.toolResult;return {success:r?.success,error:r?.error,nodeCount:r?.nodeCount,edgeCount:r?.edgeCount,externalReferenceEdges:r?.graph?.edges?.filter(e=>e.source.startsWith('existing:')&&e.targetHandle==='references').length,pendingWarnings:r?.warnings?.filter(x=>x.startsWith('PENDING_REFERENCE_SOURCE:')).length};});}fiber=fiber.return;}return [];});
 report.receipt=receipt;
 report.result=report.after&&plan.length===1&&receipt?.length===1&&receipt[0].success===true&&receipt[0].nodeCount===15&&receipt[0].edgeCount===26&&receipt[0].externalReferenceEdges===12&&receipt[0].pendingWarnings===2?'LIVE_PENDING_REFERENCE_PASS':'LIVE_PENDING_REFERENCE_NOT_VERIFIED';
 console.log('RESULT',report.result);if(report.result!=='LIVE_PENDING_REFERENCE_PASS')process.exitCode=1;
}catch(e){report.result='BLOCKED';report.error=String(e);console.log('ERROR',String(e));process.exitCode=1;}finally{fs.writeFileSync('evidence/DIRECTOR_WORKFLOW_PENDING_REFERENCE_LIVE_20261115.json',JSON.stringify(report,null,2));w.close();}
