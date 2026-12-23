# Maintaining the archive

Run commands from the repository root unless a section specifies another directory. For local development, follow the [quick start](../README.md#run-locally).

## Importing episodes

Use Python 3.11 or newer and Node.js 22.13+ or 24. All import modes preview changes unless you add `--write`. They create missing episode files only and preserve existing records, including reviewed credits and transcript mirrors.

```sh
npm run import-episodes
npm run import-episodes -- --api /path/to/podcast-index-response.json
npm run import-episodes -- --archive
npm run import-episodes -- --cache
```

The default reads the live RSS feed. The archive mode also checks the historical manifest, Nashownotes and Hive. Cache mode uses cached speaker analysis and ffprobe. For example, `npm run import-episodes -- --write` adds all new RSS episodes. Review `pendingCredits` before moving confirmed names into `guestAppearances`. Use `reviewStatus: "unscored"` until measurements are available. A transcript URL alone does not establish that the file is usable. Verify it before marking the record source-only or mirroring it by episode ID.

After editing [source records](../src/data/source/README.md), rebuild the directory and check the results.

```sh
npm run generate-data
npm run check-launch-readiness
npm run check
npm run build
```

## Local analysis

The [analysis tools](../scripts/analysis/) read and write [review datasets](../src/data/analysis/) separately from the public site. The public leaderboard uses transcript totals for hosts and appearance records for guests. The analysis data retains the original role classifications and confidence estimates.

- `npm run review:sync` updates the resolver from the generated speaker directory and cached speaker analysis. It does not update public credits.
- `npm run review:generate` refreshes the historical estimates from external sources and overrides. Run `npm run review:sync` afterwards to restore the canonical participant lists in the resolver.
- `npm run review:diarize -- --episode-number 226` runs pyannote. See [analysis setup](../scripts/analysis/README.md) for dependencies.
- `npm run review:export` writes VTT timelines. `npm run review:promote` regenerates the analysis labels and overrides, so preserve manual work first.
- `npm run test:consolidation` checks historical coverage, credits and importer safety.

The local audio, WAVs, transcripts and speaker timelines live in `.cache/podcasting20/`. VibeVoice reuses the cached MP3s. Back up the cache separately because version control excludes it.

## Regenerating speaker turns

Run `caffeinate -i python3 scripts/vtt/community_batch.py` from the project root on the configured Mac. This needs cached 16 kHz mono recordings, the Python environment at `.venv-diarization/`, Community-1 weights and the existing enriched VTTs. It resumes from `.cache/community/` and retains the original VTT snapshot in `input/`. Use a fresh cache directory if audio or input transcripts change. The job validates words, times and speaker rosters before replacing local VTTs and rebuilding. Check the flags in `.cache/community/summary.json` before publishing. R2 and canonical guest records are managed separately.

## Releasing transcripts

The [preparation script](../scripts/prepare-transcripts.mjs) downloads a pinned GitHub Release. Build the archive from the baseline transcripts before applying JSON corrections. Store each file at the archive root as `pc20-<number>.vtt`.

1. Publish `transcripts.tar.gz` on a new GitHub Release. Update the release tag, checksum and episode range in the preparation script.
2. Test a fresh checkout with `npm ci` and `npm run build`. The script fills missing files only. Existing local transcripts can mask a release change.
3. If a correction's source hash has changed, review the passage against the new transcript and reapply the correction. Check the generated files in `dist/transcripts/` before deploying.

The production build caches host totals in `.cache/host-totals-v1.json`. Development reuses these totals for unchanged transcripts. Rebuild after changing the counting rules.

## Word alignment

The bucket `guests-of-podcasting-2-0` serves word-level WebVTT at keys like `transcripts/pc20-10.vtt`. Each cue has one WebVTT voice span. The cue start times the first word and inline timestamps mark each subsequent word. A new cue begins on speaker changes, after gaps and at sentence boundaries in long turns. Each word ends at the next timestamp or the cue end. Word boundaries and speaker identities are machine estimates. Overlapping speech is assigned to a single voice.

Run these commands from the project root on Apple Silicon with NumPy, SciPy and the local audio cache available. Place the MLX Whisper tiny.en files (`config.json` and `weights.npz` from `mlx-community/whisper-tiny.en-mlx`) in `.cache/vtt/model/`. The aligner uses Whisper attention and dynamic time warping, constrained by the source captions. Delete the matching cached words before realigning changed inputs.

```bash
cc -O3 -dynamiclib scripts/vtt/align.c -o .cache/vtt/align.dylib
uv run --python 3.13 --with mlx-whisper python scripts/vtt/align.py 10
python3 scripts/vtt/render.py 10
```

Omit the episode numbers for episodes 1–280. The renderer reads cached speaker segments and the additional timelines in `.cache/vtt/<number>.json`. Keep these timelines with their speaker mappings. Cluster numbers may change if you rerun diarization. Check the opening host and guest introductions before publishing.

## Mirroring to R2

The upload script validates every cue in `.cache/vtt/output/` and refuses SRT inputs. Pass `--force` to replace an existing VTT.

- `R2_TRANSCRIPTS_BUCKET`
- optional `R2_PUBLIC_BASE_URL` for a publicly accessible bucket
- optional `R2_TRANSCRIPTS_PREFIX` (defaults to `transcripts`)

To upload the transcripts, run the following command.

```bash
R2_TRANSCRIPTS_BUCKET=guests-of-podcasting-2-0 \
R2_PUBLIC_BASE_URL=https://pub-0e3d8e8da38949ceabf070cdae756a8b.r2.dev \
npm run mirror-transcripts
```

Check that every episode has the required transcript metadata, including its public URL.

```bash
npm run check-launch-readiness
```

## Optional VibeVoice review

This workflow uses the [4-bit MLX conversion](https://huggingface.co/mlx-community/VibeVoice-ASR-4bit) of [Microsoft VibeVoice-ASR](https://huggingface.co/microsoft/VibeVoice-ASR) to produce historical review labels. The current speaker-turn pipeline uses pyannote Community-1 and voice verification. Neither model runs in the browser.

On Apple Silicon, the review script uses `uv`, `mlx-audio` and `mlx-community/VibeVoice-ASR-4bit`. It processes overlapping chunks and matches speakers across them. Results go to `src/data/source/episode-labels/`. The queue records progress and failures in `.cache/vibevoice/queue.json`.

```sh
npm run vibevoice-rereview -- --dry-run --limit 5
npm run vibevoice-rereview -- --episode-id pc20-246
npm run vibevoice-rereview:queue
```

Existing labels are skipped unless you pass `--overwrite-existing`. Start with `--parallel 1 --chunk-minutes 50 --overlap-seconds 75`. Set `VIBEVOICE_COMMAND` or `VIBEVOICE_MODEL` to change the runner or model.
