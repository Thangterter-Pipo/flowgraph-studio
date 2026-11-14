from pathlib import Path
import re,subprocess
s=Path('evidence/DIRECTOR_AUTONOMOUS_QC_REGRESSION_20261114.log').read_text(encoding='utf-8',errors='replace')
s=re.sub(r'\x1b\[[0-9;]*m','',s)
print('\n'.join(x for x in s.splitlines() if 'Test Files ' in x or 'Tests ' in x or 'Duration ' in x)[-2000:])
r=subprocess.run(['git','diff','--check'],capture_output=True,text=True)
print('DIFF_CHECK',r.returncode,r.stderr[:800])
print('DIST_QC',[(p.name,all(x in p.read_text(encoding='utf-8',errors='replace') for x in ['run_autonomous_qc','plan_selective_repair','apply_selective_repair'])) for p in Path('dist/assets').glob('FloatingCopilotDock-*.js')])
