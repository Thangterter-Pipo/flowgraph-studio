import {chromium} from 'playwright';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=process.cwd(),temp=await mkdtemp(join(tmpdir(),'fg-release-'));
const zip=resolve(root,'packages/flowgraph-extension-v0.1.4.zip'),ext=join(temp,'extension');
const manifest=JSON.parse(await readFile(resolve(root,'RELEASE_PHASE6_MANIFEST.json'),'utf8'));
const sha=createHash('sha256').update(await readFile(zip)).digest('hex');
if(sha!==manifest.bundleMetrics.extensionZipSha256)throw Error('ZIP_HASH_MISMATCH');
const report={startedAt:new Date().toISOString(),zipSha256:sha,checks:{},consoleErrors:[],pageErrors:[],failedRequests:[],workerErrors:[],warnings:[],pass:false};
let context;
try{
 execFileSync('python',['-m','zipfile','-e',zip,ext]);
 const mv=JSON.parse(await readFile(join(ext,'manifest.json'),'utf8'));
 if(mv.manifest_version!==3||mv.version!==manifest.version)throw Error('MANIFEST_MISMATCH');
 context=await chromium.launchPersistentContext(join(temp,'profile'),{executablePath:process.env.FG_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--no-first-run','--no-default-browser-check'],timeout:30000});
 let worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
 const id=new URL(worker.url()).host;
 report.browser=context.browser()?.version()??'Chromium';
 report.extensionId=id;
 report.checks.manifestV3=await worker.evaluate(()=>({version:chrome.runtime.getManifest().manifest_version,versionString:chrome.runtime.getManifest().version,worker:chrome.runtime.getManifest().background.service_worker}));
 if(report.checks.manifestV3.version!==3)throw Error('MV3_NOT_LOADED');
 report.checks.serviceWorkerInit=await worker.evaluate(()=>typeof chrome.runtime.id==='string'&&typeof chrome.runtime.onMessage.hasListeners==='function'&&chrome.runtime.onMessage.hasListeners());
 const page=await context.newPage();
 page.on('console',m=>{if(m.type()==='error')report.consoleErrors.push(m.text().slice(0,500));if(m.type()==='warning')report.warnings.push(m.text().slice(0,500));});
 page.on('pageerror',e=>report.pageErrors.push(e.message.slice(0,500)));
 page.on('requestfailed',r=>report.failedRequests.push({url:r.url().split('?')[0],error:r.failure()?.errorText}));
 await page.goto('chrome-extension://'+id+'/studio.html',{waitUntil:'load',timeout:30000});
 await page.waitForFunction(()=>document.querySelector('#root')?.childElementCount>0,{timeout:15000});
 await page.waitForTimeout(3500);
 report.checks.studio=await page.evaluate(()=>({title:document.title,body:document.body.innerText.slice(0,350),rootChildren:document.querySelector('#root')?.childElementCount,entry:[...document.scripts].map(x=>x.src).filter(x=>x.includes('/assets/studio-')),capabilities:{videoEncoder:typeof VideoEncoder==='function',audioEncoder:typeof AudioEncoder==='function',canvas:typeof OffscreenCanvas==='function'}}));
 report.checks.extensionErrorPage=await (async()=>{const p=await context.newPage();try{await p.goto('chrome://extensions/?errors='+id);await p.waitForTimeout(1200);return await p.evaluate(()=>{const m=document.querySelector('extensions-manager')?.shadowRoot;const e=m?.querySelector('extensions-error-page')?.shadowRoot;return {available:!!e,text:e?.innerText??'',errors:e?.querySelectorAll('.error-item').length??null};});}finally{await p.close();}})();
 report.pass=!!report.checks.serviceWorkerInit&&report.checks.studio.rootChildren>0&&report.checks.studio.entry.length===1&&!report.consoleErrors.length&&!report.pageErrors.length&&!report.failedRequests.filter(x=>x.url.startsWith('chrome-extension:')).length&&!(report.checks.extensionErrorPage.errors>0);
}catch(e){report.error=String(e?.stack??e).slice(0,3000);}
finally{await context?.close().catch(()=>{});report.finishedAt=new Date().toISOString();await writeFile(resolve(root,'evidence/PHASE6_BROWSER_SMOKE.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});}
if(!report.pass)process.exitCode=1;
