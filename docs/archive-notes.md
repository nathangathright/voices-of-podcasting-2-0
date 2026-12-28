# Archive sources and speaker estimates

## Migration notes

The three local projects covered episodes 1–256. Episodes 10, 22, 46, 86, 204, 222, 226, 228, 244 and 256 had recordings but no usable captions. Their SRT files were generated locally with Whisper small.en from the archived recordings. These are machine transcripts and may contain recognition or timing errors. The original show notes confirm Kevin Finn and Tom Rossi on 10, Ben Richardson and Alberto Betella on 22 and Rockie Thomas on 226.

The introductions on 70, 74, 78, 129 and 253 confirm guest appearances despite the feed’s host roles. Their measurements are Boardroom estimates. Brian of London uses one speaker ID. Episode 96 retains individual credits for the Alby team, 98 uses Jennifer Isaac Buchanan, and 183 separates Moritz Kaminski and Roland Bewick. The links for 58 and 164 repeated the previous episodes’ show notes and were cleared. Credits were matched by episode number.

## Guest credit review

The introductions and live turns on episodes 13, 15, 17, 19, 21, 24, 31, 37, 52, 56, 59, 186, 207 and 221 support 21 additional guest credits. Episode 52 credits [Nikolai Tjongarero](https://www.namibian.com.na/okin-hosts-creatives-in-fromthejump/). The [publisher’s description](https://mp3s.nashownotes.com/pc20rss.xml) for 186 names Kyrin, Oscar, Nick and Dovydas. The hotel recording has a weak voice match for [Nick Malster](https://podcasts.apple.com/us/podcast/nick-malster/id1473313040?i=1000622156495), so his totals are estimates. The correction logs preserve the baseline words and timings.

Josh Chen’s credit on 89 carried over to 90 and 91, and Kyrin Down’s credit on 160 carried over to 161. Those three later episodes had no matching live turns, so the repeated credits were removed.

## Historical guest speaking estimates

The current leaderboard measures corrected WebVTT cues. The following notes explain the estimates retained in the original episode records.

For episodes 10, 22, 226, 261, 262 and 272, pyannote separated speakers in the recordings. Introductions and direct exchanges identified the guests. Each episode’s label file records those cues and the time range used to exclude false guest detections before the introduction or after the farewell.

For these episodes, the scoring process multiplied each guest’s share of detected speech by the episode’s caption duration and word count. These estimates assume a similar speaking rate across participants. They carry `reviewStatus: "auto"` until a full review.

In `src/data/analysis/`, `podcasting20_diarization_labels.json` and `podcasting20_review_overrides.json` are kept as a record of earlier reviews. No code reads them.

## Bundled transcripts

Episodes 257–280 use the publisher’s captions, with invalid cue times corrected in 265, 266, 267, 271 and 275. The recordings confirm Mike Dell on 261, John Spurlock on 262 and Sam Sethi on 272.

The local SRT inputs in `src/data/transcripts/` stay outside the public site. Episodes 8, 34, 50, 159 and 249 have new Whisper small.en inputs because the publisher captions were incomplete, mistimed or duplicated.
