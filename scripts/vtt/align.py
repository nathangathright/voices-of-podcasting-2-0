"""Align existing captions to 16 kHz mono WAVs with Whisper tiny.en on Apple Silicon."""

import sys
import ctypes as ct
import numpy as np
import mlx.core as mx
import mlx_whisper as w
import json
import time
import re
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from analysis import inputs as g
from analysis.episode_audio import AUDIO, open_wav

D = Path(".cache/vtt")
(D / "words").mkdir(exist_ok=True, parents=True)
model_path = str(D / "model") if (D / "model/weights.npz").exists() else "mlx-community/whisper-tiny.en-mlx"
model = w.load_models.load_model(model_path, dtype=mx.float16)
tok = w.tokenizer.get_tokenizer(False)
fn = ct.CDLL(str(D / "align.dylib")).align
fn.argtypes = [ct.c_int, ct.c_int] + [ct.c_void_p] * 4
fn.restype = ct.c_int
from mlx_whisper.whisper import MultiHeadAttention

orig = MultiHeadAttention.qkv_attention


def fast(self, q, k, v, mask=None):
    if q.shape[1] != 1500:
        return orig(self, q, k, v, mask)

    def heads(t):
        return t.reshape(*t.shape[:2], self.n_head, -1).transpose(0, 2, 1, 3)

    return mx.fast.scaled_dot_product_attention(
        heads(q), heads(k), heads(v), scale=(q.shape[-1] // self.n_head) ** -0.5
    ).transpose(0, 2, 1, 3).reshape(q.shape), None


MultiHeadAttention.qkv_attention = fast
mx.set_cache_limit(800000000)


def infer(mels, seq):
    m = mx.stack(mels).astype(mx.float16)
    tokens = mx.array(
        np.array([x + [tok.eot] * (max(map(len, seq)) - len(x)) for x in seq], np.int32)
    )
    _, _, q = model.decoder(tokens, model.encoder(m))
    a = mx.stack(
        [
            q[l][:, h]
            for l, h in [(1, 0), (2, 0), (2, 5), (3, 0), (3, 1), (3, 2), (3, 3), (3, 4)]
        ],
        axis=1,
    )
    a = mx.softmax(a, axis=-1, precise=True)
    a = (a - a.mean(axis=2, keepdims=True)) / (
        mx.sqrt(a.var(axis=2, keepdims=True)) + 1e-5
    )
    a = a.mean(axis=1)
    a = (a + mx.roll(a, 1, axis=-1) + mx.roll(a, -1, axis=-1)) / 3
    return np.array(a.astype(mx.float32))


def transcribe(n):
    key = f"pc20-{n}"
    out = D / "words" / f"{key}.json"
    if out.exists():
        return
    src = Path(f"src/data/transcripts/{key}.srt")
    if not src.exists():
        src = g.TRANSCRIPT_CACHE / src.name
    c = g.parse_srt(src.read_text(encoding="utf-8-sig"))
    with open_wav(AUDIO / f"{key}.mp3") as f:
        a = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2")
    groups = []
    group = []

    def windows(cues):
        import math

        for cue in cues:
            words = cue.text.split()
            size = max(
                1, math.ceil((cue.end - cue.start) / 28), math.ceil(len(words) / 90)
            )
            for j in range(size):
                part = words[j * len(words) // size : (j + 1) * len(words) // size]
                if part:
                    yield g.Cue(
                        cue.start + cue.duration * j / size,
                        cue.start + cue.duration * (j + 1) / size,
                        " ".join(part),
                    )

    for x in windows(c):
        words = re.sub(
            r"^(?:Adam Curry|Dave Jones|Unknown(?: Speaker)?):\s*",
            "",
            x.text,
            flags=re.I,
        ).split()
        if not words:
            continue
        pieces = [tok.encode(" " + s) for s in words]
        if group and (x.end - group[0][0] > 29.9 or len(group) + len(words) > 100):
            groups.append(group)
            group = []
        for word, piece in zip(words, pieces):
            group.append((x.start, x.end, word, piece))
    if group:
        groups.append(group)
    result = []
    for p in range(0, len(groups), 12):
        batch = groups[p : p + 12]
        mels = []
        seq = []
        details = []
        for group in batch:
            t = group[0][0]
            end = max(z[1] for z in group)
            m = min(1500, max(len(group), round((end - t) * 50)))
            assert m >= len(group) and end - t < 31, (n, t, end, len(group))
            x = a[round(t * 16000) : round(t * 16000) + m * 320]
            mels.append(
                w.audio.log_mel_spectrogram(
                    mx.array(np.pad(x.astype("f") / 32768, (0, 480000 - len(x))))
                )
            )
            ids = [tok.sot, tok.no_timestamps]
            st = []
            en = []
            idx = []
            for s, e, word, piece in group:
                idx.append(len(st))
                ids.extend(piece)
                st.extend([round((s - t) * 50)] * len(piece))
                en.extend([round((e - t) * 50)] * len(piece))
            seq.append(ids + [tok.eot])
            details.append((t, end, m, idx, np.array(st, "i"), np.array(en, "i")))
        for group, detail, weights in zip(batch, details, infer(mels, seq)):
            t, end, m, idx, st, en = detail
            mat = np.ascontiguousarray(weights[1 : len(st) + 1, :m])
            res = np.empty_like(st)
            status = fn(
                len(st),
                m,
                mat.ctypes.data,
                st.ctypes.data,
                en.ctypes.data,
                res.ctypes.data,
            )
            if status:
                raise RuntimeError(f"Word alignment failed in {key} at {t}")
            bounds = [round(t * 1000) + 20 * int(res[k]) for k in idx] + [
                round(end * 1000)
            ]
            for k, (_, _, word, _) in enumerate(group):
                s = max(bounds[k], result[-1][1] if result else 0)
                result.append([s, max(s + 10, bounds[k + 1]), word])
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False))
    tmp.replace(out)
    print(n, len(result), round(time.time() - begin, 1), flush=True)


begin = time.time()
failed = []
for n in map(int, sys.argv[1:]):
    try:
        transcribe(n)
    except Exception as ex:
        failed.append(n)
        print("ERROR", n, repr(ex), flush=True)

if failed:
    sys.exit(f"Failed to align episodes {failed}")
