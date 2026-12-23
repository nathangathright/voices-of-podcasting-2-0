"""Serialize Apple Silicon inference and bound each worker's lifetime and memory."""

import ctypes
import fcntl
import subprocess
from pathlib import Path

from community_roster import EXTRA

ROOT = Path(".cache/community")
GIB = 1024**3
LIMIT = 12 * GIB
lib = ctypes.CDLL(None, use_errno=True)


def footprint(pid):
    # Darwin rusage_info_v2 includes compressed and accelerator-backed memory
    # that a resident set size check can miss. UUID followed by 8 uint64s.
    usage = (ctypes.c_uint64 * 20)()
    if lib.proc_pid_rusage(pid, 2, ctypes.byref(usage)):
        raise OSError(ctypes.get_errno(), "Cannot measure worker footprint")
    return usage[9]


def check_pressure():
    level = ctypes.c_int()
    size = ctypes.c_size_t(ctypes.sizeof(level))
    if lib.sysctlbyname(
        b"kern.memorystatus_vm_pressure_level",
        ctypes.byref(level),
        ctypes.byref(size),
        None,
        0,
    ):
        raise OSError(ctypes.get_errno(), "Cannot read macOS memory pressure")
    if level.value != 1:
        raise MemoryError(
            f"macOS memory pressure level {level.value}, stopping audio work"
        )


def guarded(command):
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / "inference.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another speaker inference job is running") from None
        check_pressure()
        peak = 0
        with subprocess.Popen(command, pass_fds=(lock.fileno(),)) as worker:
            try:
                while worker.poll() is None:
                    try:
                        used = footprint(worker.pid)
                    except OSError:
                        if worker.poll() is not None:
                            break
                        raise
                    peak = max(peak, used)
                    if used >= LIMIT:
                        raise MemoryError("Audio worker reached 12 GiB, stopping")
                    check_pressure()
                    try:
                        worker.wait(timeout=0.5)
                    except subprocess.TimeoutExpired:
                        pass
            finally:
                if worker.poll() is None:
                    worker.kill()
                worker.wait()
                print(
                    f"Worker {worker.pid} sampled peak {peak / GIB:.2f} GiB", flush=True
                )
            if worker.returncode:
                raise subprocess.CalledProcessError(worker.returncode, command)


def prepare(python, n):
    features = ROOT / "features"
    suffix = "-extra" if n in EXTRA else ""
    if (features / f"windows-{n}.npz").exists() and (
        features / f"{n}{suffix}.json"
    ).exists():
        return
    guarded([python, "-u", "scripts/vtt/community_audio.py", "--worker", str(n)])
