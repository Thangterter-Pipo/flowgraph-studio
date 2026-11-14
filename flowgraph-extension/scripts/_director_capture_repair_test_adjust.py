from pathlib import Path
p=Path('src/background/service-worker.ts')
s=p.read_text(encoding='utf-8')
a=s.index('          // If the original-resolution menu is still open and no MP4 was')
z=s.index('          // Never click twice after an accepted action;',a)
s=s[:a]+s[z:]
p.write_text(s,encoding='utf-8')
p=Path('tests/unit/DirectorAutonomousQc.test.ts')
s=p.read_text(encoding='utf-8')
a="expect(()=>planSelectiveRepair(s,'v1',[{...r,verdict:'needs_review'}])).toThrow('REPAIR_REVIEW_NOT_CONFIRMED');"
b="""expect(planSelectiveRepair(s,'v1',[{...r,verdict:'needs_review'}]).confirmed).toBe(true);
  expect(()=>planSelectiveRepair(s,'v1',[{...r,verdict:'needs_review',findings:[{...r.findings[0],observation:'Cannot confirm the correct object.'}]}])).toThrow('REPAIR_REVIEW_NOT_CONFIRMED');
  expect(planSelectiveRepair(s,'v1',[r],null as unknown as string).canContinueSelectively).toBe(true);"""
assert s.count(a)==1;s=s.replace(a,b)
# Use distinct long clauses for unknown long prompt rather than repeated text now deduplicated.
s=s.replace("'Keep the original lighting and scene. '.repeat(32)","Array.from({length:32},(_,i)=>'Keep original lighting and scene detail '+i+'. ').join('')")
p.write_text(s,encoding='utf-8')
