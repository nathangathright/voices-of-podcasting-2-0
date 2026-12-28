import unittest

from turns import format_turns, parse_turns


class TurnTests(unittest.TestCase):
    def test_words_speakers_and_pauses(self):
        rows = [
            ("00:00:00.000", "00:00:00.200", "Adam Curry", "One"),
            ("00:00:00.200", "00:00:00.600", "Adam Curry", "&amp;"),
            ("00:00:00.600", "00:00:01.000", "Dave Jones", "two."),
            ("00:00:01.200", "00:00:01.600", "Dave Jones", "Three."),
        ]
        text = format_turns(rows)
        self.assertIn("<v Adam Curry>One <00:00:00.200>&amp;</v>", text)
        self.assertEqual(text.count("<v Dave Jones>"), 2)
        self.assertEqual(list(parse_turns(text)), rows)

    def test_mention_tags_are_ignored(self):
        cue = "00:00:00.000 --> 00:00:01.000\n<v Guest>One</v>\n\n"
        note = "NOTE Mention 00:00:00.000 00:00:01.000 none\n\n"
        self.assertEqual(
            list(parse_turns("WEBVTT\n\n" + note + cue)),
            list(parse_turns("WEBVTT\n\n" + cue)),
        )

    def test_long_turn_splits_after_sentence(self):
        rows = [
            (
                f"00:00:{i:02}.000",
                f"00:00:{i + 1:02}.000",
                "Host",
                "end." if i == 20 else "word",
            )
            for i in range(23)
        ]
        text = format_turns(rows)
        self.assertEqual(text.count("<v Host>"), 2)
        self.assertIn("end.</v>\n\n00:00:21.000 -->", text)
        self.assertEqual(list(parse_turns(text)), rows)

    def test_timestamp_must_be_inside_cue(self):
        for timestamp in ["00:00:00.000", "00:00:01.000", "00:00:01.100"]:
            with self.assertRaises(ValueError):
                list(
                    parse_turns(
                        f"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n<v Guest>One <{timestamp}>two</v>"
                    )
                )
