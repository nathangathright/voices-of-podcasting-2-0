"""RSS metadata and caption inputs shared by import and alignment."""

import re
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE_ROOT = ROOT / ".cache/podcasting20"
TRANSCRIPT_CACHE = CACHE_ROOT / "transcripts"
RSS_URL = "https://mp3s.nashownotes.com/pc20rss.xml"
RSS_NAMESPACES = {
    "itunes": "http://www.itunes.com/dtds/podcast-1.0.dtd",
    "podcast": "https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md",
}
HOST_NAMES = {"Adam Curry", "Dave Jones"}
SPEAKER_ALIASES = {
    "alecks gates": "Alecks Gates",
    "daniel j lewis": "Daniel J. Lewis",
    "mike van heyde": "Mike Van Heyde",
    'roy "i never call breeze a wallet" sheinfeld': "Roy Sheinfeld",
    "dame jennifer of the pimp database": "Jennifer Isaac Buchanan",
    "dame jennifer of the pimp db": "Jennifer Isaac Buchanan",
    "don kimberlin - aka errhead": "Don Kimberlin - aka errhead",
    "don kimberlin - errhead": "Don Kimberlin - aka errhead",
    "dovydas": "Dovydas Joksas",
    "jennifer isaac buchanan": "Jennifer Isaac Buchanan",
    "martin mauritz": "Martin Mouritzen",
    "mitch downey - podverse": "Mitch Downey",
    "roy scheinfeld": "Roy Sheinfeld",
    "roy sheinfeld - breez": "Roy Sheinfeld",
    "sir alecks gates": "Alecks Gates",
    "steven b": "Steven Bell",
    "todd cochran": "Todd Cochrane",
}
EXPANDED_PEOPLE = {
    "moritz + roland": [
        {"name": "Moritz Kaminski", "role": "guest"},
        {"name": "Roland Bewick", "role": "guest"},
    ],
}
WORD_RE = re.compile(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)?")
EPISODE_NUMBER_RE = re.compile(r"Episode\s+(\d+)", re.IGNORECASE)
GUID_NUMBER_RE = re.compile(r"PC20-(\d+)", re.IGNORECASE)


@dataclass(slots=True)
class Cue:
    start: float
    end: float
    text: str

    @property
    def duration(self) -> float:
        return max(self.end - self.start, 0.0)


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug or "unknown"


def fetch_text(url: str, timeout: float = 60) -> str:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "voices-of-podcasting-2-0/1.0",
            "Accept": "*/*",
        },
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read().decode("utf-8", errors="replace")


def parse_duration(value: str | None) -> int | None:
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return int(value)
    parts = value.split(":")
    if not all(part.isdigit() for part in parts):
        return None
    total = 0
    for part in parts:
        total = total * 60 + int(part)
    return total


def parse_pub_date(value: str | None) -> str | None:
    if not value:
        return None
    try:
        dt = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def extract_episode_number(*values: str | None) -> int | None:
    for value in values:
        if not value:
            continue
        episode_match = EPISODE_NUMBER_RE.search(value)
        if episode_match:
            return int(episode_match.group(1))
        guid_match = GUID_NUMBER_RE.search(value)
        if guid_match:
            return int(guid_match.group(1))
    return None


def parse_srt(content: str) -> list[Cue]:
    cues: list[Cue] = []
    blocks = re.split(r"\r?\n\r?\n", content.strip())
    for block in blocks:
        lines = [line.strip("\ufeff") for line in block.splitlines() if line.strip()]
        if len(lines) < 2:
            continue
        timing_line = lines[1] if "-->" in lines[1] else lines[0]
        text_lines = lines[2:] if "-->" in lines[1] else lines[1:]
        if "-->" not in timing_line:
            continue
        start_raw, end_raw = [part.strip() for part in timing_line.split("-->")]
        start = parse_srt_timestamp(start_raw)
        end = parse_srt_timestamp(end_raw)
        text = " ".join(text_lines).strip()
        if end <= start or not text:
            continue
        cues.append(Cue(start=start, end=end, text=text))
    return cues


def parse_srt_timestamp(value: str) -> float:
    if not value.strip():
        raise ValueError("Missing timestamp")
    parts = value.split()[0].replace(",", ".").split(":")
    hours, minutes, seconds = ["0"] + parts if len(parts) == 2 else parts
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def transcript_metrics(cues: list[Cue]) -> tuple[float, int]:
    total_duration = sum(cue.duration for cue in cues)
    total_words = sum(len(WORD_RE.findall(cue.text)) for cue in cues)
    return total_duration, total_words


def normalize_speaker_name(name: str) -> str:
    trimmed = re.sub(r"\s+", " ", name).strip()
    return SPEAKER_ALIASES.get(trimmed.lower(), trimmed)


def canonical_speaker(name: str, role: str | None) -> dict[str, str]:
    canonical_name = normalize_speaker_name(name)
    role_bucket = "host" if canonical_name in HOST_NAMES else "guest"
    if role == "host" and canonical_name not in HOST_NAMES:
        role_bucket = "substitute"
    if role == "guest":
        role_bucket = "guest"
    return {
        "speakerId": slugify(canonical_name),
        "displayName": canonical_name,
        "roleBucket": role_bucket,
    }


def parse_rss() -> dict[int, dict]:
    root = ET.fromstring(fetch_text(RSS_URL))
    items: dict[int, dict] = {}
    for item in root.findall("./channel/item"):
        title = item.findtext("title")
        guid = item.findtext("guid")
        number = extract_episode_number(title, guid)
        if number is None:
            continue
        enclosure = item.find("enclosure")
        transcript = item.find("podcast:transcript", RSS_NAMESPACES)
        chapters = item.find("podcast:chapters", RSS_NAMESPACES)
        people: list[dict[str, str]] = []
        for person in item.findall("podcast:person", RSS_NAMESPACES):
            name = (person.text or "").strip()
            if not name:
                continue
            people.append(
                {
                    "name": name,
                    "role": person.get("role", "").strip() or None,
                }
            )
        items[number] = {
            "episodeNumber": number,
            "episodeId": f"pc20-{number}",
            "title": (title or f"Episode {number}").strip(),
            "guid": guid,
            "description": item.findtext("description") or "",
            "link": item.findtext("link"),
            "publishedAt": parse_pub_date(item.findtext("pubDate")),
            "durationSeconds": parse_duration(
                item.findtext("itunes:duration", None, RSS_NAMESPACES)
            ),
            "audioUrl": enclosure.get("url") if enclosure is not None else None,
            "transcriptUrl": transcript.get("url") if transcript is not None else None,
            "chaptersUrl": chapters.get("url") if chapters is not None else None,
            "participants": [
                canonical_speaker(entry["name"], None)
                for person in people
                for entry in expand_person_entry(person)
                if (entry["role"] or "").lower() == "guest"
            ],
        }
    return items


def expand_person_entry(person: dict) -> list[dict]:
    name = normalize_speaker_name(person["name"])
    if not name:
        return []
    role = person.get("role")
    expanded = EXPANDED_PEOPLE.get(name.lower())
    if not expanded:
        return [{"name": name, "role": role}]
    return [
        {"name": item["name"], "role": item.get("role") or role} for item in expanded
    ]
