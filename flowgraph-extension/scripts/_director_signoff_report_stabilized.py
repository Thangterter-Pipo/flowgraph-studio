from pathlib import Path
p=Path('scripts/_director_finalize_signoff_report.py')
s=p.read_text(encoding='utf-8')
a="log=p/'DIRECTOR_MASTER_SIGNOFF_FINAL_REGRESSION.log'"
assert s.count(a)==1
s=s.replace(a,"log=p/'DIRECTOR_MASTER_SIGNOFF_STABILIZED_REGRESSION.log'")
a="'finalSourceLog':log.name,'finalSourceResult':'PENDING'"
assert s.count(a)==1
s=s.replace(a,"'previousExactSourceRun':{'passed':2548,'total':2549,'failedTest':'DirectorMediaUploadUi.test.tsx: history persistence timing','log':'DIRECTOR_MASTER_SIGNOFF_FINAL_REGRESSION.log'},'testOnlyCorrection':'wait for actual persisted chat and preview cleanup without weakening privacy assertions; focused 13/13 PASS','finalSourceLog':log.name,'finalSourceResult':'PENDING'")
a="fullyAutonomousFromOriginalPrompt=False,master="
assert s.count(a)==1
s=s.replace(a,"fullyAutonomousFromOriginalPrompt=False,creditsAfterSignoffDisplayed=877,signoffAdditionalDisplayedCreditDelta=0,master=")
p.write_text(s,encoding='utf-8')
