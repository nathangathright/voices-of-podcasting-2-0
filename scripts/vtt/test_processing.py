import importlib.util
import hashlib
import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import call, patch

scripts = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(scripts))
spec = importlib.util.spec_from_file_location(
    "processor", scripts / "process-episode.py"
)
processor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(processor)


class EpisodeReview(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        root = Path(folder)
        self.draft, self.record, self.staged, self.report, self.output = self.paths = [
            root / name
            for name in (
                "draft.json",
                "episode.json",
                "staged.vtt",
                "report.json",
                "baseline.vtt",
            )
        ]
        self.draft.write_text(
            json.dumps(
                {"episodeId": "pc20-501", "episodeNumber": 501, "guestAppearances": []}
            )
        )
        self.report.write_text(
            json.dumps(
                {"draftHash": hashlib.sha256(self.draft.read_bytes()).hexdigest()}
            )
        )
        self.staged.write_text(
            "WEBVTT\n\n00:00:00.100 --> 00:00:01.000\n<v Adam Curry>One <00:00:00.600>two</v>\n\n"
        )

    def test_accept_once(self):
        with patch.object(processor.subprocess, "run") as run:
            processor.approve(501, *self.paths)
            self.assertEqual(run.call_args_list, [
                call(["npm", "run", "correct-terms", "--", "501", "--write"], check=True),
                call(["npm", "run", "build"], check=True),
            ])
        self.assertEqual(json.loads(self.record.read_text())["transcriptWords"], 2)
        self.assertEqual(self.output.read_bytes(), self.staged.read_bytes())
        self.assertFalse(self.draft.exists())

    def test_existing_baseline_and_stale_review(self):
        self.output.write_text("original")
        with self.assertRaisesRegex(ValueError, "overwrite"):
            processor.approve(501, *self.paths)
        self.assertEqual(self.output.read_text(), "original")
        self.output.unlink()
        self.draft.write_text(self.draft.read_text() + "\n")
        with self.assertRaisesRegex(ValueError, "Metadata changed"):
            processor.approve(501, *self.paths)
        self.assertFalse(self.record.exists())

    def test_uncredited_voice_requires_review(self):
        self.staged.write_text(self.staged.read_text().replace("Adam Curry", "Guest"))
        with self.assertRaisesRegex(ValueError, "uncredited voices"):
            processor.approve(501, *self.paths)
        self.assertFalse(self.output.exists())

    def test_missing_guest_turn_requires_review(self):
        record = json.loads(self.draft.read_text())
        record["guestAppearances"] = [{"speakerId": "oscar-merry"}]
        self.draft.write_text(json.dumps(record))
        self.report.write_text(json.dumps({
            "draftHash": hashlib.sha256(self.draft.read_bytes()).hexdigest()
        }))
        with self.assertRaisesRegex(ValueError, "missing live turns.*Oscar Merry"):
            processor.approve(501, *self.paths)
        self.assertFalse(self.output.exists())

    def test_clip_is_not_a_guest(self):
        self.staged.write_text(self.staged.read_text().replace("Adam Curry", "Oscar Merry (recording)"))
        with patch.object(processor.subprocess, "run"):
            processor.approve(501, *self.paths)
        self.assertEqual(json.loads(self.record.read_text())["guestAppearances"], [])

    def test_incomplete_transcript(self):
        self.staged.write_text(
            self.staged.read_text().replace("Adam Curry", "Unassigned")
        )
        with self.assertRaisesRegex(ValueError, "Unassigned"):
            processor.approve(501, *self.paths)
        self.assertFalse(self.output.exists())
