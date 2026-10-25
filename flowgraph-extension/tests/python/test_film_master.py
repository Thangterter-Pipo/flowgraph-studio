from __future__ import annotations
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import film_master as master


class FilmMasterUnitTests(unittest.TestCase):
    def test_caption_timing_and_vietnamese_ass(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            pair=master.captions(root,[
                {"durationSeconds": 3,"onScreenText": "Cơm chiên trứng vàng thơm"},
                {"durationSeconds": 5,"onScreenText": "Thái nhỏ hành lá"},
            ],1080,1920)
            self.assertIsNotNone(pair)
            srt=pair[0].read_text(encoding="utf8")
            ass=pair[1].read_text(encoding="utf8")
            self.assertIn("00:00:03,000 --> 00:00:08,000",srt)
            self.assertIn("Cơm chiên trứng vàng thơm",srt)
            self.assertIn("PlayResX: 1080",ass)
            self.assertIn("PlayResY: 1920",ass)
            self.assertIn("Dialogue: 0,0:00:03.00,0:00:08.00",ass)

    def test_rejects_source_path_traversal_before_any_ffmpeg(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/"clips").mkdir()
            with self.assertRaisesRegex(RuntimeError,"unsafe filename"):
                master.validate_plan(root,{"stages":[{"outputFile":"../secrets.mp4","durationSeconds":2}]},1080,1920)

    def test_never_fabricates_missing_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/"clips").mkdir()
            with self.assertRaisesRegex(RuntimeError,"Missing genuine source"):
                master.validate_plan(root,{"stages":[{"outputFile":"missing.mp4","durationSeconds":2}]},1080,1920)

    def test_rejects_unsupported_resolution(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/"clips").mkdir()
            with self.assertRaisesRegex(RuntimeError,"even integers"):
                master.validate_plan(root,{"stages":[{"outputFile":"valid.mp4","durationSeconds":2}]},1081,1920)

    def test_manifest_audio_is_project_scoped_and_optional(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            track=master.declared_audio(root,{"audio":{"musicFile":"audio/background_music.mp3"}},"musicFile",None)
            self.assertEqual(track,root/"audio"/"background_music.mp3")
            self.assertIsNone(master.declared_audio(root,{},"voiceFile",None))
            with self.assertRaisesRegex(RuntimeError,"cannot read outside"):
                master.declared_audio(root,{"audio":{"musicFile":"../outside.mp3"}},"musicFile",None)

    def test_professional_audio_mix_uses_voice_driven_ducking(self):
        music=Path('track_music.wav')
        voice=Path('voice_over.wav')
        filters, inputs=master.build_audio_mix(7, 40, voice, music)
        graph=";".join(filters)
        self.assertIn("sidechaincompress",graph)
        self.assertIn("voiceFxKey",graph)
        self.assertIn("voiceMusicKey",graph)
        self.assertIn("amix=inputs=3",graph)
        self.assertIn("loudnorm=I=-16",graph)
        self.assertIn(str(music),inputs)
        self.assertIn(str(voice),inputs)

    def test_native_sfx_preserved_without_added_audio(self):
        filters,inputs=master.build_audio_mix(7,40,None,None)
        self.assertEqual(inputs,[])
        self.assertIn("[fxmix]loudnorm", ";".join(filters))
        self.assertFalse(any("sidechaincompress" in s for s in filters))

    def test_caption_text_does_not_inject_ass_override_commands(self):
        result=master.split_caption(r"{\pos(0,0)}Xin chào",24)
        self.assertNotIn("{",result)
        self.assertNotIn("}",result)
        self.assertNotIn("\\",result)


if __name__=="__main__":
    unittest.main()
