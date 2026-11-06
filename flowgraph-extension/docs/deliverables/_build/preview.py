import sys, os, subprocess, fitz
src=os.path.abspath(sys.argv[1]); outdir=os.path.join(os.environ['TEMP'],'fg_prev'); os.makedirs(outdir,exist_ok=True)
pdf=os.path.join(outdir,os.path.splitext(os.path.basename(src))[0]+'.pdf')
ps=f"$w=New-Object -ComObject Word.Application;$w.Visible=$false;$w.DisplayAlerts=0;$d=$w.Documents.Open('{src}',$false,$false);foreach($t in $d.TablesOfContents){{$t.Update()}};$d.Save();$d.ExportAsFixedFormat('{pdf}',17);$d.Close(0);$w.Quit()"
subprocess.run(['powershell','-NoProfile','-Command',ps],check=True)
doc=fitz.open(pdf); print('pages',doc.page_count)
pages=[int(x) for x in sys.argv[2].split(',')] if len(sys.argv)>2 else range(doc.page_count)
for i in pages:
    if i>=doc.page_count: continue
    pix=doc[i].get_pixmap(dpi=60); pix.save(os.path.join(outdir,f'p{i:02d}.png'))
# contact sheet
from PIL import Image
ims=[Image.open(os.path.join(outdir,f'p{i:02d}.png')) for i in pages if i<doc.page_count]
cols=4; w,h=ims[0].size; rows=(len(ims)+cols-1)//cols
sheet=Image.new('RGB',(cols*w,rows*h),'white')
for k,im in enumerate(ims): sheet.paste(im,((k%cols)*w,(k//cols)*h))
sheet.save(os.path.join(outdir,'sheet.png')); print(os.path.join(outdir,'sheet.png'))
