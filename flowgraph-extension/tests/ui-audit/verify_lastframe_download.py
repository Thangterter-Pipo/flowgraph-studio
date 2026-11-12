from playwright.sync_api import sync_playwright,TimeoutError
from pathlib import Path
import json
out=Path('E:/Flow_veo/evidence/ui_audit')
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 image=page.locator('.react-flow__node[data-id="lastframe-preview"] img')
 if not image.count():raise RuntimeError('No Last Frame preview image')
 imageInfo=image.evaluate('(e)=>({complete:e.complete,width:e.naturalWidth,height:e.naturalHeight,src:!!e.src})')
 btn=page.locator('.react-flow__node[data-id="lastframe-download"]').get_by_role('button',name='Tải xuống')
 with page.expect_download(timeout=9000) as event: btn.click(timeout=4000)
 dl=event.value
 file=out/'real_studio_video_last_frame.jpg'
 dl.save_as(str(file))
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.screenshot(path=str(out/'visible_lastframe_success.png'),timeout=12000)
 print('LASTFRAME_PROOF',json.dumps({'image':imageInfo,'file':str(file),'bytes':file.stat().st_size,'suggestedFilename':dl.suggested_filename,'nodes':page.locator('.react-flow__node').count(),'edges':page.locator('.react-flow__edge').count()},ensure_ascii=False))
 b.close()
