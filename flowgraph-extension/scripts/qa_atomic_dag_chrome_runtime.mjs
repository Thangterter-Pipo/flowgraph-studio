import {chromium} from 'playwright';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const fixture=JSON.parse(await readFile('tests/fixtures/director-workflow-missing-ref-20261115.json','utf8'));
const dist=resolve('dist');
const temp=await mkdtemp(join(tmpdir(),'fg-atomic-runtime-'));
const log=[];
const emit=(tag,data)=>{const line=tag+' '+JSON.stringify(data);log.push(line);console.log(line);};
let context,failed=false;
try{
 context=await chromium.launchPersistentContext(join(temp,'profile'),{
  executablePath:process.env.FG_CHROME_PATH||join(process.env.LOCALAPPDATA,'ms-playwright','chromium-1248','chrome-win64','chrome.exe'),
  headless:true,args:['--disable-extensions-except='+dist,'--load-extension='+dist,'--no-first-run','--no-default-browser-check']
 });
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
 const id=new URL(worker.url()).host;
 await worker.evaluate(()=>chrome.storage.local.set({'flowgraph.secrets.v1':{aiApiKey:'isolated-fixture-key'}}));
 emit('EXTENSION',{manifest:await worker.evaluate(()=>chrome.runtime.getManifest().version),bundle:(await readFile(join(dist,'studio.html'),'utf8')).match(/assets\/studio-[^"']+\.js/)?.[0],boundary:'scripted gateway + read-only provider health fixture'});
 const errors=[],consoleErrors=[],receipts=[];
 let queue=[],callId=0,routeFailure;
 // Only local scripted AI responses. No provider generation or external account is used.
 await context.route('**/v1/chat/completions',async route=>{
  try{
   const body=route.request().postDataJSON();
   const next=queue.shift();
   assert(next,'UNEXPECTED_GATEWAY_REQUEST');
   const previous=body.messages.filter(m=>m.role==='tool').at(-1);
   if(next.check)next.check(previous?JSON.parse(previous.content):null);
   const delta=next.name?{tool_calls:[{index:0,id:'fixture-'+(++callId),type:'function',function:{name:next.name,arguments:JSON.stringify(typeof next.args==='function'?next.args(previous?JSON.parse(previous.content):null):next.args)}}]}:{content:'Workflow kiểm thử hoàn tất.'};
   emit('GATEWAY_SCRIPT',{tool:next.name??'final'});
   const payload={choices:[{index:0,delta,finish_reason:next.name?'tool_calls':'stop'}]};
   await route.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify(payload)+'\n\ndata: [DONE]\n\n'});
  }catch(e){routeFailure=String(e);await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'FIXTURE_ASSERTION_FAILED'})});}
 });
 async function openProject(projectId){
  const page=await context.newPage();
  page.on('pageerror',e=>{errors.push(e.message);emit('PAGE_EXCEPTION',e.message);});
  page.on('console',async m=>{
   if(m.type()==='error'){consoleErrors.push(m.text());emit('CONSOLE_ERROR',m.text());}
   if(m.text().startsWith('[FlowGraph][Director][Workflow]')){
    const v=await m.args()[1]?.jsonValue().catch(()=>null);
    if(v){receipts.push(v);emit('DIRECTOR_CONSOLE',v);}
   }
  });
  await page.addInitScript(({p})=>{
   localStorage.setItem('flowgraph.activeProject',JSON.stringify({projectId:p,projectName:'Atomic QA fixture',selectedAt:new Date().toISOString()}));
   localStorage.setItem('flowgraph.settings.v1',JSON.stringify({aiGatewayUrl:'http://127.0.0.1:20128/v1',aiModel:'fixture-model'}));
   const original=chrome.runtime.sendMessage.bind(chrome.runtime);
   chrome.runtime.sendMessage=(message,...rest)=>{
    const fixtures={FLOWGRAPH_ACCOUNT_STATUS:{state:'CONNECTED'},FLOWGRAPH_FLOW_STATUS:{state:'READY',url:'https://flow.google.com/project/'+p,projectId:p},FLOWGRAPH_CREDITS:{remaining:0},FLOWGRAPH_PROJECT_LIST:{projects:[{projectId:p,projectTitle:'Atomic QA fixture'}],source:'live'}};
    if(message&&typeof message==='object'&&message.type?.startsWith('FLOWGRAPH_')){
     const data=fixtures[message.type];
     const response=data?{ok:true,requestId:message.requestId,data}:{ok:false,requestId:message.requestId,error:{code:'FIXTURE_BLOCKED_PROVIDER',message:'Provider operations disabled in isolated QA'}};
     const cb=rest.at(-1);if(typeof cb==='function'){queueMicrotask(()=>cb(response));return;}
     return Promise.resolve(response);
    }
    return original(message,...rest);
   };
  },{p:projectId});
  await page.goto('chrome-extension://'+id+'/studio.html',{waitUntil:'load'});
  const input=page.getByLabel('Nhập yêu cầu cho AI Director');
  await input.waitFor({timeout:15000});
  await page.waitForFunction(()=>!document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]')?.disabled);
  return page;
 }
 async function send(page,prompt,steps){
  assert.equal(queue.length,0);queue=steps;
  await page.getByLabel('Nhập yêu cầu cho AI Director').fill(prompt);
  await page.getByTitle('Gửi',{exact:true}).click();
  await page.waitForFunction(()=>!!document.querySelector('.copilot-director-compact button[title="Dừng"]'),{},{timeout:5000}).catch(()=>{});
  await page.waitForFunction(()=>!!document.querySelector('.copilot-director-compact button[title="Gửi"]')&&!document.querySelector('.copilot-director-compact button[title="Dừng"]'),{},{timeout:30000});
  await page.waitForTimeout(350);
  assert(!routeFailure,routeFailure);assert.equal(queue.length,0,'SCRIPT_NOT_CONSUMED');
 }
 const snapshot=page=>page.evaluate(()=>{
  const p=JSON.parse(localStorage.getItem('flowgraph.activeProject')).projectId;
  const g=JSON.parse(localStorage.getItem('flowgraph.workflow.v1.'+p+'.main')||'{}');
  const nodes=g.nodes||[],edges=g.edges||[],refs=nodes.filter(n=>n.data.kind==='reference');
  return {nodes:nodes.length,edges:edges.length,dom:document.querySelectorAll('.react-flow__node').length,refCounts:refs.map(n=>edges.filter(e=>e.target===n.id&&e.targetHandle==='references').length),pending:nodes.some(n=>['running','queued'].includes(n.data.status))};
 });
 const ok=r=>assert.equal(r?.success,true,JSON.stringify(r));
 const valid=r=>{assert.equal(r?.valid,true,JSON.stringify(r));assert.equal(r.errors.length,0);emit('VALIDATE_GRAPH',{valid:r.valid,errorCount:r.errors.length});};
 const a=await openProject('atomic-qa-legacy');
 await send(a,'Tạo hai nguồn ảnh tham chiếu, không render.',[{name:'build_workflow',args:fixture.anchorBatch},{name:'validate_graph',args:{},check:ok},{check:valid}]);
 emit('LEGACY_TURN1',await snapshot(a));
 await send(a,'Dựng tiếp sáu cảnh theo payload cũ, không render.',[{name:'build_workflow',args:fixture.failedBatch},{name:'validate_graph',args:{},check:r=>{ok(r);assert.equal(r.autoWiredRefCount,12);emit('AUTO_WIRE',{count:r.autoWiredRefCount,addedNodes:r.addedNodes,addedEdges:r.addedEdges});}},{check:valid}]);
 const legacy=await snapshot(a);assert.deepEqual(legacy.refCounts,[2,2,2,2,2,2]);assert.equal(legacy.nodes,11);assert.equal(legacy.edges,20);assert.equal(legacy.dom,11);assert(!legacy.pending);emit('LEGACY_PASS',legacy);
 await a.close();
 const b=await openProject('atomic-qa-compiled');
 await send(b,'Lập kế hoạch phim 30 giây, dựng nguyên khối và xác minh, không render.',[
  {name:'plan_video_workflow',args:{intent:fixture.intent}},
  {name:'build_planned_video',args:r=>({planId:r.planId,mode:'append'}),check:r=>{ok(r);assert.equal(r.atomic,true);assert.equal(r.shotCount,6);}},
  {name:'validate_graph',args:{},check:r=>{ok(r);assert.equal(r.atomic,true);assert.equal(r.autoWiredRefCount,0);emit('COMPILED_COMMIT',{atomic:r.atomic,addedNodes:r.addedNodes,addedEdges:r.addedEdges,autoWiredRefCount:r.autoWiredRefCount});}},
  {check:valid}
 ]);
 const compiled=await snapshot(b);assert.deepEqual(compiled.refCounts,[2,2,2,2,2,2]);assert.equal(compiled.nodes,19);assert.equal(compiled.edges,28);assert.equal(compiled.dom,19);assert(!compiled.pending);emit('COMPILED_PASS',compiled);
 assert.equal(errors.length,0);assert.equal(consoleErrors.length,0);
 emit('RESULT',{status:'PASS',pageExceptions:errors.length,consoleErrors:consoleErrors.length,mediaRender:false,gateway:'scripted',providerHealth:'fixture'});
}catch(e){failed=true;emit('FAIL',String(e?.stack??e));}
finally{await context?.close().catch(()=>{});await writeFile('evidence/ATOMIC_DAG_CHROME_RUNTIME_20261115.log',log.join('\n')+'\n');await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});}
if(failed)process.exitCode=1;
