"""Import episode metadata without changing existing records or publishing guessed credits."""
import argparse
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src/data/source"
BOARD = ROOT / "tools/boardroom"
CACHE = BOARD / ".cache/podcasting20"
sys.path.insert(0, str(BOARD / "tools/podcasting20_leaderboard"))
import generate as board


def api_candidates(response):
    episodes = {}
    for item in response.get("items", []):
        title = (item.get("title") or "").strip()
        number = board.extract_episode_number(title)
        link = (item.get("link") or "").strip()
        audio = (item.get("enclosureUrl") or "").strip()
        if number is None or not link or not audio:
            continue

        guests = {}
        for person in item.get("persons") or []:
            name = (person.get("name") or "").strip()
            if not name or (person.get("role") or "").strip().lower() != "guest":
                continue
            speaker = board.canonical_speaker(name, None)
            if speaker["roleBucket"] == "guest":
                guests[speaker["speakerId"]] = speaker

        episodes[number] = dict(
            episodeNumber=number, title=title, link=link, audioUrl=audio,
            transcriptUrl=(item.get("transcriptUrl") or "").strip() or None,
            participants=list(guests.values()),
        )
    return episodes.values()


def candidates(args):
    if args.api:
        yield from api_candidates(json.loads(args.api.read_text()))
    elif args.cache:
        for path in sorted((CACHE / "diarization").glob("pc20-*.json")):
            item = json.loads(path.read_text())
            item["episodeNumber"] = int(path.stem.split("-")[1])
            yield item
    elif args.archive:
        yield from board.load_merged_episodes()
    else:
        yield from board.merge_manifest(board.parse_rss(), {}, {}, {}, board.load_speaker_metadata())


def url(value):
    parsed = urlparse(value or "")
    return value if parsed.scheme in ("http", "https") and parsed.hostname else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--api", type=Path, help="Podcast Index response JSON")
    mode.add_argument("--cache", action="store_true", help="offline Boardroom artifacts")
    mode.add_argument("--archive", action="store_true", help="RSS plus historical sources")
    parser.add_argument("--write", action="store_true", help="create missing files")
    args = parser.parse_args()
    count = 0
    for item in candidates(args):
        n = item["episodeNumber"]
        key = f"pc20-{n}"
        path = SOURCE / "episodes" / f"{key}.json"
        if path.exists() or not url(item.get("audioUrl")):
            continue
        duration = item.get("durationSeconds")
        audio = CACHE / "audio" / f"{key}.mp3"
        if args.cache and audio.exists():
            duration = round(float(subprocess.check_output([
                "ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "csv=p=0", str(audio)])))
        names = [p["displayName"] for p in item["participants"] if p["roleBucket"] != "host"]
        record = dict(episodeId=key, episodeNumber=n, title=item["title"].removeprefix(f"Episode {n}: "),
                      publishedAt=item.get("publishedAt"), episodeUrl=url(item.get("link")),
                      durationSeconds=duration, guestAppearances=[], audioUrl=item["audioUrl"],
                      transcriptSourceUrl=url(item.get("transcriptUrl")), transcriptStatus="missing")
        if names:
            record["pendingCredits"] = names
        print(key, record["title"], names)
        if args.write:
            with path.open("x") as output:
                json.dump(record, output, indent=2, ensure_ascii=False)
                output.write("\n")
        count += 1
    print(count, "created" if args.write else "available (dry run)")


if __name__ == "__main__":
    main()
