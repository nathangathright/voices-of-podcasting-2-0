import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'

const json = path => JSON.parse(readFileSync(path, 'utf8'))
const catalog = json('src/data/guests.generated.json')

test('built catalog uses the corrected words and counts live speakers only', () => {
  const rows = json('dist/leaderboard.json')
  const totals = new Map(rows.map(row => [row.speakerId, { words: 0, seconds: 0, appearances: 0 }]))
  for (const episode of catalog.episodes) {
    const id = episode.episodeId
    const source = json(`src/data/source/episodes/${id}.json`)
    const guests = new Set(source.guestAppearances.map(g => g.speakerId))
    const vtt = readFileSync(`dist/transcripts/${id}.vtt`, 'utf8')
    const blocks = parseEnrichedVtt(vtt)
    assert.equal(episode.transcriptWords, blocks.reduce((sum, b) => sum + b.text.split(' ').length, 0), id)
    for (const row of rows) {
      if (row.roleBucket !== 'host' && !guests.has(row.speakerId)) continue
      const live = blocks.filter(b => b.sourceSpeakerKey === row.displayName)
      const total = totals.get(row.speakerId)
      if (live.length || guests.has(row.speakerId)) total.appearances++
      for (const b of live) {
        total.words += b.text.split(' ').length
        total.seconds += b.endSeconds - b.startSeconds
      }
    }
  }
  for (const row of rows) {
    const total = totals.get(row.speakerId)
    assert.equal(row.wordsSpoken, total.words, row.displayName)
    assert.equal(row.episodesAppeared, total.appearances, row.displayName)
    assert.ok(Math.abs(row.minutesSpoken - total.seconds / 60) <= 0.005001, row.displayName)
  }
})
