import assert from 'node:assert/strict'
import { test } from 'node:test'
import { currentPassage, currentWord, parseEnrichedVtt } from '../src/lib/transcript.ts'

const sample = `WEBVTT

00:00:00.250 --> 00:00:01.500
<v Adam Curry>One <00:00:00.600>&amp; <00:00:01.100>two.</v>

00:00:01.800 --> 00:00:02.000
<v Speaker 3>Three.</v>`

test('voice spans preserve words and timestamps', () => {
  const blocks = parseEnrichedVtt(sample.replaceAll('\n', '\r\n'))
  assert.deepEqual(blocks[0].wordStartsMs, [250, 600, 1100])
  assert.equal(blocks[0].text, 'One & two.')
  assert.equal(blocks[0].sourceSpeakerKey, 'Adam Curry')
  assert.equal(blocks[1].sourceSpeakerKey, 'Speaker 3')
})

test('playback follows word boundaries and clears in gaps, including after seeks', () => {
  const blocks = parseEnrichedVtt(sample)
  for (const [time, passage, word] of [
    [0, -1, -1], [0.25, 0, 0], [0.6, 0, 1], [1.1, 0, 2],
    [1.5, -1, -1], [1.8, 1, 0], [2, -1, -1], [0.38, 0, 0],
  ]) {
    assert.equal(currentPassage(blocks, time), passage)
    assert.equal(currentWord(blocks[Math.max(0, passage)], time), word)
  }
})

test('rejects invalid inline times and overlapping turns', () => {
  for (const invalid of ['00:00:00.200', '00:00:00.600', '00:00:01.500']) {
    assert.throws(() => parseEnrichedVtt(sample.replace('00:00:01.100', invalid)))
  }
  assert.throws(() => parseEnrichedVtt(sample.replace('00:00:01.800', '00:00:01.450')))
})

import { groupSpeakerTurns } from '../src/lib/transcript.ts'

test('speaker turns retain cue order, pauses, and individual corrections', () => {
  const blocks = [0, 1, 5, 6, 7].map(startSeconds => ({
    startSeconds, endSeconds: startSeconds + 1, text: 'Hello.', assignedSpeakerId: 'adam',
  }))
  blocks[3].assignedSpeakerId = 'dave'
  const turns = groupSpeakerTurns(blocks)
  assert.deepEqual(turns.map(t => t.key), ['adam', 'dave', 'adam'])
  assert.deepEqual(turns[0].paragraphs.map(p => p.length), [2, 1])
  assert.deepEqual(turns.flatMap(t => t.paragraphs.flat()), blocks)
})
