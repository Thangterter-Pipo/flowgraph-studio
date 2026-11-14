import pathlib,subprocess,re,json,hashlib,datetime
base=pathlib.Path('evidence')
p=pathlib.Path(r'C:\Users\thang\Downloads\FlowGraph-master-signoff-review.webm')
assert p.is_file()
expected='a601372c67790b891ca657de453496ed1a005daca1ac627abb1cf1da274052c4'
h=hashlib.sha256(p.read_bytes()).hexdigest()
assert h==expected,(h,expected)
probe=subprocess.run(['ffprobe','-v','error','-show_format','-show_streams','-of','json',str(p)],check=True,capture_output=True,text=True)
m=json.loads(probe.stdout)
r=subprocess.run(['ffmpeg','-hide_banner','-nostats','-i',str(p),'-vn','-af','ebur128=peak=true','-f','null','-'],check=True,capture_output=True,text=True)
s=r.stderr.rsplit('Summary:',1)[-1]
i=float(re.search(r'I:\s*(-?[\d.]+)\s*LUFS',s).group(1))
tp=float(re.search(r'Peak:\s*(-?[\d.]+)\s*dBFS',s).group(1))
v=next(x for x in m['streams'] if x['codec_type']=='video')
a=next(x for x in m['streams'] if x['codec_type']=='audio')
out={'path':str(p),'bytes':p.stat().st_size,'sha256':h,'hashMatchesDirector':True,'downloadId':250,'durationSeconds':float(m['format']['duration']),'width':v['width'],'height':v['height'],'fps':v['r_frame_rate'],'videoCodec':v['codec_name'],'audioCodec':a['codec_name'],'audioChannels':a['channels'],'sampleRate':a['sample_rate'],'integratedLufs':i,'truePeakDbtp':tp,'externalLoudnessPass':abs(i+14)<=0.5 and tp<=-1,'modifiedAt':datetime.datetime.fromtimestamp(p.stat().st_mtime).astimezone().isoformat(),'qualityDisposition':'SIGN_OFF_OVERRIDE','visualQC':'NOT_CLEARED'}
(base/'DIRECTOR_SIGNOFF_MASTER_TECHNICAL.json').write_text(json.dumps(out,indent=2),encoding='utf-8')
(base/'DIRECTOR_SIGNOFF_MASTER_FFMPEG.log').write_text(r.stderr,encoding='utf-8')
(base/'DIRECTOR_SIGNOFF_MASTER_FFPROBE.json').write_text(probe.stdout,encoding='utf-8')
print(json.dumps(out))