const ts=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=ts.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));
if(!tab)throw Error('Studio not open');
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
const expression="(()=>{const pid=JSON.parse(localStorage.getItem('flowgraph.activeProject')||'null')?.projectId;const w=JSON.parse(localStorage.getItem('flowgraph.workflow.v1.'+pid+'.main')||'null');return {canInspect:!!w,projectId:pid,nodeCount:w?.nodes?.length,activeNodes:w?.nodes?.filter(n=>['running','queued'].includes(n.data?.status)).map(n=>({id:n.id,status:n.data.status})),activeUI:/workflow đang chạy|đang render/i.test(document.body.innerText.slice(0,1300)),scripts:[...document.scripts].map(s=>s.src.split('/').pop()).filter(Boolean),title:document.title}})()";
ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
const v=await new Promise((r,j)=>{const timer=setTimeout(()=>j(Error('CDP timeout')),8000);ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id===1){clearTimeout(timer);r(m.result?.result?.value??m.result)}})});
console.log(JSON.stringify(v,null,2));ws.close();