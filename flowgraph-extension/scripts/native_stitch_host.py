"""Chrome native messaging host. No arbitrary command, path, URL or shell input."""
import sys, struct, json, base64, tempfile, pathlib, subprocess, hashlib, fractions, math, os
MAX=128*1024*1024
def read():
    h=sys.stdin.buffer.read(4)
    if not h:return None
    n=struct.unpack('<I',h)[0]
    if not 0<n<=1024*1024:raise ValueError('message size')
    raw=sys.stdin.buffer.read(n)
    if len(raw)!=n:raise ValueError('truncated message')
    return json.loads(raw)
def send(x):
    b=json.dumps(x,separators=(',',':')).encode()
    sys.stdout.buffer.write(struct.pack('<I',len(b))+b);sys.stdout.buffer.flush()
def run(args,timeout=90):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout
def probe(path):
    p=json.loads(run(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)]))
    v=[s for s in p['streams'] if s['codec_type']=='video']
    a=[s for s in p['streams'] if s['codec_type']=='audio']
    if len(v)!=1 or len(a)!=1:raise ValueError('expected one video and audio stream')
    v=v[0];a=a[0];d=float(p['format']['duration'])
    fps=float(fractions.Fraction(v['r_frame_rate']))
    if not math.isfinite(d) or not 0<d<=180:raise ValueError('duration')
    return d,v,a,fps
def decode(path):run(['ffmpeg','-nostdin','-v','error','-xerror','-i',str(path),'-f','null','-'],120)
def main():
    start=read()
    if not start or start.get('op')!='start':raise ValueError('protocol')
    count=start['count'];fps=start['fps']
    if type(count)!=int or not 2<=count<=32 or fps not in (24,25,30,60):raise ValueError('config')
    with tempfile.TemporaryDirectory(prefix='flowgraph-native-stitch-') as tmp:
        root=pathlib.Path(tmp);paths=[root/f'clip_{i}.mp4' for i in range(count)]
        total=0;last=-1;send({'op':'ack'})
        while True:
            m=read()
            if m is None:return
            if m.get('op')=='render':break
            i=m.get('index')
            if m.get('op')!='chunk' or type(i)!=int or not 0<=i<count or i not in (last,last+1):raise ValueError('chunk order')
            b=base64.b64decode(m['data'],validate=True);total+=len(b)
            if not b or total>MAX:raise ValueError('input limit')
            with paths[i].open('ab') as f:f.write(b)
            last=i;send({'op':'ack'})
        if last!=count-1 or any(not p.is_file() for p in paths):raise ValueError('missing clips')
        probes=[probe(p) for p in paths];durations=[x[0] for x in probes]
        requested=start.get('clipDurationsSeconds')
        if isinstance(requested,str) and requested:requested=json.loads(requested)
        if requested not in (None,''):
            if not isinstance(requested,list) or len(requested)!=count or any(abs(float(a)-b)>.15 for a,b in zip(requested,durations)):raise ValueError('trim not supported')
        duration=sum(durations)
        if duration>180:raise ValueError('timeline cap')
        expected=start.get('expectedDurationSeconds')
        if expected not in (None,'') and abs(duration-float(expected))>max(.75,float(expected)*.015):raise ValueError('target duration')
        def shape(x):
            _,v,a,f=x
            return (v.get('codec_name'),v['width'],v['height'],v.get('pix_fmt'),v.get('time_base'),f,a.get('codec_name'),a.get('sample_rate'),a.get('channels'),a.get('time_base'))
        if any(shape(x)!=shape(probes[0]) for x in probes) or probes[0][3]!=fps or probes[0][1]['codec_name']!='h264':raise ValueError('incompatible stream copy')
        for p in paths:decode(p)
        lst=root/'concat.txt';lst.write_text(''.join("file '"+p.name+"'\n" for p in paths),encoding='ascii')
        output=root/'output.mp4'
        run(['ffmpeg','-nostdin','-y','-v','error','-f','concat','-safe','1','-i',str(lst),'-c','copy','-movflags','+faststart',str(output)],120)
        d,v,a,f=probe(output)
        if abs(d-duration)>.75 or (v['width'],v['height'])!=(probes[0][1]['width'],probes[0][1]['height']) or f!=fps or v['codec_name']!='h264':raise ValueError('output metadata')
        decode(output)
        if not 0<output.stat().st_size<=MAX:raise ValueError('output size')
        data=output.read_bytes()
        send({'op':'metadata','duration':d,'width':v['width'],'height':v['height'],'fps':f,'codec':'h264','file_size_bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'file_path':str(output)})
        for i in range(0,len(data),192*1024):send({'op':'data','data':base64.b64encode(data[i:i+192*1024]).decode()})
        send({'op':'done'})
if __name__=='__main__':
    try:main()
    except Exception:send({'op':'error','code':'NATIVE_STITCH_FAILED'})
