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

## Deploy

Pushing to `main` runs [deploy.yml](../.github/workflows/deploy.yml). It type-checks, builds and tests the site, deploys it to Cloudflare Pages, then updates production search. Pull requests run the same checks without deploying. To redeploy `main`, run `gh workflow run deploy.yml --ref main`.

The workflow uses the repository secret `CLOUDFLARE_API_TOKEN`, a Cloudflare user token limited to Pages Write and D1 Write, and the repository variable `CLOUDFLARE_ACCOUNT_ID`. If a deploy fails with an authentication error, create a token with those permissions and run `gh secret set CLOUDFLARE_API_TOKEN`.

The Pages Function in `functions/api/search.ts` reads the production D1 binding `SEARCH` for `voices-of-podcasting-search`. The search update compares transcript hashes in the D1 `revisions` table and replaces only episodes that changed. If you change how `scripts/index-search.mjs` builds rows, bump `version` there to reindex everything.

To deploy by hand from an up-to-date `main`, authenticate Wrangler and run

```sh
npm run build
npx wrangler pages deploy dist --project-name voices-of-podcasting-2-0 --branch main
npm run index-search -- --sync
```

Run these from the repository root so Wrangler includes the function. Local builds and draft corrections never write to D1. Use `npm run preview` for a local preview with SQLite. The Pages emulator needs a separate local D1 binding and import.

## Local files

- Keep approved local baselines in `.cache/vtt/output/` until uploaded. If a mirrored file fails verification, back up local edits and remove only that cached VTT. Run `npm run transcripts` to download it again.
- Preserve recordings in `.cache/podcasting20/audio/` and the expensive voice features in `.cache/community/features/`. Alignments live in `.cache/vtt/words/`. Clear the affected episode’s cached alignment after changing captions. After replacing audio, also clear its timeline and voice windows before rerunning.
- The production build recalculates all speaker totals. Development caches them in `.cache/speaker-totals-v2.json`.
