# Canonical source data

This directory is the canonical source for the microsite.

## Layout

- `speakers/*.json`: one file per speaker
- `episodes/*.json`: one file per episode
- `episode-labels/*.json`: historical evidence for the original guest estimates

For locally bundled captions, set `transcriptStatus` to `local` and `transcriptOrigin` to `publisher` or `whisper-small.en`. Store the file in `src/data/transcripts/<episodeId>.srt`. Keep the original URL in `transcriptSourceUrl` when known. Episodes processed from 281 on have `whisper-large-v3`. Mirroring changes the status to `mirrored` and preserves the origin. The build measures live speech from corrected VTT cues. Historical estimates are retained for reference.

## Speaker file shape

Use `title` for a brief role, project affiliation or on-air nickname. The Speakers table and search card both display it under the name. Start with the [Podcasting 2.0 team directory](https://github.com/Podcastindex-org/team) and check the speaker’s own profile for changes.

```json
{
  "speakerId": "james-cridland",
  "displayName": "James Cridland",
  "title": "Editor of Podnews",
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
  "transcriptStatus": "local",
  "durationSeconds": 7271,
  "guestAppearances": [
    {"speakerId": "james-cridland"}
  ]
}
```

Run the [single-episode upload](../../../docs/maintenance.md) after local review. It records the verified URL, object key, bucket and SHA-256 digest.

## Rules

- Add new data by creating new files; do not rewrite unrelated episode files.
- Every `guestAppearances[].speakerId` must have a matching file in `speakers/`.
- Keep all known speakers in `speakers/`, including hosts and other non-guest roles used for transcript or diarization work.
- Keep the evidence for historical guest estimates in `episode-labels/<episodeId>.json`. Each entry in `anonymousSpeakers` records the matched `existingSpeakerId` and its `share` of speech.
- Every launch-ready episode must have `audioUrl`, `transcriptMirrorKey`, `transcriptMirrorUrl`, `transcriptMirrorBucket`, `transcriptSha256`, and `transcriptStatus: "mirrored"`.
- After editing source data, run `npm run generate-data`, `npm run check`, and `npm run build`.
- Before launch, run `npm run check-launch-readiness`.
