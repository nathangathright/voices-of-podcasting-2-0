"""Stage one episode for review or accept its reviewed files into the local catalog."""

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

from analysis.inputs import CACHE_ROOT, TRANSCRIPT_CACHE, parse_srt

sys.path.insert(0, str(Path(__file__).parent / "vtt"))
from community_refs import ROOT, record_roster, roster
from community_guard import guarded, prepare
from community_turns import norm, render
from render import baseline
from turns import parse_turns
import numpy as np

SOURCE = Path("src/data/source")
VTT = Path(".cache/vtt")
PYTHON = ".venv-diarization/bin/python"
WHISPER = ["uv", "run", "--python", "3.13", "--with", "mlx-whisper", "python"]


def fetch(url, dest):
    if not url or not url.startswith(("https://", "http://")):
        raise ValueError(f"Missing or invalid URL for {dest.name}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        path = Path(tmp) / dest.name
        with (
            urllib.request.urlopen(url, timeout=120) as response,
            path.open("wb") as out,
        ):
            shutil.copyfileobj(response, out)
        path.replace(dest)


def recording(record):
    path = CACHE_ROOT / "audio" / (record["episodeId"] + ".mp3")
    if not path.exists():
        fetch(record["audioUrl"], path)
    return path


def usable(path, duration):
    if not path.exists():
        return False
    try:
        cues = parse_srt(path.read_text(encoding="utf-8-sig"))
        return bool(
            cues
            and cues[0].start < 60
            and abs(cues[-1].end - duration) < 100
            and all(0 <= c.start < c.end <= duration + 2 for c in cues)
            and all(a.start <= b.start for a, b in zip(cues, cues[1:]))
        )
    except ValueError:
        return False


def align(n, audio, duration):
    key = audio.stem
    local = Path("src/data/transcripts") / (key + ".srt")
    captions = TRANSCRIPT_CACHE / local.name
    record = json.loads((ROOT / "drafts" / (key + ".json")).read_text())
    origin = record.get("transcriptOrigin", "publisher")
    if local.exists():
        captions = local
        if not usable(local, duration):
            raise ValueError(f"Check the timing of {local}")
    elif not usable(captions, duration):
        captions.parent.mkdir(parents=True, exist_ok=True)
        if record.get("transcriptSourceUrl"):
            try:
                fetch(record["transcriptSourceUrl"], captions)
            except OSError as error:
                print("Caption download failed", error)
        if not usable(captions, duration):
            origin = "whisper-small.en"
            prompt = "Podcasting 2.0, " + ", ".join(roster(n))
            subprocess.run(
                [*WHISPER, "scripts/vtt/transcribe.py", audio, captions, prompt],
                check=True,
            )
            if not usable(captions, duration):
                raise ValueError(f"Review generated captions at {captions}")
    lib = VTT / "align.dylib"
    if not lib.exists():
        subprocess.run(
            ["cc", "-O3", "-dynamiclib", "scripts/vtt/align.c", "-o", lib], check=True
        )
    subprocess.run([*WHISPER, "scripts/vtt/align.py", str(n)], check=True)
    return origin


def approve(n, draft, source, staged, report, output):
    record = json.loads(draft.read_text())
    if record.get("pendingCredits") or record["episodeId"] != f"pc20-{n}":
        raise ValueError("Review guest credits before approval")
    if (
        source.exists()
        and json.loads(source.read_text()).get("transcriptStatus") != "missing"
    ):
        raise ValueError("Refusing to replace an existing episode")
    review = json.loads(report.read_text())
    if review["draftHash"] != hashlib.sha256(draft.read_bytes()).hexdigest():
        raise ValueError("Metadata changed after processing. Stage the episode again.")
    words = list(parse_turns(staged.read_text()))
    if any(w[2] == "Unassigned" for w in words):
        raise ValueError("Unassigned voices remain")
    voices = {word[2] for word in words}
    expected = set(record_roster(record))
    live = {
        name for name in voices
        if name != "Recorded audio" and not name.endswith(" (recording)")
    }
    missing = expected - voices - {"Adam Curry", "Dave Jones", "Recorded audio"}
    extra = live - expected
    if missing or extra:
        raise ValueError(f"Review guest credits: missing live turns {sorted(missing)}, uncredited voices {sorted(extra)}")
    if output.exists() or Path(f"src/data/corrections/pc20-{n}.json").exists():
        raise ValueError("Refusing to overwrite a baseline or corrections")
    record.update(transcriptStatus="local", transcriptWords=len(words))
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb") as out:
        out.write(staged.read_bytes())
    try:
        tmp = source.with_suffix(".tmp")
        tmp.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
        tmp.replace(source)
    except BaseException:
        output.unlink()
        raise
    draft.unlink()
    subprocess.run(["npm", "run", "correct-terms", "--", str(n), "--write"], check=True)
    subprocess.run(["npm", "run", "build"], check=True)
    print(f"To publish this baseline, run npm run mirror-transcripts -- {n} --publish")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("episode", type=int)
    parser.add_argument("--api", type=Path)
    parser.add_argument(
        "--approve", action="store_true", help="Accept the staged VTT and build locally"
    )
    args = parser.parse_args()
    n = args.episode
    if n <= 0:
        parser.error("Expected a positive episode number")
    key = f"pc20-{n}"
    source = SOURCE / f"episodes/{key}.json"
    draft = ROOT / f"drafts/{key}.json"
    staged = ROOT / f"output/{key}.vtt"
    report = ROOT / f"reports/{n}.json"
    output = VTT / f"output/{key}.vtt"
    if args.approve:
        return approve(n, draft, source, staged, report, output)
    for folder in (draft.parent, staged.parent, report.parent, ROOT / "features", VTT):
        folder.mkdir(parents=True, exist_ok=True)
    if not draft.exists():
        if source.exists():
            shutil.copyfile(source, draft)
        else:
            cmd = [
                sys.executable,
                "scripts/import-episodes.py",
                "--episode",
                str(n),
                "--draft",
                draft,
                "--write",
            ]
            if args.api:
                cmd.extend(["--api", args.api])
            subprocess.run(cmd, check=True)
            if not draft.exists():
                parser.error(
                    f"Episode {n} absent from feed. Supply --api with a Podcast Index response."
                )
    record = json.loads(draft.read_text())
    if record.get("episodeId") != key or record.get("episodeNumber") != n:
        parser.error(f"Episode identity mismatch in {draft}")
    if record.get("pendingCredits"):
        parser.error(
            f"Review {draft}. Add confirmed speaker IDs to guestAppearances, remove pendingCredits and rerun."
        )
    roster(n)
    if record.get("transcriptStatus") == "mirrored" and not output.exists():
        subprocess.run(["npm", "run", "transcripts"], check=True)
    audio = recording(record)
    duration = float(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "csv=p=0",
                audio,
            ]
        )
    )
    record["durationSeconds"] = round(duration)
    if output.exists():
        text = output.read_text()
    else:
        if not (VTT / f"words/{key}.json").exists():
            record["transcriptOrigin"] = align(n, audio, duration)
        text = baseline(n, round(duration * 1000))
    draft.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n")
    refs = ROOT / "references.npz"
    if not refs.exists():
        if not (VTT / "output/pc20-278.vtt").exists():
            subprocess.run(["npm", "run", "transcripts"], check=True)
        anchor = SOURCE / "episodes/pc20-278.json"
        recording(json.loads(anchor.read_text()))
        guarded([PYTHON, "scripts/vtt/community_refs.py"])
    prepare(PYTHON, n)
    with np.load(refs) as f:
        render(n, f["labels"], norm(f["vectors"]), text)
    review = json.loads(report.read_text())
    review["draftHash"] = hashlib.sha256(draft.read_bytes()).hexdigest()
    report.write_text(json.dumps(review, indent=2) + "\n")
    print(f"Review {draft}, {staged} and {report}.")
    if not output.exists():
        print(f"Accept locally with npm run process-episode -- {n} --approve")


if __name__ == "__main__":
    main()
