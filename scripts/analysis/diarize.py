#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from generate import (
    ANALYSIS,
    CACHE_ROOT,
    OUTPUT_PATH,
    ROOT,
    cached_audio_path,
    load_merged_episodes,
    maybe_cache_audio,
)

DIARIZATION_CACHE = CACHE_ROOT / "diarization"
DIARIZATION_VARIANT_CACHE = CACHE_ROOT / "diarization_variants"
DIARIZATION_AUDIO_WAV_CACHE = CACHE_ROOT / "audio_wav"
DIARIZATION_AUDIO_CLIP_CACHE = CACHE_ROOT / "audio_clips"
LABELS_PATH = ANALYSIS / "podcasting20_diarization_labels.json"
CANDIDATES_PATH = ANALYSIS / "podcasting20_diarization_candidates.json"
GENERATED_OVERRIDES_PATH = ANALYSIS / "podcasting20_review_overrides.generated.json"
GUEST_FOCUS_TIMESTAMPS_PATH = ANALYSIS / "podcasting20_guest_focus_timestamps.json"
PYANNOTE_MODEL = "pyannote/speaker-diarization-community-1"


def load_dataset() -> dict | None:
    if not OUTPUT_PATH.exists():
        return None
    return json.loads(OUTPUT_PATH.read_text())


def load_labels(path: Path) -> dict[str, dict[str, str]]:
    if not path.exists():
        return {}
    data = json.loads(path.read_text())
    return data.get("episodes", {})


def load_guest_focus_timestamps(path: Path) -> dict[str, dict[str, Any]]:
    if not path.exists():
        return {}
    data = json.loads(path.read_text())
    episodes = data.get("episodes", {})
    return episodes if isinstance(episodes, dict) else {}


def candidate_selection(
    episodes: list[dict],
    dataset: dict | None,
    episode_numbers: list[int],
    include_all: bool,
    limit: int | None,
) -> list[dict]:
    by_number = {episode["episodeNumber"]: episode for episode in episodes}

    if episode_numbers:
        selected = [by_number[number] for number in episode_numbers if number in by_number]
    elif include_all:
        selected = episodes
    else:
        review_ids = {entry["episodeId"] for entry in (dataset or {}).get("reviewQueue", [])}
        selected = [episode for episode in episodes if episode["episodeId"] in review_ids]

    selected = [episode for episode in selected if episode.get("audioUrl")]
    if limit is not None:
        selected = selected[:limit]
    return selected


def import_pyannote() -> tuple[Any, Any]:
    try:
        import torch
        from pyannote.audio import Pipeline
    except ImportError as error:
        raise SystemExit(
            "pyannote.audio is not installed.\n"
            "Install the optional diarization dependencies first:\n"
            "  python3 -m pip install -r scripts/analysis/requirements-diarization.txt"
        ) from error
    return torch, Pipeline


def resolve_device(torch: Any, requested: str) -> Any:
    if requested == "cpu":
        return torch.device("cpu")

    if requested == "mps":
        if not torch.backends.mps.is_available():
            raise SystemExit("Requested `mps` device, but PyTorch MPS is not available.")
        return torch.device("mps")

    if requested == "auto" and torch.backends.mps.is_available():
        return torch.device("mps")

    return torch.device("cpu")


def load_pipeline(torch: Any, Pipeline: Any, hf_token: str | None, device_name: str) -> tuple[Any, str]:
    if not hf_token:
        raise SystemExit(
            "Missing Hugging Face token.\n"
            "Set `HF_TOKEN` or `HUGGINGFACE_TOKEN`, or pass `--hf-token`."
        )

    pipeline = Pipeline.from_pretrained(PYANNOTE_MODEL, token=hf_token)
    device = resolve_device(torch, device_name)
    if hasattr(pipeline, "to"):
        pipeline.to(device)
    return pipeline, str(device)


