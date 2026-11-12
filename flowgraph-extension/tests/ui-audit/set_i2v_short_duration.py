from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 n=page.locator('.react-flow__node').filter(has_text='Image to Video')
 print('COMBOS',json.dumps(n.locator('[role=combobox]').evaluate_all("(e)=>e.map(x=>({text:x.innerText,label:x.getAttribute('aria-label')}))"),ensure_ascii=False))
 x=n.locator('[role=combobox]').filter(has_text='8s')
 if x.count():
  x.first.click()
  page.wait_for_timeout(100)
  opts=page.get_by_role('option').all_text_contents()
  print('OPTIONS',json.dumps(opts,ensure_ascii=False))
  desired=page.get_by_role('option',name='3s')
  if desired.count():desired.first.click()
 print('NOW',n.inner_text()[-260:])
 page.get_by_role('button',name='Lưu',exact=True).click()
 b.close()
