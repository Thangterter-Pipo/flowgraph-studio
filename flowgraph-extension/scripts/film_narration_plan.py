#!/usr/bin/env python3
"""Director-level voiceover timing contract, no TTS requests or fake audio."""
from __future__ import annotations
import argparse
import json
import math
from pathlib import Path


def caption_time(seconds: float) -> str:
    ms=round(seconds*1000)
    return f"{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}"


def build_plan(manifest: dict, words_per_minute: int = 165) -> dict:
    if words_per_minute < 100 or words_per_minute > 220:
        raise ValueError("Narration rate must be 100 to 220 words per minute.")
    stages=manifest.get("stages",[])
    if not isinstance(stages,list) or not stages:
        raise ValueError("Narration requires ordered real film stages.")
    beats=[]
    at=0.0
    for stage in stages:
        duration=float(stage.get("durationSeconds",0))
        if duration<=0:
            raise ValueError("Narration stage cannot have negative/zero time.")
        sentence=str(stage.get("spokenGuide","")).strip()
        words=len(sentence.split())
        estimated=(words*60/words_per_minute)+(.25 if words else 0)
        budget=max(0,duration-0.3)
        beats.append({
            "stageId":str(stage.get("id","")),
            "timeStart":round(at,3),
            "timeEnd":round(at+duration,3),
            "dialogue":sentence,
            "words":words,
            "targetSeconds":duration,
            "estimatedNarrationSeconds":round(estimated,2),
            "fitsTiming":bool(sentence) and estimated<=budget,
            "directorNote":"One consistent Vietnamese narrator; natural friendly food tutorial tone, clear articulation. Do not read scene titles or subtitles.",
        })
        at+=duration
    return {
        "title":manifest.get("title",""),
        "totalSeconds":round(at,3),
        "voiceCasting":"One coherent adult Vietnamese narrator, warm clear neutral regional accent",
        "deliverable":"One aligned 48kHz WAV/MP3 voiceFile saved in project audio directory; generation happens via a supported voice provider, not this timing tool",
        "wordsPerMinute":words_per_minute,
        "allLinesFitTiming":all(beat["fitsTiming"] for beat in beats),
        "beats":beats,
    }


def main() -> int:
    ap=argparse.ArgumentParser(description="Produce timeline-aligned narration text before model TTS")
    ap.add_argument("--project-dir",type=Path,required=True)
    ap.add_argument("--wpm",type=int,default=165)
    args=ap.parse_args()
    root=args.project_dir.resolve()
    mf=root/"manifest.json"
    if not mf.exists():
        raise RuntimeError("Missing film manifest.json")
    plan=build_plan(json.loads(mf.read_text(encoding="utf8")),args.wpm)
    (root/"FILM_NARRATION_PLAN.json").write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding="utf8")
    numbered=[]
    for i,stage in enumerate(plan["beats"],1):
        if stage["dialogue"]:
            numbered.append(f"{i}\n{caption_time(stage['timeStart'])} --> {caption_time(stage['timeEnd'])}\n{stage['dialogue']}\n")
    (root/"FILM_NARRATION_GUIDE.srt").write_text("\n".join(numbered),encoding="utf8")
    print(json.dumps({"status":"READY_FOR_VOICE_GENERATION" if plan["allLinesFitTiming"] else "SCRIPT_TIMING_REVIEW_REQUIRED",
        "stages":len(plan["beats"]),"linesRequiringShortening":[x["stageId"] for x in plan["beats"] if not x["fitsTiming"]],
        "narrationPlan":str(root/"FILM_NARRATION_PLAN.json"),"voiceGuideSrt":str(root/"FILM_NARRATION_GUIDE.srt")},ensure_ascii=False))
    return 0

if __name__=="__main__":
    try: raise SystemExit(main())
    except (RuntimeError,ValueError) as e:
        print("NARRATION_PLAN_FAILED",str(e))
        raise SystemExit(2)
