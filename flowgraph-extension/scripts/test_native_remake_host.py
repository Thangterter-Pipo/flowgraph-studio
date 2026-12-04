import importlib.util
import pathlib
import unittest

HOST_PATH = pathlib.Path(__file__).resolve().parent / 'native_remake_host.py'
SPEC = importlib.util.spec_from_file_location('native_remake_host', HOST_PATH)
assert SPEC and SPEC.loader
host = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(host)


class NativeRemakeHostTests(unittest.TestCase):
    def test_parse_video_id_accepts_valid_https_urls(self):
        self.assertEqual(
            host.parse_video_id('https://www.youtube.com/watch?v=jNQXAC9IVRw'),
            'jNQXAC9IVRw',
        )
        self.assertEqual(
            host.parse_video_id('https://m.youtube.com/shorts/dQw4w9WgXcQ?feature=share'),
            'dQw4w9WgXcQ',
        )
        self.assertEqual(
            host.parse_video_id('https://youtu.be/jNQXAC9IVRw?si=abc123'),
            'jNQXAC9IVRw',
        )

    def test_parse_video_id_rejects_unsafe_or_malformed_urls(self):
        self.assertIsNone(host.parse_video_id('http://www.youtube.com/watch?v=jNQXAC9IVRw'))
        self.assertIsNone(host.parse_video_id('https://youtube.com.evil.com/watch?v=jNQXAC9IVRw'))
        self.assertIsNone(host.parse_video_id('https://www.youtube.com/watch?v=jNQXAC9IVR;'))
        self.assertIsNone(host.parse_video_id('https://www.youtube.com/watch?v=bad$id12345'))
        self.assertIsNone(host.parse_video_id('not-a-url'))

    def test_parse_scene_times_extracts_sorted_floats(self):
        stderr = (
            '[Parsed_showinfo_1 @ 000001] n:   0 pts:  45000 pts_time:1.500   pos:12345\n'
            '[Parsed_showinfo_1 @ 000001] n:   1 pts: 210000 pts_time:7.25    pos:54321\n'
        )
        self.assertEqual(host.parse_scene_times(stderr), [1.5, 7.25])

    def test_build_shots_merges_short_splits_long_and_caps_count(self):
        # First segment < 1s merges into next; > 8s splits into equal segments <= 8s
        shots = host.build_shots([0.4, 5.0, 25.0], 28.0)
        self.assertEqual(shots[0], (0.0, 5.0))
        # Segment [5.0, 25.0] = 20s splits into 3 pieces of ~6.667s each
        for s, e in shots:
            self.assertLess(s, e)
            self.assertLessEqual(e - s, 8.0 + 1e-3)
        self.assertEqual(shots[0][0], 0.0)
        self.assertEqual(shots[-1][1], 28.0)
        for i in range(len(shots) - 1):
            self.assertEqual(shots[i][1], shots[i + 1][0])

        # > 24 cuts capped to <= 24 shots while covering full [0, duration]
        many_cuts = [i * 2.0 for i in range(1, 35)]
        capped = host.build_shots(many_cuts, 70.0)
        self.assertLessEqual(len(capped), 24)
        self.assertEqual(capped[0][0], 0.0)
        self.assertEqual(capped[-1][1], 70.0)
        for s, e in capped:
            self.assertLessEqual(e - s, 8.0 + 1e-3)

    def test_parse_vtt_strips_tags_and_merges_duplicate_cues(self):
        vtt = (
            'WEBVTT\n\n'
            '00:00:01.000 --> 00:00:03.000\n'
            '<c>Hello</c> <b>world</b>\n\n'
            '00:00:03.000 --> 00:00:04.500\n'
            'Hello world\n\n'
            '00:00:05.000 --> 00:00:07.000\n'
            'Second line\n'
        )
        cues = host.parse_vtt(vtt)
        self.assertEqual(cues, [(1.0, 4.5, 'Hello world'), (5.0, 7.0, 'Second line')])


if __name__ == '__main__':
    unittest.main()
