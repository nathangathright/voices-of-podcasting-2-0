#!/usr/bin/env python3

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parents[2]
EPISODE_MANIFEST_PATH = ROOT / "podcasting20_episodes.json"
SPEAKER_METADATA_PATH = ROOT / "podcasting20_speaker_metadata.json"
SPEAKER_METADATA_OVERRIDES_PATH = ROOT / "podcasting20_speaker_metadata_overrides.json"
OVERRIDES_PATH = ROOT / "podcasting20_review_overrides.json"
GENERATED_OVERRIDES_PATH = ROOT / "podcasting20_review_overrides.generated.json"
DIARIZATION_LABELS_PATH = ROOT / "podcasting20_diarization_labels.json"
DIARIZATION_SUGGESTIONS_PATH = ROOT / "podcasting20_diarization_suggestions.json"
CACHE_ROOT = ROOT / ".cache" / "podcasting20"
TRANSCRIPT_CACHE = CACHE_ROOT / "transcripts"
AUDIO_CACHE = CACHE_ROOT / "audio"
DIARIZATION_CACHE = CACHE_ROOT / "diarization"
OUTPUT_PATH = ROOT / "apps" / "website" / "public" / "data" / "podcasting20-leaderboard.json"
RESOLVER_OUTPUT_PATH = ROOT / "apps" / "website" / "public" / "data" / "podcasting20-label-resolver.json"

RSS_URL = "https://mp3s.nashownotes.com/pc20rss.xml"
MEDIA_ARCHIVE_URL = "https://mp3s.nashownotes.com/"
HIVE_API_URL = "https://api.hive.blog"
HIVE_ACCOUNT = "podcastindex"
HIVE_POST_URL_PREFIX = "https://alpha.ecency.com"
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
SPEAKER_SHARE_SPLITS = {
    "moritz-roland": {
        "moritz-kaminski": 0.5,
        "roland-bewick": 0.5,
    },
}
WORD_RE = re.compile(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)?")
EPISODE_NUMBER_RE = re.compile(r"Episode\s+(\d+)", re.IGNORECASE)
GUID_NUMBER_RE = re.compile(r"PC20-(\d+)", re.IGNORECASE)
JOINED_BY_RE = re.compile(r"joined by|join us|joins us|are joined by", re.IGNORECASE)
ARCHIVE_AUDIO_RE = re.compile(r'href="(PC20-(\d+)-[^"]*-Final\.mp3)"', re.IGNORECASE)
ARCHIVE_TRANSCRIPT_RE = re.compile(r'href="(PC20-(\d+)-Captions\.srt)"', re.IGNORECASE)
ARCHIVE_DATE_RE = re.compile(r"-(\d{4})-(\d{2})-(\d{2})-Final\.mp3$", re.IGNORECASE)
HIVE_EPISODE_TITLE_RE = re.compile(r"^Episode\s+(\d+):\s*(.+)$", re.IGNORECASE)
SHOW_NOTES_LINK_RE = re.compile(r"\[Show Notes Link\]\((https?://[^)]+)\)", re.IGNORECASE)
HIVE_PUBLISHED_RE = re.compile(r"Published:\s*(.+)")
SHOW_NOTES_SECTION_RE = re.compile(
    r"<p>\s*Show Notes\s*</p>\s*<p>(.*?)</p>\s*<p>\s*Keywords\s*</p>",
    re.IGNORECASE | re.DOTALL,
)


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


def fetch_text(url: str) -> str:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "boardroom-podcasting20/1.0",
            "Accept": "*/*",
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8", errors="replace")


