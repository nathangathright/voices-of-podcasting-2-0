#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
CACHE_ROOT = ROOT / ".cache" / "podcasting20"
DIARIZATION_CACHE = CACHE_ROOT / "diarization"
DIARIZATION_VARIANT_CACHE = CACHE_ROOT / "diarization_variants"
LABELS_PATH = ROOT / "podcasting20_diarization_labels.json"
GUEST_FOCUS_GUESSES_PATH = ROOT / "podcasting20_guest_focus_label_guesses.json"


def load_labels(path: Path) -> dict[str, dict[str, str]]:
    if not path.exists():
        return {}
    data = json.loads(path.read_text())
    episodes = data.get("episodes", {})
    return episodes if isinstance(episodes, dict) else {}


def load_artifact_labels(path: Path) -> dict[str, dict[str, str]]:
    if not path.exists():
        return {}
    data = json.loads(path.read_text())
    artifacts = data.get("artifacts", {})
    if not isinstance(artifacts, dict):
        return {}

    labels_by_artifact: dict[str, dict[str, str]] = {}
    for artifact_stem, payload in artifacts.items():
        if not isinstance(payload, dict):
            continue
        speaker_mapping = payload.get("speakerMapping", {})
        if isinstance(speaker_mapping, dict):
            labels_by_artifact[str(artifact_stem)] = {
                str(diarized_speaker): str(mapped_speaker_id)
                for diarized_speaker, mapped_speaker_id in speaker_mapping.items()
            }
    return labels_by_artifact


def find_artifact_paths(include_variants: bool) -> list[Path]:
    paths = sorted(DIARIZATION_CACHE.glob("*.json"))
    if include_variants:
        paths.extend(sorted(DIARIZATION_VARIANT_CACHE.glob("*.json")))
    return paths


def format_timestamp(value: float) -> str:
    total_milliseconds = max(int(round(value * 1000)), 0)
    hours, remainder = divmod(total_milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    seconds, milliseconds = divmod(remainder, 1000)
    return f"{hours:02}:{minutes:02}:{seconds:02}.{milliseconds:03}"


def format_anonymous_label(label: str) -> str:
    if label.startswith("SPEAKER_"):
        try:
            number = int(label.split("_", 1)[1])
        except ValueError:
            return label.replace("_", " ")
        return f"SPEAKER {number + 1:02d}"
    return label.replace("_", " ")


def resolve_label(
    artifact: dict[str, Any],
    artifact_stem: str,
    diarized_speaker: str,
    labels_by_episode: dict[str, dict[str, str]],
    labels_by_artifact: dict[str, dict[str, str]],
) -> str:
    artifact_labels = labels_by_artifact.get(artifact_stem, {})
    mapped_speaker_id = artifact_labels.get(diarized_speaker)
    if mapped_speaker_id:
        for participant in artifact.get("participants", []):
            if participant.get("speakerId") == mapped_speaker_id:
                display_name = participant.get("displayName")
                if isinstance(display_name, str) and display_name:
                    return display_name
        return mapped_speaker_id

    episode_labels = labels_by_episode.get(str(artifact.get("episodeId")), {})
    mapped_speaker_id = episode_labels.get(diarized_speaker)
    if mapped_speaker_id:
        for participant in artifact.get("participants", []):
            if participant.get("speakerId") == mapped_speaker_id:
                display_name = participant.get("displayName")
                if isinstance(display_name, str) and display_name:
                    return display_name
        return mapped_speaker_id

    return format_anonymous_label(diarized_speaker)


def merge_segments(
    artifact: dict[str, Any],
    artifact_stem: str,
    labels_by_episode: dict[str, dict[str, str]],
    labels_by_artifact: dict[str, dict[str, str]],
    gap_tolerance_seconds: float,
) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    segments = sorted(
        artifact.get("segments", []),
        key=lambda segment: (
            float(segment["startSeconds"]),
            float(segment["endSeconds"]),
            str(segment["speaker"]),
        ),
    )
    for segment in segments:
        start = float(segment["startSeconds"])
        end = float(segment["endSeconds"])
        label = resolve_label(
            artifact,
            artifact_stem,
            str(segment["speaker"]),
            labels_by_episode,
            labels_by_artifact,
        )
        if merged:
            previous = merged[-1]
            if (
                previous["label"] == label
                and start - float(previous["endSeconds"]) <= gap_tolerance_seconds
            ):
                previous["endSeconds"] = end
                continue
        merged.append(
            {
                "label": label,
                "startSeconds": start,
                "endSeconds": end,
            }
        )
    return merged


def artifact_to_vtt(
    artifact: dict[str, Any],
    artifact_stem: str,
    labels_by_episode: dict[str, dict[str, str]],
    labels_by_artifact: dict[str, dict[str, str]],
) -> str:
    cues = merge_segments(
        artifact,
        artifact_stem,
        labels_by_episode,
        labels_by_artifact,
        gap_tolerance_seconds=0.15,
    )
    lines = ["WEBVTT", ""]
    for cue in cues:
        lines.append(
            f"{format_timestamp(float(cue['startSeconds']))} --> {format_timestamp(float(cue['endSeconds']))}"
        )
        lines.append(str(cue["label"]))
        lines.append("")
    return "\n".join(lines)


def export_artifact(
    path: Path,
    labels_by_episode: dict[str, dict[str, str]],
    labels_by_artifact: dict[str, dict[str, str]],
) -> Path:
    artifact = json.loads(path.read_text())
    vtt_text = artifact_to_vtt(artifact, path.stem, labels_by_episode, labels_by_artifact)
    output_path = path.with_suffix(".vtt")
    output_path.write_text(vtt_text)
    return output_path


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Export WebVTT speaker-label sidecars from cached diarization artifacts."
    )
    parser.add_argument(
        "--include-variants",
        action="store_true",
        help="Also export VTT sidecars for guest-focus and other variant artifacts.",
    )
    parser.add_argument(
        "--artifact-path",
        type=Path,
        action="append",
        default=[],
        help="Optional explicit artifact JSON path(s) to export.",
    )
    parser.add_argument(
        "--labels-path",
        type=Path,
        default=LABELS_PATH,
        help="Per-episode anonymous speaker label mapping file.",
    )
    parser.add_argument(
        "--artifact-labels-path",
        type=Path,
        default=GUEST_FOCUS_GUESSES_PATH,
        help="Artifact-specific anonymous speaker label mapping file.",
    )
    args = parser.parse_args()

    labels_by_episode = load_labels(args.labels_path)
    labels_by_artifact = load_artifact_labels(args.artifact_labels_path)
    artifact_paths = args.artifact_path or find_artifact_paths(args.include_variants)

    if not artifact_paths:
        print("No diarization artifacts found.")
        return 0

    exported = 0
    for path in artifact_paths:
        if not path.exists():
            print(f"Skipping missing artifact: {path}")
            continue
        output_path = export_artifact(path, labels_by_episode, labels_by_artifact)
        try:
            relative_output = output_path.relative_to(ROOT)
        except ValueError:
            relative_output = output_path
        print(f"Wrote {relative_output}")
        exported += 1

    print(f"Exported {exported} VTT file(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
