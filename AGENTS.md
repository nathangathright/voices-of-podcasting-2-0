# AGENTS

## Purpose

This repo builds Voices of Podcasting 2.0, a static React app for browsing speakers, listening to episodes and correcting transcripts.

## Stack

- Vite 6
- React 19
- Tailwind CSS 4
- Cloudflare Pages for hosting, D1 for production search and R2 for transcript baselines, managed with Wrangler

## Important Paths

- `docs/maintenance.md`: episode processing, corrections, publishing and deployment
- `.github/workflows/deploy.yml`: checks pull requests and deploys `main` to production
- `functions/api/search.ts`: production search endpoint
- `scripts/process-episode.py`: stages and approves one episode
- `scripts/correct-terms.mjs`: corrects known names and terms in one episode
- `scripts/local-reviews.mjs`: serves the uncertain passages to the dev server and records the answers
- `scripts/import-episodes.py`: imports episode metadata from the feed
- `scripts/vtt/`: transcription, word alignment and speaker assignment
- `scripts/generate-chapters.mjs`: writes chapters with Claude for episodes whose publisher has none
- `scripts/livestream/`: records and transcribes the Friday livestream into `.cache/livestream/`, run by launchd
- `scripts/analysis/`: Python helpers for feed, caption and audio inputs
- `src/data/analysis/`: guest timestamps used for voice references, plus unused historical review data
- `public/chapters/`: chapter times and titles, one file per episode, from the publisher or generated
- `src/data/corrections/`: JSON correction logs. The VTT files beside them are generated and ignored by Git
- `src/data/reviews/`: uncertain passages, marked in the episode’s transcript until someone settles them
- `.cache/podcasting20/`: local recordings and speaker timelines, excluded from Git
- `src/data/source/speakers/`: canonical speaker records
- `src/data/source/episodes/`: canonical episode records
- `src/data/source/episode-labels/`: historical evidence for the original guest estimates
- `src/data/mention-rules.json`: how guests’ first names are recognized in transcripts. Add an entry for each new guest
- `src/data/term-rules.json`: names and show terms that transcripts often get wrong. Episode approval and search use it
- `src/data/guests.generated.json`: generated site dataset
- `scripts/generate-site-data.mjs`: rebuilds generated dataset
- `scripts/mirror-transcripts-to-r2.mjs`: uploads one approved baseline to R2 and updates its episode record
- `scripts/draw-share-image.py`: draws the link preview image, `public/og.jpg`. Rerun it after adding a guest
- `scripts/check-launch-readiness.mjs`: validates launch-critical transcript fields

## Working Rules

- Pushing or merging to `main` deploys to production. Work on a branch and open a pull request.
- Treat `src/data/source/**` as the source of truth.
- Add new records by creating or editing the specific JSON file you need; avoid unrelated rewrites.
- Keep `guestAppearances[].speakerId` aligned with a real speaker file.
- Preserve mirrored transcript fields on launch-ready episodes: `audioUrl`, `transcriptMirrorKey`, `transcriptMirrorUrl`, `transcriptMirrorBucket`, `transcriptSha256`, `transcriptStatus`.
- If you change source data or corrections, regenerate derived data and commit `src/data/guests.generated.json` if it changed.

## Commands

New worktrees start without `node_modules`. If it is missing, install dependencies first. The variable stops `sharp` from compiling against Homebrew's libvips, which fails.

```bash
SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci
npm run dev
npm run generate-data
npm run check
npm run build
npm run check-launch-readiness
node --experimental-strip-types --test scripts/test-*.mjs
```

## Typical Flow

1. Edit speaker or episode JSON in `src/data/source/`.
2. Run `npm run generate-data`.
3. Run `npm run check` and `npm run build`, then the Node tests, which read the built files.
4. If transcript delivery changed, run `npm run check-launch-readiness`.
5. If Python tools changed, run the [Python tests](docs/maintenance.md#publish-one-transcript). The workflow does not run them.
6. Open a pull request. Merging it deploys the site.
