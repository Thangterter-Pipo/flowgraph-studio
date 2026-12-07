from pathlib import Path
import shutil,datetime
p=Path('src/ui/studio/FloatingCopilotDock.tsx')
backup=Path('evidence')/('approval_scope_fix_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))/p
backup.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,backup)
s=p.read_text(encoding='utf-8')
a=s.index("    if (request.kind === 'destructive') {",s.index('  const handleApproveApproval ='))
z=s.index('\n  };',a)
s=s[:a]+"""    // Approval is a decision receipt, not execution. The awaiting tool owns
    // graph mutation or one-time dispatch after revalidating its bound plan/mode.
    setAgentStatus('running');
    setFeedback(request.kind === 'destructive'
      ? 'Đã xác nhận. Đang cập nhật canvas và lưu mốc hoàn tác...'
      : request.kind === 'repair'
        ? 'Đã duyệt sửa prompt. Chưa render.'
        : 'Đã duyệt render. AI Director sẽ thực thi đúng chế độ đã xác nhận.');"""+s[z:]
p.write_text(s,encoding='utf-8')
print(backup)
