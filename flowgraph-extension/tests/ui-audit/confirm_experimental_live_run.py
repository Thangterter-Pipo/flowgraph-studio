from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 gate=page.get_by_role('dialog',name='Experimental capability warning')
 print('EXPERIMENTAL_GATE',gate.count())
 if gate.count():
  gate.get_by_role('button',name='Vẫn chạy').click()
  page.wait_for_timeout(500)
 print('AFTER_ACCEPT',json.dumps({'nodeText':page.locator('.react-flow__node').all_text_contents(),'alerts':page.get_by_role('alert').all_text_contents()},ensure_ascii=False)[:1600])
 b.close()