def resolve_hf_token(explicit_token: str | None) -> tuple[str | None, str]:
    if explicit_token:
        return explicit_token, "argument"

    env_token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_TOKEN")
    if env_token:
        return env_token, "environment"

    try:
        from huggingface_hub import get_token
    except ImportError:
        return None, "unavailable"

    token = get_token()
    if token:
        return token, "cli"

    return None, "missing"


def warn_if_hf_token_invalid(hf_token: str | None, token_source: str) -> None:
    if not hf_token:
        return

    try:
        from huggingface_hub import HfApi

        HfApi().whoami(token=hf_token)
    except Exception as error:
        if token_source == "cli":
            source_note = "The cached Hugging Face CLI login"
            remediation = "Refresh it with `. .venv-diarization/bin/activate && hf auth login --force`."
        elif token_source == "environment":
            source_note = "The Hugging Face token from the environment"
            remediation = "Replace `HF_TOKEN`/`HUGGINGFACE_TOKEN` with a current token."
        elif token_source == "argument":
            source_note = "The Hugging Face token passed via `--hf-token`"
            remediation = "Pass a current token instead."
        else:
            source_note = "The Hugging Face token"
            remediation = "Refresh the token source before the next run."

        print(
            f"Warning: {source_note} appears invalid, revoked, or expired.\n"
            f"{remediation}\n"
            f"Validation error: {error}",
            file=sys.stderr,
        )


def log(message: str) -> None:
    print(message, flush=True)


def format_seconds(duration_seconds: float) -> str:
    return f"{duration_seconds:.1f}s"


def normalized_audio_path(episode_id: str) -> Path:
    return DIARIZATION_AUDIO_WAV_CACHE / f"{episode_id}.wav"


def clip_audio_path(episode_id: str, start_seconds: float | None, max_seconds: int | None) -> Path:
    parts = [episode_id]
    if start_seconds:
        parts.append(f"start-{int(round(start_seconds))}s")
    if max_seconds is not None:
        parts.append(f"len-{max_seconds}s")
    return DIARIZATION_AUDIO_CLIP_CACHE / ("-".join(parts) + ".wav")


def transcode_to_wav(
    input_path: Path,
    output_path: Path,
    *,
    start_seconds: float | None = None,
    max_seconds: int | None = None,
) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
    ]
    if start_seconds:
        command.extend(["-ss", str(start_seconds)])
    if max_seconds is not None:
        command.extend(["-t", str(max_seconds)])
    command.extend(
        [
            "-i",
            str(input_path),
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(output_path),
        ]
    )
    subprocess.run(command, check=True)
    return output_path


def maybe_prepare_diarization_audio(
    audio_path: Path,
    episode_id: str,
    max_seconds: int | None,
    *,
    start_seconds: float | None = None,
) -> Path:
    wav_path = normalized_audio_path(episode_id)
    if not wav_path.exists():
        transcode_to_wav(audio_path, wav_path)

    if (start_seconds is None or start_seconds <= 0) and max_seconds is None:
        return wav_path

    output_path = clip_audio_path(episode_id, start_seconds, max_seconds)
    if output_path.exists():
        return output_path

    return transcode_to_wav(
        wav_path,
        output_path,
        start_seconds=start_seconds,
        max_seconds=max_seconds,
    )


def unique_participant_speaker_ids(episode: dict) -> list[str]:
    speaker_ids: list[str] = []
    seen: set[str] = set()
    for participant in episode.get("participants", []):
        speaker_id = participant.get("speakerId")
        if not speaker_id or speaker_id in seen:
            continue
        seen.add(speaker_id)
        speaker_ids.append(speaker_id)
    return speaker_ids


