# Maintaining the catalog

Run commands from the repository root. [Running the site](../README.md#run-locally) only requires Node.js and npm. The build reads the [episode and speaker records](../src/data/source/README.md), downloads missing baselines from public R2, verifies them, replays corrections, and builds the directory and leaderboard. Audio streams from each publisher URL.

## Process an episode

The offline pipeline runs on Apple Silicon with Python 3.11+, NumPy, SciPy, FFmpeg, ffprobe, uv, a C compiler and the Node dependencies. The configured Mac uses `.venv-diarization/bin/python` for pyannote.audio. Cache the gated Community-1 model and its dependencies before starting offline inference. The first run without voice references uses episode 278 for host examples and any available guest recordings. Whisper runs through uv. Model downloads may be needed on the first run.

```sh
npm run process-episode -- 281
```

Replace 281 with the episode number. The command imports the episode and stages it for review. Optionally run `npm run import-episodes` to preview missing RSS entries. To use a saved Podcast Index response, append `--api /path/to/response.json` when first staging it.

The episode’s `guestAppearances` list drives Community-1, leaderboard totals and mention exclusions. Enter live guests once. For a separate recorded voice cluster, set `"hasRecordedAudio": true`. Mark clips as `Recorded audio` or `Name (recording)`. Reviewed clip boundaries and voice samples live in [community_roster.py](../scripts/vtt/community_roster.py).

1. Review `.cache/community/drafts/pc20-281.json`. If the feed lists possible guests, the command stops for credit review. Add confirmed guests to `guestAppearances` using entries such as `{"speakerId":"james-cridland"}`. Create any missing [speaker records](../src/data/source/speakers/) first. Remove `pendingCredits` and rerun the command.
2. The processor caches the MP3, uses available timed captions or transcribes with Whisper small.en, aligns words with Whisper tiny.en, and assigns speakers with Community-1 and voice references. FFmpeg removes each temporary WAV after reading.
3. Check `.cache/community/reports/281.json` and listen against `.cache/community/output/pc20-281.vtt`. Verify speakers inferred by elimination, introductions, recorded inserts and weak matches. Correct the staged VTT before approval. If you change metadata, rerun processing first.
4. Accept the reviewed baseline and build a local preview. Approval checks that every guest has live turns and every live voice has a credit. For existing episodes, change the episode record alongside any correction that adds or removes a guest. Run `npm run build` and `node --experimental-strip-types --test scripts/test-catalog.mjs` to check the catalog.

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

## Publish search updates

The Pages Function in `functions/api/search.ts` uses the production D1 binding `SEARCH` for `voices-of-podcasting-search`. Run a Pages deployment from the repository root so Wrangler includes the function. Use `npm run preview` for a local preview with SQLite. The Pages emulator needs a separate local D1 binding and import.

After building with a new episode or an accepted correction, publish the corresponding search update alongside the site. For example, to replace only episode 281 in the index, run

```sh
npm run index-search -- --sql pc20-281
npx wrangler d1 execute voices-of-podcasting-search --remote --file=.cache/search.sql
```

Omit the episode ID only when rebuilding the whole index. The generated SQL then replaces every passage. The index can always be reconstructed from the baseline VTTs and committed correction logs. Neither local builds nor draft corrections write to D1.

## Local files

- Keep approved local baselines in `.cache/vtt/output/` until uploaded. If a mirrored file fails verification, back up local edits and remove only that cached VTT. Run `npm run transcripts` to download it again.
- Preserve recordings in `.cache/podcasting20/audio/` and the expensive voice features in `.cache/community/features/`. Alignments live in `.cache/vtt/words/`. Clear the affected episode’s cached alignment after changing captions. After replacing audio, also clear its timeline and voice windows before rerunning.
- The production build recalculates all speaker totals. Development caches them in `.cache/speaker-totals-v2.json`.

## Refresh topics and entities

Run `npm run build` to update the SQLite index and exact counts. The offline analysis uses NumPy and scikit-learn (tested with 1.8.0) in the diarization environment. The site builds from reviewed files without a model subscription.

```sh
.venv-diarization/bin/python scripts/analysis/topics.py
.venv-diarization/bin/python scripts/analysis/entities.py > .cache/entity-candidates.json
```

The topic script splits each episode into nonoverlapping windows of about 220 words, computes TF-IDF for words and word pairs, reduces these vectors to 96 dimensions with latent semantic analysis, then fits 36 k-means clusters. Review the top terms and update the label map when the fit changes. Clusters with the same label share one theme. Each episode counts once across those clusters. Unmapped groups and windows below 0.50 cosine similarity to their cluster center are excluded. Run with `--publish` to write the local snapshot in `src/data/topics.generated.json`. Review the excerpts before committing. This command does not deploy.

The entity script proposes up to 600 recurring capitalized names from five or more episodes. Review candidates for people, organizations, products and places, then edit `src/data/entities.json`. The initial review used Claude Max to classify candidate names and check theme excerpts. The scripts make no external requests.
