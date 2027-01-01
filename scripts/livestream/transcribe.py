"""Transcribe a growing recording. Each pass is saved, so a restart resumes."""

import json
import sys
import time
from pathlib import Path

import mlx.core as mx
import mlx_whisper
import numpy as np

RATE = 16000
MODEL = "mlx-community/whisper-large-v3-turbo"
PROMPT = "Podcasting 2.0 with Adam Curry and Dave Jones. Boostagram, podping, Podcast Index."
WAIT = 120  # seconds of new audio worth a pass
MOST = 600


def main(folder, start):
    mx.set_memory_limit(8 * 1024**3)
    mx.set_cache_limit(1024**3)
    saved = folder / "segments.jsonl"
    if saved.exists() and (lines := saved.read_text().splitlines()):
        start = json.loads(lines[-1])["next"]
    while True:
        done = (folder / "done").exists()  # read before measuring the audio
        available = (folder / "audio.pcm").stat().st_size // 2 / RATE - start
        if available < (0.5 if done else WAIT):
            if done:
                return
            time.sleep(5)
            continue
        length = min(available, MOST)
        audio = np.fromfile(
            folder / "audio.pcm", np.int16, count=int(length * RATE), offset=round(start * RATE) * 2
        ).astype(np.float32) / 32768
        result = mlx_whisper.transcribe(
            audio, path_or_hf_repo=MODEL, language="en", initial_prompt=PROMPT,
            condition_on_previous_text=False, verbose=None,
        )
        mx.clear_cache()
        segments = [
            {"start": start + s["start"], "end": start + min(s["end"], length), "text": s["text"]}
            for s in result["segments"]
            if s["text"].strip() and s["end"] > s["start"]
        ]
        after = start + length
        # The last segment may be cut mid-sentence. Hear it again with what follows.
        if not (done and length == available) and len(segments) > 1:
            after = segments.pop()["start"]
        with saved.open("a") as out:
            out.write(json.dumps({"next": after, "segments": segments}) + "\n")
        print(f"Transcribed to {after:.0f}s, {mx.get_peak_memory() / 1024**3:.1f} GiB peak", flush=True)
        start = after


if __name__ == "__main__":
    main(Path(sys.argv[1]), float(sys.argv[2]))
