"""Import episode metadata without changing existing records or publishing guessed credits."""

import argparse
import html
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

from analysis import inputs as analysis

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src/data/source"


def api_candidates(response):
    episodes = {}
    for item in response.get("items", []):
        title = (item.get("title") or "").strip()
        number = analysis.extract_episode_number(title)
        link = (item.get("link") or "").strip()
        audio = (item.get("enclosureUrl") or "").strip()
        if number is None or not link or not audio:
            continue

        guests = {}
        for person in item.get("persons") or []:
            name = (person.get("name") or "").strip()
            if not name or (person.get("role") or "").strip().lower() != "guest":
                continue
            speaker = analysis.canonical_speaker(name, None)
            if speaker["roleBucket"] == "guest":
                guests[speaker["speakerId"]] = speaker

        published = item.get("datePublished")
        episodes[number] = dict(
            publishedAt=datetime.fromtimestamp(published, UTC)
            .isoformat()
            .replace("+00:00", "Z")
            if isinstance(published, (int, float))
            else None,
            durationSeconds=item.get("duration"),
            episodeNumber=number,
            title=title,
            description=item.get("description") or "",
            link=link,
            audioUrl=audio,
            transcriptUrl=(item.get("transcriptUrl") or "").strip() or None,
            participants=list(guests.values()),
        )
    return episodes.values()


def credit_hint(item):
    # Guests sometimes appear only in the publisher's summary, without person tags.
    text = html.unescape(re.sub(r"<[^>]+>", " ", item.get("description") or ""))
    summary = re.split(r"\bshow\s*notes\b", " ".join(text.split()), maxsplit=1, flags=re.I)[0][:600]
    if re.search(r"\b(?:joined by|welcomes?|guest[s]?|joins? (?:us|adam|dave))\b", summary, re.I):
        return summary
    return None


def candidates(args):
    if args.api:
        yield from api_candidates(json.loads(args.api.read_text()))
    else:
        yield from analysis.parse_rss().values()


def url(value):
    parsed = urlparse(value or "")
    return value if parsed.scheme in ("http", "https") and parsed.hostname else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", type=Path, help="Podcast Index response JSON")
    parser.add_argument("--episode", type=int)
    parser.add_argument(
        "--draft", type=Path, help="Stage one episode outside the catalog"
    )
    parser.add_argument("--write", action="store_true", help="create missing files")
    args = parser.parse_args()
    if args.draft and not args.episode:
        parser.error("--draft requires --episode")
    count = 0
    for item in candidates(args):
        n = item["episodeNumber"]
        if args.episode and args.episode != n:
            continue
        key = f"pc20-{n}"
        path = args.draft or SOURCE / "episodes" / f"{key}.json"
        if path.exists() or not url(item.get("audioUrl")):
            continue
        duration = item.get("durationSeconds")
        names = [
            p["displayName"] for p in item["participants"] if p["roleBucket"] != "host"
        ]
        record = dict(
            episodeId=key,
            episodeNumber=n,
            title=re.sub(r'^"([^"]*)"$', r"\1", item["title"].removeprefix(f"Episode {n}: ")),
            publishedAt=item.get("publishedAt"),
            episodeUrl=url(item.get("link")),
            durationSeconds=duration,
            guestAppearances=[],
            audioUrl=item["audioUrl"],
            transcriptSourceUrl=url(item.get("transcriptUrl")),
            transcriptStatus="missing",
        )
        hint = credit_hint(item)
        if names or hint:
            record["pendingCredits"] = list(dict.fromkeys(names)) or [hint]
            if hint:
                print("Review show notes:", hint)
        print(key, record["title"], names)
        if args.write:
            with path.open("x") as output:
                json.dump(record, output, indent=2, ensure_ascii=False)
                output.write("\n")
        count += 1
    print(count, "created" if args.write else "available (dry run)")


if __name__ == "__main__":
    main()
