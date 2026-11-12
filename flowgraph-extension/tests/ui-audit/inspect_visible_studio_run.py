from playwright.sync_api import sync_playwright
from pathlib import Path
import json
out=Path('E:/Flow_veo/evidence/ui_audit')
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if 'studio.html' in x.url and x.url.startswith('chrome-extension://'))
 x=page.evaluate("""() => ({
 nodes:[...document.querySelectorAll('.react-flow__node')].map(e=>({
  id:e.getAttribute('data-id'),text:e.innerText.slice(0,350),
  className:e.className, video:e.querySelector('video')?.currentSrc,
  img:e.querySelector('img')?.src?.slice(0,150)})),
 edges:document.querySelectorAll('.react-flow__edge').length,
 running:[...document.querySelectorAll('button')].some(b=>b.title==='Chạy'&&b.disabled),
 alert:[...document.querySelectorAll('[role=alert]')].map(e=>e.innerText.slice(0,350)),
 status:document.querySelector('.run-feedback-toast')?.innerText
})""")
 out.mkdir(parents=True,exist_ok=True)
 page.screenshot(path=str(out/'visible_live_t2v_status.png'),timeout=15000)
 print(json.dumps(x,ensure_ascii=False))
 b.close()
