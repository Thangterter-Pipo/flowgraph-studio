"""Open the built unpacked extension in isolated Chromium profile, without touching user Chrome."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import tempfile,json,time
root=Path(__file__).resolve().parents[2]
out=Path("E:/Flow_veo/evidence/ui_audit")
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw,tempfile.TemporaryDirectory(prefix="flowgraph-qa-") as tmp:
    installed=sorted((Path.home()/"AppData/Local/ms-playwright").glob("chromium-*/chrome-win64/chrome.exe"))
    if not installed: raise RuntimeError("No Playwright Chromium")
    extension=str(root/"dist")
    context=pw.chromium.launch_persistent_context(tmp,headless=True,executable_path=str(installed[-1]),args=[
        "--disable-extensions-except="+extension,"--load-extension="+extension
    ],viewport={"width":1536,"height":756})
    try:
        sw=None
        try:
            sw=context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker",timeout=10000)
        except: pass
        if not sw: print("UNVERIFIED no extension service worker"); 
        else:
            extid=sw.url.split('/')[2]
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)[:170]))
            page.goto(f"chrome-extension://{extid}/studio.html",wait_until="domcontentloaded",timeout=20000)
            page.wait_for_timeout(1500)
            offline=page.get_by_role('button',name='Làm việc Cục bộ (Offline)')
            if offline.count():
                offline.click()
                page.wait_for_timeout(1800)
            result=page.evaluate("""() => {
              const box=(s)=>{const e=document.querySelector(s);if(!e)return null;
                const r=e.getBoundingClientRect(),style=getComputedStyle(e);
                return {width:r.width,height:r.height,bg:style.backgroundColor};};
              return {bodyText:(document.body?.innerText||'').slice(0,350),bodyHtml:(document.body?.innerHTML||'').slice(0,250),theme:document.documentElement.getAttribute('data-theme'),
                nodeSearch:box('#sidebar-node-search'),toolbarButton:box('.copilot-canvas-actions .fg-btn'),
                paletteCount:document.querySelectorAll('.palette-node').length,
                promptPalette:(()=>{const e=[...document.querySelectorAll('.palette-node')].find(x=>x.textContent?.includes('Prompt'));return e?{className:e.className,rect:e.getBoundingClientRect().toJSON(),ariaDisabled:e.getAttribute('aria-disabled')}:null})(),
                projectGate:!!document.querySelector('.project-gate-overlay'),
                hasToolbar:!!document.querySelector('.copilot-canvas-actions')};
            }""")
            path=out/"post_polish_isolated_dist.png"
            page.screenshot(path=str(path),full_page=False,timeout=15000)
            print("ISOLATED_DIST",json.dumps(result,ensure_ascii=False),"ERRORS",errors[:5],"SCREENSHOT",str(path))
    finally:
        context.close()
