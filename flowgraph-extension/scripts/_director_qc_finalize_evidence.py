from pathlib import Path
import difflib,subprocess,shutil,json,hashlib
p=Path('src/background/service-worker.ts');q=Path('evidence/qc_exact_navigation_backup_20261114_143605.ts')
a=q.read_text(encoding='utf-8');z=p.read_text(encoding='utf-8')
d=list(difflib.unified_diff(a.splitlines(),z.splitlines(),n=1))
assert len(d)==69 and 'QC_EXACT_EDITOR_NAVIGATION_FAILED' in z and 'QC_EXACT_EDITOR_NAVIGATION_FAILED' not in a, 'Unexpected service worker changes; no restore'
shutil.copyfile(q,p)
print('Restored only unvalidated navigation experiment; source hash',hashlib.sha256(p.read_bytes()).hexdigest())
r=subprocess.run(['node','scripts/_director_qc_live_retest.mjs'],capture_output=True,text=True,encoding='utf-8',timeout=20)
assert r.returncode==0,r.stderr[:500]
v=json.loads(r.stdout)
ids={'2','4','6','8'}
expected={'2':'1bebc394-fd33-4025-932b-73f45b14bbf7','4':'405a85d4-d6d0-4b5d-a260-e4cdd02bba46','6':'a183ed17-0ed6-4125-9217-9b01e3808165','8':'91d1db01-177c-4704-a189-fd2a47f74131','9':'stitch-idb:e36cd398-9fae-4215-8c52-8993737b85ec'}
nodes=[dict(id=n['id'],kind=n['kind'],status=n['status'],mediaId=n.get('mediaId')) for n in v['nodes'] if n['id'] in expected]
reviews=[r for r in v['reviews'] if r.get('nodeId') in expected and r.get('mediaId')==expected[r['nodeId']]]
assert all(n['mediaId']==expected[n['id']] for n in nodes)
assert len(reviews)==5 and len(nodes)==5
out={'projectId':'9952965e-0f72-465c-be42-1bdf0a383bb7','uiStatus':v.get('status'),'sourceNodes':nodes,'reviews':reviews,'liveFreshNodeIds':['4','8'],'reusedNodeIds':['2','6','9'],'generateDispatched':False,'note':'Actual browser reads; sampled frames only. 2 prior source reviews reused.'}
Path('evidence/DIRECTOR_QC_4_SCENES_LIVE_20261114.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf-8')
print('4/4 + stitch stored',json.dumps([{'node':r['nodeId'],'verdict':r['verdict'],'frames':r['frameCount']} for r in reviews]))
