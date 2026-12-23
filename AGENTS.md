# AGENTS

## Purpose

This repo builds Voices of Podcasting 2.0, a static React app for browsing speakers, listening to episodes and correcting transcripts.

## Stack

- Vite 6
- React 19
- Tailwind CSS 4
- Cloudflare Wrangler for local preview and R2 transcript mirroring

## Important Paths

- `scripts/analysis/`: Python utilities for speaker analysis and episode imports
- `src/data/analysis/`: review datasets, labels, and overrides
- `.cache/podcasting20/`: local recordings and speaker timelines, excluded from Git
- `src/data/source/speakers/`: canonical speaker records
- `src/data/source/episodes/`: canonical episode records
- `src/data/source/episode-labels/`: optional reviewed transcript speaker labels
- `src/data/guests.generated.json`: generated site dataset
- `scripts/generate-site-data.mjs`: rebuilds generated dataset
- `scripts/mirror-transcripts-to-r2.mjs`: mirrors transcripts and updates episode metadata
- `scripts/check-launch-readiness.mjs`: validates launch-critical transcript fields

## Working Rules

- Treat `src/data/source/**` as the source of truth.
- Add new records by creating or editing the specific JSON file you need; avoid unrelated rewrites.
- Keep `guestAppearances[].speakerId` aligned with a real speaker file.
- Preserve mirrored transcript fields on launch-ready episodes: `audioUrl`, `transcriptMirrorKey`, `transcriptMirrorUrl`, `transcriptStatus`.
- If you change source data, regenerate derived data before finishing.

## Commands

```bash
npm run dev
npm run generate-data
npm run check
npm run build
npm run check-launch-readiness
```

## Typical Flow

1. Edit speaker, episode, or episode-label JSON in `src/data/source/`.
2. Run `npm run generate-data`.
3. Run `npm run check` and `npm run build`.
4. If transcript delivery changed, run `npm run check-launch-readiness`.
