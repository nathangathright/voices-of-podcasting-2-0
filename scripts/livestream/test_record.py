import json
import unittest
from unittest.mock import patch

import record


def segments(*lines):
    return [{"start": s, "end": s + 4, "text": text} for s, text in lines]


class TestShow(unittest.TestCase):
    def states(self, *readings):
        show = record.Show(0)
        return [show.update(live, minute * 60) for minute, live in readings]

    def test_late_start_and_dropped_connection(self):
        self.assertEqual(
            self.states((0, False), (12, True), (100, True), (102, False), (104, True),
                        (106, False), (109, False)),
            ["waiting", "on", "on", "on", "on", "on", "over"],
        )

    def test_no_show(self):
        self.assertEqual(self.states((0, False), (104, False), (105, False)),
                         ["waiting", "waiting", "absent"])

    def test_unreadable_flag_keeps_recording(self):
        self.assertEqual(self.states((0, None), (120, None), (300, None)),
                         ["waiting", "waiting", "over"])
        self.assertEqual(self.states((0, True), (60, None), (61, False)), ["on", "on", "on"])


class TestSources(unittest.TestCase):
    def test_station(self):
        for live, show, expected in (
            (False, None, False),
            (True, "Podcasting 2.0", True),
            (True, {"name": "Podcasting 2.0"}, True),
            (True, None, True),
            (True, "Mutton Mead & Music", False),
        ):
            self.assertIs(record.station_live({"live": live, "show": show}), expected)

    def test_feed_fallback(self):
        feed = '<podcast:liveItem status="live" start="x">'
        with patch.object(record, "get", side_effect=[OSError("down"), feed]):
            self.assertEqual(record.read_live()[:2], (True, "feed"))
        with patch.object(record, "get", side_effect=[json.dumps({"title": "x"}), OSError("down")]):
            self.assertIsNone(record.read_live()[0])


class TestBounds(unittest.TestCase):
    def test_trims_banter_and_next_program(self):
        show = segments(
            (10, "Is this thing on? Welcome to Podcasting 2.0 testing."),
            (300, "Podcasting 2.0 for January"), (304, "1st, 2027, episode 281."),
            (2000, "Podcasting 2.0 for December was fun."),
            (4000, "Go podcasting, Thomas!"),
            (5000, "You have been listening to"), (5004, "Podcasting 2.0."),
            (5010, "Go podcasting!"), (5020, "One more joke."), (5028, "And now, music."),
        )
        self.assertEqual(record.episode_bounds(show), (300, 5014))
        text = record.vtt(show, 300, 5014 + record.TAIL)
        self.assertIn("00:00:00.000 --> 00:00:04.000\nPodcasting 2.0 for January", text)
        self.assertIn("One more joke", text)
        self.assertNotIn("music", text)
        self.assertNotIn("thing on", text)

    def test_missing_phrases(self):
        self.assertEqual(record.episode_bounds(segments((0, "Hello boardroom"))), (None, None))
        self.assertEqual(record.episode_bounds([]), (None, None))


if __name__ == "__main__":
    unittest.main()
