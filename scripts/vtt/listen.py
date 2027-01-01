"""Transcribe a recording with Parakeet, which shares no errors with Whisper. Used only to judge wording."""

import json
import sys
from pathlib import Path

from limits import limit_memory
from parakeet_mlx import from_pretrained

if __name__ == "__main__":
    audio, dest = sys.argv[1:]
    limit_memory()
    model = from_pretrained("mlx-community/parakeet-tdt-0.6b-v2")
    result = model.transcribe(audio, chunk_duration=60, overlap_duration=10)
    words = []
    for sentence in result.sentences:
        for token in sentence.tokens:
            # A leading space starts a word.
            if token.text.startswith(" ") or not words:
                words.append([round(token.start, 2), round(token.end, 2), token.text.strip()])
            else:
                words[-1][1] = round(token.end, 2)
                words[-1][2] += token.text
    if not words:
        raise ValueError("Parakeet returned no speech")
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(json.dumps(words, ensure_ascii=False))
    tmp.replace(dest)