def diarize_episode(
    pipeline: Any,
    episode: dict,
    *,
    log_prefix: str,
    max_seconds: int | None,
    num_speakers_mode: str,
    start_seconds: float | None,
) -> dict:
    log(f"{log_prefix} caching audio")
    if not maybe_cache_audio(episode):
        raise RuntimeError(f"Unable to cache audio for episode {episode['episodeNumber']}.")

    audio_path = cached_audio_path(episode["episodeId"], episode.get("audioUrl"))
    log(f"{log_prefix} normalizing audio to WAV")
    diarization_audio_path = maybe_prepare_diarization_audio(
        audio_path,
        episode["episodeId"],
        max_seconds,
        start_seconds=start_seconds,
    )

    diarize_kwargs: dict[str, int] = {}
    participant_speaker_ids = unique_participant_speaker_ids(episode)
    if num_speakers_mode == "participants" and participant_speaker_ids:
        diarize_kwargs["num_speakers"] = len(participant_speaker_ids)

    log(
        f"{log_prefix} running diarization on {diarization_audio_path.relative_to(ROOT)}"
        + (f" from {start_seconds:.2f}s" if start_seconds else "")
        + (
            f" with num_speakers={diarize_kwargs['num_speakers']}"
            if "num_speakers" in diarize_kwargs
            else ""
        )
    )
    # ffmpeg has already normalized the input to mono PCM16. Pass samples
    # directly so the decoder does not depend on a particular TorchCodec ABI.
    import wave
    import torch
    with wave.open(str(diarization_audio_path), "rb") as wav:
        if wav.getsampwidth() != 2 or wav.getnchannels() != 1:
            raise ValueError("Expected mono PCM16 audio")
        frames = bytearray(wav.readframes(wav.getnframes()))
        waveform = torch.frombuffer(frames, dtype=torch.int16).float().div_(32768).unsqueeze(0)
        audio = {"waveform": waveform, "sample_rate": wav.getframerate()}
    diarization_output = pipeline(audio, **diarize_kwargs)
    diarization = getattr(diarization_output, "speaker_diarization", diarization_output)

    segments: list[dict[str, Any]] = []
    speaker_totals: dict[str, float] = defaultdict(float)
    speaker_segments: dict[str, int] = defaultdict(int)

    for turn, _, speaker in diarization.itertracks(yield_label=True):
        duration = max(float(turn.end - turn.start), 0.0)
        speaker_label = str(speaker)
        segments.append(
            {
                "speaker": speaker_label,
                "startSeconds": round(float(turn.start), 3),
                "endSeconds": round(float(turn.end), 3),
                "durationSeconds": round(duration, 3),
            }
        )
        speaker_totals[speaker_label] += duration
        speaker_segments[speaker_label] += 1

    total_duration = sum(speaker_totals.values())
    speakers = [
        {
            "speaker": speaker,
            "durationSeconds": round(duration, 3),
            "share": round(duration / total_duration, 6) if total_duration else 0.0,
            "segmentCount": speaker_segments[speaker],
        }
        for speaker, duration in sorted(
            speaker_totals.items(),
            key=lambda item: item[1],
            reverse=True,
        )
    ]

    return {
        "episodeId": episode["episodeId"],
        "episodeNumber": episode["episodeNumber"],
        "title": episode["title"],
        "audioPath": str(diarization_audio_path.relative_to(ROOT)),
        "audioUrl": episode.get("audioUrl"),
        "transcriptUrl": episode.get("transcriptUrl"),
        "link": episode.get("link"),
        "publishedAt": episode.get("publishedAt"),
        "participants": episode.get("participants", []),
        "audioStartSeconds": start_seconds,
        "maxSeconds": max_seconds,
        "numSpeakersRequested": diarize_kwargs.get("num_speakers"),
        "totalDurationSeconds": round(total_duration, 3),
        "speakers": speakers,
        "segments": segments,
    }


def artifact_path_for_run(artifact: dict) -> Path:
    start_seconds = artifact.get("audioStartSeconds")
    max_seconds = artifact.get("maxSeconds")
    if not start_seconds and max_seconds is None:
        DIARIZATION_CACHE.mkdir(parents=True, exist_ok=True)
        return DIARIZATION_CACHE / f"{artifact['episodeId']}.json"

    DIARIZATION_VARIANT_CACHE.mkdir(parents=True, exist_ok=True)
    name_parts = [artifact["episodeId"]]
    if start_seconds:
        name_parts.append(f"start-{int(round(float(start_seconds)))}s")
    if max_seconds is not None:
        name_parts.append(f"len-{int(max_seconds)}s")
    return DIARIZATION_VARIANT_CACHE / ("-".join(name_parts) + ".json")


