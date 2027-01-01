import unittest

from merge import merge


def timed(text, start=0.0, step=0.4):
    return [[start + i * step, start + (i + 1) * step, w] for i, w in enumerate(text.split())]


def wording(rows):
    return " ".join(row[2] for row in rows)


BEFORE = "Welcome to the board meeting of Podcasting 2.0, where we talk about everything."
AFTER = "Then we looked at the namespace and decided to keep the proposal as it was."


class TestMerge(unittest.TestCase):
    def check(self, whisper, captions, heard, expected):
        rows, counts = merge(timed(whisper), captions and timed(captions), timed(heard))
        self.assertEqual(wording(rows), expected)
        return rows, counts

    def test_second_model_settles_wording(self):
        right, wrong = (f"{BEFORE} {name} joined us. {AFTER}" for name in ("Dovydas", "Davey does"))
        self.check(wrong, right, right, right)
        self.check(right, wrong, right, right)

    def test_repeat_at_window_edge(self):
        said = f"{BEFORE} {AFTER}"
        echoed = said.replace("everything. Then", "everything. everything. Then")
        self.check(echoed, said, said, said)
        self.check(echoed, None, said, said)

    def test_real_repeat_stays(self):
        said = f"{BEFORE} No, no, no. {AFTER}"
        self.check(said, f"{BEFORE} No. {AFTER}", said, said)

    def test_skipped_speech_is_restored(self):
        said = f"{BEFORE} I really think that nobody wants to pay for it. {AFTER}"
        skipped = timed(BEFORE) + timed(AFTER, len(BEFORE.split()) * 0.4 + 11 * 0.4)
        for captions in (timed(said), None):
            rows, _ = merge(skipped, captions, timed(said))
            self.assertEqual(wording(rows), said)

    def test_times_stay_in_order_beside_restored_words(self):
        said = timed(f"{BEFORE} That was when we were first, when we were first doing it. {AFTER}")
        skipped = [w for i, w in enumerate(said) if not 20 <= i < 24]
        # Whisper spreads the remaining words over the gap.
        skipped = [[s - 1.6 if 20 <= i < 23 else s, e, w] for i, (s, e, w) in enumerate(skipped)]
        rows, _ = merge(skipped, said, said)
        self.assertEqual(wording(rows), wording(said))
        self.assertEqual([r[0] for r in rows], sorted(r[0] for r in rows))

    def test_invented_phrase(self):
        whisper = timed(BEFORE) + timed("Thank you.", 20) + timed(AFTER, 40)
        heard = timed(BEFORE) + timed(AFTER, 40)
        rows, counts = merge(whisper, whisper, heard)
        self.assertEqual(wording(rows), f"{BEFORE} {AFTER}")
        self.assertEqual(counts["invented"], 2)

    def test_fillers_case_and_times(self):
        captions = [[s + 0.1, e + 0.1, w] for s, e, w in timed(f"{BEFORE} {AFTER}")]
        whisper = timed(f"{BEFORE} {AFTER}".replace("Then", "then"))
        whisper.insert(3, [1.2, 1.3, "um,"])
        rows, _ = merge(whisper, captions, captions)
        self.assertEqual(wording(rows), f"{BEFORE} {AFTER}")
        self.assertEqual(rows[0][:2], [100, 500])


if __name__ == "__main__":
    unittest.main()
