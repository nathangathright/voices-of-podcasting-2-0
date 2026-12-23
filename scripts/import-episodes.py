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
sys.path.insert(0, str(ROOT / "tools/community"))
import generate as board
import update_from_api_response as community


def candidates(args):
    if args.api:
        items = community.build_api_episode_candidates(json.loads(args.api.read_text()))
        for number, item in items.items():
            yield dict(episodeNumber=number, title=item["title"], link=item["link"],
                       audioUrl=item["enclosure_url"], transcriptUrl=item["transcript_url"],
                       participants=[board.canonical_speaker(name, "guest") for name in item["guests"]])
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
