import hashlib,json,subprocess,re,pathlib
p=pathlib.Path(r'C:\Users\thang\Downloads\Man_drinking_water_at_table_d4efe458 (1).mp4')
assert p.is_file() and p.stat().st_size==2175336
probe=subprocess.run(['ffprobe','-v','error','-show_format','-show_streams','-of','json',str(p)],capture_output=True,text=True,check=True)
m=json.loads(probe.stdout)
meter=subprocess.run(['ffmpeg','-hide_banner','-nostats','-i',str(p),'-vn','-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True,check=True)
summary=meter.stderr.rsplit('Summary:',1)[-1]
i=re.search(r'I:\s*(-?[\d.]+)\s*LUFS',summary)
tp=re.search(r'Peak:\s*(-?[\d.]+)\s*dBFS',summary)
v=next(s for s in m['streams'] if s['codec_type']=='video')
a=next((s for s in m['streams'] if s['codec_type']=='audio'),None)
out={'artifactKind':'scene3_provider_clip_NOT_MASTER','path':str(p),'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'durationSeconds':float(m['format']['duration']),'width':v['width'],'height':v['height'],'videoCodec':v['codec_name'],'audioCodec':a['codec_name'] if a else None,'integratedLufs':float(i.group(1)) if i else None,'truePeakDbtp':float(tp.group(1)) if tp else None,'ebur128Summary':summary.strip()}
pathlib.Path('evidence/DIRECTOR_SCENE3_NEW_CLIP_TECHNICAL.json').write_text(json.dumps(out,indent=2),encoding='utf-8')
print(json.dumps(out))
