from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 flow=next(x for c in b.contexts for x in c.pages if 'flow.google.com/project/' in x.url)
 v=flow.evaluate("""() => ({
  path:location.pathname,
  title:document.title,
  imageCount:document.querySelectorAll('img').length,
  videoCount:document.querySelectorAll('video').length,
  possibleGenerationLabels:[...document.querySelectorAll('button, [role=button]')].map(e=>e.getAttribute('aria-label')||e.innerText?.trim()||'').filter(x=>/generation|generated|video|image|ảnh|video/i.test(x)).slice(0,25),
  visibleMessage:(document.body?.innerText||'').slice(-1100)
 })""")
 print('FLOW_PROJECT',json.dumps(v,ensure_ascii=False)[:2500])
 b.close()
