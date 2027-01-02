# Maintaining the catalog

Run commands from the repository root. [Running the site](../README.md#run-locally) only requires Node.js and npm. The build reads the [episode and speaker records](../src/data/source/README.md), downloads missing baselines from public R2, verifies them, replays corrections, and builds the directory and leaderboard. Audio streams from each publisher URL.

## Process an episode

The offline pipeline runs on Apple Silicon with Python 3.11+, NumPy, SciPy, FFmpeg, ffprobe, uv, a C compiler and the Node dependencies. The configured Mac uses `.venv-diarization/bin/python` for pyannote.audio. Cache the gated Community-1 model and its dependencies before starting offline inference. The first run without voice references uses episode 278 for host examples and any available guest recordings. Whisper, Parakeet and a small language model run through uv, one at a time, and stop if they reach 12 GiB. Model downloads may be needed on the first run. Allow about 20 minutes for a new episode. Each step is cached, so a rerun picks up where it stopped.

```sh
npm run process-episode -- 281
```

Replace 281 with the episode number. The command imports the episode and stages it for review. Optionally run `npm run import-episodes` to preview missing RSS entries. To use a saved Podcast Index response, append `--api /path/to/response.json` when first staging it.

The import also saves the publisher’s chapters to `public/chapters/pc20-281.json`. They give the player its skip buttons and the transcript its headings. The publisher may post them after the episode. If the import found none, try again once the episode is approved. Without `--write` this only lists what it finds, and without `--episode` it checks every episode that has no chapters:

```sh
npm run import-episodes -- --chapters --episode 281 --write
```

If the publisher has none, Claude can write them from the approved transcript. This needs the signed-in `claude` command and uses your plan’s allowance. `--all` covers every episode without chapters, and a rerun continues where it stopped:

```sh
npm run generate-chapters -- 281
```

Each file’s `origin` is `publisher` or the model’s name. The publisher’s chapters for episodes before 260 are no longer online. Those we have were recovered from the Wayback Machine, and `source` links to the copy used. The old tool’s credits and its “chapters on the way” placeholders were removed. Neither command replaces an existing file, so you can edit times and titles by hand. Delete a file to fetch or generate it again. The page moves each chapter back to the start of its sentence.

The episode’s `guestAppearances` list drives Community-1, leaderboard totals and mention exclusions. Enter live guests once. For a separate recorded voice cluster, set `"hasRecordedAudio": true`. Mark clips as `Recorded audio` or `Name (recording)`. Reviewed clip boundaries and voice samples live in [community_roster.py](../scripts/vtt/community_roster.py).

1. Review `.cache/community/drafts/pc20-281.json`. If the feed lists possible guests, the command stops for credit review. Add confirmed guests to `guestAppearances` using entries such as `{"speakerId":"james-cridland"}`. Create any missing [speaker records](../src/data/source/speakers/) first. Remove `pendingCredits` and rerun the command.
2. The processor caches the MP3 and prepares the transcript:
   - Whisper large-v3 transcribes it. Where that differs from the publisher’s captions, Parakeet listens too and the closer wording wins. This also removes words Whisper repeats and restores speech it skips.
   - Whisper tiny.en aligns the captions, which gives more accurate word times. Without usable captions the times come from large-v3, so check them more closely.
   - Community-1 and the voice references assign speakers.
   - Speaker changes that fall mid-sentence move to the sentence break when the voices and a local language model support it.
3. Check `.cache/community/reports/281.json` and listen against `.cache/community/output/pc20-281.vtt`. Verify speakers inferred by elimination, introductions, recorded inserts and weak matches. Label clips in `RECORDINGS` in [community_roster.py](../scripts/vtt/community_roster.py) and rerun. Make any other corrections to the staged VTT last, because a rerun replaces it. If you change metadata, rerun processing first.
4. Accept the reviewed baseline and build a local preview. Approval checks that every guest has live turns and every live voice has a credit. For existing episodes, change the episode record alongside any correction that adds or removes a guest. Run `npm run build` and `node --experimental-strip-types --test scripts/test-catalog.mjs` to check the catalog.

```sh
npm run process-episode -- 281 --approve
npm run preview -- --port 4323
```

Approval corrects names and show terms that transcripts often get wrong, such as “Ellen pay” for LNPay. It prints each change with its time and saves them in `src/data/corrections/pc20-281.json`. Read the list and fix any mistakes in the [local editor](../README.md#correct-a-transcript).

It also queues short sentences that could belong to either speaker. [Check them by ear](#review-uncertain-passages), or publish them for visitors to check.

To teach it a new name, add an entry to [term-rules.json](../src/data/term-rules.json). [correct-terms.mjs](../scripts/correct-terms.mjs) explains the format. Then preview the changes for an episode and save them:

```sh
npm run correct-terms -- 281
npm run correct-terms -- 281 --write
```

Existing episodes can be staged for comparison. Approval refuses to replace their published transcripts or correction logs. For edits to published episodes, use the [correction workflow](../README.md#correct-a-transcript).

## Transcribe the livestream

Every Friday at 12:15 in the Mac’s time zone, launchd runs [record.py](../scripts/livestream/record.py). It records Voidzero Community Radio, which carries other programs around the clock, and checks every 15 seconds whether the station says Podcasting 2.0 is live. If the station cannot be read, it uses the `liveItem` status in the podcast’s feed.

- Transcription starts when the show goes live and adds to `segments.jsonl` every two minutes or so. It uses the same lock as speaker inference, so each waits for or refuses to run beside the other.
- If the show has not started by 14:00, the recording is deleted.
- The show ends after five minutes off the air, so a dropped connection does not cut it short.

Each show gets a folder in `.cache/livestream/`, named for its date and start time. `episode.vtt` runs from the spoken “Podcasting 2.0 for…” to shortly after “Go podcasting!”. `full.vtt` also has the pre-show and anything after. If `result.json` has no `opening`, there is no `episode.vtt`. These transcripts have no speaker names and do not feed the site. [Process the published episode](#process-an-episode) for that.

Install or update the schedule with the first command. The second starts a recording now. Progress is in `.cache/livestream/launchd.log`.

```sh
python3 scripts/livestream/record.py --install
launchctl kickstart gui/$(id -u)/org.podcasting20.livestream
```

To remove it, run `launchctl bootout gui/$(id -u)/org.podcasting20.livestream` and delete `~/Library/LaunchAgents/org.podcasting20.livestream.plist`.

## Accept a proposed correction

**Propose changes** opens a GitHub issue listing each edit’s exact time, speaker and words, the speaker named by each mention tag, and the uncertain passages that should be left as they are. Long lists are divided between several issues, one for each press of the button. Quotes over 40 words show only their ends. Nothing imports these issues, so re-enter accepted edits locally.

1. Run `npm run dev` and open the episode from the issue.
2. Find each passage by its time, listen to it, then make and save the edit or tag. If the passage is underlined, answer it. Answer **Leave as is** passages too, so the site stops asking.
3. Run `npm run build` and the Node tests.
4. Commit the JSON log in `src/data/corrections/`, the episode’s file in `src/data/reviews/` if you answered passages, and `src/data/guests.generated.json` if it changed. If the edit adds or removes a guest, update the episode record too.
5. [Open a pull request](#deploy) that closes the issue.

## Review uncertain passages

Sentences that could belong to either speaker have a dotted underline on their episode’s page, for visitors too. Select one to hear it and see the choices. The transcript keeps its current speakers until you answer. Each answer opens the next passage.

Press a number to answer, **E** to edit the speakers and words yourself, **R** to replay, **←** and **→** to move, or **Esc** to close. You can also select words and correct them with the usual tooltip. That marks the passage answered but stays on it, so you can make several corrections. **Undo** on an answered passage removes all of its corrections.

Visitors’ answers stay in their browser until they use **Propose changes**. On the dev server, which plays the cached recording if there is one, answers are saved as ordinary corrections and recorded in the queue. Finish with steps 3 to 5 above.

The queue is in `src/data/reviews/`, one file per episode. Commit it with the episode. Most episodes’ passages come from a pass over the whole catalog that fixed the clear cases and left these. The build publishes only passages without an `answer`, and the page skips any that already read like one of their options. You can delete a file once everything in it is answered.

```json
{
  "spots": [{
    "id": "greeting",
    "start": 95.5,
    "end": 97.2,
    "question": "Who says “which one”?",
    "options": [{
      "label": "Dave, then Adam",
      "note": "Optional reason",
      "lines": [
        { "speakerId": "dave-jones", "text": "I forgot which one.", "words": 3 },
        { "speakerId": "adam-curry", "text": "Oh, you mean Podcast One?", "words": 5 }
      ]
    }]
  }]
}
```

`start` and `end` are seconds and cover whole transcript words. `words` is how many of the current words each line replaces. Leave it out of every line to divide the passage by length. Use `soundbite` for unidentified recorded audio and `recording:dave-jones` for a clip of a known speaker. Passages in one episode must not overlap.

## Publish one transcript

Publish a new episode’s baseline before pushing its record. The deployment checks reject episodes that are not in R2. Use an authenticated Wrangler session with write access to the existing bucket. The first command previews the destination. The second uploads only the approved baseline and verifies its public download before updating the episode record.

```sh
npm run mirror-transcripts -- 281
npm run mirror-transcripts -- 281 --publish
npm run check-launch-readiness
npm run check
npm run build
node --experimental-strip-types --test scripts/test-*.mjs
npm run test:consolidation
python3 -m unittest discover -s scripts/vtt
python3 -m unittest discover -s scripts/livestream
```

On a branch, commit the source records, `src/data/guests.generated.json` and any JSON correction logs, then [open a pull request](#deploy). Keep generated VTTs out of Git. The object key includes the baseline SHA-256 so earlier commits can still retrieve their exact input. Corrections ship in Git and do not require re-uploading a VTT.

## Update the link preview image

`public/og.jpg` is the picture other sites show beside links to this one. It has one photo per speaker and does not update itself. After adding a guest or changing a photo, redraw it and check the result before committing:

```bash
npm run build
python3 scripts/draw-share-image.py
```

The script needs NumPy, Pillow, Playwright for Python and Google Chrome. If no layout fits the number of speakers, it says so. Try another photo size growth, such as `--growth 0.6`.

## Deploy

1. Push a branch and open a pull request. [deploy.yml](../.github/workflows/deploy.yml) type-checks and builds the site, checks launch readiness and runs the Node tests.
2. Merge once the checks pass. The workflow repeats them on `main`, deploys to Cloudflare Pages, then updates production search. If a check fails, nothing is deployed.

A direct push to `main` also deploys. The workflow does not run the Python tests, so run them locally after changing the transcription tools. To redeploy `main`, run `gh workflow run deploy.yml --ref main`.

The workflow uses the repository secret `CLOUDFLARE_API_TOKEN`, a Cloudflare user token limited to Pages Write and D1 Write, and the repository variable `CLOUDFLARE_ACCOUNT_ID`. If a deploy fails with an authentication error, create a token with those permissions and run `gh secret set CLOUDFLARE_API_TOKEN`.

The Pages Function in `functions/api/search.ts` reads the production D1 binding `SEARCH` for `voices-of-podcasting-search`. The search update compares transcript hashes in the D1 `revisions` table and replaces only episodes that changed. If you change how `scripts/index-search.mjs` builds rows, bump `version` there to reindex everything. The `mentions` table is rebuilt from `src/data/mention-rules.json` on every run and uploaded whole when it changes. After adding a guest, add their entry to that file.

To deploy by hand from an up-to-date `main`, authenticate Wrangler and run

```sh
npm run build
npm run index-search -- --sync
npx wrangler pages deploy dist --project-name voices-of-podcasting-2-0 --branch main
```

Run these from the repository root so Wrangler includes the function. Local builds and draft corrections never write to D1. Use `npm run preview` for a local preview with SQLite. The Pages emulator needs a separate local D1 binding and import.

## Local files

- Keep approved local baselines in `.cache/vtt/output/` until uploaded. If a mirrored file fails verification, back up local edits and remove only that cached VTT. Run `npm run transcripts` to download it again.
- Preserve recordings in `.cache/podcasting20/audio/` and the expensive voice features in `.cache/community/features/`. Transcriptions live in `.cache/vtt/whisper/` and `.cache/vtt/heard/`, and aligned captions in `.cache/vtt/words/`. Clear the affected episode’s aligned captions after changing captions. After replacing audio, also clear its transcriptions, timeline and voice windows before rerunning.
- The production build recalculates all speaker totals. Development caches them in `.cache/speaker-totals-v2.json`.
