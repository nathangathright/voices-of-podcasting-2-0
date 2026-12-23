"""Cache Community-1 timelines and rolling voice embeddings on Apple Silicon."""

import os
import sys

from community_roster import EXTRA

os.environ.update(
    HF_HUB_OFFLINE="1", PYANNOTE_METRICS_ENABLED="0", PYTORCH_ENABLE_MPS_FALLBACK="1"
)
import json
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from analysis.episode_audio import AUDIO, open_wav

if __name__ == "__main__" and sys.argv[1:2] != ["--worker"]:
    from community_guard import prepare

    for episode in map(int, sys.argv[1:]) if sys.argv[1:] else range(1, 281):
        prepare(sys.executable, episode)
    sys.exit(0)

import numpy as np
import torch
from pyannote.audio import Pipeline

ROOT = Path(".cache/community")
FEATURES = ROOT / "features"


def audio(n):
    with open_wav(AUDIO / f"pc20-{n}.mp3") as f:
        if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (16000, 1, 2):
            raise ValueError(f"Unexpected audio format for {n}")
        samples = np.frombuffer(f.readframes(f.getnframes()), "<i2")
        return torch.from_numpy(samples.astype("float32") / 32768).unsqueeze(0)


def tracks(annotation):
    return [
        [s.start, s.end, int(v.split("_")[-1])]
        for s, _, v in annotation.itertracks(yield_label=True)
    ]


def extract(p, n):
    timeline = FEATURES / f"{n}.json"
    windows = FEATURES / f"windows-{n}.npz"
    if n in EXTRA:
        timeline = FEATURES / f"{n}-extra.json"
    if timeline.exists() and windows.exists():
        return
    start = time.monotonic()
    wav = audio(n)
    episode = json.loads(Path(f"src/data/source/episodes/pc20-{n}.json").read_text())
    count = 2 + len(EXTRA.get(n, episode["guestAppearances"]))
    print("start", n, count, time.ctime())
    if not timeline.exists():
        r = p({"waveform": wav, "sample_rate": 16000}, num_speakers=count)
        data = {
            "exclusive": tracks(r.exclusive_speaker_diarization),
            "emb": r.speaker_embeddings.tolist(),
            "elapsed": time.monotonic() - start,
        }
        tmp = timeline.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, allow_nan=False))
        tmp.replace(timeline)
        print("timeline", n, round(data["elapsed"], 1))
    if not windows.exists():
        times = np.arange(1, wav.shape[-1] / 16000 - 1, 0.25)
        vectors = []
        with torch.inference_mode():
            for i in range(0, len(times), 64):
                clips = torch.stack(
                    [
                        wav[:, round(x * 16000) - 16000 : round(x * 16000) + 16000]
                        for x in times[i : i + 64]
                    ]
                )
                vectors.append(p._embedding(clips))
        tmp = windows.with_suffix(".tmp.npz")
        np.savez(tmp, times=times, vectors=np.vstack(vectors))
        tmp.replace(windows)
    print("done", n, round(time.monotonic() - start, 1), time.ctime())


if __name__ == "__main__":
    _, _, number = sys.argv
    n = int(number)
    torch.set_num_threads(5)
    # Bound Metal allocations separately from the whole-process monitor.
    torch.mps.set_per_process_memory_fraction(
        min(1.0, 8 * 1024**3 / torch.mps.recommended_max_memory())
    )
    FEATURES.mkdir(parents=True, exist_ok=True)
    p = Pipeline.from_pretrained("pyannote/speaker-diarization-community-1")
    p.to(torch.device("mps"))
    p._segmentation.step = 5.0
    p.embedding_batch_size = 64
    p.segmentation_batch_size = 32
    extract(p, n)
