from pathlib import Path
p=Path('scripts/_director_selective_preview_qa.mjs')
s=p.read_text(encoding='utf-8')
s=s.replace("const b=document.querySelector('.director-selective-preview-button');","const b=[...document.querySelectorAll('.director-qc-shot')].find(x=>x.querySelector('.director-bible-meta')?.textContent.trim()==='t2v · 6')?.querySelector('.director-selective-preview-button');")
Path('scripts/_director_scene3_compressed_plan_qa.mjs').write_text(s,encoding='utf-8')
