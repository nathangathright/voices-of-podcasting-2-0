"""Assign exclusive Community-1 turns, verify each word and stage lossless VTTs."""

import itertools
import json
from collections import Counter

import numpy as np
from community_refs import ROOT, roster, seconds, timeline_path
from community_roster import GUEST_WINDOWS, INTRO, RECORDINGS, SAMPLES
from scipy.optimize import linear_sum_assignment
from turns import format_turns, parse_turns


def norm(x):
    if not np.isfinite(x).all():
        raise ValueError("Invalid voice vector")
    return x / np.linalg.norm(x, axis=-1, keepdims=True).clip(min=1e-7)


def profile(v):
    ranks = np.median(v @ v.T, axis=1)
    return norm(v[ranks >= np.median(ranks)].mean(0))


def match(n, names, emb, labels, vectors):
    profiles = []
    origins = {}
    for name in names:
        same = labels[:, 0] == name
        other = same & (labels[:, 1] != str(n))
        if other.any():
            origins[name] = "cross-episode"
            profiles.append(profile(vectors[other]))
        elif same.any() and n != 96:
            origins[name] = "same episode"
            profiles.append(profile(vectors[same]))
        else:
            origins[name] = "by elimination"
            profiles.append(np.zeros(emb.shape[1]))
    if n in SAMPLES:
        with np.load(ROOT / f"features/windows-{n}.npz") as f:
            times, acoustic = f["times"], norm(f["vectors"])
        for name, centers in SAMPLES[n].items():
            examples = [norm(acoustic[abs(times - t) < 1.25].mean(0)) for t in centers]
            profiles[names.index(name)] = norm(np.mean(examples, axis=0))
            origins[name] = "checked recording"
    profiles = np.stack(profiles)
    sims = emb @ profiles.T
    cluster, speaker = linear_sum_assignment(-sims)
    mapping = dict(zip(cluster.tolist(), speaker.tolist()))
    scores = {}
    for i, k in mapping.items():
        scores[names[k]] = round(float(sims[i, k]), 4)
        if origins[names[k]] == "by elimination":
            profiles[k] = emb[i]
    return mapping, profiles, origins, scores


def assign(words, ann, names, times, scores, n):
    j = 0
    out = []
    switches = weak = 0
    # Exclude guests through the known host-only introductions.
    cutoff = INTRO.get(n, 0)
    windows = {names.index(name): span for name, span in GUEST_WINDOWS.get(n, {}).items()}
    hosts = [r for r in ann if r[2] < 2]

    def distance(r):
        return max(r[0] - b, a - r[1], 0)

    for start, end, old, word in words:
        a, b = seconds(start), seconds(end)
        while j + 1 < len(ann) and ann[j][1] < a:
            j += 1
        overlap = Counter()
        for i in range(j, len(ann)):
            x, y, k = ann[i]
            if x >= b:
                break
            if min(b, y) > max(a, x):
                overlap[k] += min(b, y) - max(a, x)
        k = (
            max(overlap, key=overlap.get)
            if overlap
            else min(ann[max(0, j - 1) : j + 2], key=distance)[2]
        )
        if a < cutoff and k >= 2:
            k = min(hosts, key=distance)[2]
        excluded = [idx for idx, (lo, hi) in windows.items() if not lo <= a < hi]
        if k in excluded:
            k = min(hosts, key=distance)[2]
        i = np.searchsorted(times, (a + b) / 2)
        if 0 < i < len(times):
            s = (scores[i] + scores[i - 1]) / 2
            if a < cutoff:
                s[2:] = -1
            s[excluded] = -1
            best = int(s.argmax())
            if s[best] >= 0.35 and s[best] - s[k] >= 0.15:
                k = best
                switches += 1
            if s[best] < 0.35:
                weak += 1
        # Preserve recorded inserts, the reviewed guest exchange and the outro.
        fixed = old in ("Outro", "Speaker 3") or (n == 96 and 1473 <= a < 1521.5)
        voice = old if fixed else names[k]
        for lo, hi, label in RECORDINGS.get(n, ()):
            if lo <= a < hi:
                voice = label
                break
        out.append((start, end, voice, word))
    return out, switches, weak


def render(n, labels, vectors, baseline_text):
    key = f"pc20-{n}.vtt"
    words = list(parse_turns(baseline_text))
    names = roster(n)
    data = json.loads(timeline_path(n).read_text())
    emb = norm(np.array(data["emb"]))
    if len(emb) != len(names):
        raise ValueError(
            f"Expected {len(names)} speaker clusters, got {len(emb)}. Check credits and cached features for {n}."
        )
    mapping, profiles, origins, confidence = match(n, names, emb, labels, vectors)
    ann = [(a, b, mapping[k]) for a, b, k in data["exclusive"]]
    with np.load(ROOT / f"features/windows-{n}.npz") as f:
        times = f["times"]
        scores = norm(f["vectors"]) @ profiles.T
    updated, overrides, weak = assign(words, ann, names, times, scores, n)
    text = format_turns(updated)
    if list(parse_turns(text)) != updated or any(
        (a, b, w) != (x, y, v)
        for (a, b, _, w), (x, y, _, v) in zip(words, updated, strict=True)
    ):
        raise ValueError(f"Lossy render {n}")

    def counts(rows):
        return Counter(row[2] for row in rows)

    def turns(rows):
        return 1 + sum(a[2] != b[2] for a, b in itertools.pairwise(rows))

    before, after = counts(words), counts(updated)
    changed = sum(a[2] != b[2] for a, b in zip(words, updated))
    flags = []
    if set(names) | (set(before) & {"Outro", "Speaker 3"}) | {
        k for _, _, k in RECORDINGS.get(n, ())
    } != set(after):
        flags.append("speaker list changed")
    if any(
        s < 0.35 and origins[name] != "by elimination" for name, s in confidence.items()
    ):
        flags.append("weak cluster match")
    if "by elimination" in origins.values():
        flags.append("check identities inferred by elimination")
    if "Unassigned" not in before and changed > 0.25 * len(words):
        flags.append("large label change")
    if any(
        after[name] < 0.4 * before[name] or after[name] > 2.5 * before[name]
        for name in before
        if name != "Unassigned"
    ):
        flags.append("large speaker count change")
    report = {
        "episode": n,
        "words": len(words),
        "changed": changed,
        "overrides": overrides,
        "weak": weak,
        "before": before,
        "after": after,
        "old_turns": turns(words),
        "turns": turns(updated),
        "references": origins,
        "similarity": confidence,
        "flags": flags,
    }
    for path, content in [
        (ROOT / "output" / key, text),
        (ROOT / f"reports/{n}.json", json.dumps(report, indent=2)),
    ]:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(content)
        tmp.replace(path)
    print(n, len(words), changed, flags, flush=True)
