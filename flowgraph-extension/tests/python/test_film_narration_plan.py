import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"scripts"))
import film_narration_plan as narration


class NarrationPlanUnitTests(unittest.TestCase):
    def test_detects_script_that_will_overrun_its_scene(self):
        plan=narration.build_plan({"title":"Example","stages":[
            {"id":"fast","durationSeconds":2,"spokenGuide":"Một lời thoại quá dài cho cảnh rất ngắn này"},
            {"id":"short","durationSeconds":4,"spokenGuide":"Hành đã thái xong"},
        ]})
        self.assertFalse(plan["allLinesFitTiming"])
        self.assertFalse(plan["beats"][0]["fitsTiming"])
        self.assertTrue(plan["beats"][1]["fitsTiming"])
        self.assertEqual(plan["beats"][1]["timeStart"],2)
        self.assertEqual(plan["beats"][1]["timeEnd"],6)

    def test_accepts_a_shortened_script(self):
        plan=narration.build_plan({"stages":[{"id":"hook","durationSeconds":3,
            "spokenGuide":"Cơm chiên trứng thơm, dễ làm!"}]})
        self.assertTrue(plan["allLinesFitTiming"])

    def test_rejects_bad_rate_and_empty_timeline(self):
        with self.assertRaisesRegex(ValueError,"100 to 220"):
            narration.build_plan({"stages":[{"durationSeconds":2}]},230)
        with self.assertRaisesRegex(ValueError,"ordered real film stages"):
            narration.build_plan({"stages":[]})


if __name__=="__main__":
    unittest.main()
