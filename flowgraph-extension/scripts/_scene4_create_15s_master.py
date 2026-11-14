from pathlib import Path
import subprocess,json,hashlib,shutil
manifest=json.loads(Path('evidence/scene4_original_sources_manifest.json').read_text(encoding='utf-8'))
out=Path('evidence/everyday_chaos_4_scenes_15s_720x1280_24fps.mp4').resolve()
filters=[]
for i,item in enumerate(manifest):
 t=int(item['target'])
 filters.append(f'[{i}:v]trim=start=0:duration={t},setpts=PTS-STARTPTS,fps=24,format=yuv420p[v{i}]')
 filters.append(f'[{i}:a]atrim=start=0:duration={t},asetpts=PTS-STARTPTS,aresample=48000,apad=pad_dur={t},atrim=duration={t}[a{i}]')
filters.append(''.join(f'[v{i}][a{i}]' for i in range(4))+'concat=n=4:v=1:a=1[v][a]')
args=['ffmpeg','-hide_banner','-nostdin','-y']
for item in manifest:args+=['-i',item['path']]
args+=['-filter_complex',';'.join(filters),'-map','[v]','-map','[a]','-c:v','libx264','-preset','medium','-crf','19','-pix_fmt','yuv420p','-r','24','-fps_mode','cfr','-frames:v','360','-c:a','aac','-b:a','192k','-movflags','+faststart','-t','15',str(out)]
r=subprocess.run(args,capture_output=True,text=True)
if r.returncode:raise RuntimeError('FFmpeg failed: '+r.stderr[-3500:])
meta=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames','-show_entries','format=duration,size:stream=codec_type,codec_name,width,height,avg_frame_rate,nb_read_frames','-of','json',str(out)],text=True))
v=next(x for x in meta['streams'] if x['codec_type']=='video')
assert int(v['nb_read_frames'])==360,(v,meta)
assert abs(float(meta['format']['duration'])-15)<0.07,meta['format']['duration']
target=Path.home()/'Downloads'/'Everyday Chaos - Not Spicy At All - 15s.mp4'
shutil.copy2(out,target)
sha=hashlib.file_digest(out.open('rb'),'sha256').hexdigest()
print(json.dumps({'output':str(out),'userDownload':str(target),'duration':meta['format']['duration'],'frames':v['nb_read_frames'],'resolution':f"{v['width']}x{v['height']}",'fps':v['avg_frame_rate'],'streams':[(x['codec_type'],x['codec_name']) for x in meta['streams']],'bytes':out.stat().st_size,'sha256':sha},ensure_ascii=False,indent=2))
