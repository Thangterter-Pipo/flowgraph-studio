from playwright.sync_api import sync_playwright,TimeoutError
from pathlib import Path
import json
out=Path('E:/Flow_veo/evidence/ui_audit')
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 target=page.locator('.react-flow__node[data-id="stitch-timeline"]')
 v=target.locator('video')
 if not v.count():raise RuntimeError('No stitched video element on canvas')
 initial=v.evaluate("(e)=>({ready:e.readyState,duration:e.duration,time:e.currentTime,error:e.error?.message||null})")
 play=target.locator('.play-button-glass')
 if play.count():play.click(timeout=5000)
 elif target.locator('.player-overlay').count():target.locator('.player-overlay').click(timeout=5000,position={'x':28,'y':28})
 page.wait_for_timeout(1700)
 after=v.evaluate("(e)=>({ready:e.readyState,duration:e.duration,time:e.currentTime,paused:e.paused,error:e.error?.message||null})")
 download_result='not attempted'
 btn=page.locator('.react-flow__node[data-id="stitch-download"]').get_by_role('button',name='Tải xuống')
 if btn.count():
  try:
   with page.expect_download(timeout=7000) as event:
    btn.click(timeout=4500)
   item=event.value
   saved=out/'real_studio_stitched_6s.webm'
   item.save_as(str(saved))
   download_result={'path':str(saved),'bytes':saved.stat().st_size,'suggestedFilename':item.suggested_filename}
  except TimeoutError:
   download_result='Download click executed; no Playwright download event'
  except Exception as e:
   download_result=str(e)[:240]
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.screenshot(path=str(out/'visible_stitch_success.png'),timeout=15000)
 print('STITCH_PROOF',json.dumps({'initial':initial,'played':after,'download':download_result,'nodeCount':page.locator('.react-flow__node').count(),'edgeCount':page.locator('.react-flow__edge').count()},ensure_ascii=False))
 b.close()
