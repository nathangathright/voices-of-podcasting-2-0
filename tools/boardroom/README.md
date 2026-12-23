# Podcasting 2.0 Speaking Ledger

A Vite+ microsite that renders a static leaderboard of Podcasting 2.0 hosts and guests, ranked by estimated speaking time instead of simple episode count.

## Development

- Generate the static dataset:

```bash
vp run generate:leaderboard
```

- Run optional local speaker diarization for review candidates:

```bash
python3 -m venv .venv-diarization
. .venv-diarization/bin/activate
python -m pip install -r tools/podcasting20_leaderboard/requirements-diarization.txt
HF_TOKEN=hf_your_token vp run diarize:leaderboard
```

If `.venv-diarization` exists, `vp run diarize:leaderboard` uses it automatically.
An existing `hf auth login` session is also picked up automatically.

- Start the microsite:

```bash
vp run dev
```

- Check everything is ready:

```bash
vp run ready
```

- Run the tests:

```bash
vp run -r test
```

- Build the monorepo:

```bash
vp run -r build
```

## Data pipeline

The generator lives in `tools/podcasting20_leaderboard/generate.py`.

It merges the live RSS feed with `podcasting20_episodes.json`, caches transcript files under `.cache/podcasting20`, and writes the frontend dataset to `apps/website/public/data/podcasting20-leaderboard.json`.

Manual attribution corrections can be added in `podcasting20_review_overrides.json`.
