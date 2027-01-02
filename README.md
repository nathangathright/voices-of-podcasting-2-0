# Voices of Podcasting 2.0

[Explore speakers](https://voices-of-podcasting-2-0.pages.dev/) or [search episodes and transcripts](https://voices-of-podcasting-2-0.pages.dev/search/). Tap a word in a transcript to hear it with a quarter-second lead-in. Highlight a passage to correct the wording or speaker.

## Run locally

Use Node.js 22.13+ or 24 and npm.

```sh
npm ci
npm run dev
```

Open [localhost:4322](http://127.0.0.1:4322/). The first run downloads the public WebVTT files from Cloudflare R2 (about 100 MB for the first 280 episodes). No Cloudflare account is needed. The build checks each file against its episode’s SHA-256 digest and reuses files in `.cache/vtt/output/`. Subsequent runs download only missing files.

On macOS, if a system installation of libvips causes sharp to compile from source, use `SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci`.

## Search episodes and transcripts

**Search** lets you switch between **Episodes** for titles, numbers and speaker names and **Transcripts** for spoken words. Put a phrase in quotes for consecutive words. Names from [term-rules.json](src/data/term-rules.json) also match their common misspellings, so “true fans” finds TrueFans. Transcript results show the first match in each turn, newest episodes first. Open a result to cue the player at that word.

Development and production builds update a local SQLite FTS5 index in `.cache/search.sqlite`. Run `npm run index-search` to refresh it after saving local corrections. Browser drafts stay private. [Deploying](docs/maintenance.md#deploy) updates the production index in Cloudflare D1.

Guest cards link to mentions in other episodes. Hosts are in every episode, so they have no mention count. Each turn that mentions the guest counts once. The count excludes credited appearances and the speaker’s own voice, including recordings.

First names and known handles, such as Errhead, count too. The index build decides who each one refers to from the words around it: a surname, a full name nearby, a project such as Buzzsprout, or who usually goes by that name on the show. A name that stays ambiguous isn’t counted. These are estimates. Rules and known mishearings live in [mention-rules.json](src/data/mention-rules.json), and [resolveMentions.ts](src/lib/resolveMentions.ts) explains the format.

Episode transcripts show a small avatar before each name matched this way, including hosts and the episode’s own guests. It links to that speaker’s page. A [mention tag](#correct-a-transcript) overrides the automatic match in both places.

## Correct a transcript

Select text, then choose the pen to edit the words, the speech icon to change the attribution or the at sign to tag a mention. With the speech icon, you can identify a host or guest, credit a known speaker in a recording, or mark an unidentified soundbite. With the at sign, you can say which speaker the words refer to, or choose **Not a speaker** to remove a wrong avatar.

- **On the live site**, edits stay in your browser. **Propose changes** opens a GitHub issue draft for you to review and submit.
- **Locally**, saving writes a JSON change log and a corrected WebVTT file to [src/data/corrections](src/data/corrections/). Run `npm run build`, then commit the JSON log and `src/data/guests.generated.json` if its word counts changed. The app regenerates the VTT from the R2 baseline and the log. Mention tags appear in the VTT as `NOTE Mention` comments.

Uncertain passages have a dotted underline. Select one to hear it and choose who said what. Each answer leads to the next passage. Answers are saved and proposed like other corrections. See [reviewing uncertain passages](docs/maintenance.md#review-uncertain-passages).

Maintainers apply proposed changes by hand. See [accepting a proposed correction](docs/maintenance.md#accept-a-proposed-correction).

## How speaker rankings work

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

Run `npm run process-episode -- 281` with the new episode number. Review guest credits once in the draft shared by transcription and the leaderboard. The [maintenance guide](docs/maintenance.md) covers local model setup, credit review and publishing a single VTT to R2. Only maintainers processing recordings need the Python and audio tools.
