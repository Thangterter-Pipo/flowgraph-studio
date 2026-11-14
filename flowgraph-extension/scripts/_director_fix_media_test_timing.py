from pathlib import Path
import shutil,datetime
p=Path('tests/unit/DirectorMediaUploadUi.test.tsx')
s=p.read_text(encoding='utf-8')
old="""   const transcript=localStorage.getItem('flowgraph.director.chat.v1.multimodal-ui-smoke-project')||'';
   expect(transcript).toContain('car.png');
   expect(transcript).not.toContain('data:image');
   expect(transcript).not.toContain('/9j/2Q==');
   expect(URL.revokeObjectURL).toHaveBeenCalled();"""
new="""   // The gateway mock can receive the request before the React effect
   // persists history and releases the temporary preview. Wait for those
   // observable completion conditions without weakening the privacy checks.
   await waitFor(()=>{
     const transcript=localStorage.getItem('flowgraph.director.chat.v1.multimodal-ui-smoke-project')||'';
     expect(transcript).toContain('car.png');
     expect(transcript).toContain('Đã nhận hình ảnh thực tế.');
     expect(transcript).not.toContain('data:image');
     expect(transcript).not.toContain('/9j/2Q==');
     expect(URL.revokeObjectURL).toHaveBeenCalled();
   });"""
assert s.count(old)==1
backup=Path('evidence')/('media_upload_test_timing_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S'))/p
backup.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,backup)
p.write_text(s.replace(old,new),encoding='utf-8')
print(backup)
