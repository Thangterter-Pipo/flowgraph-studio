import json
d=json.load(open('evidence/DIRECTOR_SCENE3_RECOVERY_SNAPSHOTS.json',encoding='utf-8'))
for k,g in [('post_bug',d['current']),('pre_edit',d['candidates'][0]['last'])]:
 print(k,[(x['id'],len(x['data']['config'].get('prompt','')),x['data']['status']) for x in g['nodes']])
 print(next(x['data']['config']['prompt'] for x in g['nodes'] if x['id']=='5'))
