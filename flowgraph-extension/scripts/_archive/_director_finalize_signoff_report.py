import pathlib,json,datetime,shutil,re
p=pathlib.Path('evidence')
report=p/'DIRECTOR_SCENE3_E2E_FINAL_REPORT.json'
previous=p/'DIRECTOR_SCENE3_E2E_PRE_SIGNOFF_REPORT.json'
if not previous.exists(): shutil.copy2(report,previous)
d=json.loads(previous.read_text(encoding='utf-8'))
m=json.loads((p/'DIRECTOR_SIGNOFF_MASTER_TECHNICAL.json').read_text(encoding='utf-8'))
trace=[json.loads(x) for x in (p/'DIRECTOR_COMPLETION_LIVE_TRACE.jsonl').read_text(encoding='utf-8').splitlines() if x.strip()]
row=next(t for t in reversed(trace) if any(x.get('tool')=='download_master' and x.get('result',{}).get('downloadId')==250 and x.get('result',{}).get('sha256')==m['sha256'] for x in t.get('trace',[])))
steps=row['trace']
receipts={x['tool']:x['result'] for x in steps if x.get('type')=='tool_result' and x.get('result',{}).get('success') is True}
for name in ['authorize_master_signoff','prepare_master','verify_master','download_master']: assert name in receipts
assert receipts['authorize_master_signoff']['status']=='SIGN_OFF_OVERRIDE'
assert receipts['verify_master']['receipt']['sha256']==m['sha256']==receipts['download_master']['sha256']
assert receipts['download_master']['bytes']==m['bytes'] and m['externalLoudnessPass']
assert pathlib.Path(m['path']).is_file()
log=p/'DIRECTOR_MASTER_SIGNOFF_STABILIZED_REGRESSION.log'
raw=re.sub(r'\x1b\[[0-9;]*m','',log.read_text(encoding='utf-8',errors='replace')) if log.exists() else ''
tests=re.findall(r'Tests\s+(\d+) passed\s+\((\d+)\)',raw)
files=re.findall(r'Test Files\s+(\d+) passed\s+\((\d+)\)',raw)
reg={'priorFullRegression':'2549/2549','priorFullRegressionLog':'DIRECTOR_MASTER_SIGNOFF_REGRESSION.log','previousExactSourceRun':{'passed':2548,'total':2549,'failedTest':'DirectorMediaUploadUi.test.tsx: history persistence timing','log':'DIRECTOR_MASTER_SIGNOFF_FINAL_REGRESSION.log'},'testOnlyCorrection':'wait for actual persisted chat and preview cleanup without weakening privacy assertions; focused 13/13 PASS','finalSourceLog':log.name,'finalSourceResult':'PENDING'}
if tests and files and tests[-1][0]==tests[-1][1] and files[-1][0]==files[-1][1]:
 reg.update(finalSourceResult='PASS',testsPassed=int(tests[-1][0]),testsTotal=int(tests[-1][1]),filesPassed=int(files[-1][0]),filesTotal=int(files[-1][1]))
d.update(at=datetime.datetime.now().astimezone().isoformat(),status='E2E_DELIVERY_PASS_SIGN_OFF_OVERRIDE',qualityDisposition='SIGN_OFF_OVERRIDE',visualQC='NOT_CLEARED',fullyAutonomousFromOriginalPrompt=False,creditsAfterSignoffDisplayed=877,signoffAdditionalDisplayedCreditDelta=0,master={'prepared':True,'verified':True,'downloaded':True,'technical':m,'receipts':{k:receipts[k] for k in ['authorize_master_signoff','prepare_master','verify_master','download_master']},'traceAt':row['at'],'execution':'explicit user sign-off sent through real Chat UI; deterministic engine delivery; no Generate'},regression=reg,limitations=['Visual QC verdicts preserved; no claim of visual acceptance or complete motion/continuity review.','Scene 3 repaired using explicit CDP Continue UI in prior turn; this delivery uses the autonomous sign-off branch, not a single original fully autonomous run.','Earlier approval-handler regression caused one unintended Scene 1 render; restored prior graph but credit could not be refunded.','No external platform publication performed.'])
report.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'report':str(report),'status':d['status'],'regression':reg,'traceAt':row['at']},ensure_ascii=False))