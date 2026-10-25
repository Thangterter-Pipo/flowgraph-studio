#!/usr/bin/env python3
"""Verify a locally rendered Native Stitch WebM and produce a clean H.264/AAC master.

Never invokes Google Flow or creates provider media. A source that has FFmpeg
decode warnings may be repaired for final delivery, but is NOT reported as
a warning-free source recording.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def run(args: list[str], timeout: int = 1200) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(args, text=True, capture_output=True, check=False, timeout=timeout)
    if proc.returncode:
        raise RuntimeError(
            f"{Path(args[0]).name} exited {proc.returncode}: {proc.stderr[-1500:]}"
        )
    return proc


def probe(path: Path) -> dict:
    return json.loads(run([
        "ffprobe", "-v", "error", "-show_entries",
        "format=duration,size:stream=codec_name,codec_type,width,height,sample_rate,channels",
        "-of", "json", str(path)
    ], 40).stdout)


def select_stream(info: dict, kind: str) -> dict | None:
    return next((s for s in info.get("streams", []) if s.get("codec_type") == kind), None)


def verify_video(info: dict, expected: float, width: int | None, height: int | None) -> dict:
    video = select_stream(info, "video")
    audio = select_stream(info, "audio")
    if not video or not audio:
        raise RuntimeError("Refusing delivery without real video AND audio streams.")
    seconds = float(info.get("format", {}).get("duration", 0))
    if not (seconds > 0 and abs(seconds - expected) <= max(0.35, expected * 0.015)):
        raise RuntimeError(f"Duration mismatch, expected {expected:.3f}s, found {seconds:.3f}s.")
    if width and video.get("width") != width:
        raise RuntimeError("Video width does not match the film delivery contract.")
    if height and video.get("height") != height:
        raise RuntimeError("Video height does not match the film delivery contract.")
    return {"duration": seconds, "video": video, "audio": audio, "size": info.get("format", {}).get("size")}


def main() -> int:
    ap = argparse.ArgumentParser(description="Stitch WebM to verified H.264/AAC MP4 (no Google Flow requests)")
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--output", type=Path)
    ap.add_argument("--report", type=Path)
    ap.add_argument("--duration", type=float, required=True, help="Target editorial length in seconds")
    ap.add_argument("--width", type=int)
    ap.add_argument("--height", type=int)
    ap.add_argument("--overwrite", action="store_true")
    ns = ap.parse_args()
    src = ns.input.resolve()
    out = (ns.output or src.with_name(src.stem + "_Master.mp4")).resolve()
    report = (ns.report or out.with_suffix(".qc.json")).resolve()
    if not src.is_file() or src.stat().st_size < 1024:
        raise RuntimeError("The actual recorded Stitch file is missing or empty.")
    if src == out or src == report or out == report:
        raise RuntimeError("Input, output and report must have distinct filenames.")
    if out.exists() and not ns.overwrite:
        raise RuntimeError("Output already exists; pass --overwrite only after preserving prior output.")
    if ns.duration <= 0:
        raise RuntimeError("A positive expected timeline duration is required.")
    source_meta = verify_video(probe(src), ns.duration, ns.width, ns.height)
    source_decode = run([
        "ffmpeg", "-hide_banner", "-nostdin", "-v", "warning", "-i", str(src),
        "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "NUL" if sys.platform == "win32" else "/dev/null"
    ], 100)
    source_warnings = [
        line.strip() for line in source_decode.stderr.splitlines()
        if re.search(r"\berror\b|\bcorrupt\b|invalid|non-monotonic", line, re.I)
    ]
    out.parent.mkdir(parents=True, exist_ok=True)
    args = [
        "ffmpeg", "-hide_banner", "-nostdin", "-v", "warning", "-y" if ns.overwrite else "-n",
        "-i", str(src), "-map", "0:v:0", "-map", "0:a:0",
        "-c:v", "libx264", "-preset", "medium", "-crf", "19",
        "-pix_fmt", "yuv420p", "-r", "24",
        "-c:a", "aac", "-b:a", "160k", "-ar", "48000",
        "-af", "aresample=async=1:first_pts=0",
        "-movflags", "+faststart", str(out)
    ]
    try:
        encode = run(args, 1200)
        master_meta = verify_video(probe(out), ns.duration, ns.width, ns.height)
        if master_meta["video"]["codec_name"] != "h264" or master_meta["audio"]["codec_name"] != "aac":
            raise RuntimeError("Wrong H.264/AAC mastering codecs.")
        final_decode = run([
            "ffmpeg", "-hide_banner", "-nostdin", "-v", "warning", "-i", str(out),
            "-map", "0:v:0", "-map", "0:a:0", "-f", "null",
            "NUL" if sys.platform == "win32" else "/dev/null"
        ], 120)
        if re.search(r"\berror\b|\bcorrupt\b|invalid|non-monotonic", final_decode.stderr, re.I):
            raise RuntimeError("Master playback diagnostics include decoder warnings.")
    except BaseException:
        # No report of success, and never alter the original WebM.
        if out.exists():
            out.unlink()
        raise
    result = {
        "date_utc": datetime.now(timezone.utc).isoformat(),
        "status": "MASTER_PASS_WITH_SOURCE_WARNINGS" if source_warnings else "MASTER_PASS",
        "source": str(src), "output": str(out),
        "source_decode_warnings": list(dict.fromkeys(source_warnings))[:20],
        "encode_input_warnings": encode.stderr.strip().splitlines()[:20],
        "source_duration_seconds": source_meta["duration"],
        "master_duration_seconds": master_meta["duration"],
        "source_bytes": src.stat().st_size,
        "master_bytes": out.stat().st_size,
        "master_width": master_meta["video"]["width"],
        "master_height": master_meta["video"]["height"],
        "master_codec_video": "h264", "master_codec_audio": "aac",
        "master_sha256": hashlib.sha256(out.read_bytes()).hexdigest(),
        "source_was_warning_free": not bool(source_warnings),
        "master_decodes_without_warnings": True,
    }
    report.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, ValueError, subprocess.TimeoutExpired) as exc:
        print("MASTER_QC_FAILED:", str(exc), file=sys.stderr)
        raise SystemExit(2)
