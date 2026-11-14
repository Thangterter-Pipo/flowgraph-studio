from pathlib import Path
import difflib,subprocess
p=Path('src/background/service-worker.ts');q=Path('evidence/qc_exact_navigation_backup_20261114_143605.ts')
a=q.read_text(encoding='utf-8');z=p.read_text(encoding='utf-8')
diff=list(difflib.unified_diff(a.splitlines(),z.splitlines(),n=1))
print('\n'.join(diff)[:11000])
print('backup_exists',q.exists(),'diff_lines',len(diff))
r=subprocess.run(['git','diff','--check'],capture_output=True,text=True)
print('git_diff_check',r.returncode,r.stderr[:400])
