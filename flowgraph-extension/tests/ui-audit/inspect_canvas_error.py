from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for c in b.contexts for x in c.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 n=page.locator('.react-flow__node[data-id="2"]')
 btn=n.get_by_role('button',name='Chi tiết')
 if btn.count():btn.click();page.wait_for_timeout(120)
 print('ERROR_DETAIL',json.dumps({'text':n.inner_text()[:1200],'buttons':n.locator('button').evaluate_all("(els)=>els.map(e=>({text:e.innerText,title:e.title,aria:e.getAttribute('aria-label')}))")},ensure_ascii=False)[:1900])
 b.close()
