from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 dialogs=[]
 page.on('dialog',lambda d:(dialogs.append(d.message[:180]),d.accept()))
 title=page.get_by_text('Standard T2I → I2V Pipeline',exact=True)
 print('CARD',title.count(),'MODALS',page.get_by_role('dialog').count())
 if not title.count():
  print('TEMPLATE_SNIPPET',page.locator('body').inner_text()[-1500:])
  raise RuntimeError('Standard pipeline not found in Templates')
 title.first.click()
 page.get_by_role('button',name='Nạp vào canvas').click()
 page.wait_for_timeout(1300)
 data={'nodes':page.locator('.react-flow__node').count(),'edges':page.locator('.react-flow__edge').count(),'titles':page.locator('.react-flow__node').all_text_contents(),'dialogs':dialogs}
 print('VISIBLE_PIPELINE',json.dumps(data,ensure_ascii=False)[:1600])
 if data['nodes']<3 or data['edges']<2:raise RuntimeError('Pipeline incomplete')
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.screenshot(path='E:/Flow_veo/evidence/ui_audit/visible_t2i_i2v_before_run.png',timeout=12000)
 b.close()
