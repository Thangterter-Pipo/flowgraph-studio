from playwright.sync_api import sync_playwright
from pathlib import Path
import json
h=Path('E:/Flow_veo/flowgraph-extension/tests/ui-audit/visible_lastframe_harness.js').read_text('utf-8')
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 alerts=[]
 page.on('dialog',lambda d:(alerts.append(d.message[:160]),d.accept()))
 if page.locator('.templates-modal-backdrop').count():
  page.locator('.close-modal-btn').first.click()
 btn=page.get_by_role('button',name='Chạy',exact=True)
 if not btn.count() or btn.is_disabled():raise RuntimeError('Studio running/locked')
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.evaluate(h)
 page.wait_for_timeout(1150)
 state={'nodes':page.locator('.react-flow__node').count(),'edges':page.locator('.react-flow__edge').count(),'title':page.locator('.fg-brand-project').inner_text(),'texts':page.locator('.react-flow__node').all_text_contents(),'confirm':alerts}
 print('CANVAS_REAL',json.dumps(state,ensure_ascii=False)[:1800])
 if state['nodes']!=4 or state['edges']!=3:raise RuntimeError('Canvas nodes/edges not rendered correctly')
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.screenshot(path='E:/Flow_veo/evidence/ui_audit/visible_lastframe_before_run.png')
 btn.click()
 page.wait_for_timeout(500)
 print('AFTER_RUN_CLICK',json.dumps({'nodeTexts':page.locator('.react-flow__node').all_text_contents(),'alerts':page.get_by_role('alert').all_text_contents()},ensure_ascii=False)[:1400])
 b.close()