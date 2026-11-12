from playwright.sync_api import sync_playwright
import json
from pathlib import Path
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for c in b.contexts for x in c.pages if 'studio.html' in x.url and x.url.startswith('chrome-extension://'))
 n=page.locator('.react-flow__node[data-id="t2v-2"]')
 vid=n.locator('video')
 print('BEFORE',json.dumps(vid.evaluate('(v)=>({readyState:v.readyState,networkState:v.networkState,currentTime:v.currentTime,duration:v.duration,paused:v.paused,error:v.error?.message,src:!!v.currentSrc})'),ensure_ascii=False))
 play=n.locator('.play-button-glass')
 if play.count():play.click(timeout=3000)
 else:
  overlay=n.locator('.player-overlay')
  if overlay.count():overlay.click(timeout=3000,position={'x':30,'y':30})
 page.wait_for_timeout(1700)
 print('AFTER',json.dumps(vid.evaluate('(v)=>({readyState:v.readyState,networkState:v.networkState,currentTime:v.currentTime,duration:v.duration,paused:v.paused,error:v.error?.message,src:!!v.currentSrc})'),ensure_ascii=False))
 page.screenshot(path='E:/Flow_veo/evidence/ui_audit/visible_live_t2v_playing.png',timeout=12000)
 b.close()
