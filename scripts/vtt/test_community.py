import unittest

import numpy as np
from community_turns import assign, match


class TestVoices(unittest.TestCase):
    def test_other_episodes_take_priority(self):
        labels = np.array([["Adam", "1"], ["Adam", "2"], ["Dave", "3"]])
        vectors = np.array([[0, 1], [1, 0], [0, 1]])
        mapping, _, origins, _ = match(
            1, ["Adam", "Dave"], vectors[[0, 1]], labels, vectors
        )
        self.assertEqual(mapping, {0: 1, 1: 0})
        self.assertEqual(origins["Adam"], "cross-episode")

    def test_guest_boundary_and_manual_labels(self):
        words = [
            ("00:23:57.000", "00:23:57.100", "Adam", "One"),
            ("00:24:34.000", "00:24:34.100", "Guest", "Two"),
            ("01:35:40.000", "01:35:40.100", "Outro", "Three"),
        ]
        ann = [(0, 10, 0), (11, 1450, 2), (1450, 5750, 1)]
        rows, _, _ = assign(
            words,
            ann,
            ["Adam", "Dave", "Guest"],
            np.array([1437, 1437.25]),
            np.array([[0.1, 0.8, 0.99]] * 2),
            96,
        )
        self.assertEqual([r[2] for r in rows], ["Dave", "Guest", "Outro"])

    def test_guest_who_has_left_cannot_win_voice_verification(self):
        names = ["Adam Curry", "Dave Jones", "Nick Malster", "Oscar Merry", "Dovydas Joksas"]
        rows, _, _ = assign(
            [("00:50:00.000", "00:50:00.100", "Adam Curry", "Word")],
            [(2900, 2999, 0), (2999, 3010, 2)],
            names,
            np.array([2999, 3001]),
            np.array([[0.1, 0.1, 0.99, 0.98, 0.8]] * 2),
            186,
        )
        self.assertEqual(rows[0][2], "Dovydas Joksas")

    def test_margin_and_overlap(self):
        words = [("00:00:01.000", "00:00:01.400", "Dave", "Word")]
        ann = [(0, 1.3, 0), (1.3, 2, 1)]
        for sample, expected in [
            ([0.4, 0.51], "Adam"),
            ([0.2, 0.34], "Adam"),
            ([0.3, 0.8], "Dave"),
        ]:
            rows, _, _ = assign(
                words,
                ann,
                ["Adam", "Dave"],
                np.array([1, 1.25]),
                np.array([sample] * 2),
                1,
            )
            self.assertEqual(rows[0][2], expected)

    def test_recording_preserves_host_interruptions(self):
        words = [
            (t, t[:-3] + "999", "Dave Jones", "word")
            for t in [
                "00:41:40.595",
                "00:42:02.215",
                "00:42:23.166",
                "00:42:25.455",
                "00:42:26.695",
                "00:44:31.063",
            ]
        ]
        rows, _, _ = assign(
            words,
            [(0, 5000, 0)],
            ["Adam Curry", "Dave Jones"],
            np.array([]),
            np.array([]),
            280,
        )
        self.assertEqual(
            [r[2] for r in rows], ["Nathan Gathright (recording)", "Adam Curry"] * 3
        )
