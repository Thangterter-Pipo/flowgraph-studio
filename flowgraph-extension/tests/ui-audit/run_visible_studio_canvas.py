from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if 'studio.html' in x.url and x.url.startswith('chrome-extension://'))
 buttons=page.get_by_role('button').evaluate_all("(els)=>els.filter(e=>/Chạy|Run/.test(e.textContent||'')).map(e=>({text:e.textContent?.trim(),title:e.title,disabled:e.disabled,className:e.className}))")
 print('RUN_BUTTONS',json.dumps(buttons,ensure_ascii=False))
 run=page.get_by_role('button',name='Chạy',exact=True)
 if run.count()!=1:
  run=page.locator('button').filter(has_text='Chạy').first
 if not run.count() or run.is_disabled():raise RuntimeError('Studio Run unavailable')
 run.click()
 page.wait_for_timeout(500)
 print('START',json.dumps({'nodes':page.locator('.react-flow__node').count(),'titles':page.locator('.react-flow__node').all_text_contents(),'alerts':page.get_by_role('alert').all_text_contents()},ensure_ascii=False)[:1800])
 b.close()
