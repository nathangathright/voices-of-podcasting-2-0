# Canonical source data

This directory is the canonical source for the microsite.

## Layout

- `speakers/*.json`: one file per speaker
- `episodes/*.json`: one file per episode
- `episode-labels/*.json`: reviewed speaker mappings and speech shares for guest scoring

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

## Rules

- Add new data by creating new files; do not rewrite unrelated episode files.
- Every `guestAppearances[].speakerId` must have a matching file in `speakers/`.
- Keep all known speakers in `speakers/`, including hosts and other non-guest roles used for transcript or diarization work.
- Keep the evidence for guest scores in `episode-labels/<episodeId>.json`. Each entry in `anonymousSpeakers` records the matched `existingSpeakerId` and its `share` of speech.
- Every launch-ready episode must have `audioUrl`, `transcriptMirrorKey`, `transcriptMirrorUrl`, and `transcriptStatus: "mirrored"`.
- After editing source data, run `npm run generate-data`, `npm run check`, and `npm run build`.
- Before launch, run `npm run check-launch-readiness`.
