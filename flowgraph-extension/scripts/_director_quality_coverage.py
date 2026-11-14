from pathlib import Path
def edit(name,rs):
 p=Path(name);s=p.read_text(encoding='utf-8')
 for a,b in rs:
  assert s.count(a)==1,(name,a[:120],s.count(a));s=s.replace(a,b,1)
 p.write_text(s,encoding='utf-8')
edit('src/agent/visionQcReview.ts',[
 (" referenceFrameCount:number;\n promptFingerprint:string;"," referenceFrameCount:number;\n briefCoverage?:'complete_input'|'truncated_input'|'absent';\n promptFingerprint:string;"),
 ("  promptFingerprint:qcPromptFingerprint(shotPrompt),checkedAt:Date.now()};","  briefCoverage:!shotPrompt.trim()?'absent':shotPrompt.length>12000?'truncated_input':'complete_input',\n  promptFingerprint:qcPromptFingerprint(shotPrompt),checkedAt:Date.now()};")
])
edit('src/agent/visionQcEvidence.ts',[
 ("  &&typeof v.model==='string'","  &&(v.briefCoverage===undefined||['complete_input','truncated_input','absent'].includes(String(v.briefCoverage)))\n  &&typeof v.model==='string'")
])
edit('src/agent/evaluation/ProductionQualityGate.ts',[
 ("  const briefIncomplete=(!final&&!qcShotPrompt(n,s.nodes,s.edges).trim())||!!current?.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l));","  const briefIncomplete=!final&&(!qcShotPrompt(n,s.nodes,s.edges).trim()||current?.briefCoverage!=='complete_input'||!!current.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)));")
])
edit('src/agent/FlowGraphAgentTools.ts',[
 ("            if(review?.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)))throw Error('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');","            if(review?.briefCoverage!=='complete_input'||review.limitations.some(l=>/truncat|ends mid.sentenc|incomplete (?:brief|prompt)|brief.{0,35}(?:cut off|missing)/i.test(l)))throw Error('REPAIR_REQUIRES_FULL_BRIEF_RESCAN');")
])
edit('tests/unit/DirectorAutonomousQc.test.ts',[
 (" referenceFrameCount:0,referenceMediaIds:[],sourceFingerprint:"," referenceFrameCount:0,referenceMediaIds:[],briefCoverage:'complete_input',sourceFingerprint:"),
 ("  const complete=inspectProductionQuality(s,[r,evidence(s,'v2')]);","  expect(inspectProductionQuality(s,[{...r,briefCoverage:undefined}]).shots[0].action).toBe('RESCAN_FULL_BRIEF');\n  const complete=inspectProductionQuality(s,[r,evidence(s,'v2')]);")
])
print('Explicit brief coverage metadata applied')
