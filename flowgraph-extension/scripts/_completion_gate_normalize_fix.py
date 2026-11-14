from pathlib import Path
p=Path('src/agent/CompletionGate.ts')
s=p.read_text(encoding='utf-8').replace(r'[\\u0300-\\u036f]',r'[\u0300-\u036f]')
s=s.replace("const negative=/khong (?:can |duoc )?(?:xuat|tai|download|render|qc)|only plan|chi lap phuong an/.test(t);","const negative=/^(?:khong (?:can |duoc )?(?:xuat|tai|download|render|qc)|only plan|chi lap phuong an)/.test(t);")
p.write_text(s,encoding='utf-8')
