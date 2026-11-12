from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 n=page.locator('.react-flow__node[data-id="visible-image-to-video"]')
 btn=n.get_by_role('button',name='Xem video')
 if btn.count()!=1:raise RuntimeError('I2V video preview button missing')
 btn.click(timeout=4000)
 try: n.locator('video').wait_for(timeout=20000)
 except: pass
 video=n.locator('video')
 if not video.count():raise RuntimeError('I2V video element missing after opening')
 page.wait_for_timeout(1200)
 before=video.evaluate('(v)=>({ready:v.readyState,duration:v.duration,current:v.currentTime,error:v.error?.message||null,src:!!v.currentSrc})')
 play=n.locator('.play-button-glass')
 if play.count():play.click(timeout=3000)
 elif n.locator('.player-overlay').count():n.locator('.player-overlay').click(timeout=3000,position={'x':25,'y':25})
 page.wait_for_timeout(1500)
 after=video.evaluate('(v)=>({ready:v.readyState,duration:v.duration,current:v.currentTime,paused:v.paused,error:v.error?.message||null})')
 page.screenshot(path='E:/Flow_veo/evidence/ui_audit/visible_live_i2v_playback.png',timeout=12000)
 page.get_by_role('button',name='Lưu',exact=True).click()
 print('I2V_PLAYBACK',json.dumps({'before':before,'after':after,'nodes':page.locator('.react-flow__node').count(),'edges':page.locator('.react-flow__edge').count()},ensure_ascii=False))
 b.close()
