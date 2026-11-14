import fs from 'node:fs';
const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const t=tabs.find(t=>t.type==='page'&&t.url?.includes('/studio.html'));
if(!t)throw Error('NO_STUDIO');
const w=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>w.addEventListener('open',r,{once:true}));
let seq=0;const logs=[];
const call=(method,params={})=>new Promise((yes,no)=>{const id=++seq,tm=setTimeout(()=>no(Error(method+' timeout')),12000),fn=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(tm);w.removeEventListener('message',fn);if(m.error||m.result?.exceptionDetails)no(Error(method+' failed'));else yes(m.result);};w.addEventListener('message',fn);w.send(JSON.stringify({id,method,params}));});
const ev=async x=>(await call('Runtime.evaluate',{expression:typeof x==='function'?'('+x.toString()+')()':x,returnByValue:true,awaitPromise:true})).result?.value;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const snap=()=>{const p=JSON.parse(localStorage.getItem('flowgraph.activeProject')||'{}').projectId;const g=JSON.parse(localStorage.getItem('flowgraph.workflow.v1.'+p+'.main')||'{}');const dock=document.querySelector('.copilot-director-compact');const txt=document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]');return {project:!!p,script:document.querySelector('script[type=module]')?.getAttribute('src'),nodes:(g.nodes||[]).map(n=>({id:n.id,kind:n.data.kind,status:n.data.status})),edges:(g.edges||[]).map(e=>({source:e.source,target:e.target,sourceHandle:e.sourceHandle,targetHandle:e.targetHandle})),domNodes:document.querySelectorAll('.react-flow__node').length,draft:!!txt?.value?.trim(),composer:!!txt,runBusy:!!(g.nodes||[]).find(n=>['running','queued'].includes(n.data.status)),approval:!!document.querySelector('.copilot-approval-card'),answer:[...document.querySelectorAll('.director-chat-assistant')].at(-1)?.innerText?.slice(-300),status:dock?.innerText?.slice(-350)};};
const report={at:new Date().toISOString(),logs,events:[]};
try{
 await call('Page.bringToFront');await call('Runtime.enable');
 w.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.consoleAPICalled'&&m.params.args?.[0]?.value==='[FlowGraph][Director][Workflow]'){const obj=m.params.args[1];logs.push({level:m.params.type,preview:obj?.preview?.properties?.map(x=>({name:x.name,value:x.value}))||[]});console.log('WORKFLOW_LOG',JSON.stringify(logs.at(-1)));}});
 const before=await ev(snap);report.before=before;
 const expected=fs.readFileSync('dist/studio.html','utf8').match(/assets\/studio-[^"']+\.js/)?.[0];
 console.log('BEFORE',JSON.stringify({nodes:before.nodes.length,edges:before.edges.length,dom:before.domNodes,script:before.script,expected,composer:before.composer,draft:before.draft}));
 if(!before.project||!before.script?.includes(expected)||before.draft||before.runBusy||before.approval||!before.composer)throw Error('UNSAFE_OR_UNAVAILABLE_UI');
 if(before.nodes.length!==4||before.edges.length!==2)throw Error('UNEXPECTED_CANVAS_STATE_PRESERVED');
 const fixture=JSON.parse(fs.readFileSync('tests/fixtures/director-workflow-missing-ref-20261115.json','utf8'));
 const prompt='Tiếp tục dựng đúng phim hoạt hình 3D mèo đầu bếp 30 giây, 6 cảnh x 5 giây, 9:16. Dựng thực tế trên canvas FlowGraph, append và giữ nguyên 4 node cũ. Dùng plan_video_workflow với intent dưới đây, build_planned_video(planId,mode=append) và validate_graph sau commit. Không dùng build_workflow thủ công nếu đã có plan. Không render, không Generate, không chỉnh Google Flow. Tạo anchor theo mô tả nếu không có ảnh tham chiếu đã xác minh. Intent: '+JSON.stringify(fixture.intent);
 const set=await ev('('+((q)=>{const t=document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]');if(!t||t.disabled||t.value.trim())return false;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,q);t.dispatchEvent(new Event('input',{bubbles:true}));return true;}).toString()+')('+JSON.stringify(prompt)+')');
 if(!set)throw Error('COMPOSER_UNAVAILABLE');await sleep(350);
 const sent=await ev(()=>{const b=[...document.querySelectorAll('.copilot-director-compact button')].find(b=>/Gửi|Send/i.test(b.title+' '+b.getAttribute('aria-label'))&&!b.disabled);if(!b)return false;b.click();return true;});
 if(!sent)throw Error('SEND_UNAVAILABLE');console.log('SENT_UI',true);
 let last;
 for(let i=0;i<55;i++){
  await sleep(1800);last=await ev(snap);const old=new Set(before.nodes.map(n=>n.id)),fresh=last.nodes.filter(n=>!old.has(n.id)),refs=fresh.filter(n=>n.kind==='reference'),refCounts=refs.map(n=>last.edges.filter(e=>e.target===n.id&&e.targetHandle==='references').length);
  const event={sec:(i+1)*1.8,nodes:last.nodes.length,edges:last.edges.length,dom:last.domNodes,fresh:fresh.length,referenceCount:refs.length,refCounts,runBusy:last.runBusy,approval:last.approval,logCount:logs.length};
  report.events.push(event);if(i%5===0||fresh.length)console.log('POLL',JSON.stringify(event));
  if(last.runBusy||last.approval)throw Error('UNEXPECTED_RENDER_OR_APPROVAL');
  const validateOk=logs.some(l=>l.preview.some(p=>p.name==='tool'&&p.value==='validate_graph')&&l.preview.some(p=>p.name==='valid'&&p.value==='true'));
  if(refs.length===6&&refCounts.every(x=>x===2)&&validateOk&&last.domNodes===last.nodes.length){report.result='LIVE_GRAPH_VALIDATED';break;}
 }
 report.after=last;report.result??='LIVE_NOT_VERIFIED';console.log('RESULT',report.result);
 if(report.result!=='LIVE_GRAPH_VALIDATED')process.exitCode=1;
}catch(e){report.error=String(e);report.result='BLOCKED';console.log('ERROR',String(e));process.exitCode=1;}finally{fs.mkdirSync('evidence',{recursive:true});fs.writeFileSync('evidence/DIRECTOR_WORKFLOW_RECOVERY_LIVE_20261115.json',JSON.stringify(report,null,2));w.close();}
