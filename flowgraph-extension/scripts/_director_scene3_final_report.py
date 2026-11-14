import json,pathlib,datetime
p=pathlib.Path('evidence')
def jsonl(name):
 return [json.loads(x) for x in (p/name).read_text(encoding='utf-8').splitlines() if x.strip()]
plan=json.loads((p/'DIRECTOR_SCENE3_ISOLATION_PREFLIGHT.json').read_text(encoding='utf-8'))
run=jsonl('DIRECTOR_SCENE3_ISOLATED_RENDER.jsonl')[-1]
trace=jsonl('DIRECTOR_COMPLETION_LIVE_TRACE.jsonl')
recent=[t for t in trace if t.get('at','') >= '2026-11-14T12:19:08']
steps=next(t['trace'] for t in reversed(recent) if any(x.get('tool')=='get_quality_action_plan' and x.get('result',{}).get('sampleGate')=='NOT_CLEARED' for x in t.get('trace',[])))
gate=[x['result'] for x in steps if x.get('tool')=='get_quality_action_plan' and x.get('type')=='tool_result'][-1]
qc=[x['result'] for x in steps if x.get('tool')=='run_autonomous_qc' and x.get('type')=='tool_result'][-1]
clip=json.loads((p/'DIRECTOR_SCENE3_NEW_CLIP_TECHNICAL.json').read_text(encoding='utf-8'))
assert plan['paid']==['6'] and run['preserved'] and not run['active']
assert gate['sampleGate']=='NOT_CLEARED' and qc['reviewedCount']==2
out={'at':datetime.datetime.now().astimezone().isoformat(),'status':'BLOCKED_QUALITY_NOT_CLEARED','repair_render':'PASS','execution':'actual CDP Continue UI, not autonomous agent render dispatch','ledger':'original applied entry retained; exact approved 1107-char prompt restored via input','paidNodes':plan['paid'],'creditsBeforeDisplayed':889,'creditsAfterDisplayed':877,'displayedCreditDelta':12,'newScene6':next(n for n in run['nodes'] if n['id']=='6'),'newStitch':next(n for n in run['nodes'] if n['id']=='9'),'protectedMediaPreserved':run['preserved'],'quality':gate,'freshQc':qc,'clipTechnical':clip,'master':{'prepared':False,'verified':False,'downloaded':False,'reason':'all four scenes not acceptable; no additional paid authorization'},'traceFile':'DIRECTOR_COMPLETION_LIVE_TRACE.jsonl','renderFile':'DIRECTOR_SCENE3_ISOLATED_RENDER.jsonl'}
(p/'DIRECTOR_SCENE3_E2E_FINAL_REPORT.json').write_text(json.dumps(out,indent=2,ensure_ascii=False),encoding='utf-8')
print(json.dumps({'saved':str(p/'DIRECTOR_SCENE3_E2E_FINAL_REPORT.json'),'status':out['status'],'gate':gate['sampleGate'],'qc':qc},ensure_ascii=False))
