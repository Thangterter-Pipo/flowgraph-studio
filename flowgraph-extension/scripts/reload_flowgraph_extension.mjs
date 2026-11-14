const base='http://127.0.0.1:9222';
const tabs=await(await fetch(base+'/json/list')).json();
const ext=tabs.find(t=>t.type==='page'&&t.url?.includes('/studio.html')&&t.webSocketDebuggerUrl)
 ||tabs.find(t=>t.type==='page'&&t.url?.includes('/sidepanel.html')&&t.webSocketDebuggerUrl);
if(!ext)throw Error('No FlowGraph page to reload');
const ws=new WebSocket(ext.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:"(()=>{setTimeout(()=>chrome.runtime.reload(),200);return 'reload scheduled'})()",returnByValue:true}}));
try{const result=await new Promise((r,j)=>{const tm=setTimeout(()=>j(Error('No response before reload')),4000);ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id===1){clearTimeout(tm);r(m.result?.result?.value||m)}})});console.log('reload response',result)}catch(e){console.log(String(e))}ws.close();
await new Promise(r=>setTimeout(r,3500));
const after=await(await fetch(base+'/json/list')).json();
console.log(JSON.stringify(after.filter(t=>t.url?.startsWith('chrome-extension://')).map(t=>({type:t.type,url:t.url,title:t.title})),null,2));
