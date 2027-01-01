"""Stop an MLX job before it can exhaust this Mac's memory."""

import os
import threading
import time

import mlx.core as mx
from community_guard import GIB, LIMIT, footprint


def limit_memory():
    mx.set_memory_limit(10 * GIB)
    mx.set_cache_limit(GIB)

    def watch():
        while True:
            used = footprint(os.getpid())
            if used >= LIMIT:
                print(f"Stopping at {used / GIB:.1f} GiB", flush=True)
                os._exit(1)
            time.sleep(0.5)

    threading.Thread(target=watch, daemon=True).start()
