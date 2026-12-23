"""Produce timed captions when the publisher has no usable transcript."""

import sys
from pathlib import Path
import mlx_whisper


def timestamp(seconds):
    seconds, ms = divmod(round(seconds * 1000), 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02}:{minutes:02}:{seconds:02},{ms:03}"


if __name__ == "__main__":
    audio, dest, prompt = sys.argv[1:]
    result = mlx_whisper.transcribe(
        audio,
        path_or_hf_repo="mlx-community/whisper-small.en-mlx",
        initial_prompt=prompt,
        language="en",
        verbose=None,
    )
    cues = [
        f"{i}\n{timestamp(s['start'])} --> {timestamp(s['end'])}\n{s['text'].strip()}\n"
        for i, s in enumerate(result["segments"], 1)
        if s["text"].strip() and s["end"] > s["start"]
    ]
    if not cues:
        raise ValueError("Whisper returned no speech")
    Path(dest).write_text("\n".join(cues))