def fetch_json_rpc(url: str, method: str, params: list | dict) -> dict | list:
    request = urllib.request.Request(
        url,
        data=json.dumps({"jsonrpc": "2.0", "method": method, "params": params, "id": 1}).encode(),
        headers={
            "User-Agent": "boardroom-podcasting20/1.0",
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        payload = json.loads(response.read().decode("utf-8", errors="replace"))
    if "error" in payload:
        message = payload["error"].get("message", "Unknown Hive API error")
        raise RuntimeError(message)
    return payload["result"]


def download_file(url: str, destination: Path) -> bool:
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "boardroom-podcasting20/1.0",
            "Accept": "*/*",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            destination.write_bytes(response.read())
    except urllib.error.URLError:
        return False
    return True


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


def strip_html(value: str | None) -> str:
    if not value:
        return ""
    value = re.sub(r"<br\s*/?>", "\n", value, flags=re.IGNORECASE)
    value = re.sub(r"</p>", "\n", value, flags=re.IGNORECASE)
    value = re.sub(r"<[^>]+>", " ", value)
    value = html.unescape(value)
    return re.sub(r"\s+", " ", value).strip()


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
    hours, minutes, seconds = value.replace(",", ".").split(":")
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def transcript_metrics(cues: list[Cue]) -> tuple[float, int]:
    total_duration = sum(cue.duration for cue in cues)
    total_words = sum(len(WORD_RE.findall(cue.text)) for cue in cues)
    return total_duration, total_words


def cue_overlap_seconds(
    cue_start: float,
    cue_end: float,
    segment_start: float,
    segment_end: float,
) -> float:
    return max(0.0, min(cue_end, segment_end) - max(cue_start, segment_start))


def dominant_speaker_for_cue(cue: Cue, segments: list[dict[str, float | str]]) -> str | None:
    best_speaker: str | None = None
    best_overlap = 0.0

    for segment in segments:
        overlap = cue_overlap_seconds(
            cue.start,
            cue.end,
            float(segment["startSeconds"]),
            float(segment["endSeconds"]),
        )
        if overlap > best_overlap:
            best_overlap = overlap
            best_speaker = str(segment["speaker"])

    if best_speaker:
        return best_speaker

    cue_midpoint = cue.start + cue.duration / 2
    nearest_segment: dict[str, float | str] | None = None
    nearest_distance = float("inf")
    for segment in segments:
        segment_start = float(segment["startSeconds"])
        segment_end = float(segment["endSeconds"])
        if segment_start <= cue_midpoint <= segment_end:
            return str(segment["speaker"])
        distance = min(abs(cue_midpoint - segment_start), abs(cue_midpoint - segment_end))
        if distance < nearest_distance:
            nearest_distance = distance
            nearest_segment = segment

    return str(nearest_segment["speaker"]) if nearest_segment else None


def build_transcript_blocks(artifact: dict, cues: list[Cue]) -> list[dict]:
    raw_segments = artifact.get("segments", [])
    if not raw_segments or not cues:
        return []

    segments = [
        {
            "speaker": str(segment["speaker"]),
            "startSeconds": float(segment["startSeconds"]),
            "endSeconds": float(segment["endSeconds"]),
        }
        for segment in raw_segments
    ]

    blocks: list[dict] = []
    for cue in cues:
        anonymous_speaker = dominant_speaker_for_cue(cue, segments)
        if not anonymous_speaker:
            continue

        if (
            blocks
            and blocks[-1]["anonymousSpeaker"] == anonymous_speaker
            and cue.start - float(blocks[-1]["endSeconds"]) <= 1.25
        ):
            blocks[-1]["endSeconds"] = cue.end
            blocks[-1]["text"] = f"{blocks[-1]['text']} {cue.text}".strip()
            blocks[-1]["cueCount"] = int(blocks[-1]["cueCount"]) + 1
            continue

        blocks.append(
            {
                "anonymousSpeaker": anonymous_speaker,
                "startSeconds": cue.start,
                "endSeconds": cue.end,
                "text": cue.text,
                "cueCount": 1,
            }
        )

    return blocks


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


def load_json_file(path: Path) -> dict:
    if not path.exists():
        return {}
    with path.open() as handle:
        data = json.load(handle)
    return data if isinstance(data, dict) else {}


def load_overrides() -> dict:
    merged = {"episodes": {}}

    if GENERATED_OVERRIDES_PATH.exists():
        with GENERATED_OVERRIDES_PATH.open() as handle:
            generated = json.load(handle)
        merged["episodes"].update(generated.get("episodes", {}))

    if OVERRIDES_PATH.exists():
        with OVERRIDES_PATH.open() as handle:
            manual = json.load(handle)
        merged["episodes"].update(manual.get("episodes", {}))

    return merged


def load_speaker_metadata() -> dict[str, dict]:
    merged: dict[str, dict] = {}

    for path in (SPEAKER_METADATA_PATH, SPEAKER_METADATA_OVERRIDES_PATH):
        payload = load_json_file(path)
        speakers = payload.get("speakers", {})
        if not isinstance(speakers, dict):
            continue
        for speaker_id, metadata in speakers.items():
            existing = merged.get(speaker_id, {})
            merged[speaker_id] = {
                **existing,
                **metadata,
            }

    return merged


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
        description_html = item.findtext("description")
        description_text = strip_html(description_html)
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
            "link": item.findtext("link"),
            "publishedAt": parse_pub_date(item.findtext("pubDate")),
            "durationSeconds": parse_duration(item.findtext("itunes:duration", None, RSS_NAMESPACES)),
            "audioUrl": enclosure.get("url") if enclosure is not None else None,
            "transcriptUrl": transcript.get("url") if transcript is not None else None,
            "descriptionText": description_text,
            "people": people,
        }
    return items


def parse_json_manifest() -> dict[int, dict]:
    with EPISODE_MANIFEST_PATH.open() as handle:
        data = json.load(handle)
    items: dict[int, dict] = {}
    for item in data:
        title = item.get("title")
        number = extract_episode_number(title, item.get("enclosure_url"), item.get("link"))
        if number is None:
            continue
        items[number] = {
            "episodeNumber": number,
            "episodeId": f"pc20-{number}",
            "title": title,
            "link": item.get("link"),
            "audioUrl": item.get("enclosure_url"),
            "transcriptUrl": item.get("transcript_url"),
            "people": [{"name": guest, "role": "guest"} for guest in item.get("guests", [])],
        }
    return items


def parse_media_archive_index() -> dict[int, dict[str, str]]:
    html_index = fetch_text(MEDIA_ARCHIVE_URL)
    items: dict[int, dict[str, str]] = {}

    for href, number in ARCHIVE_AUDIO_RE.findall(html_index):
        episode_number = int(number)
        if episode_number > 999:
            continue
        entry = items.setdefault(episode_number, {})
        entry["audioUrl"] = urljoin(MEDIA_ARCHIVE_URL, href)
        date_match = ARCHIVE_DATE_RE.search(href)
        if date_match:
            year, month, day = date_match.groups()
            entry["publishedAt"] = f"{year}-{month}-{day}T00:00:00Z"

    for href, number in ARCHIVE_TRANSCRIPT_RE.findall(html_index):
        episode_number = int(number)
        if episode_number > 999:
            continue
        entry = items.setdefault(episode_number, {})
        entry["transcriptUrl"] = urljoin(MEDIA_ARCHIVE_URL, href)

    return items


def extract_show_notes_link(body: str) -> str | None:
    match = SHOW_NOTES_LINK_RE.search(body)
    if not match:
        return None
    return match.group(1).strip()


def extract_show_notes_text(body: str) -> str:
    match = SHOW_NOTES_SECTION_RE.search(body)
    if match:
        return strip_html(match.group(1))
    text = strip_html(body)
    if "Show Notes" in text and "Keywords" in text:
        _, remainder = text.split("Show Notes", 1)
        notes, _ = remainder.split("Keywords", 1)
        return notes.strip()
    return text


def parse_hive_blog_archive() -> dict[int, dict]:
    items: dict[int, dict] = {}
    start_author: str | None = None
    start_permlink: str | None = None

    for _ in range(40):
        params: dict[str, str | int] = {"tag": HIVE_ACCOUNT, "limit": 20}
        if start_author:
            params["start_author"] = start_author
        if start_permlink:
            params["start_permlink"] = start_permlink

        raw_discussions = fetch_json_rpc(
            HIVE_API_URL,
            "condenser_api.get_discussions_by_blog",
            [params],
        )
        if not isinstance(raw_discussions, list):
            break
        discussions = raw_discussions
        if start_author and discussions:
            discussions = discussions[1:]
        if not discussions:
            break

        for post in discussions:
            if post.get("author") != HIVE_ACCOUNT:
                continue
            title = (post.get("title") or "").strip()
            title_match = HIVE_EPISODE_TITLE_RE.match(title)
            if not title_match:
                continue

            number = int(title_match.group(1))
            body = post.get("body") or ""
            published_match = HIVE_PUBLISHED_RE.search(body)
            show_notes_link = extract_show_notes_link(body)
            description_text = extract_show_notes_text(body)
            items[number] = {
                "episodeNumber": number,
                "title": title,
                "link": show_notes_link or urljoin(HIVE_POST_URL_PREFIX, post.get("url") or ""),
                "publishedAt": parse_pub_date(published_match.group(1)) if published_match else None,
                "descriptionText": description_text,
                "hiveUrl": urljoin(HIVE_POST_URL_PREFIX, post.get("url") or ""),
            }

        start_author = discussions[-1].get("author")
        start_permlink = discussions[-1].get("permlink")
        if len(raw_discussions) < 20:
            break

    return items


def merge_people(rss_people: list[dict], json_people: list[dict]) -> list[dict]:
    merged: dict[str, dict] = {}
    for person in [*rss_people, *json_people]:
        for expanded in expand_person_entry(person):
            name = expanded["name"]
            entry = merged.setdefault(name, {"name": name, "role": None})
            role = expanded.get("role")
            if role == "host":
                entry["role"] = "host"
            elif role == "guest" and entry["role"] != "host":
                entry["role"] = "guest"
    for host in ("Adam Curry", "Dave Jones"):
        merged.setdefault(host, {"name": host, "role": "host"})
    return list(merged.values())


def expand_person_entry(person: dict) -> list[dict]:
    name = normalize_speaker_name(person["name"])
    if not name:
        return []
    role = person.get("role")
    expanded = EXPANDED_PEOPLE.get(name.lower())
    if not expanded:
        return [{"name": name, "role": role}]
    return [{"name": item["name"], "role": item.get("role") or role} for item in expanded]


def merge_role_bucket(current: str, incoming: str) -> str:
    precedence = {
        "host": 3,
        "guest": 2,
        "substitute": 1,
        "unknown": 0,
    }
    return current if precedence[current] >= precedence[incoming] else incoming


def enrich_speaker(person: dict[str, str], speaker_metadata: dict[str, dict]) -> dict[str, str | None]:
    metadata = speaker_metadata.get(person["speakerId"], {})
    return {
        **person,
        "avatarUrl": metadata.get("avatarUrl"),
        "profileUrl": metadata.get("profileUrl"),
        "profileLinks": metadata.get("profileLinks"),
    }


def merge_manifest(
    rss_items: dict[int, dict],
    json_items: dict[int, dict],
    archive_items: dict[int, dict[str, str]],
    hive_items: dict[int, dict],
    speaker_metadata: dict[str, dict],
) -> list[dict]:
    episodes: list[dict] = []
    for number in sorted(set(rss_items) | set(json_items) | set(archive_items) | set(hive_items), reverse=True):
        rss_item = rss_items.get(number, {})
        json_item = json_items.get(number, {})
        archive_item = archive_items.get(number, {})
        hive_item = hive_items.get(number, {})
        title = rss_item.get("title") or json_item.get("title") or hive_item.get("title") or f"Episode {number}"
        episode_id = rss_item.get("episodeId") or json_item.get("episodeId") or f"pc20-{number}"
        audio_url = (
            rss_item.get("audioUrl")
            or json_item.get("audioUrl")
            or archive_item.get("audioUrl")
        )
        transcript_url = (
            rss_item.get("transcriptUrl")
            or json_item.get("transcriptUrl")
            or archive_item.get("transcriptUrl")
        )
        episodes.append(
            {
                "episodeNumber": number,
                "episodeId": slugify(episode_id),
                "title": title,
                "guid": rss_item.get("guid"),
                "link": rss_item.get("link") or json_item.get("link") or hive_item.get("link"),
                "publishedAt": rss_item.get("publishedAt") or hive_item.get("publishedAt") or archive_item.get("publishedAt"),
                "durationSeconds": rss_item.get("durationSeconds"),
                "audioUrl": audio_url,
                "transcriptUrl": transcript_url,
                "descriptionText": rss_item.get("descriptionText") or hive_item.get("descriptionText", ""),
                "participants": [
                    enrich_speaker(canonical_speaker(person["name"], person.get("role")), speaker_metadata)
                    for person in merge_people(rss_item.get("people", []), json_item.get("people", []))
                ],
            }
        )
    return episodes


def load_merged_episodes() -> list[dict]:
    speaker_metadata = load_speaker_metadata()
    rss_items = parse_rss()
    json_items = parse_json_manifest()
    archive_items = parse_media_archive_index()
    hive_items = parse_hive_blog_archive()
    return merge_manifest(rss_items, json_items, archive_items, hive_items, speaker_metadata)


def cached_transcript_path(episode_id: str) -> Path:
    return TRANSCRIPT_CACHE / f"{episode_id}.srt"


def cached_audio_path(episode_id: str, audio_url: str | None) -> Path:
    suffix = Path(audio_url or "").suffix or ".mp3"
    return AUDIO_CACHE / f"{episode_id}{suffix}"


def get_transcript_text(episode: dict) -> str | None:
    # Local captions include recordings whose publisher URL serves a placeholder.
    local = ROOT.parents[1] / "src" / "data" / "transcripts" / f"{episode['episodeId']}.srt"
    if local.is_file():
        return local.read_text(encoding="utf-8-sig")
    transcript_url = episode.get("transcriptUrl")
    if not transcript_url:
        return None
    destination = cached_transcript_path(episode["episodeId"])
    if not destination.exists() and not download_file(transcript_url, destination):
        return None
    return destination.read_text(errors="replace")


def maybe_cache_audio(episode: dict) -> bool:
    audio_url = episode.get("audioUrl")
    if not audio_url:
        return False
    destination = cached_audio_path(episode["episodeId"], audio_url)
    if destination.exists():
        return True
    return download_file(audio_url, destination)


def heuristic_weights(episode: dict) -> tuple[dict[str, float], str, float, list[str]]:
    participants = episode["participants"]
    description = episode.get("descriptionText", "")
    hosts = [person for person in participants if person["roleBucket"] == "host"]
    substitutes = [person for person in participants if person["roleBucket"] == "substitute"]
    guests = [person for person in participants if person["roleBucket"] == "guest"]
    reasons: list[str] = []

    weights: dict[str, float] = {}
    for person in hosts:
        weights[person["speakerId"]] = 1.0
    for person in substitutes:
        weights[person["speakerId"]] = 0.9
    for person in guests:
        weights[person["speakerId"]] = 0.95

    if len(guests) == 1:
        guest = guests[0]
        weights[guest["speakerId"]] = 1.35
        if guest["displayName"].lower() in description.lower() and JOINED_BY_RE.search(description):
            weights[guest["speakerId"]] += 0.15
        confidence_score = 0.67
        confidence_band = "medium"
    elif len(guests) > 1:
        for guest in guests:
            weights[guest["speakerId"]] = 0.82
        confidence_score = 0.38
        confidence_band = "low"
        reasons.append("multi-guest-episode")
    elif substitutes:
        confidence_score = 0.72
        confidence_band = "medium"
        reasons.append("substitute-host-present")
    else:
        confidence_score = 0.88
        confidence_band = "high"

    if not guests and not substitutes:
        confidence_score = 0.9
        confidence_band = "high"

    total_weight = sum(weights.values())
    if total_weight <= 0:
        normalized = {person["speakerId"]: 1 / len(participants) for person in participants}
        return normalized, "low", 0.15, ["no-participants"]

    normalized = {speaker_id: weight / total_weight for speaker_id, weight in weights.items()}
    return normalized, confidence_band, confidence_score, reasons


def apply_override(episode: dict, override: dict) -> tuple[dict[str, float], str, float, list[str], str]:
    shares = override.get("speakerShares", {})
    if not shares:
        return heuristic_attribution(episode)
    normalized_shares = remap_speaker_shares(shares)
    total = sum(normalized_shares.values())
    if total <= 0:
        return heuristic_attribution(episode)
    normalized = {speaker_id: value / total for speaker_id, value in normalized_shares.items()}
    confidence_band = override.get("confidenceBand", "high")
    confidence_score = {"high": 0.94, "medium": 0.72, "low": 0.4}.get(confidence_band, 0.94)
    reasons = ["manual-override"]
    return normalized, confidence_band, confidence_score, reasons, "override"


def remap_speaker_shares(shares: dict[str, float]) -> dict[str, float]:
    remapped: dict[str, float] = {}
    for speaker_id, raw_value in shares.items():
        value = float(raw_value)
        split_targets = SPEAKER_SHARE_SPLITS.get(speaker_id)
        if not split_targets:
            remapped[speaker_id] = remapped.get(speaker_id, 0.0) + value
            continue
        for target_id, weight in split_targets.items():
            remapped[target_id] = remapped.get(target_id, 0.0) + value * weight
    return remapped


def heuristic_attribution(episode: dict) -> tuple[dict[str, float], str, float, list[str], str]:
    shares, confidence_band, confidence_score, reasons = heuristic_weights(episode)
    return shares, confidence_band, confidence_score, reasons, "heuristic"


def build_dataset(episodes: list[dict], overrides: dict, download_audio: bool) -> dict:
    review_queue: list[dict] = []
    speaker_totals: dict[str, dict] = {}
    detailed_speakers: dict[str, dict] = {}
    detailed_episodes: list[dict] = []

    processed_episode_count = 0
    transcript_episode_count = 0
    audio_cached_count = 0
    reviewed_episode_count = 0

    for episode in episodes:
        if download_audio and maybe_cache_audio(episode):
            audio_cached_count += 1

        transcript_text = get_transcript_text(episode)
        if transcript_text is None:
            continue
        transcript_episode_count += 1
        cues = parse_srt(transcript_text)
        transcript_duration, transcript_words = transcript_metrics(cues)
        if transcript_duration < 60 or transcript_words < 40:
            continue
        processed_episode_count += 1

        override = overrides.get("episodes", {}).get(episode["episodeId"])
        if override:
            shares, confidence_band, confidence_score, reasons, attribution_method = apply_override(episode, override)
            review_status = "reviewed"
            reviewed_episode_count += 1
        else:
            shares, confidence_band, confidence_score, reasons, attribution_method = heuristic_attribution(episode)
            review_status = "needs-review" if confidence_band == "low" else "auto"

        speaker_rows: list[dict] = []
        participant_lookup = {participant["speakerId"]: participant for participant in episode["participants"]}
        for speaker_id, share in shares.items():
            participant = participant_lookup.get(
                speaker_id,
                {
                    "speakerId": speaker_id,
                    "displayName": speaker_id.replace("-", " ").title(),
                    "roleBucket": "unknown",
                    "avatarUrl": None,
                    "profileUrl": None,
                    "profileLinks": None,
                },
            )
            minutes_spoken = transcript_duration * share / 60
            words_spoken = max(1, int(round(transcript_words * share)))
            row = {
                "speakerId": speaker_id,
                "displayName": participant["displayName"],
                "roleBucket": participant["roleBucket"],
                "avatarUrl": participant.get("avatarUrl"),
                "profileUrl": participant.get("profileUrl"),
                "profileLinks": participant.get("profileLinks"),
                "share": round(share, 4),
                "minutesSpoken": round(minutes_spoken, 2),
                "wordsSpoken": words_spoken,
                "confidenceBand": confidence_band,
            }
            speaker_rows.append(row)

            totals = speaker_totals.setdefault(
                speaker_id,
                {
                    "speakerId": speaker_id,
                    "displayName": participant["displayName"],
                    "roleBucket": participant["roleBucket"],
                    "avatarUrl": participant.get("avatarUrl"),
                    "profileUrl": participant.get("profileUrl"),
                    "profileLinks": participant.get("profileLinks"),
                    "minutesSpoken": 0.0,
                    "wordsSpoken": 0,
                    "episodesAppeared": 0,
                    "reviewedEpisodeCount": 0,
                    "autoScoredEpisodeCount": 0,
                    "flaggedEpisodeCount": 0,
                    "confidenceSamples": [],
                },
            )
            totals["displayName"] = participant["displayName"]
            totals["roleBucket"] = merge_role_bucket(totals["roleBucket"], participant["roleBucket"])
            totals["avatarUrl"] = totals.get("avatarUrl") or participant.get("avatarUrl")
            totals["profileUrl"] = totals.get("profileUrl") or participant.get("profileUrl")
            totals["profileLinks"] = totals.get("profileLinks") or participant.get("profileLinks")
            totals["minutesSpoken"] += minutes_spoken
            totals["wordsSpoken"] += words_spoken
            totals["episodesAppeared"] += 1
            totals["confidenceSamples"].append(confidence_score)
            if review_status == "reviewed":
                totals["reviewedEpisodeCount"] += 1
            else:
                totals["autoScoredEpisodeCount"] += 1
            if review_status == "needs-review":
                totals["flaggedEpisodeCount"] += 1

            detail = detailed_speakers.setdefault(
                speaker_id,
                {
                    "speakerId": speaker_id,
                    "displayName": participant["displayName"],
                    "roleBucket": participant["roleBucket"],
                    "avatarUrl": participant.get("avatarUrl"),
                    "profileUrl": participant.get("profileUrl"),
                    "profileLinks": participant.get("profileLinks"),
                    "minutesSpoken": 0.0,
                    "wordsSpoken": 0,
                    "episodesAppeared": 0,
                    "reviewedEpisodeCount": 0,
                    "autoScoredEpisodeCount": 0,
                    "flaggedEpisodeCount": 0,
                    "confidenceScore": 0.0,
                    "confidenceBand": "low",
                    "episodes": [],
                },
            )
            detail["displayName"] = participant["displayName"]
            detail["roleBucket"] = merge_role_bucket(detail["roleBucket"], participant["roleBucket"])
            detail["avatarUrl"] = detail.get("avatarUrl") or participant.get("avatarUrl")
            detail["profileUrl"] = detail.get("profileUrl") or participant.get("profileUrl")
            detail["profileLinks"] = detail.get("profileLinks") or participant.get("profileLinks")
            detail["minutesSpoken"] += minutes_spoken
            detail["wordsSpoken"] += words_spoken
            detail["episodesAppeared"] += 1
            if review_status == "reviewed":
                detail["reviewedEpisodeCount"] += 1
            else:
                detail["autoScoredEpisodeCount"] += 1
            if review_status == "needs-review":
                detail["flaggedEpisodeCount"] += 1
            detail["episodes"].append(
                {
                    "episodeId": episode["episodeId"],
                    "title": episode["title"],
                    "publishedAt": episode.get("publishedAt"),
                    "link": episode.get("link"),
                    "minutesSpoken": round(minutes_spoken, 2),
                    "wordsSpoken": words_spoken,
                    "confidenceBand": confidence_band,
                    "reviewStatus": review_status,
                    "attributionMethod": attribution_method,
                }
            )

        detailed_episodes.append(
            {
                "episodeId": episode["episodeId"],
                "episodeNumber": episode["episodeNumber"],
                "title": episode["title"],
                "publishedAt": episode.get("publishedAt"),
                "link": episode.get("link"),
                "audioUrl": episode.get("audioUrl"),
                "transcriptUrl": episode.get("transcriptUrl"),
                "durationSeconds": episode.get("durationSeconds"),
                "transcriptMinutes": round(transcript_duration / 60, 2),
                "transcriptWords": transcript_words,
                "participants": episode["participants"],
                "speakerBreakdown": sorted(speaker_rows, key=lambda row: row["minutesSpoken"], reverse=True),
                "confidenceBand": confidence_band,
                "confidenceScore": round(confidence_score, 3),
                "reviewStatus": review_status,
                "attributionMethod": attribution_method,
                "reviewReasons": reasons,
            }
        )

        if review_status == "needs-review":
            review_queue.append(
                {
                    "episodeId": episode["episodeId"],
                    "title": episode["title"],
                    "episodeNumber": episode["episodeNumber"],
                    "participants": episode["participants"],
                    "confidenceBand": confidence_band,
                    "reviewReasons": reasons,
                    "suggestedBreakdown": sorted(speaker_rows, key=lambda row: row["minutesSpoken"], reverse=True),
                }
            )

    leaderboard: list[dict] = []
    for speaker_id, totals in speaker_totals.items():
        confidence_score = sum(totals["confidenceSamples"]) / len(totals["confidenceSamples"])
        confidence_band = "high" if confidence_score >= 0.8 else "medium" if confidence_score >= 0.55 else "low"
        detailed_speakers[speaker_id]["confidenceScore"] = round(confidence_score, 3)
        detailed_speakers[speaker_id]["confidenceBand"] = confidence_band
        leaderboard.append(
            {
                "speakerId": speaker_id,
                "displayName": totals["displayName"],
                "roleBucket": totals["roleBucket"],
                "avatarUrl": totals.get("avatarUrl"),
                "profileUrl": totals.get("profileUrl"),
                "profileLinks": totals.get("profileLinks"),
                "minutesSpoken": round(totals["minutesSpoken"], 2),
                "wordsSpoken": int(totals["wordsSpoken"]),
                "episodesAppeared": totals["episodesAppeared"],
                "reviewedEpisodeCount": totals["reviewedEpisodeCount"],
                "autoScoredEpisodeCount": totals["autoScoredEpisodeCount"],
                "flaggedEpisodeCount": totals["flaggedEpisodeCount"],
                "confidenceScore": round(confidence_score, 3),
                "confidenceBand": confidence_band,
            }
        )

    leaderboard.sort(key=lambda row: (-row["minutesSpoken"], -row["wordsSpoken"], row["displayName"]))

    speakers = sorted(
        detailed_speakers.values(),
        key=lambda row: (-row["minutesSpoken"], -row["wordsSpoken"], row["displayName"]),
    )
    for speaker in speakers:
        speaker["minutesSpoken"] = round(speaker["minutesSpoken"], 2)
        speaker["episodes"] = sorted(speaker["episodes"], key=lambda row: row["publishedAt"] or "", reverse=True)

    summary = {
        "manifestEpisodeCount": len(episodes),
        "processedEpisodeCount": processed_episode_count,
        "transcriptEpisodeCount": transcript_episode_count,
        "episodesWithGuests": sum(
            any(participant["roleBucket"] == "guest" for participant in episode["participants"]) for episode in episodes
        ),
        "reviewQueueCount": len(review_queue),
        "reviewedEpisodeCount": reviewed_episode_count,
        "audioCachedEpisodeCount": audio_cached_count,
        "speakerCount": len(leaderboard),
        "guestSpeakerCount": sum(row["roleBucket"] == "guest" for row in leaderboard),
    }

    return {
        "generatedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "source": {
            "rssUrl": RSS_URL,
            "manifestPath": EPISODE_MANIFEST_PATH.name,
            "speakerMetadataPath": SPEAKER_METADATA_PATH.name,
            "speakerMetadataOverridesPath": SPEAKER_METADATA_OVERRIDES_PATH.name,
            "overridesPaths": [
                GENERATED_OVERRIDES_PATH.name,
                OVERRIDES_PATH.name,
            ],
        },
        "methodology": {
            "primaryMetric": "minutesSpoken",
            "secondaryMetric": "wordsSpoken",
            "attributionMode": "heuristic+generated-review-overrides",
            "notes": [
                "Episode timing and word totals come from SRT transcripts.",
                "Speaker share is estimated from participant metadata, generated diarization overrides, and manual review overrides.",
                "Manual overrides take precedence over generated overrides when both exist for an episode.",
                "Low-confidence multi-guest episodes are surfaced in the review queue.",
            ],
        },
        "summary": summary,
        "leaderboard": leaderboard,
        "speakers": speakers,
        "episodes": sorted(detailed_episodes, key=lambda row: row["episodeNumber"], reverse=True),
        "reviewQueue": review_queue,
    }


