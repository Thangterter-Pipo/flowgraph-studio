import {createServer} from 'node:http';
import {createReadStream,statSync} from 'node:fs';
import {build} from 'esbuild';
const file='C:/Users/thang/Downloads/flowgraph-real-ai-video-e2e.mp4';
const size=statSync(file).size;
if(size!==2027549)throw Error('Verified source MP4 bytes changed.');
const server=createServer((req,res)=>{res.setHeader('Access-Control-Allow-Origin','chrome-extension://doibgbebcgbecadimjcclbbhpaodijdp');res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}if(req.url!=='/verified-flow-video.mp4'){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':size});createReadStream(file).pipe(res)});
await new Promise(r=>server.listen(3081,'127.0.0.1',r));
try{
const targets=await(await fetch('http://127.0.0.1:9222/json/list')).json();
const tab=targets.find(x=>x.type==='page'&&x.url?.includes('/studio.html'));if(!tab)throw Error('Studio unavailable');
const bundle=await build({entryPoints:['tests/browser/watermark_import_local_video.ts'],bundle:true,platform:'browser',format:'iife',write:false,logLevel:'silent'});
const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
const code=bundle.outputFiles[0].text;
ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'(()=>{'+code+';return window.__wmFixturePromise})()',returnByValue:true,awaitPromise:true}}));
const val=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('CDP injection timed out')),20000);ws.addEventListener('message',e=>{let m=JSON.parse(e.data);if(m.id===1){clearTimeout(timer);resolve(m)}})});
ws.close();console.log(JSON.stringify(val.result?.result?.value??val.result?.exceptionDetails??val.error,null,2));
}finally{server.close()}