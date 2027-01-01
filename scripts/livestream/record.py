"""Record and transcribe the Podcasting 2.0 livestream. launchd runs this on Fridays at 12:15.

The station broadcasts around the clock, so its "live" flag decides when the show
is on. If the station cannot be read, the feed's liveItem status is used instead.
"""

import argparse
import datetime
import fcntl
import json
import os
import plistlib
import re
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts/vtt"))
from community_guard import guarded

STREAM = "https://listen.voidzero.stream/radio"
STATION = "https://voidzero.stream/api/v1/now-playing"
FEED = "https://feeds.podcastindex.org/pc20.xml"
OUT = Path(".cache/livestream")
# Started directly because the memory guard would only see the wrapper under "uv run".
PYTHON = ".venv-livestream/bin/python"
LABEL = "org.podcasting20.livestream"
BYTES_PER_SECOND = 32000  # 16 kHz, 16-bit mono
POLL = 15
NO_SHOW = 105 * 60  # give up if the show has not started by 14:00
GRACE = 5 * 60  # survive a dropped connection before calling the show over
LONGEST = 5 * 3600
TAIL = 8  # published episodes often keep a last joke, which starts within 7 seconds
LEAD = 60  # audio kept from before the flag changed
MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december"
NAME = r"podcasting\s+(?:2\.0|2\.?\s?o|two[\s.]point[\s.](?:oh?|zero))"
OPENING = re.compile(rf"{NAME},?\s+for\s+(?:\w+day,?\s+)?(?:{MONTHS})\b", re.I)
CLOSING = re.compile(rf"listening\s+to\s+{NAME}", re.I)
SIGN_OFF = re.compile(r"go,?\s+podcasting", re.I)


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read().decode()


def station_live(reply):
    """Other shows go live here too. A live show the station does not name counts."""
    if not isinstance(reply["live"], bool):
        raise ValueError("The station changed its live flag")
    show = reply.get("show")
    return reply["live"] and (not show or "podcasting 2.0" in json.dumps(show).lower())


def feed_live(feed):
    statuses = re.findall(r"<podcast:liveItem\b[^>]*\bstatus=[\"'](\w+)", feed)
    if not statuses:
        raise ValueError("No liveItem in the feed")
    return "live" in statuses


def read_live():
    """Return True, False, or None when neither source can be read."""
    errors = []
    for source, url, parse in (
        ("station", STATION, lambda text: station_live(json.loads(text))),
        ("feed", FEED, feed_live),
    ):
        try:
            text = get(url)
            return parse(text), source, text[:600] if source == "station" else ""
        except (OSError, ValueError, KeyError, TypeError) as error:
            errors.append(f"{source}: {error}")
    return None, "none", "; ".join(errors)


class Show:
    """Turn live readings into waiting, on, over or absent."""

    def __init__(self, now):
        self.began = now
        self.start = self.last_live = None

    def update(self, live, now):
        if live:
            self.start = now if self.start is None else self.start
            self.last_live = now
        elif live is None and self.start is not None:
            self.last_live = now  # an unreadable flag does not end the show
        if now - self.began >= LONGEST:
            return "over"
        if self.start is not None:
            return "over" if now - self.last_live >= GRACE else "on"
        # Keep recording if nothing could be read, so an outage cannot lose a show.
        if live is False and now - self.began >= NO_SHOW:
            return "absent"
        return "waiting"


class Recorder:
    """Keep ffmpeg running. Save the MP3 and decode a copy that can be read mid-show."""

    def __init__(self, folder):
        self.folder = folder
        self.pcm = folder / "audio.pcm"
        self.count = 0
        self.process = None

    def check(self):
        if self.process and self.process.poll() is None:
            return
        if self.pcm.exists() and self.pcm.stat().st_size % 2:
            os.truncate(self.pcm, self.pcm.stat().st_size - 1)
        self.count += 1
        log(f"Recording part {self.count}")
        with self.pcm.open("ab") as out, (self.folder / "ffmpeg.log").open("ab") as err:
            self.process = subprocess.Popen(
                ["ffmpeg", "-nostdin", "-loglevel", "warning", "-rw_timeout", "30000000",
                 "-i", STREAM,
                 "-map", "0:a", "-c", "copy", self.folder / f"audio-{self.count}.mp3",
                 "-map", "0:a", "-ac", "1", "-ar", "16000", "-f", "s16le",
                 "-flush_packets", "1", "pipe:1"],
                stdout=out, stderr=err,
            )

    def seconds(self):
        return self.pcm.stat().st_size / BYTES_PER_SECOND if self.pcm.exists() else 0

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()


def transcribe(folder, start, outcome):
    """Run the worker until it finishes. It resumes where it stopped."""
    failures = 0
    command = [PYTHON, "scripts/livestream/transcribe.py", str(folder), str(start)]
    while True:
        try:
            guarded(command)
            outcome["transcribed"] = True
            return
        except RuntimeError as error:  # another inference job has the lock
            log(str(error))
        except (MemoryError, OSError, subprocess.CalledProcessError) as error:
            failures += 1
            log(f"Transcription stopped ({failures} of 3): {error}")
            if failures == 3:
                return
        time.sleep(60)


