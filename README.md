# Voices of Podcasting 2.0

[Voices of Podcasting 2.0](https://voices-of-podcasting-2-0.pages.dev/) tracks speaking time across the podcast and lets you jump to a word in the audio or propose transcript corrections.

The public site reads the canonical records in `src/data/source/`. Community and Boardroom are included under `tools/`. Neither original checkout is needed.

## React app

Use Node.js 22.13+ or 24 and tar and run `npm ci` to install dependencies. Run `npm run dev` for the local app with React Fast Refresh at http://127.0.0.1:4322/. Run `npm run check` for TypeScript and `npm run build` for the static site. The preview command uses the same port by default. To run both simultaneously use `npm run preview -- --port 4323`.

The first dev run or build downloads the [versioned transcript release](https://github.com/nathangathright/voices-of-podcasting-2-0/releases/tag/transcripts-2026-12-23) and verifies its SHA-256 checksum. The archive contains 280 baseline WebVTT files. Only missing files are copied to `.cache/vtt/output/`. Tracked JSON corrections are applied locally. Run `npm run transcripts` to repeat this step. Generated VTT files stay out of Git.

On macOS with a system libvips installation, use `SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci` if sharp tries to compile from source.

Vite serves the leaderboard and individual WebVTT files locally. The production build includes them in `dist/` and caches per-episode host totals in `.cache/host-totals-v1.json`. Development reuses those totals and recalculates changed local transcripts. Run a build to refresh remote transcripts or after changing the counting rules. Deploy to a static host with fallback to `index.html` for episode links. The app loads one transcript when a listener opens an episode.

## Regenerating speaker turns

Run `caffeinate -i python3 scripts/vtt/community_batch.py` from the project root on the configured Mac. This needs cached 16 kHz mono recordings, the Boardroom diarization environment, Community-1 weights and the existing enriched VTTs. It resumes from `.cache/community/` and retains the original VTT snapshot in `input/`. Use a fresh cache directory if audio or input transcripts change. The job validates words, times and speaker rosters before replacing local VTTs and rebuilding. Check the flags in `.cache/community/summary.json` before publishing. R2 and canonical guest records are managed separately.

## Importing episodes

Use Python 3.11 or newer and Node 22–24. All import modes preview changes unless you add `--write`. They create missing episode files only and preserve existing records, including reviewed credits and transcript mirrors.

```sh
npm run import-episodes
npm run import-episodes -- --api /path/to/podcast-index-response.json
npm run import-episodes -- --archive
npm run import-episodes -- --cache
```

The default reads the live RSS feed. The archive mode also checks the historical manifest, Nashownotes and Hive. Cache mode uses local Boardroom analysis and ffprobe. For example, `npm run import-episodes -- --write` adds all new RSS episodes. Review `pendingCredits` before moving confirmed names into `guestAppearances`. Use `reviewStatus: "unscored"` until measurements are available. A transcript URL alone does not establish that the file is usable. Verify it before marking the record source-only or mirroring it by episode ID.

## Local analysis

Run `npm run review:install` once with pnpm, then `npm run review` for the historical host and guest statistics and speaker label resolver. The public leaderboard uses transcript totals for hosts and appearance records for guests. The analysis data retains the original role classifications and confidence estimates.

- `npm run review:sync` updates the resolver from the generated speaker directory and local Boardroom analysis. It does not update public credits.
- `npm run review:generate` refreshes the historical estimates from external sources and overrides. Run `npm run review:sync` afterwards to restore the canonical participant lists in the resolver.
- `npm run review:diarize -- --episode-number 226` runs pyannote. See [analysis setup](tools/boardroom/tools/podcasting20_leaderboard/README.md) for dependencies. Run setup commands from `tools/boardroom`.
- `npm run review:export` writes VTT timelines. `npm run review:promote` regenerates the analysis labels and overrides, so preserve manual work first.
- `npm run test:consolidation` checks historical coverage, credits and importer safety.

The local audio, WAVs, transcripts and speaker timelines live in `tools/boardroom/.cache/podcasting20/`. VibeVoice reuses the cached MP3s. Back up the cache separately because version control excludes it. The original Community directory and profile alternatives are in [tools/community](tools/community/README.md).

## Migration notes

The three local projects covered episodes 1–256. Episodes 10, 22, 46, 86, 204, 222, 226, 228, 244 and 256 had recordings but no usable captions. Their SRT files were generated locally with Whisper small.en from the archived recordings. These are machine transcripts and may contain recognition or timing errors. The original show notes confirm Kevin Finn and Tom Rossi on 10, Ben Richardson and Alberto Betella on 22 and Rockie Thomas on 226.

The introductions on 70, 74, 78, 129 and 253 confirm guest appearances despite the feed’s host roles. Their measurements are Boardroom estimates. Brian of London uses one speaker ID. Episode 96 retains individual credits for the Alby team, 98 uses Jennifer Isaac Buchanan, and 183 separates Moritz Kaminski and Roland Bewick. The links for 58 and 164 repeated the previous episodes’ show notes and were cleared. Credits were matched by episode number.

## Guest speaking estimates

For episodes 10, 22, 226, 261, 262 and 272, pyannote separated speakers in the recordings. Introductions and direct exchanges identified the guests. Each episode’s label file records those cues and the time range used to exclude false guest detections before the introduction or after the farewell.

The leaderboard multiplies each guest’s share of detected speech by the episode’s caption duration and word count. These estimates assume a similar speaking rate across participants. They carry `reviewStatus: "auto"` until a full review.

## Bundled transcripts

Episodes 257–280 use the publisher’s captions, with invalid cue times corrected in 265, 266, 267, 271 and 275. The recordings confirm Mike Dell on 261, John Spurlock on 262 and Sam Sethi on 272.

The local SRT inputs in `src/data/transcripts/` stay outside the public site. Episodes 8, 34, 50, 159 and 249 have new Whisper small.en inputs because the publisher captions were incomplete, mistimed or duplicated. The original cache and historical review data remain intact.

## Contributing

1. Add or update speaker files in `src/data/source/speakers/` as needed.
2. Add a new episode file in `src/data/source/episodes/`.
3. Align the words, check the speaker mapping and publish the VTT to R2.
4. Run `npm run generate-data`.
5. Run `npm run check` and `npm run build`.

See `src/data/source/README.md` for the source-file schema and `.codex/skills/` for agent-oriented maintenance workflows.

## Local transcript corrections

Use Node.js 22.13+ or 24 and tar and run `npm ci` to install dependencies. Run `npm run dev` or `npm run build && npm run preview` with Node 24. The preview listens on 127.0.0.1:4322 by default. Use `npm run preview:pages` for a static Cloudflare preview without file writes.

Highlight text in an episode and save a speaker or wording correction. The local editor reads the original from `.cache/vtt/output/` and writes a JSON change log and corrected WebVTT under `src/data/corrections/`. Undoing the final change removes both overrides. Site builds and explicit mirror uploads prefer the corrected file. Saving never publishes to R2 or GitHub. Reload before editing if another tab has saved a newer version.

On the hosted site, edits stay in that browser. The GitHub button opens an issue draft for review. Run `node --experimental-strip-types --test scripts/test-local-corrections.mjs scripts/test-enriched-transcripts.mjs` to test correction persistence and playback timing.

## Transcript mirroring

The bucket `guests-of-podcasting-2-0` serves word-level WebVTT at keys like `transcripts/pc20-10.vtt`. Each cue has one WebVTT voice span. The cue start times the first word and inline timestamps mark each subsequent word. A new cue begins on speaker changes, after gaps and at sentence boundaries in long turns. Each word ends at the next timestamp or the cue end. Word boundaries and speaker identities are machine estimates. Overlapping speech is assigned to a single voice. Episode pages use the published VTTs from `.cache/vtt/output/` at build time and fetch missing files from R2. They highlight each word during playback. A correction changes one passage. Legacy review files and leaderboard scores remain separate.

Run these commands from the project root on Apple Silicon with NumPy, SciPy and the Boardroom audio cache available. Place the MLX Whisper tiny.en files (`config.json` and `weights.npz` from `mlx-community/whisper-tiny.en-mlx`) in `.cache/vtt/model/`. The aligner uses Whisper attention and dynamic time warping, constrained by the source captions. Delete the matching cached words before realigning changed inputs.

```bash
cc -O3 -dynamiclib scripts/vtt/align.c -o .cache/vtt/align.dylib
uv run --python 3.13 --with mlx-whisper python scripts/vtt/align.py 10
python3 scripts/vtt/render.py 10
```

Omit the episode numbers for episodes 1–280. The renderer reads Boardroom diarization and the additional timelines in `.cache/vtt/<number>.json`. Keep these timelines with their speaker mappings. Cluster numbers may change if you rerun diarization. Check the opening host and guest introductions before publishing. The upload script validates every cue in `.cache/vtt/output/` and refuses SRT inputs. Pass `--force` to replace an existing VTT.

- `R2_TRANSCRIPTS_BUCKET`
- optional `R2_PUBLIC_BASE_URL` for a publicly accessible bucket
- optional `R2_TRANSCRIPTS_PREFIX` (defaults to `transcripts`)

Then mirror transcripts with:

```bash
R2_TRANSCRIPTS_BUCKET=guests-of-podcasting-2-0 \
R2_PUBLIC_BASE_URL=https://pub-0e3d8e8da38949ceabf070cdae756a8b.r2.dev \
npm run mirror-transcripts
```

Launch readiness also requires a public URL for every transcript. Check it with

```bash
npm run check-launch-readiness
```

## Local VibeVoice diarization re-review

For local speaker re-review with VibeVoice-ASR, this repo includes:

```bash
npm run vibevoice-rereview -- --episode-id pc20-246
npm run vibevoice-rereview:queue
```

By default the script uses the Apple Silicon path Simon Willison described on April 27, 2026:

- `uv`
- `mlx-audio`
- `mlx-community/VibeVoice-ASR-4bit`

What it does:

- downloads episode audio into `.cache/vibevoice/`
- splits long episodes into overlapping chunks
- runs local VibeVoice transcription with diarization
- aligns speaker IDs across chunks heuristically
- writes `src/data/source/episode-labels/<episodeId>.json`
- updates `.cache/vibevoice/queue.json` with queued, running, written, skipped, and failed episodes

Useful flags:

```bash
npm run vibevoice-rereview:queue
npm run vibevoice-rereview -- --parallel 1
npm run vibevoice-rereview -- --limit 5
npm run vibevoice-rereview -- --dry-run --limit 5
npm run vibevoice-rereview -- --overwrite-existing --episode-id pc20-246
npm run vibevoice-rereview -- --parallel 2 --limit 10
```

For an unattended full pass, use `npm run vibevoice-rereview:queue`. Existing label files are skipped. If an episode fails, the script records the error in `.cache/vibevoice/queue.json` and continues with the next episode.

You can override the runner with `VIBEVOICE_COMMAND` and the model with `VIBEVOICE_MODEL`.

Recommended starting point on Apple Silicon:

- `--chunk-minutes 50`
- `--overlap-seconds 75`
- `--parallel 1` for the first real pass
- `--parallel 2` only after one episode completes cleanly and memory pressure stays acceptable

Chunking is kept below the nominal 60-minute model limit to leave headroom for long turns and overlap-based speaker reconciliation.
