"""Build offline speaker profiles from long turns in the baseline transcripts."""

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


def episode_record(n):
    path = Path(f"src/data/source/episodes/pc20-{n}.json")
    draft = ROOT / "drafts" / path.name
    return json.loads((draft if draft.exists() else path).read_text())


def timeline_path(n, root=ROOT):
    # Speaker count changes invalidate the clustering but not the voice windows.
    count = len(roster(n))
    features = root / "features"
    path = features / f"{n}-{count}speakers.json"
    if not path.exists():
        for legacy in (features / f"{n}-extra.json", features / f"{n}.json"):
            if legacy.exists() and len(json.loads(legacy.read_text())["emb"]) == count:
                return legacy
    return path


def roster(n):
    return record_roster(episode_record(n))


def record_roster(record):
    source = Path("src/data/source")
    guests = record["guestAppearances"]
    names = ["Adam Curry", "Dave Jones"]
    for guest in guests:
        speaker = source / "speakers" / (guest["speakerId"] + ".json")
        person = json.loads(speaker.read_text())
        name = html.escape(person["displayName"], quote=False)
        if name in names or person.get("roleBucket", "guest") != "guest":
            raise ValueError(f"Invalid or duplicate guest {name}")
        names.append(name)
    if record.get("hasRecordedAudio"):
        names.append("Recorded audio")
    return names


def enroll():
    from community_audio import Pipeline, audio, torch

    torch.set_num_threads(4)
    p = Pipeline.from_pretrained("pyannote/speaker-diarization-community-1")
    vectors, labels = [], []
    for path in sorted(Path(".cache/vtt/output").glob("pc20-*.vtt")):
        n = int(path.stem.split("-")[1])
        if not Path(f".cache/podcasting20/audio/pc20-{n}.mp3").exists():
            continue
        names = roster(n)
        wanted = [name for name in names[2:] if name != "Recorded audio"]
        if n in (97, 185, 278, 279):
            wanted += names[:2]
        if not wanted:
            continue
        spans = {name: [] for name in wanted}
        corrected = Path("src/data/corrections") / path.name
        if corrected.is_file() and corrected.with_suffix(".json").is_file():
            path = corrected
        words = parse_turns(path.read_text())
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
    if not {"Adam Curry", "Dave Jones"} <= {name for name, _, _ in labels}:
        raise ValueError(
            "Missing host samples. Prepare baseline transcripts and cache episode 278 audio."
        )
    np.savez(ROOT / "references.npz", vectors=np.vstack(vectors), labels=labels)
    print(len(labels), "clips", len({a for a, _, _ in labels}), "names")


if __name__ == "__main__":
    enroll()
