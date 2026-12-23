#!/usr/bin/env python3
from __future__ import annotations

import json
import re
from pathlib import Path


API_RESPONSE_PATH = Path("episodes-api-response.json")
EPISODES_PATH = Path("podcasting20_episodes.json")
GUESTS_PATH = Path("podcasting20_guests.json")
HOST_NAMES = {"Adam Curry", "Dave Jones"}
CANONICAL_GUEST_NAME_OVERRIDES = {
    "Alecks gates": "Alecks Gates",
    "Daniel J Lewis": "Daniel J. Lewis",
    "Dame Jennifer of the PIMP Database": "Dame Jennifer of the PIMP Db",
    "Don Kimberlin - Errhead": "Don Kimberlin - aka errhead",
    "Dovydas": "Dovydas Joksas",
    "Martin Mauritz": "Martin Mouritzen",
    "Mike van Heyde": "Mike Van Heyde",
    'Roy "I never call Breeze a wallet" Sheinfeld': "Roy Sheinfeld",
    "Roy Scheinfeld": "Roy Sheinfeld",
    "Roy Sheinfeld - Breez": "Roy Sheinfeld",
    "Steven B": "Steven Bell",
    "Todd Cochran": "Todd Cochrane",
}


def load_required_json(path: Path):
    if not path.exists():
        raise FileNotFoundError(f"Required JSON file not found: {path}")
    return json.loads(path.read_text())


def load_optional_json(path: Path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text())


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, indent=2) + "\n")


def extract_episode_number(title: str) -> int | None:
    match = re.search(r"Episode\s+(\d+)", title, re.IGNORECASE)
    return int(match.group(1)) if match else None


