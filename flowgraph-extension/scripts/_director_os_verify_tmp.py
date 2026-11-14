from pathlib import Path
import re, subprocess, json
p=Path('evidence/DIRECTOR_OS_FULL_REGRESSION_20261114.log')
s=re.sub(r'\x1b\[[0-9;]*m','',p.read_text(encoding='utf-8',errors='replace'))
print('\n'.join(l for l in s.splitlines() if 'Test Files ' in l or 'Tests ' in l or 'Duration ' in l)[-1800:])
r=subprocess.run(['git','diff','--check'],capture_output=True,text=True)
print('DIFF_CHECK',r.returncode,r.stdout[:1000],r.stderr[:1000])
print('SKILLS',len(list(Path('src/agent/skills').rglob('skill.ts'))))
print('DIST_VERIFIED',Path('dist/manifest.json').is_file(),any('plan_video_workflow' in p.read_text(encoding='utf-8',errors='replace') for p in Path('dist/assets').glob('FloatingCopilotDock-*.js')))
