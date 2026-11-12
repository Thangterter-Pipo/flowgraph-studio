import {build} from 'esbuild';
const CDP='http://127.0.0.1:9222', EXT='doibgbebcgbecadimjcclbbhpaodijdp', project='9952965e-0f72-465c-be42-1bdf0a383bb7';
const tabs=await(await fetch(CDP+'/json/list')).json();
const studio=tabs.find(t=>t.type==='page'&&t.url?.startsWith('chrome-extension://'+EXT+'/studio.html'));
const flow=tabs.find(t=>t.type==='page'&&t.url?.startsWith('https://flow.google.com/'));
if(!studio||!flow||!flow.url.includes('/u/1/project/'+project))throw Error('Wrong/missing Studio or Flow account/project');
const ws=new WebSocket(studio.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
let id=0;async function evalx(expression){const my=++id;ws.send(JSON.stringify({id:my,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));return await new Promise((r,j)=>{const to=setTimeout(()=>j(Error('timeout')),10000);ws.addEventListener('message',function h(e){const m=JSON.parse(e.data);if(m.id!==my)return;ws.removeEventListener('message',h);clearTimeout(to);if(m.exceptionDetails)j(Error(m.exceptionDetails.text));else r(m.result?.result?.value)})})}
const pre=await evalx("(()=>{const keys=Object.keys(localStorage).filter(k=>k.includes('workflow'));return {keys,account:(document.body?.innerText||'').slice(0,250),nodes:[...document.querySelectorAll('.react-flow__node')].map(n=>n.innerText.slice(0,80)),runEnabled:[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Chạy'&&!b.disabled),gate:!!document.querySelector('.canvas-gate-overlay')}})()");
if(pre.gate||!pre.runEnabled)throw Error('Studio gate/run blocked: '+JSON.stringify(pre));
const backup=await evalx("(()=>{const key='flowgraph.workflow.v1."+project+".main';const raw=localStorage.getItem(key);const backup='flowgraph.e2e.backup."+project+".'+Date.now();if(raw)localStorage.setItem(backup,raw);return {backup,hadSavedWorkflow:!!raw,savedBytes:raw?.length||0}})()");
const b=await build({entryPoints:['tests/browser/live_visible_t2v_complete.ts'],bundle:true,write:false,format:'iife',platform:'browser',target:'chrome110',logLevel:'silent'});
const code=b.outputFiles[0].text;
const apply=await evalx("(()=>{"+code+";return {names:[...document.querySelectorAll('.react-flow__node')].map(n=>n.innerText.slice(0,60)),at:new Date().toISOString()}})()");
ws.close();
console.log(JSON.stringify({pre,backup,apply,flowUrl:flow.url,at:new Date().toISOString()},null,2));