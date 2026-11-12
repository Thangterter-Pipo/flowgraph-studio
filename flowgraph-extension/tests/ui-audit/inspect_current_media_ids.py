from playwright.sync_api import sync_playwright
import json,re
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 d=page.evaluate("""() => ({
 media:[...document.querySelectorAll('.react-flow__node video,.react-flow__node img')].map(v=>({node:v.closest('.react-flow__node')?.getAttribute('data-id'),type:v.tagName,pathname:(()=>{try{return new URL(v.currentSrc||v.src).pathname}catch{return ''}})()})),
 savedKeys:Object.keys(localStorage).filter(k=>/workflow|canvas|studio/i.test(k)).slice(0,15)
 })""")
 print('CURRENT_MEDIA',json.dumps(d,ensure_ascii=False))
 b.close()
