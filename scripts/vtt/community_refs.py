"""Build offline speaker profiles from long turns in the pre-run VTT snapshot."""

import html
import json
from itertools import groupby
from pathlib import Path

import numpy as np
from turns import parse_turns

ROOT = Path(".cache/community")


def seconds(s):
    h, m, t = s.split(":")
    return int(h) * 3600 + int(m) * 60 + float(t)


def roster(n):
    source = Path("src/data/source")
    guests = json.loads((source / f"episodes/pc20-{n}.json").read_text())[
        "guestAppearances"
    ]
    names = ["Adam Curry", "Dave Jones"]
    for guest in guests:
        speaker = source / "speakers" / (guest["speakerId"] + ".json")
        names.append(
            html.escape(json.loads(speaker.read_text())["displayName"], quote=False)
        )
    return names


def enroll():
    from community_audio import Pipeline, audio, torch

    torch.set_num_threads(4)
    p = Pipeline.from_pretrained("pyannote/speaker-diarization-community-1")
    vectors, labels = [], []
    for n in range(1, 281):
        names = roster(n)
        wanted = names[2:]
        if n in (97, 185, 278, 279):
            wanted += names[:2]
        if not wanted:
            continue
        spans = {name: [] for name in wanted}
        words = parse_turns((ROOT / f"input/pc20-{n}.vtt").read_text())
        for name, group in groupby(words, key=lambda w: w[2]):
            rows = list(group)
            if name in spans:
                a, b = seconds(rows[0][0]), seconds(rows[-1][1])
                if b - a >= 8:
                    spans[name].append((b - a, a, b))
        wav = audio(n)
        clips = []
        for name, turns in spans.items():
            selected = [t for t in turns if t[0] >= 16] or turns
            for _, a, b in sorted(selected, reverse=True)[:6]:
                start = round((a + b) / 2 - 4)
                clips.append(wav[:, 16000 * start : 16000 * (start + 8)])
                labels.append((name, n, start))
            if not selected:
                print("No long sample", n, name)
        with torch.inference_mode():
            for i in range(0, len(clips), 8):
                vectors.append(p._embedding(torch.stack(clips[i : i + 8])))
    np.savez(ROOT / "references.npz", vectors=np.vstack(vectors), labels=labels)
    print(len(labels), "clips", len({a for a, _, _ in labels}), "names")


if __name__ == "__main__":
    enroll()
