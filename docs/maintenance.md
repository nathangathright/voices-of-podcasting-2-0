# Maintaining the catalog

Run commands from the repository root. [Running the site](../README.md#run-locally) only requires Node.js and npm. The build reads the [episode and speaker records](../src/data/source/README.md), downloads missing baselines from public R2, verifies them, replays corrections, and builds the directory and leaderboard. Audio streams from each publisher URL.

## Process an episode

The offline pipeline runs on Apple Silicon with Python 3.11+, NumPy, SciPy, FFmpeg, ffprobe, uv, a C compiler and the Node dependencies. The configured Mac uses `.venv-diarization/bin/python` for pyannote.audio. Cache the gated Community-1 model and its dependencies before starting offline inference. The first run without voice references uses episode 278 for host examples and any available guest recordings. Whisper runs through uv. Model downloads may be needed on the first run.

```sh
npm run import-episodes
npm run process-episode -- 281
```

Replace 281 with the episode number. The first command previews missing RSS entries. The second stages one episode. To use a saved Podcast Index response, append `--api /path/to/response.json` when first staging it.

1. Review `.cache/community/drafts/pc20-281.json`. If the feed lists possible guests, the command stops for credit review. Add confirmed guests to `guestAppearances` using entries such as `{"speakerId":"james-cridland"}`. Create any missing [speaker records](../src/data/source/speakers/) first. Remove `pendingCredits` and rerun the command.
2. The processor caches the MP3, uses available timed captions or transcribes with Whisper small.en, aligns words with Whisper tiny.en, and assigns speakers with Community-1 and voice references. FFmpeg removes each temporary WAV after reading.
3. Check `.cache/community/reports/281.json` and listen against `.cache/community/output/pc20-281.vtt`. Verify speakers inferred by elimination, introductions, recorded inserts and weak matches. Correct the staged VTT before approval. If you change metadata, rerun processing first.
4. Accept the reviewed baseline and build a local preview.

```sh
npm run process-episode -- 281 --approve
npm run preview -- --port 4323
```

Existing episodes can be staged for comparison. Approval refuses to replace their published transcripts or correction logs. For edits to published episodes, use the [correction workflow](../README.md#correct-a-transcript).

## Publish one transcript

Use an authenticated Wrangler session with write access to the existing bucket. The first command previews the destination. The second uploads only the approved baseline and verifies its public download before updating the episode record.

```sh
npm run mirror-transcripts -- 281
npm run mirror-transcripts -- 281 --publish
npm run check-launch-readiness
npm run check
npm run build
node --experimental-strip-types --test scripts/test-*.mjs
npm run test:consolidation
python3 -m unittest discover -s scripts/vtt
```

Commit the source records, generated directory and any JSON correction logs. Keep generated VTTs out of Git. The object key includes the baseline SHA-256 so earlier commits can still retrieve their exact input. Corrections ship in Git and do not require re-uploading a VTT.

## Local files

- Keep approved local baselines in `.cache/vtt/output/` until uploaded. If a mirrored file fails verification, back up local edits and remove only that cached VTT. Run `npm run transcripts` to download it again.
- Preserve recordings in `.cache/podcasting20/audio/` and the expensive voice features in `.cache/community/features/`. Alignments live in `.cache/vtt/words/`. Clear the affected episode’s cached alignment after changing captions. After replacing audio, also clear its timeline and voice windows before rerunning.
- The production build recalculates all speaker totals. Development caches them in `.cache/speaker-totals-v2.json`.
