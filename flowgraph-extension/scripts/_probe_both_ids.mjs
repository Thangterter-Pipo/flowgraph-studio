const IDS = ['doibgbebcgbecadimjcclbbhpaodijdp','fignfifoniblkonapihmkfakmlgkbkcf'];
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
async function connect(wsUrl){const ws=new WebSocket(wsUrl);await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true})});let id=1;async function call(method,params={},limit=15000){const my=id++;const p=new Promise((res,rej)=>{const tm=setTimeout(()=>rej(new Error('timeout '+method)),limit);function h(e){const m=JSON.parse(e.data);if(m.id!==my)return;clearTimeout(tm);ws.removeEventListener('message',h);if(m.error)rej(new Error(m.error.message));else res(m.result)}ws.addEventListener('message',h)});ws.send(JSON.stringify({id:my,method,params}));return p}return{ws,call}}
for (const EXT of IDS) {
  const page = await (await fetch('http://127.0.0.1:9222/json/new?'+encodeURIComponent(`chrome-extension://${EXT}/studio.html`),{method:'PUT'})).json();
  await sleep(2000);
  try {
    const {ws,call}=await connect(page.webSocketDebuggerUrl);
    await call('Runtime.enable',{});
    const r=await call('Runtime.evaluate',{expression:`(async()=>{
      const id=chrome.runtime?.id;
      const man=chrome.runtime?.getManifest?.()?.version;
      let ping=null;
      try{
        ping=await Promise.race([
          chrome.runtime.sendMessage({type:'FLOWGRAPH_PING'}),
          new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),4000))
        ]);
      }catch(e){ping={timeout:true,error:String(e)}}
      return {id,man,ping,lastError:chrome.runtime.lastError?.message||null};
    })()`,awaitPromise:true,returnByValue:true});
    console.log(EXT, JSON.stringify(r.result?.value??r));
    ws.close();
  } catch(e) {
    console.log(EXT, 'FAIL', String(e));
  }
}
