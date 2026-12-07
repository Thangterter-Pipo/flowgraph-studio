from pathlib import Path
import shutil,datetime
p=Path('src/background/service-worker.ts');s=p.read_text(encoding='utf-8');backup=Path('evidence')/('qc_exact_navigation_backup_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S')+'.ts');shutil.copy2(p,backup)
a=s.index('async function resolveVideoUrlViaDebuggerExclusive(');z=s.index('\nasync function resolveRedirectSafe(',a);f=s[a:z]
def rep(a,b):
 global f
 assert f.count(a)==1,(a[:100],f.count(a));f=f.replace(a,b,1)
rep("  let projectUrl = '';\n  try {\n    await chrome.debugger.attach(target, '1.3');","""  let projectUrl = '';
  // Capture requests use the actual Chrome tab navigation before attaching any
  // debugger. A swallowed Page.navigate error used to leave the previous clip
  // active while QC waited for a different media ID.
  const expectedProject = projectIdFromUrl(galleryUrl ?? '');
  if (captureForStitch) {
    if (!expectedProject || !/^[0-9a-f-]{36}$/i.test(mediaId)) throw bridgeError('PROJECT_MISMATCH','Invalid exact capture identity.',false);
    projectUrl=flowProjectUrlForTab(galleryUrl ?? '',expectedProject);
    const exactUrl=projectUrl+'/edit/'+mediaId;
    const current=await timeoutable(chrome.tabs.get(tabId),5000);
    if(projectIdFromUrl(current.url??'')!==expectedProject)throw bridgeError('PROJECT_MISMATCH','Exact capture tab changed project before navigation.',false);
    if(new URL(current.url!).pathname!==new URL(exactUrl).pathname)
      await timeoutable(chrome.tabs.update(tabId,{url:exactUrl}),10000);
    let ready=false;
    const deadline=Date.now()+25000;
    while(Date.now()<deadline){
      const live=await timeoutable(chrome.tabs.get(tabId),5000);
      if(projectIdFromUrl(live.url??'')!==expectedProject)break;
      if(live.status==='complete'&&new URL(live.url!).pathname===new URL(exactUrl).pathname){
        const proof=await timeoutable(chrome.scripting.executeScript({target:{tabId},world:'MAIN',args:[new URL(exactUrl).pathname],
          func:(path:string)=>location.pathname===path}),5000).catch(()=>[]);
        if(proof[0]?.result===true){ready=true;break;}
      }
      await new Promise(r=>setTimeout(r,250));
    }
    if(!ready)throw bridgeError('UI_NOT_READY','QC_EXACT_EDITOR_NAVIGATION_FAILED',false);
  }
  try {
    if(captureForStitch)await timeoutable(chrome.debugger.attach(target,'1.3'),10000);
    else await chrome.debugger.attach(target, '1.3');""")
rep("    await ensureInputReachable(target);\n    const evalOnPage", """    if(captureForStitch)await timeoutable(ensureInputReachable(target),8000);
    else await ensureInputReachable(target);
    const evalOnPage""")
rep("    if (editUrl && !(here || '').includes(`/edit/${mediaId}`)) {\n      await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});","""    if(captureForStitch && (!here||new URL(here).pathname!==new URL(editUrl).pathname))throw bridgeError('UI_NOT_READY','QC_EXACT_EDITOR_NAVIGATION_FAILED',false);
    if (!captureForStitch && editUrl && !(here || '').includes(`/edit/${mediaId}`)) {
      await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});""")
rep("      if (signedUrl || source.tabId !== tabId || method !== 'Network.requestWillBeSent') return;","      if (captureForStitch || downloadToDisk || signedUrl || source.tabId !== tabId || method !== 'Network.requestWillBeSent') return;")
rep("      if (source.tabId !== tabId || method !== 'Fetch.requestPaused') return;","      if (captureForStitch || downloadToDisk || source.tabId !== tabId || method !== 'Fetch.requestPaused') return;")
rep("            const unique: typeof valid = [];\n            for (const candidate of valid) {\n              if (!unique.some(existing => existing.buffer.byteLength === candidate.buffer.byteLength\n                && existing.buffer.slice(0, 64).every((b, i) => b === candidate.buffer[i]))) {","""            const unique: typeof valid = [];
            for (const candidate of valid) {
              // Compare every byte; prefix equality is not proof of identical media.
              if (!unique.some(existing => existing.buffer.byteLength === candidate.buffer.byteLength
                && existing.buffer.every((b, i) => b === candidate.buffer[i]))) {""")
rep("if(matches.length!==1) return 'closed-or-ambiguous';","if(matches.length!==1||matches[0].hasAttribute('disabled')||matches[0].getAttribute('aria-disabled')==='true') return 'closed-or-ambiguous';")
s=s[:a]+f+s[z:];p.write_text(s,encoding='utf-8');print('capture navigation hardening:',backup)
