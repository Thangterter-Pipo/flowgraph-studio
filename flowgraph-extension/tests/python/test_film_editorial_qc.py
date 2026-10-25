from __future__ import annotations
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"scripts"))
import film_editorial_qc as qc


class EditorialQCUnitTests(unittest.TestCase):
    def setUp(self):
        self.scenes = [
            {"id":"ingredients","title":"Ingredients"},
            {"id":"rice","title":"Wok rice"},
            {"id":"season","title":"Sauce"},
        ]
        self.meta = {
            "film": "Cooking demo",
            "masterSha256": "a"*64,
            "sourceClips":[{"sha256":v*64} for v in "bcd"],
        }
        known={
            "ingredients":{"sourceSha256":"b"*64,"issues":[{"code":"BAKED_TEXT","severity":"major"}]},
            "season":{"sourceSha256":"d"*64,"issues":[{"code":"CULINARY_CONTINUITY","severity":"major"}]},
        }
        self.review = qc.create_pending_review(self.meta,self.scenes,Path("Film_Master_Production.mp4"),known)

    def test_known_scene_defects_block_publication(self):
        reasons=qc.validate_review(self.meta,self.scenes,self.review)
        self.assertTrue(any("ingredients: contains unresolved major" in x for x in reasons))
        self.assertTrue(any("season: contains unresolved major" in x for x in reasons))
        self.assertTrue(any("Reviewer" in x for x in reasons))

    def test_full_editorial_review_passes_only_after_all_checks_and_issues_clear(self):
        review=deepcopy(self.review)
        review["reviewer"]="Director editorial reviewer"
        review["reviewedAt"]="2026-10-24T12:00:00Z"
        review["publicationChecks"]={
            "musicFootageAndVoiceRightsVerified":True,
            "platformSafeAreasVerified":True,
            "fullAudioMixListenedTo":True,
            "captionsAndNarrationFactChecked":True,
        }
        for scene in review["scenes"]:
            scene["decision"]="approved"
            scene["issues"]=[]
            for name in qc.SCENE_CHECKS:
                scene["checks"][name]=True
        self.assertEqual(qc.validate_review(self.meta,self.scenes,review),[])
        review["scenes"][1]["checks"]["audioQuality"]=False
        self.assertTrue(any("audio checks incomplete" in x for x in qc.validate_review(self.meta,self.scenes,review)))

    def test_old_master_or_changed_source_invalidates_review(self):
        approved=deepcopy(self.review)
        approved["reviewer"]="Director"
        approved["reviewedAt"]="2026-10-24T12:00:00Z"
        approved["publicationChecks"]={name: True for name in (
            "musicFootageAndVoiceRightsVerified","platformSafeAreasVerified",
            "fullAudioMixListenedTo","captionsAndNarrationFactChecked")}
        for scene in approved["scenes"]:
            scene["decision"]="approved"
            scene["issues"]=[]
            scene["checks"]={name:True for name in qc.SCENE_CHECKS}
        stale=deepcopy(approved)
        stale["masterSha256"]="0"*64
        self.assertIn("Film master SHA-256 differs from reviewed master.",qc.validate_review(self.meta,self.scenes,stale))
        approved["scenes"][0]["sourceSha256"]="deadbeef"
        self.assertTrue(any("source identity changed" in x for x in qc.validate_review(self.meta,self.scenes,approved)))

    def test_review_stage_order_cannot_be_reused_for_other_take(self):
        old=deepcopy(self.review)
        old["scenes"]=list(reversed(old["scenes"]))
        self.assertTrue(any("stage order differs" in x for x in qc.validate_review(self.meta,self.scenes,old)))


if __name__=="__main__":
    unittest.main()
