"""Transcribe a recording with Whisper large-v3. Writes [start, end, word] in seconds."""

import json
import sys
from pathlib import Path

import mlx_whisper
from limits import limit_memory


def join(segments):
    """Whisper splits "2.0" into "2" and ".0". Only pieces with a leading space start a word."""
    words = []
    for segment in segments:
        for piece in segment.get("words", []):
            text = piece["word"].strip()
            if not text:
                continue
            glued = not piece["word"].startswith(" ") or (
                text[0] == "%" and words and words[-1][2][-1].isdigit()
            )
            if words and glued and piece["start"] - words[-1][1] < 1:
                words[-1][1] = float(piece["end"])
                words[-1][2] += text
            else:
                words.append([float(piece["start"]), float(piece["end"]), text])
    return words


if __name__ == "__main__":
    audio, dest, prompt = sys.argv[1:]
    limit_memory()
    result = mlx_whisper.transcribe(
        audio,
        path_or_hf_repo="mlx-community/whisper-large-v3-mlx",
        initial_prompt=prompt,
        language="en",
        word_timestamps=True,
        condition_on_previous_text=False,
        verbose=None,
    )
    words = join(result["segments"])
    if not words:
        raise ValueError("Whisper returned no speech")
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(json.dumps(words, ensure_ascii=False))
    tmp.replace(dest)