def build_label_resolver_dataset(dataset: dict) -> dict:
    labels_payload = load_json_file(DIARIZATION_LABELS_PATH)
    suggestions_payload = load_json_file(DIARIZATION_SUGGESTIONS_PATH)
    label_episodes = labels_payload.get("episodes", {})
    suggestion_episodes = suggestions_payload.get("episodes", {})
    episode_lookup = {episode["episodeId"]: episode for episode in dataset.get("episodes", [])}

    resolver_episodes: list[dict] = []
    for artifact_path in sorted(DIARIZATION_CACHE.glob("pc20-*.json"), reverse=True):
        artifact = load_json_file(artifact_path)
        episode_id = artifact.get("episodeId")
        if not episode_id or episode_id not in episode_lookup:
            continue

        anonymous_speakers = artifact.get("speakers", [])
        if not anonymous_speakers:
            continue

        existing_labels = label_episodes.get(episode_id, {})
        if (not episode_lookup[episode_id].get("needsReview") and isinstance(existing_labels, dict)
                and len(existing_labels) >= len(anonymous_speakers)):
            continue

        suggestion = suggestion_episodes.get(episode_id, {})
        transcript_text = get_transcript_text(episode_lookup[episode_id])
        transcript_blocks: list[dict] = []
        if transcript_text:
            transcript_blocks = build_transcript_blocks(artifact, parse_srt(transcript_text))
        first_starts: dict[str, float] = {}
        for segment in artifact.get("segments", []):
            speaker = segment.get("speaker")
            if speaker and speaker not in first_starts:
                first_starts[speaker] = float(segment.get("startSeconds", 0.0))

        episode = episode_lookup[episode_id]
        resolver_episodes.append(
            {
                "episodeId": episode["episodeId"],
                "episodeNumber": episode["episodeNumber"],
                "title": episode["title"],
                "publishedAt": episode.get("publishedAt"),
                "link": episode.get("link"),
                "audioUrl": episode.get("audioUrl"),
                "transcriptUrl": episode.get("transcriptUrl"),
                "participants": episode.get("participants", []),
                "status": suggestion.get("status"),
                "hostConfidence": suggestion.get("hostConfidence"),
                "guestConfidence": suggestion.get("guestConfidence"),
                "note": suggestion.get("note"),
                "transcriptBlocks": transcript_blocks,
                "anonymousSpeakers": [
                    {
                        "speaker": speaker["speaker"],
                        "durationSeconds": speaker.get("durationSeconds"),
                        "share": speaker.get("share"),
                        "segmentCount": speaker.get("segmentCount"),
                        "firstStartSeconds": first_starts.get(speaker["speaker"]),
                        "suggestedSpeakerId": (suggestion.get("suggestedMappings") or {}).get(speaker["speaker"]),
                        "existingSpeakerId": (existing_labels or {}).get(speaker["speaker"]),
                    }
                    for speaker in anonymous_speakers
                ],
            }
        )

    resolver_episodes.sort(key=lambda item: item["episodeNumber"], reverse=True)

    return {
        "generatedAt": dataset["generatedAt"],
        "episodes": resolver_episodes,
    }


