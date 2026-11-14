from pathlib import Path
import datetime,shutil
backup=Path('evidence')/('director_hide_panels_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))
p=Path('src/ui/studio/FloatingCopilotDock.tsx')
q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
s=p.read_text(encoding='utf-8')
def rep(a,b):
 global s
 assert s.count(a)==1,(a[:100],s.count(a));s=s.replace(a,b,1)
rep("import { FilmBiblePanel } from './FilmBiblePanel';\nimport { VisualQcPanel } from './VisualQcPanel';","import { MasterDeliveryPanel } from './MasterDeliveryPanel';")
rep("  BookOpen,\n  ShieldCheck,\n","")
rep("  const [showFilmBible, setShowFilmBible] = useState(false);\n  const [showVisualQc, setShowVisualQc] = useState(false);","  const [showMasterDelivery, setShowMasterDelivery] = useState(false);")
rep("    setShowFilmBible(false);\n    setShowVisualQc(false);","    setShowMasterDelivery(false);")
rep("(showFilmBible || showVisualQc)","showMasterDelivery")
a=s.index("      {showFilmBible && activeProject?.projectId && (")
z=s.index("      {/* Composer",a)
s=s[:a]+"""      {showMasterDelivery && activeProject?.projectId && (
        <section className="director-bible-panel" aria-label="Hậu kỳ và xuất master">
          <div className="director-bible-header">
            <span>Hậu kỳ và xuất master</span>
            <button type="button" aria-label="Đóng hậu kỳ" onClick={() => setShowMasterDelivery(false)}><X size={16}/></button>
          </div>
          <MasterDeliveryPanel projectId={activeProject.projectId} nodes={nodes}
            locked={isCanvasLocked || agentStatus === 'running' || agentStatus === 'awaiting_approval'} />
        </section>
      )}
"""+s[z:]
a=s.index("            {showChatOptions && activeProject?.projectId && (\n              <button type=\"button\" className=\"director-bible-trigger\"")
z=s.index("            {/* Chọn thể loại",a)
s=s[:a]+"""            {showChatOptions && activeProject?.projectId && nodes.some(n => n.data.kind === 'videoConcat' && n.data.status === 'success' && n.data.result?.projectId === activeProject.projectId) && (
              <button type="button" className="director-bible-trigger" aria-label="Hậu kỳ và xuất master"
                aria-expanded={showMasterDelivery} onClick={() => setShowMasterDelivery(value => !value)}>
                <Music size={13}/> Xuất master
              </button>
            )}
"""+s[z:]
p.write_text(s,encoding='utf-8')
p=Path('src/agent/core/SYSTEM.ts');q=backup/p;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
s=p.read_text(encoding='utf-8')
a="Visual frame inspection is a separate explicit button."
b="Film Bible and Visual QC are internal Director responsibilities, not user-facing panels. Automatically select and call the relevant tools when the user's production task requires them; never instruct the user to open these panels. Before planning or revising a film, read the current Film Bible and record only confirmed canon. For requested production quality review, including checking a completed render, decide which scenes need evidence using get_quality_action_plan, then run_autonomous_qc within its bounded budget; report findings and propose safe selective repairs. Never equate dispatch with completed render. Do not initiate paid rerenders or unapproved graph mutations."
assert s.count(a)==1;s=s.replace(a,b);p.write_text(s,encoding='utf-8')
print('Updated dock and Director core; backup:',backup)
