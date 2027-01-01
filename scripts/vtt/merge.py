"""Combine Whisper's words with the publisher's captions.

Whisper is the more accurate of the two, but it can skip speech and often repeats
a word where its 30-second windows meet. Wherever they disagree, a second model
that heard the same audio decides. The captions also have the better word times.
"""

import difflib
import re

import numpy as np

FILLERS = {"um", "uh", "uhm", "umm", "erm"}
# Phrases Whisper invents over music and silence.
INVENTED = re.compile(
    r"^(we'll be right back|we'll see you next time|thank you|thanks for watching|bye|see you next( time)?)$"
)
LAG = 0.2  # Whisper places words about this early


def key(word):
    return re.sub(r"[^\w]", "", word).lower()


def drop_fillers(words):
    out = []
    for start, end, text in words:
        if key(text) in FILLERS:
            if text[-1] in ".?!" and out and out[-1][2][-1] not in ".?!":
                out[-1][2] = out[-1][2].rstrip(",") + text[-1]
        elif key(text):
            out.append([start, end, text])
    return out


def match(old, new, step=60, pad=4):
    """Map new word numbers to old ones, in overlapping one-minute windows."""
    if not old or not new:
        return {}
    old_at, new_at = (np.array([w[0] for w in words]) for words in (old, new))
    old_keys, new_keys = ([key(w[2]) for w in words] for words in (old, new))
    pairs = {}
    for s in range(0, int(max(old_at[-1], new_at[-1])) + 1, step):
        i0, i1 = np.searchsorted(old_at, [s - pad, s + step + pad])
        j0, j1 = np.searchsorted(new_at, [s - pad, s + step + pad])
        matcher = difflib.SequenceMatcher(None, old_keys[i0:i1], new_keys[j0:j1], False)
        for block in matcher.get_matching_blocks():
            for k in range(block.size):
                i, j = i0 + block.a + k, j0 + block.b + k
                if s <= new_at[j] < s + step and abs(old_at[i] - new_at[j]) < 4:
                    pairs[int(j)] = int(i)
    return pairs


def differences(pairs, old_size, new_size):
    """Runs where the two disagree, between runs of three or more matching words."""
    anchors = [(-1, -1)]
    for j, i in sorted(pairs.items()):
        run = 1
        for step in (1, -1):
            for d in (1, 2):
                if pairs.get(j + d * step) != i + d * step:
                    break
                run += 1
        if run >= 3 and i > anchors[-1][1]:
            anchors.append((j, i))
    anchors.append((new_size, old_size))
    for (j0, i0), (j1, i1) in zip(anchors, anchors[1:]):
        if i1 - i0 > 1 or j1 - j0 > 1:
            yield i0 + 1, i1, j0 + 1, j1


def distance(text, heard):
    """Edit distance from text to the closest stretch of what was heard."""
    a, b = (np.frombuffer(s.encode("utf-32-le"), np.uint32) for s in (text, heard))
    steps = np.arange(len(b) + 1)
    row = np.zeros(len(b) + 1, int)
    for i, char in enumerate(a):
        best = np.empty_like(row)
        best[0] = i + 1
        best[1:] = np.minimum(row[1:] + 1, row[:-1] + (b != char))
        row = np.minimum.accumulate(best - steps) + steps
    return int(row.min())


def repeats(words):
    keys = [key(w[2]) for w in words]
    return any(
        keys[i : i + n] == keys[i + n : i + 2 * n]
        for n in (1, 2, 3)
        for i in range(len(keys) - 2 * n + 1)
    )


def unpunctuated(words, length=30):
    out, start = set(), 0
    for i, word in enumerate([*(w[2] for w in words), "."]):
        if word[-1] in ".?!,;:—-…":
            if i - start >= length:
                out.update(range(start, i))
            start = i + 1
    return out


def merge(whisper, captions, heard):
    """Return [start, end, word] in milliseconds, and counts of what changed."""
    new = drop_fillers(whisper)
    # Without captions, the second model can still fill holes and expose repeats.
    old = drop_fillers(captions or heard)
    heard_at = np.array([w[0] for w in heard])
    pairs = match(old, new)
    counts = dict(disagreements=0, kept_captions=0, invented=0)

    def text(words):
        return "".join(key(w[2]) for w in words)

    bare = unpunctuated(new) if captions else ()
    timed = []
    for j, (start, end, word) in enumerate(new):
        i = pairs.get(j)
        if captions and i is not None:
            timed.append([old[i][0], old[i][1], word, True])
        else:
            timed.append([start + LAG, end + LAG, word, False])
        if i is not None and j in bare:
            timed[-1][2] = old[i][2]
    for a, b in zip(timed, timed[1:]):
        # Close the small gaps Whisper leaves inside speech.
        if not (a[3] and b[3]) and 0 < b[0] - a[1] < 0.5:
            a[1] = b[0]

    out, at = [], 0
    for i0, i1, j0, j1 in differences(pairs, len(old), len(new)):
        before, after = old[i0:i1], new[j0:j1]
        if text(before) == text(after):
            continue
        counts["disagreements"] += 1
        if not captions:
            missing = len(before) >= 4 and len(after) < 0.6 * len(before)
            around = new[max(0, j0 - 3) : j1 + 3]
            if not missing and not (len(after) > len(before) and repeats(around)):
                continue
        first = min(w[0][0] for w in (before, after) if w)
        last = max(w[-1][0] for w in (before, after) if w)
        lo, hi = np.searchsorted(heard_at, [first - 5, last + 5])
        nearby = text(heard[lo:hi])
        if len(nearby) < 5:
            continue
        left, right = text(new[max(0, j0 - 6) : j0]), text(new[j1 : j1 + 6])
        lo, hi = np.searchsorted(heard_at, [first - 0.1, last + 0.2])
        during = len(text(heard[lo:hi]))

        def cost(words):
            # Speech a version leaves out counts against it too.
            wording = text(words)
            skipped = max(0, during - len(wording) - 20)
            return distance(left + wording + right, nearby) + skipped

        old_cost, new_cost = cost(before), cost(after)
        if old_cost <= new_cost - 4 or old_cost == 0 < new_cost:
            out += timed[at:j0] + [[*w, False] for w in before]
            at = j1
            counts["kept_captions"] += 1
    out += timed[at:]

    words, sentence = [], []
    for n, word in enumerate(out):
        sentence.append(word)
        if word[2][-1] not in ".?!" and n + 1 < len(out):
            continue
        phrase = re.sub(r"[^\w' ]", "", " ".join(w[2] for w in sentence).replace("’", "'"))
        lo, hi = np.searchsorted(heard_at, [sentence[0][0] - 1.5, sentence[-1][1] + 1])
        if INVENTED.match(phrase.lower()) and lo == hi:
            counts["invented"] += len(sentence)
        else:
            words += sentence
        sentence = []

    previous = "."
    for word in words:
        word[2] = re.sub(r"^(\W*)i(?=$|['’](?:m|ve|ll|d)\b|\W*$)", r"\1I", word[2])
        if re.search(r"(?<!\.)[.?!][\"”')]*$", previous) and re.match(r"[a-z]+(\W|$)", word[2]):
            if not re.fullmatch(r"(mr|mrs|ms|dr|st|vs|etc)\.", previous.lower()):
                word[2] = word[2][0].upper() + word[2][1:]
        previous = word[2]
    return [[round(s * 1000), round(e * 1000), w] for s, e, w, _ in words], counts
