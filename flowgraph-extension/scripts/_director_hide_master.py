from pathlib import Path
import shutil,datetime
p=Path('src/ui/studio/FloatingCopilotDock.tsx')
b=Path('evidence')/('director_hide_master_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))/p
b.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,b)
s=p.read_text(encoding='utf-8')
for a in ["import { MasterDeliveryPanel } from './MasterDeliveryPanel';\n","  const [showMasterDelivery, setShowMasterDelivery] = useState(false);\n","    setShowMasterDelivery(false);\n"," \${showMasterDelivery ? 'director-bible-open' : ''}"]:
 a=a.replace('\\$','$')
 assert s.count(a)==1,a
 s=s.replace(a,'',1)
a=s.index('      {showMasterDelivery && activeProject?.projectId && (')
z=s.index('      {/* Composer',a)
s=s[:a]+s[z:]
a=s.index("            {showChatOptions && activeProject?.projectId && nodes.some(n => n.data.kind === 'videoConcat'")
z=s.index('            {/* Chọn thể loại',a)
s=s[:a]+s[z:]
p.write_text(s,encoding='utf-8')
print('Removed master trigger and panel from Director dock; retained runtime code.')
