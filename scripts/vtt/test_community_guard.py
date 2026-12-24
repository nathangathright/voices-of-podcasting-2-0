import fcntl
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import community_guard as guard


class TestGuard(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(patch.object(guard, "ROOT", Path(folder.name)))

    def test_cached_episode_does_not_launch(self):
        features = guard.ROOT / "features"
        features.mkdir()
        (features / "windows-249.npz").touch()
        with patch.object(guard, "guarded") as launch:
            guard.prepare("python", 249)
            launch.assert_called_once_with(
                ["python", "-u", "scripts/vtt/community_audio.py", "--worker", "249"]
            )
            (features / "249.json").write_text('{"emb":[[], [], []]}')
            guard.prepare("python", 249)
            self.assertEqual(launch.call_count, 2)
            (features / "249-2speakers.json").touch()
            guard.prepare("python", 249)
            self.assertEqual(launch.call_count, 2)

    def test_concurrent_run_refused(self):
        with (guard.ROOT / "inference.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            with self.assertRaisesRegex(RuntimeError, "Another"):
                guard.guarded(["never-run"])

    @unittest.skipUnless(sys.platform == "darwin", "macOS footprint API")
    def test_cutoff_reaps_worker_and_releases_lock(self):
        self.assertGreater(guard.footprint(os.getpid()), 0)
        with (
            patch.object(guard, "check_pressure"),
            patch.object(guard, "LIMIT", 1),
            self.assertRaisesRegex(MemoryError, "reached"),
        ):
            guard.guarded([sys.executable, "-c", "import time; time.sleep(5)"])
        with patch.object(guard, "check_pressure"):
            guard.guarded([sys.executable, "-c", "pass"])

    def test_pressure_during_work_stops_batch(self):
        with (
            patch.object(guard, "check_pressure", side_effect=[None, MemoryError]),
            patch.object(guard, "footprint", return_value=1),
            patch.object(subprocess, "Popen") as launch,
        ):
            worker = launch.return_value.__enter__.return_value
            worker.poll.return_value = None
            with self.assertRaises(MemoryError):
                guard.guarded(["worker"])
            worker.kill.assert_called_once()
            worker.wait.assert_called_once_with()
            launch.assert_called_once()
