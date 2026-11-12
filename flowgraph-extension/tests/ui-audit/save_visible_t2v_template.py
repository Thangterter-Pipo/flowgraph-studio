from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.locator('.open-templates-btn').click()
 page.get_by_role('button',name='Lưu canvas thành mẫu').click()
 modal=page.get_by_role('dialog',name='Lưu workflow thành Template')
 modal.locator('input').fill('E2E LIVE PASS — 2 Video Input → Stitch → Preview + Download')
 modal.locator('textarea').fill('Đã ghép 2 video thật thành phim 6,02 giây, phát trong node và tải file WebM 5,12 MB trên Studio.')
 modal.get_by_role('button',name='Lưu Template').click()
 page.wait_for_timeout(350)
 print('SNAPSHOT_SAVED',json.dumps({'modal':modal.count(),'nodes':page.locator('.react-flow__node').count(),'buttons':page.get_by_role('button').all_text_contents()[-12:]},ensure_ascii=False)[:1300])
 b.close()
