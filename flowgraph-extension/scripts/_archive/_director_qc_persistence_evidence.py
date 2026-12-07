from pathlib import Path
import json,hashlib,subprocess,difflib,re
root=Path('.'); evidence=Path('evidence')
old=evidence/'DIRECTOR_QC_4_SCENES_LIVE_20261114.json'
v=json.loads(old.read_text(encoding='utf-8'))
print('HISTORICAL_LIVE_EVIDENCE',json.dumps({'projectId':v['projectId'],'uiStatus':v.get('uiStatus'),'sourceNodes':v['sourceNodes'],'reviews':[{'nodeId':r['nodeId'],'mediaId':r['mediaId'],'verdict':r['verdict'],'frames':r['frameCount'],'summary':r['summary'],'checkedAt':r['checkedAt']} for r in v['reviews']]},ensure_ascii=False))
master=Path(r'C:\Users\thang\Downloads\FlowGraph-master-live-qa (1).webm')
if master.is_file():
 h=hashlib.sha256(master.read_bytes()).hexdigest()
 p=subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate,sample_rate,channels:format=duration,size','-of','json',str(master)],capture_output=True,text=True,encoding='utf-8')
 q=subprocess.run(['ffmpeg','-hide_banner','-nostats','-i',str(master),'-vn','-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True,encoding='utf-8',errors='replace')
 summary=q.stderr[q.stderr.rfind('Summary:'):]
 report={'source':'previous live browser export, independently rechecked now','filename':str(master),'sha256':h,'shaMatchesHistorical':h=='14229fcc9db3402f4d8ae708e80bee868436ddf70f00baa315b2a065fe5df722','bytes':master.stat().st_size,'ffprobe':json.loads(p.stdout) if p.returncode==0 else None,'ebur128Summary':summary,'ffmpegExit':q.returncode}
 (evidence/'DIRECTOR_MASTER_DISK_RECHECK_20261114.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
 print('MASTER_DISK_RECHECK',json.dumps(report))
else: print('MASTER_MISSING')
backup=evidence/'qc_persistence_backup_20261114_163817'
diff=''
for name in ['src/agent/visionQcEvidence.ts','src/agent/evaluation/AutonomousVisualQc.ts']:
 before=(backup/name).read_text(encoding='utf-8').splitlines(keepends=True)
 after=Path(name).read_text(encoding='utf-8').splitlines(keepends=True)
 diff+=''.join(difflib.unified_diff(before,after,fromfile='a/'+name,tofile='b/'+name))
(evidence/'DIRECTOR_QC_PERSISTENCE_SOURCE.diff').write_text(diff,encoding='utf-8')
print('CURRENT_DIFF\n'+diff)
