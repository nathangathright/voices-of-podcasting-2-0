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
    const names = new Set(blocks.map(b => b.sourceSpeakerKey))
    const expected = rows.filter(row => row.roleBucket === 'host' || guests.has(row.speakerId))
    for (const name of names) {
      if (name === 'Recorded audio' || name.endsWith(' (recording)')) continue
      if (id === 'pc20-96' && name === 'Outro') continue
      if (id === 'pc20-153' && name === 'Speaker 3') continue
      assert.ok(expected.some(row => row.displayName === name), `${id}: uncredited voice ${name}`)
    }
    const liveGuests = expected.filter(row => row.roleBucket === 'guest' && names.has(row.displayName))
    assert.deepEqual(new Set(liveGuests.map(row => row.speakerId)), guests, id)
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

test('speaker titles reach the public leaderboard', () => {
  const rows = json('dist/leaderboard.json')
  for (const row of rows) {
    const source = json(`src/data/source/speakers/${row.speakerId}.json`)
    assert.ok(row.title?.trim(), row.displayName)
    assert.equal(row.title, source.title, row.displayName)
    assert.ok(!('lastHeard' in row))
  }
})
