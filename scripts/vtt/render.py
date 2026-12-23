"""Fit aligned captions to word boundaries before Community-1 assigns voices."""

import html
import json
from pathlib import Path

import numpy as np
from scipy.optimize import isotonic_regression
from turns import format_turns

D = Path(".cache/vtt")
PREFIXES = set(
    "Benjamin Bellamy|Todd Cochran|Mike Kadin|Kyrin Down|Alecks Gates|Tom Rossi|Dovydas|Oscar Merry|James Cridland|Alberto|Cameron|Mike Dell|Nathan G.|Kevin Finn|Sam Mean|Michael Rhee|Boobury|Steven Crader|Sam Sethi|Eric Nantz|Daniel J. Lewis|Bag|Nick|Douche|Ben Richardson|John C Dvorak|Moritz Kaminski|Roland Bewick|Unknown|Adam Curry|Dave Jones".split(
        "|"
    )
)


def clean(rows):
    out = []
    for row in rows:
        if row[2].endswith(":"):
            for count in range(min(2, len(out)), -1, -1):
                if (
                    " ".join(x[2] for x in rowslice(out, count) + [row])[:-1]
                    in PREFIXES
                ):
                    if count:
                        del out[-count:]
                    break
            else:
                out.append(row)
        else:
            out.append(row)
    return out


def rowslice(out, count):
    return out[-count:] if count else []


def stamp(t):
    s, ms = divmod(int(t), 1000)
    m, s = divmod(s, 60)
    h, m = divmod(m, 60)
    return f"{h:02}:{m:02}:{s:02}.{ms:03}"


def baseline(n, duration):
    key = f"pc20-{n}"
    rows = clean(json.loads((D / "words" / f"{key}.json").read_text()))
    assert abs(duration - rows[-1][1]) < 100000, (key, duration, rows[-1])
    # Fit minimum word durations while keeping boundaries close to the acoustic alignment.
    minimum = np.array([min(150, 42 + 12 * len(w)) for _, _, w in rows])
    offsets = np.r_[0, minimum.cumsum()]
    raw = np.array([s for s, _, _ in rows] + [rows[-1][1]])
    bounds = (
        np.rint(isotonic_regression(raw - offsets).x)
        .astype(int)
        .clip(0, duration - offsets[-1])
        + offsets
    )
    starts = bounds[:-1]
    ends = np.minimum(
        bounds[1:], np.maximum(starts + minimum, np.array([e for _, e, _ in rows]))
    )
    ends = np.minimum(ends, starts + 1500)
    assert (ends > starts).all() and ends[-1] <= duration
    return format_turns(
        (stamp(start), stamp(end), "Unassigned", html.escape(word, quote=False))
        for (_, _, word), start, end in zip(rows, starts, ends)
    )
