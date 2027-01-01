import unittest

import numpy as np
from settle import settle

ADAM, DAVE = "Adam Curry", "Dave Jones"


def script(*turns):
    """Words at two a second, with voice windows that match the real speakers."""
    words, truth = [], []
    for label, real, text in turns:
        for word in text.split():
            t = len(words) / 2
            words.append([t, t + 0.5, label, word])
            truth.append(real or label)
    times = np.arange(1, len(words) / 2 - 1, 0.25)
    vectors = np.zeros((len(times), 2), np.float32)
    for row, t in enumerate(times):
        for word, who in zip(words, truth):
            vectors[row, int(who == DAVE)] += max(0, min(word[1], t + 1) - max(word[0], t - 1))
    return words, times, vectors


LONG = "This is a long stretch of speech that goes on for a good while so the voice is clear."


def text_by(words, who):
    return " ".join(w[3] for w in words if w[2] == who)


class TestSettle(unittest.TestCase):
    def test_moves_change_to_sentence_break(self):
        args = script((ADAM, None, LONG), (DAVE, None, f"{LONG} So I can speak to"),
                      (ADAM, DAVE, "it."), (ADAM, None, f"Tell us what is going on. {LONG}"))
        seen = []

        def score(texts):
            seen.extend(texts)
            return [5.0 * ("speak to it." in t) for t in texts]

        moved, doubts = settle(*args, score)
        self.assertEqual((moved, doubts), (1, []))
        self.assertTrue(text_by(args[0], DAVE).endswith("speak to it."))
        self.assertIn("\nAdam: it. Tell us", seen[0])

    def test_language_model_can_refuse(self):
        args = script((ADAM, None, LONG), (DAVE, None, f"{LONG} So I can speak to"),
                      (ADAM, None, f"it. Tell us what is going on. {LONG}"))
        self.assertEqual(settle(*args, lambda texts: [0.0] * len(texts))[0], 0)

    def test_split_sentence_settled_or_queued(self):
        turns = ((ADAM, None, f"{LONG} Does that"), (DAVE, ADAM, "make sense?"), (DAVE, None, LONG))
        args = script(*turns)
        moved, doubts = settle(*args, lambda texts: [0.0] * len(texts))
        self.assertEqual((moved, doubts), (1, []))
        self.assertTrue(text_by(args[0], ADAM).endswith("Does that make sense?"))

        args = script(*turns)
        # The words point one way and the voices the other.
        opposed = lambda texts: [0.0 if n % 2 == 0 else 6.0 for n in range(len(texts))]
        moved, doubts = settle(*args, opposed)
        self.assertEqual(moved, 0)
        self.assertEqual(len(doubts), 1)
        self.assertEqual(doubts[0][:2], [args[0][19][0], args[0][22][1]])

    def test_clips_and_whole_turns_are_left_alone(self):
        args = script((ADAM, None, f"{LONG} Here is"), ("Recorded audio", None, f"the clip. {LONG}"))
        self.assertEqual(settle(*args, lambda t: [9.0 * (i % 2) for i in range(len(t))]), (0, []))


if __name__ == "__main__":
    unittest.main()
