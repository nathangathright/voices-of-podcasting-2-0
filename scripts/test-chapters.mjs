import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { readEpisodeVtt } from '../src/lib/episodeVtt.ts'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'
import { readReply } from './generate-chapters.mjs'

const lines = Array.from({ length: 30 }, (_, i) => ({ startTime: i * 60, speaker: 'A', text: `Sentence ${i} is about topic ${i}.` }))
const entry = (number, quoted, title = `Topic ${quoted}`) => [number, `Sentence ${quoted} is about topic`, title]

test('chapters follow the quoted sentence when the number is off', () => {
  const reply = 'Here it is:\n' + JSON.stringify([entry(0, 0), entry(12, 10), entry(20, 20)])
  assert.deepEqual(readReply(reply, lines), [
    { startTime: 0, title: 'Topic 0' }, { startTime: 600, title: 'Topic 10' }, { startTime: 1200, title: 'Topic 20' }])
})

test('unusable replies are rejected', () => {
  for (const entries of [
    [entry(10, 10), entry(20, 20)], // no opening chapter
    [entry(0, 0)], // too few
    [entry(0, 0), entry(10, 10), entry(20, 99)], // a quote that is not in the transcript
    [entry(0, 0), entry(10, 10), entry(20, 20, '')],
  ]) assert.throws(() => readReply(JSON.stringify(entries), lines))
  assert.throws(() => readReply('Usage limit reached', lines))
})

test('saved chapters are titled and in order, and fall within the transcript', async () => {
  for (const file of readdirSync('public/chapters')) {
    const { chapters } = JSON.parse(readFileSync(`public/chapters/${file}`, 'utf8'))
    const end = parseEnrichedVtt(await readEpisodeVtt(file.slice(0, -5))).at(-1).endSeconds
    assert.ok(chapters.length > 1, file)
    chapters.forEach(({ startTime, title }, i) => {
      assert.ok(title.trim() && startTime < end && startTime > (chapters[i - 1]?.startTime ?? -1), `${file} ${startTime}`)
    })
  }
})