def load_segments(folder):
    path = folder / "segments.jsonl"
    if not path.exists():
        return []
    return [s for line in path.read_text().splitlines() for s in json.loads(line)["segments"]]


def episode_bounds(segments):
    """Find the spoken opening and sign-off. Either is None if it was not heard."""
    text, starts = "", []
    for segment in segments:
        starts.append(len(text))
        text += segment["text"].strip() + " "

    def segment_at(position):
        return segments[max(i for i, s in enumerate(starts) if s <= position)]

    opening = OPENING.search(text)
    first = segment_at(opening.start())["start"] if opening else None
    last = None
    for closing in CLOSING.finditer(text, opening.end() if opening else 0):
        end = segment_at(closing.end() - 1)["end"]
        sign_off = SIGN_OFF.search(text, closing.end())
        if sign_off and segment_at(sign_off.start())["start"] - end < 60:
            end = segment_at(sign_off.end() - 1)["end"]
        last = end
    return first, last


def timestamp(seconds):
    ms = round(seconds * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"


def vtt(segments, first=0, last=float("inf")):
    cues = [
        f"{timestamp(s['start'] - first)} --> {timestamp(s['end'] - first)}\n{s['text'].strip()}\n"
        for s in segments
        if s["start"] >= first and s["start"] < last
    ]
    return "\n".join(["WEBVTT\n", *cues])


def log(message):
    print(f"{datetime.datetime.now():%F %T} {message}", flush=True)


def notify(message):
    log(message)
    subprocess.run(
        ["osascript", "-e", "on run argv", "-e",
         'display notification (item 1 of argv) with title "Podcasting 2.0 livestream"',
         "-e", "end run", message],
        check=False, capture_output=True,
    )


def finish(folder, outcome):
    segments = load_segments(folder)
    (folder / "full.vtt").write_text(vtt(segments))
    first, last = episode_bounds(segments)
    if first is not None:
        (folder / "episode.vtt").write_text(vtt(segments, first, last + TAIL if last else float("inf")))
    result = {"opening": first, "closing": last, "transcribed": bool(outcome.get("transcribed"))}
    (folder / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    if not result["transcribed"]:
        return notify(f"Transcription failed. The recording is in {folder}.")
    (folder / "audio.pcm").unlink()
    missing = [name for name in ("opening", "closing") if result[name] is None]
    notify(
        f"Transcript ready in {folder}."
        + (f" Check the {' and '.join(missing)}, which did not match." if missing else "")
    )


def run():
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("The livestream is already being recorded")
        folder = OUT / f"{datetime.datetime.now():%Y-%m-%d-%H%M}"
        folder.mkdir()
        show, recorder = Show(time.monotonic()), Recorder(folder)
        worker, outcome, previous = None, {}, None
        try:
            while True:
                recorder.check()
                live, source, detail = read_live()
                state = show.update(live, time.monotonic())
                if (live, source, state) != previous:
                    log(f"{state}: live={live} from {source} at {recorder.seconds():.0f}s {detail}")
                    previous = (live, source, state)
                if state == "on" and not worker:
                    start = max(0, recorder.seconds() - LEAD)
                    worker = threading.Thread(target=transcribe, args=(folder, start, outcome))
                    worker.start()
                if state in ("over", "absent"):
                    break
                time.sleep(POLL)
        finally:
            recorder.stop()
            (folder / "done").touch()  # lets the worker finish what was recorded
        if state == "absent":
            for path in folder.iterdir():
                path.unlink()
            folder.rmdir()
            return notify("No show this week.")
        if not worker:  # nothing could be read all afternoon
            transcribe(folder, 0, outcome)
        else:
            worker.join()
        finish(folder, outcome)


def install():
    if not (REPO / PYTHON).exists():
        subprocess.run(["uv", "venv", "--python", "3.13", ".venv-livestream"], check=True)
    subprocess.run(["uv", "pip", "install", "--python", PYTHON, "mlx-whisper"], check=True)
    path = Path.home() / f"Library/LaunchAgents/{LABEL}.plist"
    logs = REPO / OUT
    logs.mkdir(parents=True, exist_ok=True)
    path.write_bytes(plistlib.dumps({
        "Label": LABEL,
        "ProgramArguments": ["/usr/bin/caffeinate", "-i", sys.executable, str(Path(__file__).resolve())],
        "WorkingDirectory": str(REPO),
        "EnvironmentVariables": {"PATH": "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"},
        "StartCalendarInterval": {"Weekday": 5, "Hour": 12, "Minute": 15},
        "StandardOutPath": str(logs / "launchd.log"),
        "StandardErrorPath": str(logs / "launchd.log"),
    }))
    domain = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", f"{domain}/{LABEL}"], check=False, capture_output=True)
    subprocess.run(["launchctl", "bootstrap", domain, path], check=True)
    print(f"Installed {path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", action="store_true", help="Schedule it for Fridays at 12:15 local time")
    args = parser.parse_args()
    os.chdir(REPO)
    install() if args.install else run()
