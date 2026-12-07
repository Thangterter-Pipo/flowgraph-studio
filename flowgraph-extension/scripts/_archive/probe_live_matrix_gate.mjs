const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const studio=tabs.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));
const flow=tabs.find(x=>x.type==='page'&&/^https:\/\/flow\.google\.com\/project\//.test(x.url||''));
if(!studio)throw Error('No Studio tab');const ws=new WebSocket(studio.webSocketDebuggerUrl);
await new Promise((yes,no)=>{ws.addEventListener('open',yes,{once:true});ws.addEventListener('error',no,{once:true})});
ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:`(()=>{const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};const a=read('flowgraph.accountStatus'),f=read('flowgraph.flowStatus'),p=read('flowgraph.activeProject');return {accountState:a?.state,flowState:f?.state,activeProjectId:p?.projectId,flowProjectId:f?.projectId,matrixRunning:!!window.__liveAllNodesMatrixState?.running&&!window.__liveAllNodesMatrixState?.done,otherMatrixRunning:!!window.__liveCreditMatrixState?.running&&!window.__liveCreditMatrixState?.done,creditValue:document.querySelector('.credits-pill')?.textContent?.trim()}})()`,returnByValue:true}}));
const result=await new Promise((yes,no)=>{const t=setTimeout(()=>no(Error('CDP read timed out')),9000);ws.addEventListener('message',e=>{let v=JSON.parse(e.data);if(v.id===1){clearTimeout(t);yes(v.result?.result?.value)}})});
ws.close();console.log(JSON.stringify({studioReady:!!studio,flowProjectIdFromTab:flow?.url?.match(/\/project\/([0-9a-f-]{36})/i)?.[1],...result}));
