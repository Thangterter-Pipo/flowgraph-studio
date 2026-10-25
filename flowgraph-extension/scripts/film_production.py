#!/usr/bin/env python3
"""One-command local-first film production and editorial handoff.

Does not call any provider. Existing sources/master and reviewer decisions are
never overwritten unless explicitly requested for a new mastering run.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def verified_master(root: Path) -> bool:
    master = root / "Film_Master_Production.mp4"
    report = root / "FILM_MASTER_PRODUCTION_QC.json"
    if not master.is_file() or not report.is_file():
        return False
    try:
        record = json.loads(report.read_text(encoding="utf8"))
        return record.get("status") == "PASS" and record.get("masterSha256") == sha256(master)
    except (OSError, ValueError):
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Produce & editorial-review a real short film")
    parser.add_argument("--project-dir", type=Path, required=True)
    parser.add_argument("--review-only", action="store_true", help="Re-run QC, no mastering")
    parser.add_argument("--require-release", action="store_true", help="Exit nonzero until all visual/audio checks approved")
    parser.add_argument("--no-contact-sheet", action="store_true", help="Skip 21-frame review board creation")
    args = parser.parse_args()

    root = args.project_dir.resolve()
    scripts = Path(__file__).resolve().parent
    master_file = root / "Film_Master_Production.mp4"
    if not (root / "manifest.json").is_file():
        raise RuntimeError("Film project manifest.json not found.")
    if not verified_master(root):
        if args.review_only:
            raise RuntimeError("No verified MP4 master exists; cannot run review-only.")
        # Fail closed on an unverified existing output, never delete/overwrite.
        if master_file.exists():
            raise RuntimeError("Unverified prior master exists: preserve and inspect it, do not silently overwrite.")
        command = [sys.executable, str(scripts/"film_master.py"), "--project-dir", str(root)]
        done = subprocess.run(command, check=False, text=True, capture_output=True, timeout=2400)
        if done.returncode:
            raise RuntimeError("Local MP4 mastering failed: " + done.stderr[-1100:])

    command = [sys.executable, str(scripts/"film_editorial_qc.py"), "--project-dir", str(root), "--init"]
    if not args.no_contact_sheet:
        command.append("--contact-sheet")
    done = subprocess.run(command, check=False, text=True, capture_output=True, timeout=240)
    if done.returncode:
        raise RuntimeError("Editorial evidence preparation failed: " + done.stderr[-1100:])

    # Build a stage-timed Vietnamese narration brief automatically from the
    # same film manifest. Producing a script is not fabricating a voice track.
    narration_command = [sys.executable, str(scripts/"film_narration_plan.py"),
                         "--project-dir", str(root)]
    narration_run = subprocess.run(narration_command, check=False, text=True,
                                   capture_output=True, timeout=45)
    if narration_run.returncode:
        raise RuntimeError("Could not prepare timed narration: " + narration_run.stderr[-600:])
    narration = json.loads((root/"FILM_NARRATION_PLAN.json").read_text(encoding="utf8"))

    report = json.loads((root/"FILM_PUBLICATION_GATE.json").read_text(encoding="utf8"))
    technical = json.loads((root/"FILM_MASTER_PRODUCTION_QC.json").read_text(encoding="utf8"))
    editorial = json.loads((root/"EDITORIAL_REVIEW.json").read_text(encoding="utf8"))
    retakes = [
        {"stageId": scene["stageId"], "issues": scene.get("issues", [])}
        for scene in editorial["scenes"] if scene.get("decision") == "rejected"
    ]
    handoff = {
        "producedAt": datetime.now(timezone.utc).isoformat(),
        "workflow": "Local Film Master + Source-bound Editorial QC",
        "technicalMasterReady": True,
        "publicationReady": bool(report.get("publicationReady")),
        "state": "READY_TO_RELEASE" if report.get("publicationReady") else "DRAFT_READY_EDITORIAL_BLOCKED",
        "master": str(master_file),
        "masterSha256": report.get("masterSha256"),
        "reviewBoard": str(root/"editorial_qc"/"EDITORIAL_CONTACT_21FRAMES.jpg")
            if (root/"editorial_qc"/"EDITORIAL_CONTACT_21FRAMES.jpg").is_file() else None,
        "approvedStages": report.get("checksPassed",0),
        "totalStages": report.get("totalScenes",0),
        "narrationScriptReady": bool(narration.get("allLinesFitTiming")),
        "narrationAudioIncluded": bool(technical.get("voiceProvided")),
        "musicAudioIncluded": bool(technical.get("musicProvided")),
        "narrationPlan": str(root/"FILM_NARRATION_PLAN.json"),
        "retakeCandidates": retakes,
        "retakePlan": str(root/"EDITORIAL_RETAKE_PLAN.json") if (root/"EDITORIAL_RETAKE_PLAN.json").is_file() else None,
        "reviewPath": str(root/"EDITORIAL_REVIEW.json"),
        "gatePath": str(root/"FILM_PUBLICATION_GATE.json"),
        "warning": "No automatic publisher launch; master codec success does not certify story, narration or culinary action.",
    }
    outfile = root/"FILM_PRODUCTION_HANDOFF.json"
    outfile.write_text(json.dumps(handoff,indent=2,ensure_ascii=False),encoding="utf8")
    print(json.dumps(handoff,indent=2,ensure_ascii=False))
    return 0 if (handoff["publicationReady"] or not args.require_release) else 3


if __name__=="__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError,subprocess.TimeoutExpired) as ex:
        print("PRODUCTION_PIPELINE_ERROR:",ex,file=sys.stderr)
        raise SystemExit(2)
