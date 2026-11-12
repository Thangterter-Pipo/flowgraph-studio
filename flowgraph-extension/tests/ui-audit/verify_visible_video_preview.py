from playwright.sync_api import sync_playwright
import json
from pathlib import Path
out=Path('E:/Flow_veo/evidence/ui_audit')
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if 'studio.html' in x.url and x.url.startswith('chrome-extension://'))
 page.add_style_tag(content='html body .studio-app .media-first-node .placeholder-art.empty-media-well { pointer-events:none!important; } html body .studio-app .media-first-node .upload-ready-bar,html body .studio-app .media-first-node .upload-ready-bar .upload-browse-btn { pointer-events:auto!important; position:relative; z-index:99; }')
 target=page.locator('.react-flow__node[data-id="t2v-2"]')
 btn=target.get_by_role('button',name='Xem video')
 if btn.count()==0:
  print('PREVIEW_BUTTON_NOT_FOUND',target.inner_text()[:300])
 else:
  btn.click()
  page.wait_for_timeout(700)
  data=page.evaluate("""() => ({
    videos:[...document.querySelectorAll('video')].map(v=>({src:!!v.currentSrc||!!v.src,readyState:v.readyState,error:v.error?.message?.slice(0,180)})),
    dialogs:[...document.querySelectorAll('[role=dialog]')].map(e=>e.innerText.slice(0,240)),
    overlays:[...document.querySelectorAll('.video-preview-overlay,.media-lightbox,.preview-modal')].map(e=>e.className),
    openLinks:[...document.querySelectorAll('a')].filter(a=>a.textContent?.includes('video')).slice(0,4).map(a=>a.textContent?.trim())
  })""")
  print('VIDEO_PREVIEW',json.dumps(data,ensure_ascii=False))
  page.screenshot(path=str(out/'visible_live_t2v_preview.png'),timeout=15000)
  page.keyboard.press('Escape')
 b.close()
