import os, sys
from PIL import Image, ImageDraw, ImageFont
S=r'E:\Flow_veo\docs\ui-audit-screenshots'
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'screens')
font=None
for f in (r'C:\Windows\Fonts\segoeui.ttf', r'C:\Windows\Fonts\arial.ttf'):
    if os.path.exists(f): font=ImageFont.truetype(f,14); break
def green(px): r,g,b=px[:3]; return g>150 and r<90 and b<130 and g-r>80
def find_dot(im, y0, y1, x0, x1):
    for x in range(x0,x1):
        for y in range(y0,y1):
            if green(im.getpixel((x,y))): return x,y
    return None
jobs={'01-studio-current.png':'header','02-sidepanel-current.png':'side','03-run-menu.png':'header','04-templates-modal.png':'header',
 '05-settings-modal.png':'header+url','06-media-library.png':'header','07-logs-drawer.png':'header','08-logs-history.png':'header',
 '09-logs-failed-run.png':'header','13-studio-light.png':'header','after/studio-final-run.png':'header','after/studio-genre-dock.png':'header','after/sidepanel-320.png':'side'}
for name,mode in jobs.items():
    p=os.path.join(S,name)
    if not os.path.exists(p): print('missing',name); continue
    im=Image.open(p).convert('RGB'); d=ImageDraw.Draw(im); W,H=im.size
    if 'header' in mode:
        dot=find_dot(im,15,45,int(W*0.55),int(W*0.85))
        if not dot: print('NO DOT',name); continue
        x,y=dot; bg=im.getpixel((x+12,y-12))
        d.rectangle([x+14,y-11,x+266,y+13],fill=bg)
        fg=(200,205,215) if sum(bg)<380 else (60,64,72)
        d.text((x+40,y-9),'account@example.com',fill=fg,font=font)
    if 'url' in mode:
        bg=im.getpixel((735,480)); d.rectangle([732,478,1480,510],fill=bg)
        d.text((740,484),'https://<ai-gateway-host>/v1',fill=(200,205,215),font=ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf',17) if font else None)
    if mode=='side':
        dot=find_dot(im,60,140,10,80)
        if not dot: print('NO DOT',name); continue
        x,y=dot; bg=im.getpixel((x+10,y-12))
        right=int(W*0.72)
        d.rectangle([x+12,y-11,right,y+11],fill=bg)
        d.text((x+18,y-9),'account@example.com',fill=(40,44,52) if sum(bg)>380 else (220,220,225),font=font)
    out=os.path.join(OUT,name.replace('after/','after_'))
    im.save(out); print('ok',name,dot)
