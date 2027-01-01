import importlib.util
import json
import sys
import shutil
import wave
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("importer", Path(__file__).with_name("import-episodes.py"))
importer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(importer)


class Consolidation(unittest.TestCase):
    @unittest.skipUnless(shutil.which("ffmpeg"), "requires FFmpeg")
    def test_temporary_audio(self):
        from analysis.episode_audio import open_wav

        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.wav"
            with wave.open(str(source), "wb") as out:
                out.setparams((2, 2, 8000, 0, "NONE", ""))
                out.writeframes(bytes(32000) + b"\x00\x10" * 16000)
            with patch("tempfile.tempdir", directory):
                with open_wav(source) as audio:
                    self.assertEqual(audio.getparams()[:4], (1, 2, 16000, 32000))
                with open_wav(source, start_seconds=1, max_seconds=0.5) as clip:
                    self.assertEqual(clip.getnframes(), 8000)
                    self.assertTrue(any(clip.readframes(8000)))
                self.assertEqual(list(Path(directory).iterdir()), [source])

    def test_feed(self):
        xml = """<rss xmlns:podcast="https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md">
        <channel><item><title>Episode 501: New</title><enclosure url="https://example.com/a.mp3"/>
        <podcast:chapters url="https://example.com/c.json"/>
        <podcast:person role="guest">Roy Scheinfeld</podcast:person></item></channel></rss>"""
        with patch.object(importer.analysis, "fetch_text", return_value=xml):
            item = importer.analysis.parse_rss()[501]
        self.assertEqual(item["participants"][0]["displayName"], "Roy Sheinfeld")
        self.assertEqual(item["chaptersUrl"], "https://example.com/c.json")

    def test_chapters(self):
        item = {"episodeNumber": 500, "chaptersUrl": "https://example.com/c.json"}
        listed = {"chapters": [{"startTime": 0, "title": "Start"}, {"startTime": 90.5, "title": "Q &amp; A "},
                               {"startTime": 60, "title": "Apps", "toc": True},
                               {"startTime": 70, "title": "99 sats", "toc": False}, {"startTime": 900, "title": "Late"}]}
        with patch.object(importer.analysis, "fetch_text", return_value=json.dumps(listed)):
            self.assertEqual(importer.read_chapters(item, 600), [
                {"startTime": 0, "title": "Start"}, {"startTime": 60, "title": "Apps"}, {"startTime": 90.5, "title": "Q & A"}])
            self.assertIsNone(importer.read_chapters(item, 30))
            self.assertIsNone(importer.read_chapters({"episodeNumber": 500}, 600))
        for bad in ("<html>", "[]", '{"chapters":[{}]}', '{"chapters":null}'):
            with patch.object(importer.analysis, "fetch_text", return_value=bad):
                self.assertIsNone(importer.read_chapters(item, 600))
        with patch.object(importer.analysis, "fetch_text", side_effect=TimeoutError):
            self.assertIsNone(importer.read_chapters(item, 600))

    def test_chapters_fill_only_gaps(self):
        chapters = [{"startTime": 0, "title": "Start"}, {"startTime": 60, "title": "Apps"}]
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "chapters"
            with patch.object(importer, "CHAPTERS", folder), patch.object(importer, "read_chapters", return_value=chapters) as fetch:
                importer.add_chapters([{"episodeNumber": 500}], False)
                self.assertFalse(folder.exists())
                importer.add_chapters([{"episodeNumber": 500}], True)
                path, = folder.iterdir()
                self.assertEqual(json.loads(path.read_text())["chapters"], chapters)
                fetch.reset_mock()
                importer.add_chapters([{"episodeNumber": 500}], True)
                fetch.assert_not_called()

    def test_untagged_guest_summary(self):
        text = "<p>Adam &amp; Dave welcome Oscar and Dovydas from Fountain!</p><p>ShowNotes</p>"
        self.assertIn("Oscar and Dovydas", importer.credit_hint({"description": text}))
        self.assertIsNone(importer.credit_hint({"description": "News. Show Notes: guest archive"}))

    def test_coverage(self):
        data = json.loads((importer.ROOT / "src/data/guests.generated.json").read_text())
        episodes = {e["episodeNumber"]: e for e in data["episodes"]}
        self.assertEqual(len(episodes), len(data["episodes"]))
        self.assertFalse(set(range(1, 281)) - episodes.keys())
        speakers = {s["speakerId"] for s in data["speakers"]}
        for n, episode in episodes.items():
            self.assertEqual(episode["episodeId"], f"pc20-{n}")
            ids = [g["speakerId"] for g in episode["guests"]]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertFalse(set(ids) - speakers)
        for n, guest in [(10, "kevin-finn"), (10, "tom-rossi"), (22, "ben-richardson"), (22, "alberto-betella"), (70, "thomas-barrasso"),
                         (74, "brian-of-london"), (78, "der-gigi"), (129, "sam-means"),
                         (226, "rockie-thomas"), (253, "brendan-mulligan"),
                         (261, "mike-dell"), (262, "john-spurlock"), (272, "sam-sethi")]:
            self.assertIn(guest, [g["speakerId"] for g in episodes[n]["guests"]])

    def test_guest_scores_match_speaker_shares(self):
        # These recordings were scored after their captions became available.
        for n in (10, 22, 226, 261, 262, 272):
            with self.subTest(episode=n):
                name = f"pc20-{n}.json"
                item = json.loads((importer.SOURCE / "episodes" / name).read_text())
                labels = json.loads((importer.SOURCE / "episode-labels" / name).read_text())
                shares = {s["existingSpeakerId"]: s["share"] for s in labels["anonymousSpeakers"]}
                self.assertAlmostEqual(sum(shares.values()), 1, places=5)
                self.assertEqual(set(shares), {"adam-curry", "dave-jones"} |
                                 {g["speakerId"] for g in item["guestAppearances"]})
                for guest in item["guestAppearances"]:
                    share = shares[guest["speakerId"]]
                    self.assertGreater(share, 0)
                    self.assertAlmostEqual(guest["minutesSpoken"], item["transcriptMinutes"] * share, delta=0.01)
                    self.assertEqual(guest["wordsSpoken"], round(item["transcriptWords"] * share))

    def test_bundled_captions(self):
        generated = {10, 22, 46, 86, 204, 222, 226, 228, 244, 256}
        for n in sorted(generated | set(range(257, 281))):
            with self.subTest(episode=n):
                key = f"pc20-{n}"
                item = json.loads((importer.SOURCE / "episodes" / f"{key}.json").read_text())
                self.assertEqual(item["transcriptOrigin"], "whisper-small.en" if n in generated else "publisher")
                self.assertIn(item["transcriptStatus"], ("local", "mirrored"))
                text = (importer.ROOT / "src/data/transcripts" / f"{key}.srt").read_text()
                cues = importer.analysis.parse_srt(text)
                self.assertEqual(len(cues), text.count("-->"))
                self.assertGreater(len(cues), 250)
                self.assertLess(cues[0].start, 30)
                self.assertLess(abs(cues[-1].end - item["durationSeconds"]), 150)
                self.assertTrue(all(a.start <= b.start for a, b in zip(cues, cues[1:])))
                seconds, words = importer.analysis.transcript_metrics(cues)
                self.assertEqual(item["transcriptWords"], words)
                self.assertEqual(item["transcriptMinutes"], round(seconds / 60, 2))

    def test_api_guest_credits(self):
        item = {
            "title": "Episode 501: Test", "link": "https://example.org/show",
            "enclosureUrl": "https://example.org/audio.mp3",
            "transcriptUrl": "https://example.org/captions.vtt",
            "persons": [
                {"role": "guest", "name": "Adam Curry"},
                {"role": "guest", "name": "Dave Jones"},
                {"role": "producer", "name": "Producer"},
                {"role": "Guest ", "name": "Daniel J Lewis"},
                {"role": "guest", "name": "Daniel J. Lewis"},
                {"role": "guest", "name": "Roy Scheinfeld"},
            ],
        }
        episode, = importer.api_candidates({"items": [item, {}, item]})
        self.assertEqual(episode["episodeNumber"], 501)
        self.assertEqual(episode["transcriptUrl"], item["transcriptUrl"])
        self.assertEqual([p["displayName"] for p in episode["participants"]],
                         ["Daniel J. Lewis", "Roy Sheinfeld"])

    def test_api_import_is_additive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "episodes").mkdir()
            api = root / "input.json"
            api.write_text(json.dumps({"items": [{
                "title": "Episode 500: Example", "link": "https://example.org/show",
                "enclosureUrl": "https://example.org/audio.mp3",
                "persons": [{"name": "Test Guest", "role": "guest"}]
            }]}))
            path = root / "episodes/pc20-500.json"
            with patch.object(importer, "SOURCE", root), patch.object(importer, "CHAPTERS", root / "chapters"), patch.object(sys, "argv", ["import", "--api", str(api)]):
                importer.main()
                self.assertFalse(path.exists())
                sys.argv.append("--write")
                importer.main()
                self.assertEqual(json.loads(path.read_text())["pendingCredits"], ["Test Guest"])
                self.assertEqual(json.loads(path.read_text())["guestAppearances"], [])
                path.write_text('{"reviewed":true}')
                importer.main()
                self.assertEqual(path.read_text(), '{"reviewed":true}')


if __name__ == "__main__":
    unittest.main()
