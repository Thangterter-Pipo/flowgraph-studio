import os
from PIL import Image, ImageDraw, ImageFont
S=r'E:\Flow_veo\docs\ui-audit-screenshots'
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'screens')
f14=ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf',14); f17=ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf',17)
for name in ('04-templates-modal.png','05-settings-modal.png'):
    im=Image.open(os.path.join(S,name)).convert('RGB'); d=ImageDraw.Draw(im)
    bg=im.getpixel((1262,18)); d.rectangle([1248,18,1490,42],fill=bg)
    d.text((1276,21),'account@example.com',fill=(170,175,185),font=f14)
    if name.startswith('05'):
        bg=im.getpixel((735,480)); d.rectangle([732,476,1490,512],fill=bg)
        d.text((740,482),'https://<ai-gateway-host>/v1',fill=(220,222,228),font=f17)
    im.save(os.path.join(OUT,name)); print('ok',name)
