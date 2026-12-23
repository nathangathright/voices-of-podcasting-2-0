"""Decode cached recordings without retaining a second copy of the archive."""

from contextlib import contextmanager
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import wave

AUDIO = Path(__file__).resolve().parents[2] / ".cache/podcasting20/audio"


@contextmanager
def open_wav(source: Path, *, start_seconds=None, max_seconds=None):
    """Yield a seekable 16 kHz mono PCM reader, also for partial episodes."""
    if not source.is_file():
        raise FileNotFoundError(f"Missing cached recording: {source}")
    command = ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(source)]
    if start_seconds:
        command.extend(["-ss", str(start_seconds)])
    if max_seconds is not None:
        command.extend(["-t", str(max_seconds)])
    with TemporaryDirectory(prefix="pc20-") as directory:
        output = Path(directory) / "audio.wav"
        subprocess.run(
            command + ["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(output)],
            check=True,
        )
        with wave.open(str(output), "rb") as reader:
            yield reader
