"""Read-only QA snapshot from an existing Chrome CDP Studio tab.
No click, navigation, extension reload, input, API request, or credit usage.
Stores evidence locally. Does not print account names or token values.
"""
import json
from datetime import datetime
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path("E:/Flow_veo/evidence/ui_audit")
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.connect_over_cdp("http://127.0.0.1:9222")
    pages=[page for ctx in browser.contexts for page in ctx.pages
           if page.url.startswith("chrome-extension://") and "studio.html" in page.url]
    if not pages:
        print("STATUS NO_STUDIO_TAB")
    else:
        page=pages[0]
        evidence=page.evaluate("""() => {
          const pick=s=>document.querySelector(s);
          const snapshot=(s)=>{
            const e=pick(s);if(!e)return null;
            const c=getComputedStyle(e),r=e.getBoundingClientRect();
            return {exists:true,width:Math.round(r.width),height:Math.round(r.height),
              left:Math.round(r.left),right:Math.round(r.right),
              radius:c.borderRadius,overflow:c.overflow,
              fontSize:c.fontSize,outline:c.outline,boxShadow:c.boxShadow,
              background:c.backgroundColor};
          };
          return {
            urlType:'studio',viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},
            theme:document.documentElement.getAttribute('data-theme'),
            toolbar:snapshot('.copilot-canvas-actions'),
            toolbarButton:snapshot('.copilot-canvas-actions .fg-btn'),
            toolbarMenu:snapshot('.copilot-canvas-actions details > button'),
            nodeSearch:snapshot('.sidebar-modern-search'),
            nodeSearchInput:snapshot('#sidebar-node-search'),
            copilotCollapsed:snapshot('.copilot-dock-panel.copilot-dock-collapsed'),
            drawer:snapshot('.debug-log-drawer'),
            nodes:document.querySelectorAll('.react-flow__node').length,
            moduleScripts:[...document.querySelectorAll('script[src]')].map(s=>s.getAttribute('src')?.split('/').pop())
          };
        }""")
        stamp=datetime.now().strftime("%Y%m%d_%H%M%S")
        path=out/("post_polish_cdp_readonly_"+stamp+".json")
        path.write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding="utf-8")
        screenshot=out/("post_polish_cdp_readonly_"+stamp+".png")
        page.screenshot(path=str(screenshot),full_page=False,timeout=15000)
        print("STATUS SNAPSHOT_CAPTURED",json.dumps({
          "viewport":evidence["viewport"],"theme":evidence["theme"],
          "nodeCount":evidence["nodes"],"toolbarButton":evidence["toolbarButton"],
          "bundle":evidence["moduleScripts"],"json":str(path),"screenshot":str(screenshot)
        },ensure_ascii=False))
    browser.close()
