"""Resume an offline archive run and build the local preview after validation."""

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from community_guard import guarded, prepare
from community_refs import seconds
from community_roster import EXTRA, INTRO, RECORDINGS
from community_turns import ROOT, norm, render
from turns import parse_turns

LOCAL = Path(".cache/vtt/output")
PYTHON = "tools/boardroom/.venv-diarization/bin/python"
EPISODES = range(1, 281)


def stage():
    for directory in ("input", "output", "reports", "features"):
        (ROOT / directory).mkdir(parents=True, exist_ok=True)
    for n in EPISODES:
        path = LOCAL / f"pc20-{n}.vtt"
        snapshot = ROOT / "input" / path.name
        if not snapshot.exists():
            shutil.copy2(path, snapshot)
    if not (ROOT / "references.npz").exists():
        guarded([PYTHON, "scripts/vtt/community_refs.py"])
    with np.load(ROOT / "references.npz") as refs:
        labels, vectors = refs["labels"], norm(refs["vectors"])
    for n in EPISODES:
        prepare(PYTHON, n)
        render(n, labels, vectors)


def validate():
    summary = []
    for n in EPISODES:
        key = f"pc20-{n}.vtt"
        base = (ROOT / "input" / key).read_text()
        text = (ROOT / "output" / key).read_text()
        if (LOCAL / key).read_text() not in (base, text):
            raise ValueError(f"Local baseline changed for {key}")
        before = list(parse_turns(base))
        after = list(parse_turns(text))
        expected = {w[2] for w in before}
        if n in EXTRA:
            expected = {"Adam Curry", "Dave Jones", *EXTRA[n]}
        expected.update(k for _, _, k in RECORDINGS.get(n, ()))
        if expected != {w[2] for w in after}:
            raise ValueError(f"Speaker roster changed for {key}")
        for (a, b, _, w), (x, y, k, v) in zip(before, after, strict=True):
            if (a, b, w) != (x, y, v):
                raise ValueError(f"Timing or text changed for {key}")
            if seconds(a) < INTRO.get(n, 0) and k not in (
                "Adam Curry",
                "Dave Jones",
                "Speaker 3",
            ):
                raise ValueError(f"Early guest in {key}")
        summary.append(json.loads((ROOT / f"reports/{n}.json").read_text()))
    (ROOT / "summary.json").write_text(json.dumps(summary, indent=2))
    print(
        "Validated",
        len(summary),
        "episodes",
        sum(x["words"] for x in summary),
        "words",
        sum(x["changed"] for x in summary),
        "reassigned",
    )
    print("Review", [(x["episode"], x["flags"]) for x in summary if x["flags"]])


def install():
    validate()
    for n in EPISODES:
        key = f"pc20-{n}.vtt"
        path = LOCAL / key
        temp = path.with_suffix(".community.tmp")
        shutil.copyfile(ROOT / "output" / key, temp)
        temp.replace(path)
    subprocess.run(["npm", "run", "build"], check=True)
    print("Local preview rebuilt", time.ctime())


if __name__ == "__main__":
    if "--install-only" not in sys.argv:
        stage()
    install()
