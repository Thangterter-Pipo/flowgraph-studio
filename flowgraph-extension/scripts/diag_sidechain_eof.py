import tempfile,subprocess,json
from pathlib import Path
def call(cmd):
 p=subprocess.run(cmd,capture_output=True,text=True,timeout=60)
 if p.returncode:print('ERR',p.stderr[-450:])
 return p
with tempfile.TemporaryDirectory() as d:
 root=Path(d);files=[]
 for f,dur in [(220,3),(480,1.3),(130,3)]:
  path=root/f"{f}.wav"
  call(['ffmpeg','-hide_banner','-v','error','-f','lavfi','-i',f'sine=frequency={f}:sample_rate=48000:duration={dur}','-c:a','pcm_s16le',str(path)])
  files.append(str(path))
 prefix="[0:a]aformat=sample_rates=48000:channel_layouts=stereo[fx];[1:a]atrim=0:duration=3,asetpts=PTS-STARTPTS,apad,atrim=0:duration=3,aresample=48000,aformat=channel_layouts=stereo,volume=1[vo];"
 filters=[
  prefix+"[vo]anull[out]",
  prefix+"[fx][vo]sidechaincompress=threshold=0.035:ratio=3:attack=20:release=350[out]",
  prefix+"[fx][vo]sidechaincompress=threshold=0.035:ratio=3:attack=20:release=350,apad,atrim=0:duration=3[out]"
 ]
 for i,graph in enumerate(filters):
  path=root/f'mix{i}.wav'
  args=['ffmpeg','-hide_banner','-loglevel','error','-i',files[0],'-i',files[1],'-filter_complex',graph,'-map','[out]','-c:a','pcm_s16le',str(path)]
  proc=call(args)
  meta=call(['ffprobe','-v','error','-show_entries','format=duration','-of','json',str(path)])
  sec=json.loads(meta.stdout or '{}').get('format',{}).get('duration')
  print(json.dumps({'case':i,'ret':proc.returncode,'dur':sec}))
