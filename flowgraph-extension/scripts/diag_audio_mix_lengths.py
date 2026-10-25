from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess,json
from film_master import build_audio_mix
def run(a):
 p=subprocess.run(a,capture_output=True,text=True,timeout=50)
 if p.returncode:print('ERROR',p.stderr[-900:])
 return p
with TemporaryDirectory() as td:
 root=Path(td)
 paths={}
 for name,f,d in [('fx',240,3.0),('vo',500,1.3),('music',130,3.0)]:
  dest=root/(name+'.wav')
  run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i',f'sine=frequency={f}:sample_rate=48000:duration={d}','-c:a','pcm_s16le',str(dest)])
  paths[name]=dest
 for voice,music in [(False,False),(True,False),(False,True),(True,True)]:
  fx,ins=build_audio_mix(1,3.0,paths['vo'] if voice else None,paths['music'] if music else None)
  dest=root/f'mix_{int(voice)}_{int(music)}.wav'
  command=['ffmpeg','-hide_banner','-loglevel','error','-i',str(paths['fx'])]+ins+['-filter_complex','[0:a]anull[acat];'+';'.join(fx),'-map','[aout]','-c:a','pcm_s16le',str(dest)]
  p=run(command)
  d=run(['ffprobe','-v','error','-show_entries','format=duration','-of','json',str(dest)])
  seconds=json.loads(d.stdout).get('format',{}).get('duration') if dest.exists() else 'none'
  print(json.dumps({'voice':voice,'music':music,'seconds':seconds,'command':';'.join(fx)[:120]}))
