"""Move speaker changes that fall inside a sentence to where the sentence breaks.

Each move needs the voices and a small language model to agree. What they cannot
settle is saved in the episode's report for review by ear.
"""

import collections
import html
import json
import re
import sys

import numpy as np
from community_refs import ROOT, seconds
from turns import format_turns, parse_turns

END = re.compile(r"[.?!…][\"'”’)\]]*$")
CONTEXT = 14
LONE = {"yes", "yeah", "yep", "no", "okay", "ok", "oh", "well", "right", "onward", "sure"}


def norm(x):
    return x / np.linalg.norm(x, axis=-1, keepdims=True).clip(1e-7)


def key(word):
    return re.sub(r"\W", "", word.lower())


def turns(words):
    out, i = [], 0
    for j in range(1, len(words) + 1):
        if j == len(words) or words[j][2] != words[i][2]:
            out.append((i, j))
            i = j
    return out


class Voices:
    """Profiles of each speaker from the middle of their turns in this episode."""

    def __init__(self, words, times, vectors):
        self.times, self.vectors = times, norm(vectors.astype(np.float32))
        self.names = sorted({w[2] for w in words})
        found = collections.defaultdict(list)
        for i, j in turns(words):
            a, b = words[i][0] + 1.6, words[j - 1][1] - 1.6
            if b > a:
                found[words[i][2]] += range(*np.searchsorted(times, [a, b]))
        self.known, profiles = set(), []
        for name in self.names:
            if len(found[name]) < 12:
                profiles.append(np.zeros(self.vectors.shape[1]))
                continue
            v = self.vectors[found[name]]
            rank = v @ norm(np.median(v, 0))
            profiles.append(norm(v[rank >= np.median(rank)].mean(0)))
            self.known.add(name)
        self.profiles = np.array(profiles)

    def fit(self, words, labels, a, b):
        """How well the voices between a and b match the speakers the labels put there."""
        i, j = np.searchsorted(self.times, [a, b])
        times = self.times[i:j]
        starts, ends = (np.array([w[k] for w in words]) for k in (0, 1))
        overlap = np.minimum(ends, times[:, None] + 1) - np.maximum(starts, times[:, None] - 1)
        who = np.zeros((len(words), len(self.names)))
        who[np.arange(len(words)), [self.names.index(x) for x in labels]] = 1
        mix = overlap.clip(0) @ who
        heard = mix.sum(1) > 0.3
        if not heard.any():
            return None
        return float((norm(mix @ self.profiles) * self.vectors[i:j]).sum(1)[heard].sum())


def candidates(words, voices):
    """Sentence breaks within three words of each speaker change that falls mid-sentence."""
    found = []
    spans = turns(words)
    for (i, j), (_, k) in zip(spans, spans[1:]):
        before, after = words[i][2], words[j][2]
        # Clip boundaries are reviewed by hand.
        if END.search(words[j - 1][3]) or any("ecord" in name for name in (before, after)):
            continue
        options = []
        for side in (range(j - 1, j - 4, -1), range(j + 1, j + 4)):
            at = next((c for c in side if 0 < c < len(words) and END.search(words[c - 1][3])), None)
            if at is None or not i < at < k:
                continue
            a, b = min(at, j), max(at, j)
            option = dict(j=j, c=at, a=a, b=b, turn=(i, j) if at < j else (j, k),
                          who=after if at < j else before)
            if before in voices.known and after in voices.known:
                lo, hi = max(0, j - 30), min(len(words), j + 30)
                now = [w[2] for w in words[lo:hi]]
                moved = list(now)
                moved[a - lo : b - lo] = [option["who"]] * (b - a)
                span = words[a][0] - 1.25, words[b][0] + 1.25
                fits = [voices.fit(words[lo:hi], labels, *span) for labels in (now, moved)]
                if None not in fits:
                    option["voice"] = fits[1] - fits[0]
            options.append(option)
        if options:
            found.append((before, after, options))
    return found


def dialogue(words, a, b, who=None):
    """The words around a..b as a script, optionally giving that stretch to one speaker."""
    parts, last = [], None
    for i in range(max(0, a - CONTEXT), min(len(words), b + CONTEXT)):
        speaker = who if who and a <= i < b else words[i][2]
        if speaker != last:
            parts.append(("\n" if parts else "") + speaker.split()[0] + ":")
            last = speaker
        parts.append(words[i][3])
    return " ".join(parts).replace(" \n", "\n")


def said_twice(words, option):
    """Two people may each be saying the same words."""
    a, b, n = option["a"], option["b"], option["b"] - option["a"]
    moved = [key(w[3]) for w in words[a:b]]
    return moved in ([key(w[3]) for w in words[a - n : a]], [key(w[3]) for w in words[b : b + n]])


