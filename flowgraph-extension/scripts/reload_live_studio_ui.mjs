const tabs=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const t=tabs.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));if(!t)throw Error('no Studio');
const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
ws.send(JSON.stringify({id:1,method:'Page.reload',params:{ignoreCache:true}}));
await new Promise(r=>setTimeout(r,1700));
ws.send(JSON.stringify({id:2,method:'Runtime.evaluate',params:{expression:"(()=>({url:location.href,script:document.querySelector('script[type=module]')?.src,ready:!!document.querySelector('.studio-app')}))()",returnByValue:true}}));
const result=await new Promise((r,j)=>{const tm=setTimeout(()=>j(Error('timeout')),8000);ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id===2){clearTimeout(tm);r(m.result?.result?.value)}})});console.log(JSON.stringify(result));ws.close();