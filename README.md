# Voices of Podcasting 2.0

[Explore the leaderboard](https://voices-of-podcasting-2-0.pages.dev/) or [search episodes by speaker](https://voices-of-podcasting-2-0.pages.dev/episodes/). Tap a word in a transcript to hear it with a quarter-second lead-in. Highlight a passage to correct the wording or speaker.

## Run locally

Use Node.js 22.13+ or 24, npm, and `tar`.

```sh
npm ci
npm run dev
```

Open [localhost:4322](http://127.0.0.1:4322/). The first run downloads and verifies the [transcript archive](https://github.com/nathangathright/voices-of-podcasting-2-0/releases/tag/transcripts-2026-12-23) (about 31 MB for 280 episodes). Subsequent runs reuse the files in `.cache/vtt/output/`.

On macOS, if a system installation of libvips causes sharp to compile from source, use `SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci`.

## Correct a transcript

Select text, then choose the pen to edit the words or the speech icon to change the attribution. You can identify a host or guest, credit a known speaker in a recording, or mark an unidentified soundbite.

- **On the live site**, edits stay in your browser. **Propose changes** opens a GitHub issue draft for you to review and submit.
- **Locally**, saving writes a JSON change log and a corrected WebVTT file to [src/data/corrections](src/data/corrections/). Commit the JSON log. The app regenerates the VTT from the release and the log.

## How the leaderboard works

The build counts host words and speaking time from the transcripts. Guest totals come from [episode records](src/data/source/episodes/). Unscored appearances count toward episode totals only. A guest transcript correction therefore won’t automatically change that guest’s leaderboard statistics.

Speaker labels and word timings are estimates. Overlapping speech is assigned to one voice. See [archive notes](docs/archive-notes.md) for the caption sources and how guest estimates were reviewed.

## Build and verify

```sh
npm run check
npm run check-launch-readiness
npm run build
npm run preview -- --port 4323
```

Open the [production preview](http://127.0.0.1:4323/). The React app uses Vite and Tailwind CSS. Cloudflare Pages serves `dist/` with an `index.html` fallback for direct episode links.

For corrections and playback tests, run `node --experimental-strip-types --test scripts/test-local-corrections.mjs scripts/test-enriched-transcripts.mjs`.

## Maintain the archive

- [Source records](src/data/source/README.md) define speakers, episodes, and guest appearances. Run `npm run generate-data` after editing them.
- [Maintenance guide](docs/maintenance.md) covers episode imports, speaker analysis, transcript releases, and R2 mirroring.
- [Python tools](scripts/analysis/) use the [analysis data](src/data/analysis/) for imports and speaker review. Running the site only requires Node.js, npm, and `tar`.
