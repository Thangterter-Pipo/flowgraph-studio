#!/usr/bin/env python3
"""Non-delivery fixture: ensure real FFmpeg decodes voice-driven sidechain mix."""
from __future__ import annotations
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from film_master import build_audio_mix

def run(argv):
    proc=subprocess.run(argv,capture_output=True,text=True,timeout=90,check=False)
    if proc.returncode:
        raise RuntimeError(proc.stderr[-1700:])
    return proc

def main():
    with tempfile.TemporaryDirectory(prefix="flowgraph-audio-qc-") as folder:
        root=Path(folder)
        effect, voice, music=(root/v for v in ("effects.wav","voice.wav","music.wav"))
        for path,frequency,length in ((effect,220,3),(voice,480,1.3),(music,130,3)):
            run(["ffmpeg","-hide_banner","-nostdin","-loglevel","error","-f","lavfi",
                 "-i",f"sine=frequency={frequency}:sample_rate=48000:duration={length}",
                 "-c:a","pcm_s16le",str(path)])
        filters, optional=build_audio_mix(1,3.0,voice,music)
        destination=root/"smoke_mix.wav"
        argv=["ffmpeg","-hide_banner","-nostdin","-loglevel","error","-i",str(effect)]
        argv+=optional
        argv+=["-filter_complex","[0:a]anull[acat];"+";".join(filters),
               "-map","[aout]","-c:a","pcm_s16le",str(destination)]
        run(argv)
        metadata=json.loads(run(["ffprobe","-v","error","-show_entries",
            "format=duration:stream=codec_type,sample_rate,channels","-of","json",str(destination)]).stdout)
        seconds=float(metadata["format"]["duration"])
        if not 2.95<=seconds<=3.05:
            raise RuntimeError(f"Voice/mix truncation detected: {seconds:.3f}s")
        if not any(x.get("codec_type")=="audio" for x in metadata["streams"]):
            raise RuntimeError("Missing decoded audio stream")
        print(json.dumps({"status":"PASS","fixture":"synthesized 3s test tones ONLY",
            "duration":seconds,"noGenerativeProvider":True,
            "graphIncludesDucking":sum("sidechaincompress" in x for x in filters)==2,
            "channels":metadata["streams"][0].get("channels")},indent=2))
        return 0

if __name__=="__main__":
    try: raise SystemExit(main())
    except (RuntimeError,subprocess.TimeoutExpired) as exc:
        print("AUDIO_MIX_QA_FAILED",str(exc),file=sys.stderr)
        raise SystemExit(2)
