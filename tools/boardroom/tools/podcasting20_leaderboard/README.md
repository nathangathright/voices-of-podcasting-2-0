# Podcasting 2.0 Leaderboard Pipeline

This pipeline builds the static dataset consumed by the microsite.

## Generate the dataset

```bash
vp run generate:leaderboard
```

The generator:

- pulls the current Podcasting 2.0 RSS feed
- treats the Nashownotes directory index as a first-class archive source for historical MP3 and transcript discovery
- treats the `@podcastindex` Hive/Ecency blog archive as a first-class metadata source for historical titles, publication timestamps, and show-notes links
- merges it with `podcasting20_episodes.json`
- backfills historical media URLs from the Nashownotes directory index when older episodes have dropped out of the live RSS feed
- caches SRT transcripts in `.cache/podcasting20/transcripts`
- computes transcript duration and word totals
- estimates speaker share using participant metadata and optional review overrides
- writes `apps/website/public/data/podcasting20-leaderboard.json`

## Source notes

- Live feed and historical media archive: `https://mp3s.nashownotes.com/`
- Historical show-notes mirror and metadata archive: `https://alpha.ecency.com/@podcastindex`
- Programmatic blog source used by the generator: Hive JSON-RPC at `https://api.hive.blog`

## Review overrides

Manual corrections live in `podcasting20_review_overrides.json`.

Episode overrides use normalized speaker ids and shares that sum to `1`:

```json
{
  "episodes": {
    "pc20-255": {
      "confidenceBand": "high",
      "notes": "Reviewed against a local diarization pass.",
      "speakerShares": {
        "adam-curry": 0.33,
        "dave-jones": 0.31,
        "nathan-gathright": 0.36
      }
    }
  }
}
```

## Optional local diarization

The checked-in generator ships with a deterministic heuristic estimator so the site can build immediately.

For higher-confidence attribution, use the optional local diarization tool:

```bash
python3 -m venv .venv-diarization
. .venv-diarization/bin/activate
python -m pip install -r tools/podcasting20_leaderboard/requirements-diarization.txt
HF_TOKEN=hf_your_token vp run diarize:leaderboard
```

If `.venv-diarization` exists at the repo root, `vp run diarize:leaderboard` uses it automatically.
An existing `hf auth login` session is also picked up automatically.

By default, it diarizes the current review queue from `apps/website/public/data/podcasting20-leaderboard.json`.

Useful options:

```bash
# Diarize specific episodes
HF_TOKEN=hf_your_token vp run diarize:leaderboard --episode-number 246 --episode-number 237

# Start at transcript-reviewed guest handoff timestamps for multi-guest episodes
vp run diarize:leaderboard --guest-focus --episode-number 66

# Smoke test on the first 60 seconds of one episode
vp run diarize:leaderboard --episode-number 246 --max-seconds 60

# Diarize every cached/discoverable episode with audio
HF_TOKEN=hf_your_token vp run diarize:leaderboard --all
```

The diarization tool:

- caches and reuses episode audio from `.cache/podcasting20/audio`
- normalizes full episodes to deterministic 16 kHz mono WAV files under `.cache/podcasting20/audio_wav`
- can start from transcript-reviewed guest handoff timestamps in `podcasting20_guest_focus_timestamps.json` for multi-guest follow-up passes
- runs local speaker diarization with `pyannote/speaker-diarization-community-1`
- writes per-episode anonymous speaker segments under `.cache/podcasting20/diarization`
- writes a summary file to `podcasting20_diarization_candidates.json`
- writes named share proposals to `podcasting20_review_overrides.generated.json` when anonymous speakers have been mapped in `podcasting20_diarization_labels.json`
- checkpoints the summary files after every episode and continues past per-episode failures instead of aborting the full batch

Once diarization artifacts exist, promote the clean cases into reusable label mappings with:

```bash
vp run promote-diarization:leaderboard
```

That pass:

- rebuilds `podcasting20_diarization_suggestions.json` from all cached diarization artifacts
- auto-populates `podcasting20_diarization_labels.json` for conservative full-match episodes
- preserves any existing manual label mappings already present in `podcasting20_diarization_labels.json`
- refreshes `podcasting20_review_overrides.generated.json` from the merged label set

The label file format is:

```json
{
  "episodes": {
    "pc20-246": {
      "SPEAKER_00": "adam-curry",
      "SPEAKER_01": "dave-jones",
      "SPEAKER_02": "mitch-downey"
    }
  }
}
```

This is intentionally separate from `podcasting20_review_overrides.json` so diarization output can be reviewed before being promoted to manual overrides.

For higher-confidence attribution, this step produces candidate overrides from:

- cached episode audio under `.cache/podcasting20/audio`
- local speaker diarization and embeddings
- manual review for multi-guest or low-confidence episodes

The dataset format already exposes confidence, review status, and per-episode breakdowns so better attribution can be dropped in without changing the frontend.

## Export speaker-label VTTs

Once diarization artifacts exist, you can export WebVTT sidecars from the cached segment data:

```bash
vp run export-diarization-vtt:leaderboard
```

That exporter:

- reads cached diarization artifacts from `.cache/podcasting20/diarization`
- writes `.vtt` sidecars next to each artifact JSON
- uses real speaker display names when `podcasting20_diarization_labels.json` has a mapping
- also applies artifact-specific guest-focus guesses from `podcasting20_guest_focus_label_guesses.json`
- otherwise falls back to anonymous labels like `SPEAKER 01`
- merges adjacent segments with the same label when the gap is negligible to keep the cue list usable

To include guest-focus and other variant artifacts too:

```bash
vp run export-diarization-vtt:leaderboard --include-variants
```
