# Voices of Podcasting 2.0

[Explore the leaderboard](https://voices-of-podcasting-2-0.pages.dev/) or [search episodes by speaker](https://voices-of-podcasting-2-0.pages.dev/episodes/). Tap a word in a transcript to hear it with a quarter-second lead-in. Highlight a passage to correct the wording or speaker.

## Run locally

Use Node.js 22.13+ or 24 and npm.

```sh
npm ci
npm run dev
```

Open [localhost:4322](http://127.0.0.1:4322/). The first run downloads the public WebVTT files from Cloudflare R2 (about 100 MB for the first 280 episodes). No Cloudflare account is needed. The build checks each file against its episode’s SHA-256 digest and reuses files in `.cache/vtt/output/`. Subsequent runs download only missing files.

On macOS, if a system installation of libvips causes sharp to compile from source, use `SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci`.

## Correct a transcript

Select text, then choose the pen to edit the words or the speech icon to change the attribution. You can identify a host or guest, credit a known speaker in a recording, or mark an unidentified soundbite.

- **On the live site**, edits stay in your browser. **Propose changes** opens a GitHub issue draft for you to review and submit.
- **Locally**, saving writes a JSON change log and a corrected WebVTT file to [src/data/corrections](src/data/corrections/). Commit the JSON log. The app regenerates the VTT from the R2 baseline and the log.

## How the leaderboard works

The build counts words and cue durations from corrected transcripts for hosts and credited guests. [Episode records](src/data/source/episodes/) determine who gets a guest appearance. A credit with no matching voice counts as an appearance without adding words or time. Recorded clips and unidentified soundbites are excluded from speaker totals.

Speaker labels and word timings are estimates. Overlapping speech is assigned to one voice. See [archive notes](docs/archive-notes.md) for the caption sources and how guest estimates were reviewed.

## Build and verify

```sh
npm run check
npm run check-launch-readiness
npm run build
npm run preview -- --port 4323
```

Open the [production preview](http://127.0.0.1:4323/). The React app uses Vite and Tailwind CSS. Cloudflare Pages serves `dist/` with an `index.html` fallback for direct episode links.

After building, run `node --experimental-strip-types --test scripts/test-*.mjs` to check the catalog, corrections and playback.

## Add an episode

Use `npm run import-episodes` to check the feed, then `npm run process-episode -- 281` with the new episode number. The [maintenance guide](docs/maintenance.md) covers local model setup, credit review and publishing a single VTT to R2. Only maintainers processing recordings need the Python and audio tools.
