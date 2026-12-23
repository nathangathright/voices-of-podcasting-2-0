"""Render audio-aligned words with voice spans from the episode speaker timelines."""

from turns import format_turns
import html
import json
import sys
import wave
from pathlib import Path
import numpy as np
from scipy.optimize import isotonic_regression
from scipy.ndimage import distance_transform_edt

D = Path(".cache/vtt")
ROOT = Path("tools/boardroom")
CACHE = ROOT / ".cache/podcasting20"
NAMES = {
    x["speakerId"]: x["displayName"]
    for x in json.loads(Path("src/data/guests.generated.json").read_text())["speakers"]
}
LABELS = json.loads((ROOT / "podcasting20_diarization_labels.json").read_text())[
    "episodes"
]
# Cluster order in the saved timelines. Guest matches inferred from introductions
# and overlap with Boardroom's guest-only speaker tracks.
A, DAVE = "adam-curry", "dave-jones"
OVERRIDES = {
    28: ["paul-itoi", A, "evan-feenstra", DAVE],
    34: [DAVE, A, "mark-asquith", "kieran-mckeefery"],
    61: ["craig-hewitt", A, DAVE, "matt-medeiros"],
    66: [A, "jason-hudgins", "joseph-hill", DAVE],
    69: [DAVE, A, "ben-richardson", "alberto-betella"],
    73: ["tom-rossi", A, DAVE, "kevin-finn"],
    74: [A, "alecks-gates", DAVE, "brian-of-london"],
    96: ["michael-bumann", "moritz-kaminski", A, DAVE],
    116: [DAVE, "alecks-gates", "mitch-downey", A],
    120: [A, DAVE, "mike-dell", "todd-cochrane"],
    128: ["tom-rossi", A, DAVE, "kevin-finn"],
    129: [A, DAVE, "michael-rhee", "sam-means"],
    140: ["alecks-gates", A, "don-kimberlin-aka-errhead", DAVE],
    145: [DAVE, A, "alberto-betella", "cameron"],
    153: ["mike-dell", A, None, DAVE, "todd-cochrane"],
    184: ["ben-richardson", DAVE, A, "alberto-betella"],
    246: ["archie", DAVE, A, "mitch-downey"],
}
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


def timeline(data, duration, allowed=None):
    # Keep the longer turn during overlap and assign silence to the nearest turn.
    track = np.full(duration // 10 + 2, -1, dtype=np.int16)
    offset = data.get("audioStartSeconds", 0) or 0
    for s in sorted(data["segments"], key=lambda s: s["durationSeconds"]):
        i = int(s["speaker"].split("_")[-1])
        if allowed is not None and i not in allowed:
            continue
        track[
            round((offset + s["startSeconds"]) * 100) : round(
                (offset + s["endSeconds"]) * 100
            )
        ] = i
    assert np.any(track >= 0)
    return track[
        distance_transform_edt(track < 0, return_distances=False, return_indices=True)[
            0
        ]
    ]


def render(n, *, trial_words=None):
    key = f"pc20-{n}"
    with wave.open(str(CACHE / "audio_wav" / f"{key}.wav")) as f:
        duration = int(f.getnframes() * 1000 / f.getframerate())
    rows = (
        trial_words
        if trial_words is not None
        else clean(json.loads((D / "words" / f"{key}.json").read_text()))
    )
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
    path = D / f"{n}.json"
    if not path.exists():
        path = CACHE / "diarization" / f"{key}.json"
    data = json.loads(path.read_text())
    track = timeline(data, duration)
    if n in OVERRIDES:
        labels = dict(enumerate(OVERRIDES[n]))
    elif key in LABELS:
        labels = {int(k[-2:]): v for k, v in LABELS[key].items()}
    else:
        assert n >= 257 and set(np.unique(track)) == {0, 1}
        first = int(np.bincount(track[:3000]).argmax())
        labels = {first: A, 1 - first: DAVE}
    points = (starts + ends) // 20
    speakers = track[points]
    if n == 96 and trial_words is not None:
        # A separate two-host diarization through the introduction. Match
        # clusters by the opening monologue rather than assuming their order.
        intro = json.loads(Path(".cache/parakeet/pc20-96/intro.json").read_text())
        hosts = timeline(intro, 1473000)
        adam = int(np.bincount(hosts[:2500]).argmax())
        early = starts < 1473000
        misassigned = early & (speakers < 2)
        speakers[misassigned] = np.where(
            hosts[points[misassigned].clip(max=len(hosts) - 1)] == adam, 2, 3
        )
        # The original four-way clustering confuses the host asking about
        # nicknames with the respondent. Boundaries follow the recorded exchange.
        for start, end, voice in [
            (1434000, 1473000, 2),
            (1473000, 1475500, 0),
            (1475500, 1483500, 2),
            (1483500, 1486500, 0),
            (1486500, 1490300, 2),
            (1490300, 1493500, 1),
            (1493500, 1494700, 2),
            (1494700, 1496300, 1),
            (1496300, 1498500, 2),
            (1498500, 1505000, 3),
            (1506700, 1513500, 1),
            (1513500, 1519100, 3),
            (1519100, 1521500, 0),
        ]:
            speakers[(starts >= start) & (starts < end)] = voice
        speakers[starts >= 5738000] = 4
        labels[4] = None  # Recorded outro, not an interview guest.
        assert set(speakers[early]) <= {2, 3}
    if n == 183:
        variant = json.loads(
            (CACHE / "diarization_variants/pc20-183-start-2204s.json").read_text()
        )
        guests = timeline(variant, duration, {2, 3})
        speakers = np.where(speakers == 1, guests[points] + 1, speakers)
        labels.update({3: "moritz-kaminski", 4: "roland-bewick"})
    names = {
        i: html.escape(NAMES[labels[i]], quote=False)
        if labels.get(i)
        else f"Speaker {i + 1}"
        for i in np.unique(speakers)
    }
    if n == 96 and trial_words is not None:
        names[4] = "Outro"
    text = format_turns(
        (stamp(start), stamp(end), names[voice], html.escape(word, quote=False))
        for (_, _, word), start, end, voice in zip(rows, starts, ends, speakers)
    )
    out = D / "output" / f"{key}.vtt"
    out.parent.mkdir(exist_ok=True, parents=True)
    out.with_suffix(".tmp").write_text(text, encoding="utf-8")
    out.with_suffix(".tmp").replace(out)
    print(n, len(rows), names[int(speakers[0])], ",".join(names.values()), flush=True)


if __name__ == "__main__":
    for n in map(int, sys.argv[1:]) if sys.argv[1:] else range(1, 281):
        render(n)
