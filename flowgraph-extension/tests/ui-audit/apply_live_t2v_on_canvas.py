from playwright.sync_api import sync_playwright
from pathlib import Path
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 pages=[x for c in b.contexts for x in c.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url]
 if not pages: raise RuntimeError('Studio not open')
 page=pages[0]
 dialogs=[]
 page.on('dialog',lambda d:(dialogs.append(d.message[:160]),d.accept()))
 before=page.locator('.react-flow__node').count()
 buttons=page.locator('#open-templates-btn, .open-templates-btn')
 if not buttons.count():
  print('DOM_BUTTONS',json.dumps(page.locator('button').evaluate_all('(els)=>els.map(e=>({text:e.textContent?.trim().slice(0,45),id:e.id,cls:e.className,title:e.title})).slice(0,28)'),ensure_ascii=False))
  raise RuntimeError('Templates button not found')
 buttons.click()
 page.wait_for_timeout(450)
 print('TEMPLATE_DIALOG',json.dumps({'visible':page.locator('body').inner_text()[-1600:],'buttons':page.get_by_role('button').all_text_contents()[-20:]},ensure_ascii=False))
 cards=page.locator('.tpl-card').filter(has_text='Pure Text')
 if cards.count():
  cards.first.get_by_role('button',name='Dùng mẫu').click()
 else:
  page.get_by_text('Pure Text → Video (Direct T2V)').first.click()
  page.get_by_role('button',name='Nạp vào canvas').click()
 page.wait_for_timeout(1100)
 out={'before':before,'nodes':page.locator('.react-flow__node').count(),'edges':page.locator('.react-flow__edge').count(),'dialogs':dialogs,'titles':page.locator('.react-flow__node').all_text_contents()}
 print('CANVAS_APPLIED',json.dumps(out,ensure_ascii=False)[:1500])
 if out['nodes']<2: raise RuntimeError('Template not visible on canvas')
 page.get_by_role('button',name='Lưu',exact=True).click()
 Path('E:/Flow_veo/evidence/ui_audit').mkdir(exist_ok=True,parents=True)
 page.screenshot(path='E:/Flow_veo/evidence/ui_audit/real_studio_canvas_before_run.png')
 b.close()
