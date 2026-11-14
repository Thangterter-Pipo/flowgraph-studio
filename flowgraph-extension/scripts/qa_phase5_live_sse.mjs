import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const b=await chromium.connectOverCDP('http://127.0.0.1:9222');
const p=b.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('studio.html'));
if(!p)throw Error('Studio missing');
const evidence={started:new Date().toISOString(),network:[],console:[],samples:[],checks:{},errors:[],terminal:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const digest=s=>createHash('sha256').update(s).digest('hex');
const safe=s=>String(s).replace(/https?:\/\/\S+/g,'[URL]').replace(/(?:Bearer\s+|sk-)[\w.-]+/gi,'[REDACTED]').slice(0,400);
const cd=await p.context().newCDPSession(p);
await cd.send('Network.enable');await cd.send('Runtime.enable');await cd.send('Log.enable');
const requests=new Map(),tasks=[];
let stage='init';
cd.on('Network.requestWillBeSent',e=>{if(/\/chat\/completions(?:$|\?)/.test(e.request.url)){let stream=false;try{stream=JSON.parse(e.request.postData).stream===true}catch{}const r={id:e.requestId,stage,chunks:[],finished:false,failed:false};requests.set(e.requestId,r);evidence.network.push({t:Date.now(),stage,event:'request',id:e.requestId,stream});}});
cd.on('Network.responseReceived',e=>{const r=requests.get(e.requestId);if(!r)return;r.status=e.response.status;r.mime=e.response.mimeType;evidence.network.push({t:Date.now(),stage:r.stage,event:'response',id:e.requestId,status:r.status,mime:r.mime});tasks.push(cd.send('Network.streamResourceContent',{requestId:e.requestId}).then(x=>{r.initial=x.bufferedData;}).catch(()=>{r.captureUnavailable=true;}));});
cd.on('Network.dataReceived',e=>{const r=requests.get(e.requestId);if(!r)return;if(e.data)r.chunks.push(e.data);evidence.network.push({t:Date.now(),stage:r.stage,event:'data',id:e.requestId,bytes:e.dataLength});});
cd.on('Network.loadingFailed',e=>{const r=requests.get(e.requestId);if(!r)return;r.failed=true;r.canceled=e.canceled;evidence.network.push({t:Date.now(),stage:r.stage,event:'failed',id:e.requestId,canceled:e.canceled,error:e.errorText});});
cd.on('Network.loadingFinished',e=>{const r=requests.get(e.requestId);if(!r)return;r.finished=true;evidence.network.push({t:Date.now(),stage:r.stage,event:'finished',id:e.requestId});tasks.push(cd.send('Network.getResponseBody',{requestId:e.requestId}).then(x=>{r.body=x.base64Encoded?Buffer.from(x.body,'base64').toString('utf8'):x.body;}).catch(()=>{}));});
p.on('console',m=>evidence.console.push({t:Date.now(),stage,type:m.type(),text:safe(m.text())}));
p.on('pageerror',e=>evidence.console.push({t:Date.now(),stage,type:'pageerror',text:safe(e.message)}));
cd.on('Log.entryAdded',({entry:e})=>{if(e.level==='error'||e.level==='warning')evidence.console.push({t:Date.now(),stage,type:e.level,text:safe(e.text),source:e.source});});
const snap=async()=>{const x=await p.evaluate(()=>{const el=document.querySelector('.director-chat-stream'),flow=el?.querySelector('.director-chat-flow');const children=[...flow?.children??[]];const i=children.findLastIndex(n=>n.classList.contains('director-chat-user'));const turn=i<0?[]:children.slice(i);const d=turn.find(n=>n.classList.contains('director-chat-draft'));const trace=turn.find(n=>n.classList.contains('director-execution'));const t=trace?.querySelector('.director-tool-partial');const final=turn.filter(n=>n.classList.contains('director-chat-assistant')&&!n.classList.contains('director-chat-draft'));const input=document.querySelector('textarea[aria-label="Nhập yêu cầu cho AI Director"]');return {t:Date.now(),draft:!!d,len:d?.querySelector('.director-chat-text')?.innerText?.length||0,partial:!!t,partialLen:t?.innerText?.match(/(\d+) ký tự/)?.[1]||null,partialTool:t?.querySelector('code')?.textContent||null,tools:[...trace?.querySelectorAll('.director-tool-row:not(.director-tool-partial)')??[]].map(row=>({name:row.querySelector('code')?.textContent||null,state:row.querySelector('.director-tool-state')?.textContent||'',result:row.querySelector('.director-tool-detail')?.textContent?.includes('OUTPUT ·')||false,error:row.classList.contains('tone-error')})),traceCount:trace?.querySelector('.director-execution-count')?.textContent||null,following:el?.dataset.following,gap:el?Math.max(0,el.scrollHeight-el.clientHeight-el.scrollTop):null,top:el?.scrollTop,height:el?.scrollHeight,status:document.querySelector('[aria-label="Trạng thái AI"]')?.className||'',stop:!!document.querySelector('button[title="Dừng"]'),sendReady:!!document.querySelector('button[title="Gửi"]'),inputEnabled:!!input&&!input.disabled,composerLen:input?.value?.length??null,approval:!!document.querySelector('.copilot-approval-card'),finalCount:final.length,finalError:final.some(n=>n.classList.contains('is-error')),finalText:final.map(n=>n.querySelector('.director-chat-text')?.innerText||'').join('\n'),stopped:final.some(n=>n.innerText?.includes('Đã dừng yêu cầu.'))};});const {finalText,...rest}=x;return {...rest,finalLen:finalText.length,finalHash:digest(finalText),sseError:finalText.includes('EVAL_SSE_')};};
const input=p.getByLabel('Nhập yêu cầu cho AI Director');
async function send(q){assert.equal(await input.inputValue(),'','Existing draft');const before=await snap();assert(!before.stop&&!before.approval,'Busy or approval pending');await input.fill(q);await p.locator('button[title="Gửi"]').click();}
async function sample(label,ms,until){const start=Date.now();while(Date.now()-start<ms){const s=await snap();evidence.samples.push({stage:label,...s});if(s.approval)throw Error('Unexpected approval, left untouched');if(until(s))return s;await sleep(50);}throw Error(label+' timeout');}
try{
await p.bringToFront();await input.waitFor({timeout:15000});
evidence.asset=await p.evaluate(()=>[...document.scripts].map(s=>s.src));evidence.initial=await snap();
stage='complete';
await send('QA SSE P0 retest (chỉ đọc): Viết lời dẫn ngắn, gọi công cụ get_current_graph để đọc canvas hiện tại, sau đó viết báo cáo khoảng 250 từ bằng tiếng Việt. Không sửa canvas, không render, không tạo media, không dùng công cụ ghi dữ liệu.');
const completeStart=await sample('complete',15000,s=>s.stop);
evidence.checks.composerClearedAtStart=completeStart.composerLen===0;
evidence.complete=await sample('complete',90000,s=>!s.stop&&s.finalCount>0);
evidence.checks.completion=!evidence.complete.finalError&&!evidence.complete.sseError&&evidence.complete.finalCount===1&&evidence.complete.finalLen>0&&evidence.complete.status.includes('is-success');
evidence.checks.toolCompleted=evidence.complete.tools.some(t=>t.name&&t.result&&!t.error);
evidence.checks.composerClearedAfterCompletion=evidence.complete.composerLen===0;
assert(evidence.checks.completion,'Live completion failed');
stage='stop';
await send('QA Stop P0 retest (chỉ văn bản): Viết bài giải thích dài 1500 từ về nguyên tắc dựng phim. Không dùng công cụ, không thay đổi canvas, không render.');
const stopping=await sample('stop',60000,s=>s.draft&&s.len>0&&s.stop);
evidence.checks.composerClearedDuringStopTurn=stopping.composerLen===0;
evidence.checks.stopClicked=Date.now();
await p.locator('button[title="Dừng"]').click();
evidence.afterStop=await sample('stop',5000,s=>!s.stop&&s.stopped&&s.sendReady&&s.inputEnabled&&!s.draft);
evidence.checks.stopUiLatencyMs=evidence.afterStop.t-evidence.checks.stopClicked;
evidence.checks.stopUiReady=evidence.afterStop.stopped&&evidence.afterStop.composerLen===0&&evidence.afterStop.finalCount===1;
await sleep(2500);evidence.afterStopLate=await snap();
evidence.checks.noLateResponse=evidence.afterStopLate.finalCount===1&&evidence.afterStopLate.finalHash===evidence.afterStop.finalHash&&!evidence.afterStopLate.draft&&!evidence.afterStopLate.stop;
stage='recovery';await send('QA recovery: Chỉ trả lời đúng chuỗi QA_RECOVERY_OK, không dùng công cụ và không thay đổi canvas.');
await sample('recovery',15000,s=>s.stop);
evidence.recovery=await sample('recovery',60000,s=>!s.stop&&s.finalCount>0);
evidence.checks.nextTurnAccepted=!evidence.recovery.finalError&&!evidence.recovery.sseError&&evidence.recovery.finalCount===1&&evidence.recovery.finalLen>0&&evidence.recovery.status.includes('is-success');
}catch(e){evidence.errors.push(safe(e.message));}
finally{
await Promise.allSettled(tasks);
for(const r of requests.values()){
const body=r.body??Buffer.concat([r.initial,...r.chunks].filter(Boolean).map(x=>Buffer.from(x,'base64'))).toString('utf8');
const frames=body.split(/\r?\n\r?\n/).map(s=>s.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trim()).join('\n')).filter(Boolean).map(s=>{if(s==='[DONE]')return {done:true};try{const x=JSON.parse(s);return {choices:x.choices?.map(c=>({index:c.index,finish_reason:c.finish_reason,deltaKeys:Object.keys(c.delta??{}),toolCalls:c.delta?.tool_calls?.map(t=>({index:t.index,argsLength:t.function?.arguments?.length}))})),usage:!!x.usage,error:!!x.error};}catch{return {invalid:true,length:s.length};}});
evidence.terminal.push({id:r.id,stage:r.stage,status:r.status,mime:r.mime,finished:r.finished,failed:r.failed,canceled:r.canceled??false,bodyBytes:Buffer.byteLength(body),frameCount:frames.length,finishReasons:frames.flatMap(f=>f.choices??[]).map(c=>c.finish_reason).filter(x=>x!=null),done:frames.some(f=>f.done),lastFrames:frames.slice(-4)});
}
const a=evidence.samples.filter(s=>s.stage==='complete');
evidence.checks.textChunks=new Set(a.filter(s=>s.draft).map(s=>s.len)).size;evidence.checks.partial=a.some(s=>s.partial);evidence.checks.sse=evidence.network.some(x=>x.stage==='complete'&&x.event==='response'&&x.mime?.includes('event-stream'));
const abort=evidence.network.find(x=>x.stage==='stop'&&x.event==='failed'&&x.canceled);evidence.checks.abort=!!abort;evidence.checks.abortLatencyMs=abort&&evidence.checks.stopClicked?abort.t-evidence.checks.stopClicked:null;
const gaps=a.filter(s=>s.draft&&s.following==='true'&&s.gap!==null).map(s=>s.gap);evidence.checks.scroll={samples:gaps.length,maxGap:gaps.length?Math.max(...gaps):null,within48:gaps.filter(g=>g<=48).length};
evidence.checks.errors=evidence.console.filter(x=>['error','pageerror'].includes(x.type)).length;evidence.checks.warnings=evidence.console.filter(x=>['warn','warning'].includes(x.type)).length;
const k=evidence.checks;evidence.pass=evidence.errors.length===0&&k.sse&&k.textChunks>=2&&k.partial&&k.toolCompleted&&k.completion&&k.composerClearedAtStart&&k.composerClearedAfterCompletion&&k.composerClearedDuringStopTurn&&k.stopUiReady&&k.abort&&k.noLateResponse&&k.nextTurnAccepted&&k.scroll.samples>0&&k.scroll.within48===k.scroll.samples&&k.errors===0&&k.warnings===0;
fs.mkdirSync('evidence',{recursive:true});fs.writeFileSync('evidence/PHASE5_LIVE_CHROME_SSE_P0_RETEST_20261114.json',JSON.stringify(evidence,null,2));
console.log(JSON.stringify({asset:evidence.asset,pass:evidence.pass,checks:evidence.checks,errors:evidence.errors,terminal:evidence.terminal,console:evidence.console,complete:evidence.complete,afterStop:evidence.afterStop,recovery:evidence.recovery,samples:evidence.samples.length}));
await cd.detach();await b.close();if(!evidence.pass)process.exitCode=1;
}
