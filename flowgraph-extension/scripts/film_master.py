#!/usr/bin/env python3
"""Local-first professional film mastering from verified media. No provider calls."""
from __future__ import annotations
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from datetime import datetime, timezone

def cmd(argv: list[str], cwd: Path, timeout: int = 1200) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(argv, cwd=str(cwd), capture_output=True, text=True, timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError(f"{Path(argv[0]).name} failed: {result.stderr[-1300:]}")
    return result

def probe(file: Path, root: Path) -> dict:
    return json.loads(cmd(["ffprobe", "-v", "error", "-show_entries",
        "format=duration,size:stream=codec_type,codec_name,width,height,sample_rate,channels",
        "-of", "json", str(file)], root, 35).stdout)

def stream(info: dict, kind: str) -> dict | None:
    return next((s for s in info.get("streams", []) if s.get("codec_type") == kind), None)

def sha256(file: Path) -> str:
    hashval = hashlib.sha256()
    with file.open("rb") as fp:
        for chunk in iter(lambda: fp.read(1024 * 1024), b""):
            hashval.update(chunk)
    return hashval.hexdigest()

def time_srt(value: float) -> str:
    ms = round(value * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"

def time_ass(value: float) -> str:
    cs = round(value * 100)
    return f"{cs // 360000:01}:{cs // 6000 % 60:02}:{cs // 100 % 60:02}.{cs % 100:02}"

def split_caption(value: str, maxlen: int) -> str:
    clean = re.sub(r"[{}\\]", "", value).strip()
    rows, row = [], ""
    for word in clean.split():
        if row and len(row) + len(word) + 1 > maxlen:
            rows.append(row)
            row = word
        else:
            row = f"{row} {word}".strip()
    if row: rows.append(row)
    return r"\N".join(rows)

def captions(root: Path, stages: list[dict], width: int, height: int) -> tuple[Path, Path] | None:
    if not any(str(s.get("onScreenText", "")).strip() for s in stages):
        return None
    output_srt = root / "Film_Master.srt"
    output_ass = root / "Film_Master.ass"
    vertical = height > width
    fontsize = 65 if vertical else 42
    bottom = 350 if vertical else 135
    margin = 60 if vertical else 90
    srt, events, at = [], [], 0.0
    for i, stage in enumerate(stages, 1):
        dur = float(stage["durationSeconds"])
        text = str(stage.get("onScreenText", "")).strip()
        if text:
            srt.append(f"{i}\n{time_srt(at)} --> {time_srt(at+dur)}\n{text}\n")
            events.append(f"Dialogue: 0,{time_ass(at)},{time_ass(at+dur)},Stage,,0,0,0,,{split_caption(text,26 if vertical else 46)}")
        at += dur
    header = f"""[Script Info]
Title: FlowGraph Master
ScriptType: v4.00+
WrapStyle: 2
ScaledBorderAndShadow: yes
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Stage,Arial,{fontsize},&H00FFFFFF,&H00FFFFFF,&H00151416,&H72000000,-1,0,0,0,100,100,0,0,1,4,2,2,{margin},{margin},{bottom},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    output_srt.write_text("\n".join(srt), encoding="utf8")
    output_ass.write_text(header + "\n".join(events) + "\n", encoding="utf8")
    return output_srt, output_ass

def validate_plan(root: Path, mf: dict, width: int, height: int) -> tuple[list[dict],list[Path],list[dict],float]:
    stages = mf.get("stages")
    if not isinstance(stages,list) or not stages or len(stages)>100:
        raise RuntimeError("Manifest stages must contain between 1 and 100 scenes.")
    stages_dir = root/"clips"
    paths, details, total = [], [], 0.0
    if width<=0 or height<=0 or width%2 or height%2 or width>4096 or height>4096:
        raise RuntimeError("Master width and height must be even integers <= 4096.")
    for i, stage in enumerate(stages,1):
        if not isinstance(stage,dict):
            raise RuntimeError("Every stage must be an object.")
        name = stage.get("outputFile")
        if not isinstance(name,str) or not name or Path(name).name != name or not name.lower().endswith((".mp4",".mov",".webm")):
            raise RuntimeError(f"Stage {i} has an invalid or unsafe filename.")
        dur = float(stage.get("durationSeconds", 0))
        if not 0.5<=dur<=3600:
            raise RuntimeError(f"Stage {i} has an invalid editorial duration.")
        total += dur
        p = (stages_dir/name).resolve()
        if p.parent != stages_dir.resolve() or not p.is_file() or p.stat().st_size<1024:
            raise RuntimeError(f"Missing genuine source for stage {i}: {name}. No placeholder output allowed.")
        meta = probe(p,root)
        video, audio = stream(meta,"video"),stream(meta,"audio")
        if not video or not audio:
            raise RuntimeError(f"Stage {i}: source must contain video and genuine audio.")
        source_secs=float(meta["format"]["duration"])
        if source_secs < dur-0.12:
            raise RuntimeError(f"Stage {i}: source {source_secs:.3f}s shorter than edit {dur:.3f}s.")
        if abs(video["width"]/video["height"]-width/height)>0.025:
            raise RuntimeError(f"Stage {i}: source aspect ratio does not match master orientation.")
        paths.append(p)
        details.append({"stage":i,"file":name,"sourceSeconds":source_secs,
                        "editSeconds":dur,"width":video["width"],"height":video["height"],
                        "sha256":sha256(p)})
    expected=float(mf.get("targetSeconds",total))
    if abs(total-expected)>0.08:
        raise RuntimeError(f"Stage edit durations sum to {total:.3f}s but plan promises {expected:.3f}s.")
    return stages,paths,details,total

def declared_audio(root: Path, manifest: dict, field: str, override: Path | None) -> Path | None:
    if override:
        return override.resolve()
    audio = manifest.get("audio") or {}
    if not isinstance(audio, dict):
        raise RuntimeError("Manifest audio must be an object.")
    name = audio.get(field)
    if not name:
        return None
    if not isinstance(name, str) or not name.strip():
        raise RuntimeError("Manifest audio path must be a string.")
    selected = (root / name).resolve()
    if not selected.is_relative_to(root):
        raise RuntimeError("Manifest audio cannot read outside the project directory.")
    return selected


def build_audio_mix(source_tracks: int, duration: float, voice: Path | None, music: Path | None) -> tuple[list[str],list[str]]:
    # The original kitchen SFX must remain audible. When narration exists,
    # dynamically duck SFX and background music around it, then target -16 LUFS.
    filters = ["[acat]aformat=sample_rates=48000:channel_layouts=stereo[fx]"]
    inputs = []
    idx = source_tracks
    if voice is not None:
        inputs += ["-i",str(voice)]
        filters.append(f"[{idx}:a]atrim=0:duration={duration},asetpts=PTS-STARTPTS,apad,atrim=0:duration={duration},aresample=48000,aformat=channel_layouts=stereo,volume=1.0[voice]")
        idx += 1
        if music is not None:
            filters.append("[voice]asplit=3[voiceFxKey][voiceMusicKey][voiceMix]")
        else:
            filters.append("[voice]asplit=2[voiceFxKey][voiceMix]")
        filters.append("[fx][voiceFxKey]sidechaincompress=threshold=0.035:ratio=3:attack=20:release=350[fxmix]")
    else:
        filters.append("[fx]anull[fxmix]")
    mix = ["[fxmix]"]
    if music is not None:
        inputs += ["-stream_loop","-1","-i",str(music)]
        filters.append(f"[{idx}:a]atrim=0:duration={duration},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=0.10[musicbase]")
        if voice is not None:
            filters.append("[musicbase][voiceMusicKey]sidechaincompress=threshold=0.025:ratio=8:attack=15:release=400[musicmix]")
        else:
            filters.append("[musicbase]anull[musicmix]")
        mix.append("[musicmix]")
    if voice is not None:
        mix.append("[voiceMix]")
    if len(mix)>1:
        filters.append("".join(mix)+f"amix=inputs={len(mix)}:duration=longest:dropout_transition=0:normalize=0[combined]")
        filters.append("[combined]loudnorm=I=-16:TP=-1.5:LRA=11[aout]")
    else:
        filters.append("[fxmix]loudnorm=I=-16:TP=-1.5:LRA=11[aout]")
    return filters, inputs


def main() -> int:
    parser=argparse.ArgumentParser(description="FlowGraph local-only film MP4 master")
    parser.add_argument("--project-dir",required=True,type=Path)
    parser.add_argument("--plan",action="store_true")
    parser.add_argument("--output",default="Film_Master_Production.mp4")
    parser.add_argument("--width",type=int)
    parser.add_argument("--height",type=int)
    parser.add_argument("--fps",type=int,choices=[24,25,30,60],default=24)
    parser.add_argument("--music",type=Path)
    parser.add_argument("--voice",type=Path)
    parser.add_argument("--overwrite",action="store_true")
    args=parser.parse_args()
    root=args.project_dir.resolve()
    manifest_path=root/"manifest.json"
    if not manifest_path.is_file():
        raise RuntimeError("Missing project manifest.json.")
    manifest=json.loads(manifest_path.read_text(encoding="utf8"))
    aspect=str(manifest.get("aspectRatio","9:16"))
    if aspect not in ("9:16","16:9"):
        raise RuntimeError("Supported film aspect ratios: 9:16 or 16:9.")
    width=args.width or (1080 if aspect=="9:16" else 1920)
    height=args.height or (1920 if aspect=="9:16" else 1080)
    stages,paths,source_details,target=validate_plan(root,manifest,width,height)
    # An AI Director may write these assets into the project manifest, so the
    # user need not configure or paste any audio paths in the UI.
    music=declared_audio(root,manifest,'musicFile',args.music)
    voice=declared_audio(root,manifest,'voiceFile',args.voice)
    for media in (music,voice):
        if media and (not media.is_file() or not stream(probe(media,root),"audio")):
            raise RuntimeError("Optional voice or music must exist and contain an audio stream.")
    final=root/args.output
    if Path(args.output).name != args.output or not final.name.lower().endswith(".mp4"):
        raise RuntimeError("Master output must be a plain .mp4 filename in the film folder.")
    if final in paths:
        raise RuntimeError("Refusing to overwrite any original source.")
    if args.plan:
        print(json.dumps({"ready":True,"title":manifest.get("title"),
            "stages":len(paths),"targetSeconds":target,"width":width,"height":height,
            "musicProvided":bool(music),"voiceProvided":bool(voice),
            "master":str(final),"sources":source_details},ensure_ascii=False,indent=2))
        return 0
    if final.exists() and not args.overwrite:
        raise RuntimeError("Master already exists; preserving it. Use a distinct output or --overwrite.")
    subs=captions(root,stages,width,height)
    filters=[]
    for i,stage in enumerate(stages):
        duration=float(stage["durationSeconds"])
        filters.append(f"[{i}:v]trim=start=0:duration={duration},setpts=PTS-STARTPTS,fps={args.fps},scale={width}:{height}:flags=lanczos,setsar=1,format=yuv420p[v{i}]")
        filters.append(f"[{i}:a]atrim=start=0:duration={duration},asetpts=PTS-STARTPTS,aresample=48000,volume=0.8,afade=t=in:st=0:d=0.06,afade=t=out:st={max(0,duration-.12)}:d=0.12[a{i}]")
    films="".join(f"[v{i}][a{i}]" for i in range(len(paths)))
    filters.append(f"{films}concat=n={len(paths)}:v=1:a=1[vcat][acat]")
    filters.append("[vcat]ass=Film_Master.ass,format=yuv420p[vout]" if subs else "[vcat]format=yuv420p[vout]")
    audio_filters, inputs = build_audio_mix(len(paths), target, voice, music)
    filters.extend(audio_filters)
    filterfile=root/"Film_Master_Filters.txt"
    filterfile.write_text(";\n".join(filters),encoding="utf8")
    command=["ffmpeg","-hide_banner","-nostdin","-y" if args.overwrite else "-n"]
    for p in paths: command.extend(["-i",str(p)])
    command.extend(inputs+["-filter_complex_script",str(filterfile),"-map","[vout]","-map","[aout]",
        "-c:v","libx264","-preset","medium","-crf","19","-pix_fmt","yuv420p","-r",str(args.fps),
        "-c:a","aac","-b:a","192k","-ar","48000","-movflags","+faststart",str(final)])
    try:
        cmd(command,root,1800)
        result=probe(final,root)
        v,a=stream(result,"video"),stream(result,"audio")
        seconds=float(result["format"]["duration"])
        if not v or not a or v["codec_name"]!="h264" or a["codec_name"]!="aac" or v["width"]!=width or v["height"]!=height or abs(seconds-target)>0.35:
            raise RuntimeError("The master failed technical media QC.")
        decoded=cmd(["ffmpeg","-hide_banner","-v","warning","-i",str(final),"-f","null",
                     "NUL" if sys.platform=="win32" else "/dev/null"],root,180)
        if re.search(r"\berror\b|\bcorrupt\b|invalid|non-monotonic",decoded.stderr,re.I):
            raise RuntimeError("The MP4 still has decoder warnings.")
    except BaseException:
        if final.exists(): final.unlink()
        raise
    report={"completedAt":datetime.now(timezone.utc).isoformat(),"status":"PASS","film":manifest.get("title"),
        "stages":len(paths),"expectedSeconds":target,"actualSeconds":seconds,"resolution":[width,height],
        "codecVideo":"h264","codecAudio":"aac","sourceClips":source_details,
        "subtitles":str(subs[0]) if subs else None,"voiceProvided":bool(voice),"musicProvided":bool(music),
        "master":str(final),"masterBytes":final.stat().st_size,"masterSha256":sha256(final)}
    report_file=root/"FILM_MASTER_PRODUCTION_QC.json"
    report_file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return 0

if __name__=="__main__":
    try: raise SystemExit(main())
    except (RuntimeError,ValueError,subprocess.TimeoutExpired) as exc:
        print("FILM_MASTER_FAILED:",str(exc),file=sys.stderr)
        raise SystemExit(2)
