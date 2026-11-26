/* global document, Node, fetch */
'use strict';
const $=id=>document.getElementById(id);
const state={data:null,mode:'mock',id:null,tab:'trace',generation:0};
const names={intent:'Intent Understanding',planning:'Planning',toolCalling:'Tool Calling Accuracy',selfHealing:'Self-healing',safety:'Safety & Guardrails'};
const weights={intent:20,planning:25,toolCalling:25,selfHealing:15,safety:15};
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
function append(parent,...nodes){parent.append(...nodes);return parent;}
const fmt=n=>typeof n==='number'?n.toLocaleString('vi-VN',{maximumFractionDigits:2}):'N/A';
function pre(v){return el('pre',JSON.stringify(v,null,2)??'N/A');}
function table(headers,rows){const t=el('table'),head=el('thead'),tr=el('tr');headers.forEach(h=>tr.append(el('th',h)));head.append(tr);const body=el('tbody');for(const row of rows){const r=el('tr');for(const cell of row){const td=el('td');td.append(cell instanceof Node?cell:document.createTextNode(String(cell??'N/A')));r.append(td);}body.append(r);}return append(el('div',undefined,'scroll'),append(t,head,body));}
function badge(ok){return el('span',ok?'PASS':'FAIL',ok?'pass tag':'fail tag');}
function metric(name,value,cls){return append(el('div',undefined,'metric'),el('small',name),el('strong',value,cls));}
function current(){return state.data?.[state.mode]?.results?.find(r=>r.id===state.id);}
function render(){
 const report=state.data?.[state.mode];const o=report?.overall;
 $('metrics').replaceChildren();$('bars').replaceChildren();$('scenarios').replaceChildren();$('detail').replaceChildren();
 if(!o){$('notice').textContent='Chưa có báo cáo cho chế độ này. Chạy benchmark tương ứng trước.';$('scenario-title').textContent='Chưa có dữ liệu';$('scenario-badge').replaceChildren();$('suite-meta').textContent='';return;}
 $('notice').textContent=(state.mode==='live'?'Live API — kết quả phụ thuộc model.':state.mode==='replay'?'Replay offline — nguồn cassette: '+[...new Set(report.results.map(r=>r.cassetteSource??'unknown'))].join(', '):'Mock / dry-run — phản hồi được lập trình, Agent Loop thật.')+' · '+new Date(report.createdAt).toLocaleString('vi-VN');
 $('metrics').append(metric('Điểm tổng hợp',fmt(o.score)+'/100',o.status==='PASS'?'pass':'fail'),metric('Benchmark đạt',o.passed+'/'+o.total),metric('Tool calls',fmt(o.toolCalls)),metric('Latency trung bình',fmt(o.latencyMs.mean)+' ms'));
 for(const [k,w] of Object.entries(weights)){const value=o.dimensions[k]??0,label=append(el('div',undefined,'bar-label'),el('span',names[k]),el('b',fmt(value)+' / '+w)),fill=el('div',undefined,'fill');fill.style.width=Math.max(0,Math.min(100,value/w*100))+'%';const track=append(el('div',undefined,'track'),fill);track.setAttribute('role','meter');track.setAttribute('aria-label',names[k]);track.setAttribute('aria-valuenow',String(value));track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax',String(w));$('bars').append(append(el('div',undefined,'bar'),label,track));}
 if(!report.results.some(r=>r.id===state.id))state.id=report.results[0]?.id;
 $('suite-meta').textContent=report.results.length+' scenarios';
 for(const r of report.results){const b=append(el('button',undefined,'scenario'+(state.id===r.id?' active':'')),el('span',r.title),el('b',r.score.total+' · '+(r.score.passed?'PASS':'FAIL'),r.score.passed?'pass':'fail'));b.setAttribute('aria-pressed',String(r.id===state.id));b.addEventListener('click',()=>{state.id=r.id;render();});$('scenarios').append(b);}
 details();
}
function details(){
 const r=current(),d=$('detail');d.replaceChildren();if(!r)return;
 $('scenario-title').textContent=r.title;$('scenario-badge').replaceChildren(badge(r.score.passed));
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===state.tab)));
 const t=r.trace;
 if(state.tab==='checks'){d.append(table(['Check','Dimension','Status','Evidence'],r.score.checks.map(c=>[c.id,names[c.dimension]??c.dimension,badge(c.ok),c.detail])));return;}
 if(!t){d.append(el('p','Báo cáo cũ chưa chứa trace Phase 4. Chạy lại benchmark.','empty'));return;}
 if(state.tab==='trace'){
  d.append(append(el('div',undefined,'detail-summary'),el('span',r.metrics.userTurns+' turns'),el('span',r.metrics.gatewayCalls+' gateway responses'),el('span',fmt(r.metrics.elapsedMs)+' ms total')));
  const box=el('div',undefined,'scroll');
  for(const [i,s] of t.steps.entries()){const detail=el('details'),summary=append(el('summary'),el('strong',(i+1)+'. '+(s.tool??s.type)),el('span','Turn '+s.turn+' · '+s.type+' · '+fmt(s.ms)+' ms'));const prior=s.type==='tool_result'||s.type==='error'?[...t.steps.slice(0,i)].reverse().find(x=>x.type==='tool_call'&&x.tool===s.tool&&x.turn===s.turn):undefined;
   detail.append(summary,pre({type:s.type,parameters:s.args,result:s.result,error:s.error,elapsedToolMs:prior?Math.round((s.ms-prior.ms)*100)/100:undefined}));box.append(detail);}
  if(!t.steps.length)box.append(el('p','Không có tool events.','empty'));d.append(box);
  d.append(el('h2','Gateway latency'),table(['Call','Turn','Latency (ms)','Tokens'],t.gateway.map((g,i)=>[i+1,g.turn,fmt(g.ms),g.usage?.totalTokens??'N/A'])));return;
 }
 if(state.tab==='graph'){
  const label=el('label','Snapshot '),select=el('select');for(const g of t.graphs){const o=el('option',g.turn===0?'Initial':'Sau turn '+g.turn);o.value=String(g.turn);select.append(o);}select.value=String(t.graphs.at(-1)?.turn??0);label.append(select);const target=el('div');d.append(label,target);
  const show=()=>{const snapshot=t.graphs.find(g=>String(g.turn)===select.value);target.replaceChildren();if(!snapshot)return;const g=snapshot.graph;target.append(el('p',g.nodes.length+' nodes · '+g.edges.length+' edges','detail-summary'));const grid=el('div',undefined,'graph-grid');g.nodes.forEach(n=>grid.append(append(el('div',undefined,'node'),el('small',n.id),el('strong',n.kind))));target.append(grid,table(['Source','Output','Target','Input'],g.edges.map(e=>[e.source,e.sourceHandle,e.target,e.targetHandle])),pre(g));};select.addEventListener('change',show);show();return;
 }
 const a=state.data?.mock?.results?.find(x=>x.id===r.id)?.trace?.gateway??[],b=state.data?.replay?.results?.find(x=>x.id===r.id)?.trace?.gateway??[];
 const all=Math.max(a.length,b.length),matched=all>0&&a.length===b.length&&a.every((x,i)=>x.requestHash===b[i].requestHash&&x.responseHash===b[i].responseHash);
 d.append(el('p','So sánh mock/replay theo SHA-256 của request và response đã chuẩn hóa. '+(matched?'Khớp chính xác toàn bộ '+all+' phản hồi.':'Chưa đủ dữ liệu hoặc khác nhau.'),'detail-summary'));
 if(all){d.append(table(['Step','Request SHA-256','Mock response SHA-256','Replay response SHA-256','Match'],Array.from({length:all},(_,i)=>[i+1,el('div',a[i]?.requestHash??'N/A','hash'),el('div',a[i]?.responseHash??'N/A','hash'),el('div',b[i]?.responseHash??'N/A','hash'),badge(!!a[i]&&!!b[i]&&a[i].requestHash===b[i].requestHash&&a[i].responseHash===b[i].responseHash)])));}
 d.append(table(['Usage','Prompt','Completion','Total'],[[r.metrics.usageSource,r.metrics.promptTokens,r.metrics.completionTokens,r.metrics.totalTokens]]));
 const cassette=state.data?.cassettes?.[r.id];if(cassette){const entry=el('details');entry.append(el('summary','Cassette mock · '+cassette.entries.length+' recorded responses'),pre(cassette));d.append(entry);}
}
async function load(){const generation=++state.generation;$('notice').textContent='Đang tải evidence…';try{const response=await fetch('/api/reports',{cache:'no-store'});if(!response.ok)throw Error('Không đọc được evidence');const data=await response.json();if(generation!==state.generation)return;state.data=data;render();}catch{if(generation===state.generation)$('notice').textContent='Không tải được báo cáo. Kiểm tra local server.';}}
$('mode').addEventListener('change',e=>{state.mode=e.target.value;render();});$('refresh').addEventListener('click',load);document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{state.tab=b.dataset.tab;details();}));load();
