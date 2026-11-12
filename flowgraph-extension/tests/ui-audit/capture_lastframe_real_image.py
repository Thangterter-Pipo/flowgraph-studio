from playwright.sync_api import sync_playwright
from pathlib import Path
import base64,json
out=Path('E:/Flow_veo/evidence/ui_audit')
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
 page=next(x for ctx in b.contexts for x in ctx.pages if x.url.startswith('chrome-extension://') and 'studio.html' in x.url)
 img=page.locator('.react-flow__node[data-id="lastframe-preview"] img')
 if not img.count():raise RuntimeError('LastFrame preview missing')
 metadata=img.evaluate("(e)=>({complete:e.complete,width:e.naturalWidth,height:e.naturalHeight})")
 blob=img.evaluate("""async(e)=>{
  const r=await fetch(e.src); if(!r.ok)throw Error('Image fetch failed '+r.status);
  const b=await r.blob();
  return await new Promise((yes,no)=>{
   const f=new FileReader();f.onload=()=>yes({data:f.result,mime:b.type,size:b.size});f.onerror=()=>no(f.error);
   f.readAsDataURL(b);
  });
 }""")
 suffix='.jpg' if 'jpeg' in blob['mime'] else '.png' if 'png' in blob['mime'] else '.bin'
 file=out/('real_studio_video_last_frame'+suffix)
 file.write_bytes(base64.b64decode(blob['data'].split(',',1)[1]))
 clicked=False
 button=page.locator('.react-flow__node[data-id="lastframe-download"]').get_by_role('button',name='Tải xuống')
 if button.count():
  button.click(timeout=4000)
  clicked=True
 page.get_by_role('button',name='Lưu',exact=True).click()
 page.screenshot(path=str(out/'visible_lastframe_success.png'),timeout=12000)
 print('LASTFRAME_REAL',json.dumps({'image':metadata,'mime':blob['mime'],'bytes':file.stat().st_size,'path':str(file),'downloadButtonClicked':clicked,'nodes':page.locator('.react-flow__node').count(),'edges':page.locator('.react-flow__edge').count()},ensure_ascii=False))
 b.close()