def clip(value):
    return 3 * max(-2, min(2, value))


def apply(words, moves):
    """Give each stretch to its new speaker unless that would use up a whole turn."""
    lost = collections.Counter()
    for move in moves:
        lost[move["turn"]] += move["b"] - move["a"]
    count = 0
    for move in moves:
        if lost[move["turn"]] < move["turn"][1] - move["turn"][0]:
            for i in range(move["a"], move["b"]):
                words[i][2] = move["who"]
            count += 1
    return count


def settle(words, times, vectors, score):
    """Fix words in place. Returns how many changes moved and the sentences still in doubt."""
    found = candidates(words, Voices(words, times, vectors))
    single = [o[0] for _, _, o in found if len(o) == 1 and not said_twice(words, o[0])]
    texts = [t for o in single for t in (dialogue(words, o["a"], o["b"]),
                                         dialogue(words, o["a"], o["b"], o["who"]))]
    scores = score(texts)
    moves = []
    for n, option in enumerate(single):
        alone = option["c"] > option["j"] and all(
            key(w[3]) in LONE for w in words[option["a"] : option["b"]]
        )
        if scores[2 * n + 1] - scores[2 * n] >= 3 and option.get("voice", 0) >= -1.5 and not alone:
            moves.append(option)
    moved = apply(words, moves)

    # A short sentence split between two people belongs to one of them.
    split = [
        (before, after, *o) for before, after, o in candidates(words, Voices(words, times, vectors))
        if len(o) == 2 and all("voice" in option for option in o)
    ]
    texts = [dialogue(words, left["a"], right["b"], who)
             for before, after, left, right in split for who in (before, after)]
    scores = score(texts)
    moves, doubts = [], []
    for n, (before, after, left, right) in enumerate(split):
        voice = left["voice"] - right["voice"]
        total = scores[2 * n + 1] - scores[2 * n] + clip(voice)
        sign = 1 if total > 0 else -1
        if abs(total) >= 4 and voice * sign >= -1.5:
            moves.append(left if total > 0 else right)
        else:
            order = [after, before] if total > 0 else [before, after]
            doubts.append([words[left["a"]][0], words[right["b"] - 1][1], order])
    return moved + apply(words, moves), doubts


def language_model():
    """Log probability of each text, from a model that runs locally."""
    import mlx.core as mx
    import mlx.nn as nn
    from limits import limit_memory
    from mlx_lm import load

    limit_memory()
    model, tokenizer = load("mlx-community/Qwen2.5-3B-4bit")

    def score(texts, batch=64):
        ids = [tokenizer.encode(text) for text in texts]
        order = sorted(range(len(ids)), key=lambda i: len(ids[i]))
        out = [0.0] * len(ids)
        for k in range(0, len(ids), batch):
            rows = order[k : k + batch]
            width = max(len(ids[i]) for i in rows)
            tokens = np.zeros((len(rows), width), np.int32)
            mask = np.zeros((len(rows), width - 1), np.float32)
            for r, i in enumerate(rows):
                tokens[r, : len(ids[i])] = ids[i]
                mask[r, : len(ids[i]) - 1] = 1
            x = mx.array(tokens)
            logits = model(x[:, :-1]).astype(mx.float32)
            loss = nn.losses.cross_entropy(logits, x[:, 1:], reduction="none")
            total = -(loss * mx.array(mask)).sum(1)
            mx.eval(total)
            for i, value in zip(rows, np.array(total)):
                out[i] = float(value)
            del logits, loss, total
            mx.clear_cache()
        return out

    return score


if __name__ == "__main__":
    n = int(sys.argv[1])
    staged = ROOT / f"output/pc20-{n}.vtt"
    report = ROOT / f"reports/{n}.json"
    rows = [list(row) for row in parse_turns(staged.read_text())]
    words = [[seconds(a), seconds(b), who, html.unescape(text)] for a, b, who, text in rows]
    with np.load(ROOT / f"features/windows-{n}.npz") as f:
        moved, doubts = settle(words, f["times"], f["vectors"], language_model())
    staged.write_text(
        format_turns((a, b, word[2], text) for (a, b, _, text), word in zip(rows, words))
    )
    data = json.loads(report.read_text())
    data.update(
        after=collections.Counter(w[2] for w in words),
        turns=len(turns(words)),
        settled=moved,
        doubts=doubts,
    )
    report.write_text(json.dumps(data, indent=2))
    print(n, moved, "speaker changes moved to a sentence break,", len(doubts), "in doubt")
