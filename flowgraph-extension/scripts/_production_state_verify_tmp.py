from pathlib import Path
import re, subprocess, json, urllib.request
s=Path('evidence/DIRECTOR_PRODUCTION_MEMORY_REGRESSION_20261114.log').read_text(encoding='utf-8',errors='replace')
s=re.sub(r'\x1b\[[0-9;]*m','',s)
print('\n'.join(x for x in s.splitlines() if 'Test Files ' in x or 'Tests ' in x or 'Duration ' in x)[-2000:])
r=subprocess.run(['git','diff','--check'],capture_output=True,text=True)
print('DIFF_CHECK',r.returncode,r.stdout[:1000],r.stderr[:1000])
print('DIST_VERIFIED',any('get_production_state' in p.read_text(encoding='utf-8',errors='replace') for p in Path('dist/assets').glob('FloatingCopilotDock-*.js')))
try:
 data=json.load(urllib.request.urlopen('http://127.0.0.1:9222/json/list',timeout=4))
 print('CHROME',json.dumps([{'type':x.get('type'),'studio':'studio.html' in x.get('url',''),'flow':'flow.google.com' in x.get('url','')} for x in data if x.get('type') in ('page','service_worker')]))
except Exception as e:print('CDP_UNAVAILABLE',type(e).__name__)