def normalize_name(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def canonical_guest_name(value: str) -> str:
    normalized = normalize_name(value)
    return CANONICAL_GUEST_NAME_OVERRIDES.get(normalized, normalized)


def looks_like_mastodon_profile(url: str) -> bool:
    if not url or "://" not in url:
        return False

    lowered = url.lower()
    return any(
        marker in lowered
        for marker in (
            "/@",
            "/users/",
            "/web/@",
            "podcastindex.social/@",
            "podcastindex.org/@",
        )
    )


def canonicalize_guest_list(guests: list[str]) -> list[str]:
    ordered: list[str] = []
    seen: set[str] = set()
    for guest in guests:
        canonical = canonical_guest_name(guest)
        if not canonical or canonical in seen:
            continue
        seen.add(canonical)
        ordered.append(canonical)
    return ordered


def extract_api_guests(persons: list[dict]) -> list[str]:
    guests: list[str] = []
    seen: set[str] = set()

    for person in persons:
        role = normalize_name(str(person.get("role", "")).lower())
        name = canonical_guest_name(str(person.get("name", "")))
        if role != "guest" or not name or name in HOST_NAMES or name in seen:
            continue
        seen.add(name)
        guests.append(name)

    return guests


def normalize_existing_episode(episode: dict) -> dict:
    normalized = {
        "title": episode["title"],
        "link": episode["link"],
        "enclosure_url": episode.get("enclosure_url"),
        "transcript_url": episode.get("transcript_url"),
        "guests": canonicalize_guest_list(episode.get("guests") or []),
    }
    return normalized


def build_api_episode_candidates(api_response: dict) -> dict[int, dict]:
    by_episode_number: dict[int, dict] = {}

    for item in api_response.get("items", []):
        title = str(item.get("title", "")).strip()
        link = str(item.get("link", "")).strip()
        enclosure_url = str(item.get("enclosureUrl", "")).strip()
        transcript_url = str(item.get("transcriptUrl", "")).strip()
        episode_number = extract_episode_number(title)
        if not title or not link or not enclosure_url or episode_number is None:
            continue

        by_episode_number[episode_number] = {
            "title": title,
            "link": link,
            "enclosure_url": enclosure_url,
            "transcript_url": transcript_url or None,
            "guests": extract_api_guests(item.get("persons") or []),
        }

    return by_episode_number


def merge_episode(existing: dict, candidate: dict) -> dict:
    episode_number = extract_episode_number(existing["title"]) or extract_episode_number(candidate["title"])
    merged = dict(existing)

    if merged["title"] == f"Episode {episode_number}" and candidate["title"]:
        merged["title"] = candidate["title"]
    if not merged.get("link") and candidate.get("link"):
        merged["link"] = candidate["link"]
    if not merged.get("enclosure_url") and candidate.get("enclosure_url"):
        merged["enclosure_url"] = candidate["enclosure_url"]
    if not merged.get("transcript_url") and candidate.get("transcript_url"):
        merged["transcript_url"] = candidate["transcript_url"]

    merged["guests"] = canonicalize_guest_list(
        list(merged.get("guests") or []) + list(candidate.get("guests") or [])
    )
    return merged


def merge_episodes(existing_episodes: list[dict], api_response: dict) -> tuple[list[dict], int, int]:
    api_candidates = build_api_episode_candidates(api_response)
    merged_by_episode_number: dict[int, dict] = {}
    added = 0
    updated = 0

    for episode in existing_episodes:
        episode_number = extract_episode_number(episode["title"])
        if episode_number is None:
            continue
        merged_by_episode_number[episode_number] = normalize_existing_episode(episode)

    for episode_number, candidate in api_candidates.items():
        existing = merged_by_episode_number.get(episode_number)
        if existing is None:
            merged_by_episode_number[episode_number] = candidate
            added += 1
            continue

        merged = merge_episode(existing, candidate)
        if merged != existing:
            updated += 1
        merged_by_episode_number[episode_number] = merged

    merged_episodes = [
        merged_by_episode_number[number]
        for number in sorted(merged_by_episode_number.keys(), reverse=True)
    ]
    return merged_episodes, added, updated


def build_existing_guest_metadata_map(existing_guest_index: list[dict]) -> dict[str, dict]:
    mapping: dict[str, dict] = {}
    for guest in existing_guest_index:
        name = canonical_guest_name(guest.get("name", ""))
        if not name:
            continue
        mapping[name] = {
            "mastodon_link": guest.get("mastodon_link"),
            "img_url": guest.get("img_url"),
        }
    return mapping


def build_api_guest_metadata_map(api_response: dict) -> dict[str, dict]:
    mapping: dict[str, dict] = {}
    for item in api_response.get("items", []):
        for person in item.get("persons") or []:
            if str(person.get("role", "")).lower() != "guest":
                continue
            href = str(person.get("href") or "").strip()
            name = canonical_guest_name(str(person.get("name", "")))
            if not name:
                continue

            candidate = {
                "mastodon_link": href if looks_like_mastodon_profile(href) else None,
                "img_url": str(person.get("img") or "").strip() or None,
            }
            existing = mapping.get(name)
            if existing is None:
                mapping[name] = candidate
                continue

            current_score = (
                1 if existing.get("mastodon_link") else 0,
                1 if existing.get("img_url") else 0,
            )
            candidate_score = (
                1 if candidate.get("mastodon_link") else 0,
                1 if candidate.get("img_url") else 0,
            )
            if candidate_score > current_score:
                mapping[name] = candidate
    return mapping


def build_guest_index(episodes: list[dict], existing_guest_index: list[dict], api_response: dict) -> list[dict]:
    existing_metadata_map = build_existing_guest_metadata_map(existing_guest_index)
    api_metadata_map = build_api_guest_metadata_map(api_response)
    by_guest: dict[str, dict] = {}

    for episode in episodes:
        episode_number = extract_episode_number(episode["title"])
        for guest_name in canonicalize_guest_list(episode.get("guests") or []):
            existing_metadata = existing_metadata_map.get(guest_name, {})
            api_metadata = api_metadata_map.get(guest_name, {})
            guest = by_guest.setdefault(
                guest_name,
                {
                    "name": guest_name,
                    "mastodon_link": existing_metadata.get("mastodon_link")
                    or api_metadata.get("mastodon_link"),
                    "img_url": existing_metadata.get("img_url")
                    or api_metadata.get("img_url"),
                    "episodes": [],
                },
            )
            guest["episodes"].append(
                {
                    "episode_number": episode_number,
                    "title": episode["title"],
                    "link": episode["link"],
                    "transcript_url": episode.get("transcript_url"),
                }
            )

    guest_index: list[dict] = []
    for guest in by_guest.values():
        guest["episodes"].sort(
            key=lambda episode: episode["episode_number"] or 0,
            reverse=True,
        )
        guest["episode_count"] = len(guest["episodes"])
        guest_index.append(
            {
                "name": guest["name"],
                "mastodon_link": guest["mastodon_link"],
                "img_url": guest["img_url"],
                "episodes": guest["episodes"],
                "episode_count": guest["episode_count"],
            }
        )

    return sorted(guest_index, key=lambda guest: guest["name"].lower())


def main() -> None:
    api_response = load_required_json(API_RESPONSE_PATH)
    existing_episodes = load_required_json(EPISODES_PATH)
    existing_guest_index = load_optional_json(GUESTS_PATH, [])

    merged_episodes, added, updated = merge_episodes(existing_episodes, api_response)
    guest_index = build_guest_index(merged_episodes, existing_guest_index, api_response)

    write_json(EPISODES_PATH, merged_episodes)
    write_json(GUESTS_PATH, guest_index)

    print(f"Updated {EPISODES_PATH} with {len(merged_episodes)} episodes")
    print(f"Added {added} new episodes from {API_RESPONSE_PATH}")
    print(f"Updated {updated} existing episodes from {API_RESPONSE_PATH}")
    print(f"Updated {GUESTS_PATH} with {len(guest_index)} guests")


if __name__ == "__main__":
    main()