def write_output(dataset: dict) -> None:
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(dataset, indent=2) + "\n")


def write_resolver_output(dataset: dict) -> None:
    RESOLVER_OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    RESOLVER_OUTPUT_PATH.write_text(json.dumps(dataset, indent=2) + "\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate the Podcasting 2.0 speaking leaderboard dataset.")
    parser.add_argument("--download-audio", action="store_true", help="Cache episode audio alongside transcripts.")
    args = parser.parse_args()

    CACHE_ROOT.mkdir(parents=True, exist_ok=True)
    TRANSCRIPT_CACHE.mkdir(parents=True, exist_ok=True)
    if args.download_audio:
        AUDIO_CACHE.mkdir(parents=True, exist_ok=True)

    episodes = load_merged_episodes()
    overrides = load_overrides()
    dataset = build_dataset(episodes, overrides, download_audio=args.download_audio)
    resolver_dataset = build_label_resolver_dataset(dataset)
    write_output(dataset)
    write_resolver_output(resolver_dataset)

    print(f"Wrote {OUTPUT_PATH.relative_to(ROOT)}")
    print(f"Wrote {RESOLVER_OUTPUT_PATH.relative_to(ROOT)}")
    print(
        json.dumps(
            {
                "processedEpisodeCount": dataset["summary"]["processedEpisodeCount"],
                "speakerCount": dataset["summary"]["speakerCount"],
                "reviewQueueCount": dataset["summary"]["reviewQueueCount"],
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
