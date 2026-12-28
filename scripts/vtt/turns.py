"""Group escaped WebVTT words, preserving both ends of every word."""

import re


def format_turns(words):
    lines = ["WEBVTT\n\n"]
    parts = []
    start = end = voice = previous = ""
    for begin, finish, speaker, word in words:
        # An inline timestamp ends the previous word and starts the next.
        # Any gap needs its own cue boundary to preserve both times.
        sentence = previous.rstrip("\"”’')]").endswith((".", "?", "!"))
        if parts and (
            voice != speaker or end != begin or (len(parts) >= 20 and sentence)
        ):
            lines.append(f"{start} --> {end}\n<v {voice}>{' '.join(parts)}</v>\n\n")
            parts = []
        if not parts:
            start, voice = begin, speaker
            parts.append(word)
        else:
            parts.append(f"<{begin}>{word}")
        end, previous = finish, word
    if parts:
        lines.append(f"{start} --> {end}\n<v {voice}>{' '.join(parts)}</v>\n\n")
    return "".join(lines)


def parse_turns(text):
    """Expand the project's inline WebVTT format for lossless checks."""
    header, *cues = text.rstrip().split("\n\n")
    # Corrected transcripts list mention tags as comments.
    cues = [cue for cue in cues if not cue.startswith("NOTE ")]
    if header != "WEBVTT" or not cues:
        raise ValueError("Missing WebVTT header or cues")
    time = r"\d{2}:[0-5]\d:[0-5]\d\.\d{3}"
    pattern = re.compile(rf"({time}) --> ({time})\n<v ([^<>\n]+)>(.+)</v>")
    token = re.compile(rf"<({time})>([^<>\s]+)")
    last = "00:00:00.000"
    for cue in cues:
        match = pattern.fullmatch(cue)
        if not match:
            raise ValueError(cue)
        start, end, speaker, payload = match.groups()
        if start < last or not speaker.strip():
            raise ValueError(cue)
        first, *rest = payload.split(" ")
        if not re.fullmatch(r"[^<>\s]+", first):
            raise ValueError(cue)
        for part in rest:
            match = token.fullmatch(part)
            if not match or not start < match[1] < end:
                raise ValueError(cue)
            yield start, match[1], speaker, first
            start, first = match.groups()
        if start >= end:
            raise ValueError(cue)
        yield start, end, speaker, first
        last = end
