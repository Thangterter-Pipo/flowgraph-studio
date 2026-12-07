from pathlib import Path
import shutil,datetime
root=Path('evidence')/('capture_repair_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
def edit(name,rs):
 p=Path(name);s=p.read_text(encoding='utf-8');q=root/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
 for a,b in rs:
  assert s.count(a)==1,(name,a[:90],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/background/service-worker.ts',[
 ("await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});\n      await waitForButton(20_000);","""if (captureForStitch) {
        // Navigate the actual browser tab, then wait for the committed editor
        // instead of trusting a possibly stale debugger navigation response.
        await chrome.tabs.update(tabId, { url: editUrl });
      } else {
        await debuggerSendCommand(target, 'Page.navigate', { url: editUrl }).catch(() => {});
      }
      await waitForButton(20_000);"""),
 ("existing.buffer.slice(0, 64).every((b, i) => b === candidate.buffer[i])","existing.buffer.every((b, i) => b === candidate.buffer[i])"),
 ("if (signedUrl || source.tabId !== tabId || method !== 'Network.requestWillBeSent') return;","if (captureForStitch || signedUrl || source.tabId !== tabId || method !== 'Network.requestWillBeSent') return;"),
 ("if (source.tabId !== tabId || method !== 'Fetch.requestPaused') return;\n      const p = params as { requestId?: string; request?: { url?: string } } | undefined;","if (captureForStitch || source.tabId !== tabId || method !== 'Fetch.requestPaused') return;\n      const p = params as { requestId?: string; request?: { url?: string } } | undefined;"),
 ("await clickAt(btn.x, btn.y);\n        await new Promise((r) => setTimeout(r, 1200));\n        if (captureForStitch) {","""await clickAt(btn.x, btn.y);
        await new Promise((r) => setTimeout(r, 1200));
        if (captureForStitch) {
          // A background pointer dispatch may not open the menu. Check for
          // actual visible menu items, then use one route-bound DOM click.
          const opened=await evalOnPage<boolean>("Array.from(document.querySelectorAll('[role=menuitem]')).some(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2})");
          if(!opened){
            const fallback=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',args:[mediaId],func:(id:string)=>{
              if(!location.pathname.endsWith('/edit/'+id))return false;
              if(Array.from(document.querySelectorAll('[role=menuitem]')).some(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2}))return true;
              const bs=Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label="Download media"]')).filter(b=>!b.disabled&&b.getBoundingClientRect().width>2&&b.getBoundingClientRect().height>2);
              if(bs.length!==1)return false;bs[0].click();return true;
            }});
            captureTrace.push('open-dom:'+String(fallback?.[0]?.result===true));
          }"""),
 ("const item = await evalOnPage<{ x?:number; y?:number; disabled?:boolean } | null>(expression);","""let item: { x?:number; y?:number; disabled?:boolean } | null | undefined;
          for(let tries=0;tries<12;tries++){
            item=await evalOnPage<{x?:number;y?:number;disabled?:boolean}|null>(expression);
            if(item)break;
            await new Promise(resolve=>setTimeout(resolve,250));
          }"""),
 ("await clickAt(item.x, item.y);\n          captureTrace.push(label + '-download-cdp-clicked');","""// Select the single exact action in MAIN, rather than using potentially
          // stale coordinates after a React menu reflow. No Generate action.
          const chosen=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',args:[mediaId,label,expectUpscale],func:(id:string,label:string,upscale:boolean)=>{
            if(!location.pathname.endsWith('/edit/'+id))return false;
            const matches=Array.from(document.querySelectorAll<HTMLElement>('[role=menuitem]')).filter(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2&&(x.innerText||'').trim().toLowerCase().startsWith(label.toLowerCase())&&(upscale?/Upscaled|Nâng cấp/i:/Original size|Kích thước gốc/i).test(x.innerText||'')&&!x.hasAttribute('disabled')&&x.getAttribute('aria-disabled')!=='true';});
            if(matches.length!==1)return false;matches[0].click();return true;
          }});
          if(chosen?.[0]?.result!==true){captureTrace.push('exact-menu-selection-failed');return false;}
          captureTrace.push(label + '-download-dom-clicked');"""),
 ("const result = await evalOnPage<string>(fallbackExpression);\n          captureTrace.push('post-cdp:' + (result ?? 'unknown'));","""// Never click twice after an accepted action; observe the receipt only.
          captureTrace.push('post-action:awaiting-blob');"""),
])
# Null or empty generated optional field is absence, not a replacement.
edit('src/agent/evaluation/SelectiveRepairPlanner.ts',[
 (" const shot=s.nodes.find(n=>n.id===nodeId);"," if(revisedPrompt===null||revisedPrompt==='')revisedPrompt=undefined;\n const shot=s.nodes.find(n=>n.id===nodeId);"),
 (" if(review.verdict!=='needs_regeneration')throw Error('REPAIR_REVIEW_NOT_CONFIRMED');"," if(review.verdict==='acceptable')throw Error('REPAIR_REVIEW_NOT_CONFIRMED');"),
 (" if(!actionable.length)throw Error('REPAIR_NEEDS_HUMAN_REVIEW');",""" if(review.verdict==='needs_review'&&(!actionable.length||review.briefCoverage!=='complete_input'||review.limitations.some(l=>/truncat|incomplete (?:brief|prompt)/i.test(l))||actionable.some(f=>/\\b(?:unclear|cannot confirm|cannot verify|possibly|may be|uncertain)\\b/i.test(f.observation))))throw Error('REPAIR_REVIEW_NOT_CONFIRMED');
 if(!actionable.length)throw Error('REPAIR_NEEDS_HUMAN_REVIEW');"""),
 ("return {...plan,sourceFingerprint:review.sourceFingerprint","return {...plan,confirmed:true,confirmationBasis:'current_source_bound_high_severity_finding' as const,sourceFingerprint:review.sourceFingerprint")
])
edit('src/agent/evaluation/ProductionQualityGate.ts',[
 ("else if(current.verdict==='needs_regeneration'&&!final){","else if((current.verdict==='needs_regeneration'||(current.verdict==='needs_review'&&high>0))&&!final){")
])
# Keep action-specific compression but add bounded direct dedup for repeated identical clauses.
edit('src/agent/evaluation/PromptCompressor.ts',[
 ("const source=normalizeComposerPrompt(original);","""const source=normalizeComposerPrompt(original);
 const sentences=normalized.split(/(?<=[.!?])\\s+/);
 const unique=sentences.filter((v,i)=>sentences.indexOf(v)===i).join(' ');
 if(unique.length<=FLOW_PROMPT_SAFE_LIMIT&&unique!==normalized)return {prompt:unique,method:'deduplicated',requiresReview:true};""")
])
print('updated',root)