def write_artifact(artifact: dict) -> Path:
    path = artifact_path_for_run(artifact)
    path.write_text(json.dumps(artifact, indent=2) + "\n")
    return path


def write_outputs(candidate_output: dict, generated_overrides: dict, output_path: Path, overrides_path: Path) -> None:
    output_path.write_text(json.dumps(candidate_output, indent=2) + "\n")
    overrides_path.write_text(json.dumps(generated_overrides, indent=2) + "\n")


def format_path_for_log(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        return str(path)


def build_generated_override(artifact: dict, label_mapping: dict[str, str]) -> dict | None:
    totals: dict[str, float] = defaultdict(float)
    unmapped: list[str] = []
    for speaker in artifact["speakers"]:
        mapped_speaker = label_mapping.get(speaker["speaker"])
        if not mapped_speaker:
            unmapped.append(speaker["speaker"])
            continue
        totals[mapped_speaker] += float(speaker["durationSeconds"])

    if unmapped or not totals:
        return None

    total_duration = sum(totals.values())
    if total_duration <= 0:
        return None

    shares = {
        speaker_id: round(duration / total_duration, 6)
        for speaker_id, duration in sorted(totals.items())
    }
    return {
        "confidenceBand": "medium",
        "notes": "Generated by local pyannote diarization. Review before merging into podcasting20_review_overrides.json.",
        "speakerShares": shares,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run local speaker diarization for Podcasting 2.0 episodes and emit candidate review artifacts."
    )
    parser.add_argument(
        "--episode-number",
        type=int,
        action="append",
        default=[],
        help="Specific episode number(s) to diarize.",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Diarize every episode that currently has an audio URL.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        help="Cap the number of episodes processed after selection.",
    )
    parser.add_argument(
        "--max-seconds",
        type=int,
        help="Optionally clip each episode to the first N seconds before diarization. Useful for smoke tests.",
    )
    parser.add_argument(
        "--start-seconds",
        type=float,
        help="Optionally start diarization at an explicit offset into the episode audio.",
    )
    parser.add_argument(
        "--guest-focus",
        action="store_true",
        help="Start each selected episode at the transcript-reviewed guest handoff timestamp from podcasting20_guest_focus_timestamps.json.",
    )
    parser.add_argument(
        "--num-speakers-mode",
        choices=("participants", "auto"),
        default="participants",
        help="Use the known participant count as `num_speakers`, or let pyannote decide.",
    )
    parser.add_argument(
        "--device",
        choices=("auto", "cpu", "mps"),
        default="auto",
        help="PyTorch device for pyannote inference.",
    )
    parser.add_argument(
        "--hf-token",
        help="Hugging Face token for gated pyannote models. Defaults to HF_TOKEN/HUGGINGFACE_TOKEN or the local Hugging Face CLI login.",
    )
    parser.add_argument(
        "--labels-path",
        type=Path,
        default=LABELS_PATH,
        help="Optional per-episode anonymous-speaker mapping file.",
    )
    parser.add_argument(
        "--output-path",
        type=Path,
        default=CANDIDATES_PATH,
        help="Where to write diarization candidate summary JSON.",
    )
    parser.add_argument(
        "--generated-overrides-path",
        type=Path,
        default=GENERATED_OVERRIDES_PATH,
        help="Where to write named speaker-share overrides for fully mapped episodes.",
    )
    parser.add_argument(
        "--guest-focus-path",
        type=Path,
        default=GUEST_FOCUS_TIMESTAMPS_PATH,
        help="Transcript-reviewed guest-focus start timestamps used by --guest-focus.",
    )
    args = parser.parse_args()

    dataset = load_dataset()
    episodes = load_merged_episodes()
    selected = candidate_selection(
        episodes,
        dataset,
        episode_numbers=args.episode_number,
        include_all=args.all,
        limit=args.limit,
    )

    if not selected:
        print("No episodes selected.")
        return 0

    torch, Pipeline = import_pyannote()
    hf_token, token_source = resolve_hf_token(args.hf_token)
    warn_if_hf_token_invalid(hf_token, token_source)
    pipeline, resolved_device = load_pipeline(torch, Pipeline, hf_token, args.device)
    labels_by_episode = load_labels(args.labels_path)
    guest_focus_timestamps = load_guest_focus_timestamps(args.guest_focus_path) if args.guest_focus else {}

    candidate_output = {
        "generatedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "model": PYANNOTE_MODEL,
        "device": resolved_device,
        "episodes": {},
    }
    generated_overrides = {
        "generatedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "model": PYANNOTE_MODEL,
        "episodes": {},
    }
    write_outputs(candidate_output, generated_overrides, args.output_path, args.generated_overrides_path)

    for index, episode in enumerate(selected, start=1):
        log_prefix = f"[{index}/{len(selected)}] episode {episode['episodeNumber']}:"
        started_at = time.perf_counter()
        log(f"{log_prefix} {episode['title']}")
        guest_focus_entry = guest_focus_timestamps.get(episode["episodeId"], {})
        start_seconds = args.start_seconds
        if start_seconds is None and args.guest_focus:
            raw_start = guest_focus_entry.get("startSeconds")
            start_seconds = float(raw_start) if raw_start is not None else None
            if start_seconds is not None:
                note = guest_focus_entry.get("reason")
                log(
                    f"{log_prefix} guest-focus start selected at {start_seconds:.2f}s"
                    + (f" ({note})" if note else "")
                )
            else:
                log(f"{log_prefix} no guest-focus timestamp found, falling back to start of episode")

        try:
            artifact = diarize_episode(
                pipeline,
                episode,
                log_prefix=log_prefix,
                max_seconds=args.max_seconds,
                num_speakers_mode=args.num_speakers_mode,
                start_seconds=start_seconds,
            )
            artifact_path = write_artifact(artifact)

            label_mapping = labels_by_episode.get(episode["episodeId"], {})
            override = build_generated_override(artifact, label_mapping)
            if override:
                generated_overrides["episodes"][episode["episodeId"]] = override

            elapsed_seconds = time.perf_counter() - started_at
            candidate_output["episodes"][episode["episodeId"]] = {
                "status": "completed",
                "episodeNumber": episode["episodeNumber"],
                "title": episode["title"],
                "artifactPath": str(artifact_path.relative_to(ROOT)),
                "participants": episode.get("participants", []),
                "speakerSummaries": artifact["speakers"],
                "labelMapping": label_mapping,
                "generatedOverrideReady": bool(override),
                "audioStartSeconds": start_seconds,
                "elapsedSeconds": round(elapsed_seconds, 3),
            }
            log(
                f"{log_prefix} completed in {format_seconds(elapsed_seconds)}"
                f" with {len(artifact['speakers'])} speakers and {len(artifact['segments'])} segments"
            )
        except Exception as error:
            elapsed_seconds = time.perf_counter() - started_at
            candidate_output["episodes"][episode["episodeId"]] = {
                "status": "failed",
                "episodeNumber": episode["episodeNumber"],
                "title": episode["title"],
                "participants": episode.get("participants", []),
                "error": str(error),
                "elapsedSeconds": round(elapsed_seconds, 3),
            }
            log(f"{log_prefix} failed after {format_seconds(elapsed_seconds)}: {error}")
        finally:
            write_outputs(candidate_output, generated_overrides, args.output_path, args.generated_overrides_path)
            log(f"{log_prefix} checkpointed outputs")

    log(f"Wrote {format_path_for_log(args.output_path)}")
    log(f"Wrote {format_path_for_log(args.generated_overrides_path)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
