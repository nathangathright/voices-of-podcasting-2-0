# Canonical source data

This directory is the canonical source for the microsite.

## Layout

- `speakers/*.json`: one file per speaker
- `episodes/*.json`: one file per episode
- `episode-labels/*.json`: optional per-episode anonymous-speaker review data

For locally bundled captions, set `transcriptStatus` to `local` and `transcriptOrigin` to `publisher` or `whisper-small.en`. Store the file in `src/data/transcripts/<episodeId>.srt`. Keep the original URL in `transcriptSourceUrl` when known. Mirroring changes the status to `mirrored` and preserves the origin. Unscored guests count toward appearances and have no attributed minutes or words.

## Speaker file shape

```json
{
  "speakerId": "james-cridland",
  "displayName": "James Cridland",
  "roleBucket": "guest",
  "avatarUrl": "https://example.com/avatar.jpg",
  "primaryProfileUrl": "https://bne.social/@james",
  "socialLinks": [
    {
      "url": "https://bne.social/@james",
      "platform": "Mastodon",
      "label": "bne.social",
      "primary": true
    }
  ]
}
```

## Episode file shape

```json
{
  "episodeId": "pc20-190",
  "episodeNumber": 190,
  "title": "Chattelle",
  "publishedAt": "2024-08-23T19:42:55Z",
  "episodeUrl": "https://www.podpage.com/podcasting-20/190-chattelle/",
  "audioUrl": "https://example.com/pc20-190.mp3",
  "transcriptSourceUrl": "https://example.com/pc20-190.srt",
  "transcriptMirrorKey": "transcripts/pc20-190.vtt",
  "transcriptMirrorUrl": "https://cdn.example.com/transcripts/pc20-190.vtt",
  "transcriptStatus": "mirrored",
  "durationSeconds": 7271,
  "transcriptMinutes": 114.19,
  "transcriptWords": 20837,
  "guestAppearances": [
    {
      "speakerId": "james-cridland",
      "minutesSpoken": 37.3,
      "wordsSpoken": 6807,
      "reviewStatus": "reviewed"
    }
  ]
}
```

## Episode label file shape

```json
{
  "episodeId": "pc20-66",
  "note": "Optional note about diarization quality or review caveats.",
  "anonymousSpeakers": [
    {
      "sourceSpeakerKey": "SPEAKER_00",
      "durationSeconds": 1985.715,
      "share": 0.34647,
      "segmentCount": 555,
      "firstStartSeconds": 0.554,
      "suggestedSpeakerId": "adam-curry",
      "existingSpeakerId": null
    }
  ],
  "transcriptBlocks": [
    {
      "sourceSpeakerKey": "SPEAKER_00",
      "startSeconds": 0.73,
      "endSeconds": 6.93,
      "text": "Podcasting 2.0 for January 2nd, 2026, episode 246. Trap, trap.",
      "cueCount": 3
    }
  ]
}
```

## Rules

- Add new data by creating new files; do not rewrite unrelated episode files.
- Every `guestAppearances[].speakerId` must have a matching file in `speakers/`.
- Keep all known speakers in `speakers/`, including hosts and other non-guest roles used for transcript or diarization work.
- If episode-local speaker review data exists, keep it in `episode-labels/<episodeId>.json` so transcript editing can propagate labels across matching anonymous speakers.
- Every launch-ready episode must have `audioUrl`, `transcriptMirrorKey`, `transcriptMirrorUrl`, and `transcriptStatus: "mirrored"`.
- After editing source data, run `npm run generate-data`, `npm run check`, and `npm run build`.
- Before launch, run `npm run check-launch-readiness`.
