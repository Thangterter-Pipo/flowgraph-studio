#!/usr/bin/env python3
"""Editorial acceptance for AI-generated short films, with source-bound evidence.

This tool never creates, replaces or regenerates model footage. It produces
sampled frames and a durable, fail-closed shot review whose approval is
invalidated when source clips or the mastered MP4 change.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

SCENE_CHECKS = ("actionAccuracy", "ingredientContinuity", "identityAndProps",
                "noUnwantedText", "compositionAndFraming", "audioQuality")
VALID_STATES = {"pending", "approved", "rejected"}
REVIEW_VERSION = 1


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
    return h.hexdigest()


def project_paths(project: Path) -> tuple[dict, list[dict], Path, Path]:
    root = project.resolve()
    mf_path = root / "manifest.json"
    report_path = root / "FILM_MASTER_PRODUCTION_QC.json"
    if not mf_path.is_file() or not report_path.is_file():
        raise RuntimeError("Both manifest.json and FILM_MASTER_PRODUCTION_QC.json are required.")
    mf = json.loads(mf_path.read_text(encoding="utf8"))
    qc = json.loads(report_path.read_text(encoding="utf8"))
    if qc.get("status") != "PASS" or len(qc.get("sourceClips", [])) != len(mf.get("stages", [])):
        raise RuntimeError("The master has not passed complete technical QC.")
    master = root / "Film_Master_Production.mp4"
    if not master.is_file() or master.stat().st_size < 1024:
        raise RuntimeError("Missing real technical master.")
    if sha256(master) != qc.get("masterSha256"):
        raise RuntimeError("Master changed since technical QC; previous acceptance is invalid.")
    stages = mf.get("stages", [])
    if not isinstance(stages, list) or not stages:
        raise RuntimeError("Film has no editorial stages.")
    try:
        target = float(mf.get("targetSeconds"))
        completed = float(qc.get("expectedSeconds"))
        beats_total = sum(float(stage["durationSeconds"]) for stage in stages)
        timing_matches = abs(target - completed) <= 0.05 and abs(beats_total - completed) <= 0.05
        timing_matches = timing_matches and all(
            abs(float(stage["durationSeconds"]) - float(qc["sourceClips"][i]["editSeconds"])) <= 0.05
            for i, stage in enumerate(stages)
        )
    except (KeyError, TypeError, ValueError, IndexError):
        timing_matches = False
    if not timing_matches:
        raise RuntimeError("Manifest cut durations differ from the completed MP4 master; re-master and re-review.")
    for i, stage in enumerate(stages):
        source = (root / "clips" / str(stage["outputFile"])).resolve()
        if source.parent != (root / "clips").resolve() or not source.is_file():
            raise RuntimeError(f"Stage {i+1} has missing or unsafe source.")
        expected = qc["sourceClips"][i]
        if expected.get("file") != source.name or sha256(source) != expected.get("sha256"):
            raise RuntimeError(f"Stage {i+1} changed since technical QC; editorial review is invalid.")
    return qc, stages, root, master


def create_pending_review(qc: dict, stages: list[dict], master: Path, known_findings: dict | None = None) -> dict:
    scenes = []
    for i, stage in enumerate(stages):
        finding = (known_findings or {}).get(str(stage.get("id","")), {})
        flags = (finding.get("issues", []) if isinstance(finding, dict)
                 and finding.get("sourceSha256") == qc["sourceClips"][i]["sha256"] else [])
        if not isinstance(flags, list):
            flags = []
        scenes.append({
            "stageId": str(stage.get("id", i+1)),
            "stageTitle": str(stage.get("title", "")),
            "sourceSha256": qc["sourceClips"][i]["sha256"],
            "decision": "rejected" if flags else "pending",
            "checks": {check: None for check in SCENE_CHECKS},
            "issues": [dict(flag) for flag in flags],
            "notes": "Initial frame-board review; evaluate complete moving shot before approval.",
        })
    return {
        "schemaVersion": REVIEW_VERSION,
        "title": qc.get("film", ""),
        "masterSha256": qc["masterSha256"],
        "masterFilename": master.name,
        "reviewer": "",
        "reviewedAt": None,
        "publicationChecks": {
            "musicFootageAndVoiceRightsVerified": None,
            "platformSafeAreasVerified": None,
            "fullAudioMixListenedTo": None,
            "captionsAndNarrationFactChecked": None,
        },
        "scenes": scenes,
        "publicationIntent": "Review genuine visual/audio footage and mark every check true before publishing. Do not auto approve.",
    }


def validate_review(qc: dict, stages: list[dict], review: dict) -> list[str]:
    failures = []
    if review.get("schemaVersion") != REVIEW_VERSION:
        failures.append("Unknown editorial review schema.")
    if review.get("masterSha256") != qc.get("masterSha256"):
        failures.append("Film master SHA-256 differs from reviewed master.")
    records = review.get("scenes")
    if not isinstance(records, list) or len(records) != len(stages):
        return failures + ["Review has missing, extra or malformed stages."]
    reviewer = str(review.get("reviewer") or "").strip()
    if not reviewer or not review.get("reviewedAt"):
        failures.append("Reviewer and completion timestamp are missing.")
    publication_checks = review.get("publicationChecks") or {}
    required_publication = (
        "musicFootageAndVoiceRightsVerified",
        "platformSafeAreasVerified",
        "fullAudioMixListenedTo",
        "captionsAndNarrationFactChecked",
    )
    if not isinstance(publication_checks, dict) or any(
        publication_checks.get(name) is not True for name in required_publication
    ):
        failures.append("Film-wide rights, platform, audio-listening and factual subtitle approvals are incomplete.")
    for i, (scene, stage) in enumerate(zip(records, stages)):
        label = str(stage.get("id", i+1))
        if not isinstance(scene, dict):
            failures.append(f"{label}: invalid record.")
            continue
        if (scene.get("stageId") != label
            or scene.get("sourceSha256") != qc["sourceClips"][i]["sha256"]):
            failures.append(f"{label}: source identity changed or stage order differs.")
        if scene.get("decision") not in VALID_STATES or scene["decision"] != "approved":
            failures.append(f"{label}: not approved ({scene.get('decision')}).")
        checks = scene.get("checks") or {}
        if not isinstance(checks, dict) or any(checks.get(name) is not True for name in SCENE_CHECKS):
            failures.append(f"{label}: visual/audio checks incomplete or failed.")
        issues = scene.get("issues") or []
        if not isinstance(issues, list) or any(
            isinstance(v, dict) and v.get("severity") in ("major", "critical", "blocker")
            for v in issues
        ):
            failures.append(f"{label}: contains unresolved major/critical defects.")
    return failures


def create_contact_sheet(root: Path, stages: list[dict]) -> dict:
    board_dir = root / "editorial_qc" / "frames"
    board_dir.mkdir(parents=True, exist_ok=True)
    frame_w, frame_h = 240, 428
    frames = []
    thumbnails: list[Path] = []
    for row, stage in enumerate(stages):
        duration = float(stage["durationSeconds"])
        source = root / "clips" / stage["outputFile"]
        if duration <= 0:
            raise RuntimeError("Cannot sample a stage with non-positive duration.")
        for col, fraction in enumerate((0.15, 0.50, 0.85)):
            sec = min(duration - 0.08, max(0.03, duration * fraction))
            out = board_dir / f"{row+1:02d}_{stage.get('id',row+1)}_{col+1}.jpg"
            task = subprocess.run(
                ["ffmpeg", "-hide_banner", "-nostdin", "-v", "error", "-y",
                 "-ss", f"{sec:.3f}", "-i", str(source),
                 "-frames:v", "1", "-vf", f"scale={frame_w}:{frame_h-2}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={frame_w}:{frame_h}:(ow-iw)/2:(oh-ih)/2:black",
                 str(out)],
                capture_output=True, text=True, timeout=45,
            )
            if task.returncode or not out.is_file():
                raise RuntimeError(f"Could not extract scene {row+1} frame at {sec:.2f}s: {task.stderr[-250:]}")
            thumbnails.append(out)
            frames.append({"stage":stage.get("id"),"seconds":round(sec,3),"frame":str(out)})
    target = root / "editorial_qc" / "EDITORIAL_CONTACT_21FRAMES.jpg"
    # Native FFmpeg contact montage: no Pillow, ImageMagick or extra install.
    args = ["ffmpeg", "-hide_banner", "-nostdin", "-v", "error", "-y"]
    for item in thumbnails:
        args.extend(["-i", str(item)])
    rows = []
    filters = []
    for i in range(len(stages)):
        tags = "".join(f"[{3*i+j}:v]" for j in range(3))
        filters.append(f"{tags}hstack=inputs=3[row{i}]")
        rows.append(f"[row{i}]")
    filters.append("".join(rows) + f"vstack=inputs={len(rows)}[contact]")
    args.extend(["-filter_complex", ";".join(filters), "-map", "[contact]", "-frames:v", "1", "-q:v", "3", str(target)])
    built = subprocess.run(args, capture_output=True, text=True, timeout=80)
    if built.returncode or not target.is_file():
        raise RuntimeError("FFmpeg failed to assemble editorial contact sheet: " + built.stderr[-500:])
    return {"path": str(target), "frames": frames, "count": len(frames)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Fail-closed creative QC and film publication gate")
    parser.add_argument("--project-dir", type=Path, required=True)
    parser.add_argument("--init", action="store_true")
    parser.add_argument("--contact-sheet", action="store_true")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    qc, stages, root, master = project_paths(args.project_dir)
    review_file = root / "EDITORIAL_REVIEW.json"
    result_file = root / "FILM_PUBLICATION_GATE.json"
    if args.init:
        if not review_file.exists():
            known_file = root / "EDITORIAL_KNOWN_FINDINGS.json"
            findings = json.loads(known_file.read_text(encoding="utf8")) if known_file.is_file() else {}
            if not isinstance(findings, dict):
                raise RuntimeError("Known editorial findings must be a mapping of shot IDs.")
            review_file.write_text(json.dumps(create_pending_review(qc, stages, master, findings),
                                              ensure_ascii=False, indent=2), encoding="utf8")
        else:
            # Add new film-wide acceptance fields without resetting any prior
            # per-shot decisions. Preserve the original bytes as audit evidence.
            current = json.loads(review_file.read_text(encoding="utf8"))
            if not isinstance(current, dict):
                raise RuntimeError("Previous editorial review is not an object.")
            template = create_pending_review(qc, stages, master)
            if "publicationChecks" not in current:
                backup = root / "EDITORIAL_REVIEW.pre_publication_checks.json"
                if not backup.exists():
                    backup.write_bytes(review_file.read_bytes())
                current["publicationChecks"] = template["publicationChecks"]
                review_file.write_text(json.dumps(current, ensure_ascii=False, indent=2), encoding="utf8")
            print("Preserved editorial decisions; missing publication controls are pending.")
    sheet = create_contact_sheet(root, stages) if args.contact_sheet else None
    if args.verify or args.init:
        if not review_file.exists():
            raise RuntimeError("Editorial review is missing; run --init first.")
        review = json.loads(review_file.read_text(encoding="utf8"))
        reasons = validate_review(qc, stages, review)
        result = {
            "checkedAt": datetime.now(timezone.utc).isoformat(),
            "technicalQC": "PASS",
            "editorialQC": "PASS" if not reasons else "BLOCKED",
            "publicationReady": not bool(reasons),
            "master": str(master),
            "masterSha256": qc["masterSha256"],
            "checksPassed": sum(scene.get("decision") == "approved"
                               for scene in review.get("scenes", []) if isinstance(scene, dict)),
            "totalScenes": len(stages),
            "reasons": reasons,
            "contactSheet": sheet["path"] if sheet else None,
        }
        result_file.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if not args.verify or not reasons else 3
    if sheet:
        print(json.dumps({"contactSheet": sheet["path"],"frames": sheet["count"]},
                         ensure_ascii=False,indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, KeyError, ValueError, subprocess.TimeoutExpired) as exc:
        print("EDITORIAL_QC_ERROR:", exc, file=sys.stderr)
        raise SystemExit(2)
