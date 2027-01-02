import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { localReviews, readReviews } from './local-reviews.mjs'
import { currentLines, reviewChanges, unsettledSpots, withoutAnswer, wordsBetween } from '../src/lib/reviews.ts'
import { applyCorrections, voiceLabels } from '../src/lib/transcriptSelection.ts'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'

const block = (blockId, assignedSpeakerId, start, text) => ({
  blockId, assignedSpeakerId, text, startSeconds: start, endSeconds: start + text.split(' ').length,
  wordStartsMs: text.split(' ').map((_, i) => (start + i) * 1000),
})
const blocks = [block('a', 'adam', 0, 'Hmm. Well, which'), block('b', 'dave', 3, 'one'), block('c', 'adam', 4, 'do you mean?')]
const words = wordsBetween(blocks, 1, 7)
const result = changes => currentLines(wordsBetween(applyCorrections(blocks, changes).blocks, 0, 7)).map(l => [l.speakerId, l.text])

test('an answer moves words between speakers and rewords them', () => {
  assert.deepEqual(currentLines(words).map(l => l.words), [2, 1, 3])
  const changes = reviewChanges(words, [
    { speakerId: 'dave', text: 'Well, I forgot which one.', words: 3 },
    { speakerId: 'adam', text: 'Oh, you mean Podcast One?', words: 3 },
  ])
  assert.deepEqual(changes.map(c => c.original), ['Well, which one', 'do you mean?'])
  assert.deepEqual(result(changes), [['adam', 'Hmm.'], ['dave', 'Well, I forgot which one.'], ['adam', 'Oh, you mean Podcast One?']])
})

test('lines that change nothing are not saved', () => {
  assert.deepEqual(reviewChanges(words, currentLines(words)), [])
  const changes = reviewChanges(words, [{ speakerId: 'dave', text: 'Well, which one', words: 3 }, { speakerId: 'adam', text: 'do you mean?', words: 3 }])
  assert.deepEqual(changes, [{ start: 1, end: 4, original: 'Well, which one', text: 'Well, which one', speakerId: 'dave' }])
})

test('edited lines without word counts still cover the whole passage', () => {
  const changes = reviewChanges(words, [
    { speakerId: 'dave', text: 'Well,  which one of them' }, { speakerId: 'adam', text: 'Oh.' }, { speakerId: 'dave', text: 'Yes.' }, { speakerId: 'adam', text: ' ' },
  ])
  assert.equal(changes.map(c => c.original).join(' '), 'Well, which one do you mean?')
  assert.deepEqual(result(changes).slice(1), [['dave', 'Well, which one of them'], ['adam', 'Oh.'], ['dave', 'Yes.']])
  assert.throws(() => reviewChanges(words, [{ speakerId: 'adam', text: '' }]))
  assert.throws(() => reviewChanges(words.slice(0, 1), [{ speakerId: 'adam', text: 'a' }, { speakerId: 'dave', text: 'b' }]))
})

test('a passage is settled once it reads like one of its options', () => {
  const option = speakerId => ({ label: speakerId, lines: [{ speakerId, text: 'Well, which one' }] })
  const spot = { id: 'a', start: 1, end: 4, question: 'Who?', options: [option('dave'), option('adam')] }
  const gone = { ...spot, id: 'b', start: 50, end: 60 }
  assert.deepEqual(unsettledSpots(blocks, [spot, gone]), [spot])
  const answered = applyCorrections(blocks, reviewChanges(words.slice(0, 3), spot.options[1].lines)).blocks
  assert.deepEqual(unsettledSpots(answered, [spot]), [])
})

test('every open passage matches its published transcript', () => {
  const { speakers } = JSON.parse(readFileSync('src/data/guests.generated.json', 'utf8'))
  const labels = voiceLabels(speakers)
  const ids = new Map([...labels].map(([id, name]) => [name, id]))
  const reviews = readReviews(undefined, { answered: false })
  for (const { episodeId, spots, next } of reviews) {
    assert.deepEqual(JSON.parse(readFileSync(`dist/reviews/${episodeId}.json`, 'utf8')), { spots, ...next && { next } })
    const passages = parseEnrichedVtt(readFileSync(`dist/transcripts/${episodeId}.vtt`, 'utf8'))
      .map((block, i) => ({ ...block, blockId: String(i), assignedSpeakerId: ids.get(block.sourceSpeakerKey) ?? '' }))
    let end = 0
    for (const spot of spots) {
      const words = wordsBetween(passages, spot.start, spot.end)
      const name = `${episodeId} ${spot.id}`
      assert.ok(spot.start >= end, `${name} overlaps or is out of order`)
      end = spot.end
      assert.deepEqual([words[0]?.start, words.at(-1)?.end], [spot.start, spot.end], name)
      for (const { lines } of spot.options) {
        assert.ok(lines.every(line => labels.has(line.speakerId)), name)
        reviewChanges(words, lines)
      }
    }
  }
})

test('undoing an answer removes its words and mentions and nothing else', () => {
  const speech = { start: 1, end: 3, original: 'Well, which', text: 'Well, which', speakerId: 'dave' }
  const mention = { start: 3, end: 4, original: 'one', mention: 'adam' }
  const others = [{ ...speech, speakerId: 'adam' }, { ...mention, mention: null }]
  assert.deepEqual(withoutAnswer([others[0], speech, others[1], mention], { label: 'Corrected', changes: [speech, mention] }), others)
})

test('the review queue lists passages, plays recordings and records answers', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pc20-'))
  const middleware = localReviews(root)
  const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()))
  t.after(() => { server.close(); rmSync(root, { recursive: true, force: true }) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const list = () => readReviews(root)
  const post = (body, from = origin, id = 'pc20-9') => fetch(`${origin}/__reviews/${id}`, {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  assert.deepEqual(list(), [])
  const audio = (range, id = 'pc20-9') => fetch(`${origin}/__reviews/${id}.mp3`, { headers: range ? { Range: range } : {} })
  mkdirSync(join(root, '.cache/podcasting20/audio'), { recursive: true })
  writeFileSync(join(root, '.cache/podcasting20/audio/pc20-9.mp3'), '0123456789')
  assert.equal(await (await audio()).text(), '0123456789')
  const part = await audio('bytes=2-4')
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234'])
  assert.equal(await (await audio('bytes=7-')).text(), '789')
  assert.equal((await audio('bytes=10-')).status, 416)
  assert.equal((await audio('', 'pc20-10')).status, 404)
  // Without a cached recording, the audio comes from the podcast's host.
  mkdirSync(join(root, 'src/data/source/episodes'), { recursive: true })
  writeFileSync(join(root, 'src/data/source/episodes/pc20-10.json'), '{"audioUrl":"https://example.org/10.mp3"}')
  const elsewhere = await fetch(origin + '/__reviews/pc20-10.mp3', { redirect: 'manual' })
  assert.deepEqual([elsewhere.status, elsewhere.headers.get('location')], [302, 'https://example.org/10.mp3'])
  const dir = join(root, 'src/data/reviews')
  mkdirSync(dir, { recursive: true })
  const spot = { id: 'a', start: 1, end: 2, question: 'Who?', options: [] }
  for (const id of ['pc20-9', 'pc20-10']) writeFileSync(join(dir, id + '.json'), JSON.stringify({ spots: [spot] }))
  writeFileSync(join(dir, 'notes.json'), '{}')
  assert.deepEqual(list().map(r => [r.episodeId, r.next]), [['pc20-10', 'pc20-9'], ['pc20-9', 'pc20-10']])
  const page = async id => (await fetch(`${origin}/reviews/${id}.json`)).json()
  assert.deepEqual((await page('pc20-9')).spots, [spot])
  assert.deepEqual(await page('pc20-8'), { spots: [] })
  // Pages from other hosts can't read the answers.
  assert.equal((await fetch(origin + '/reviews/pc20-9.json', { headers: { Origin: 'https://example.org' } })).status, 404)
  const answer = { label: 'Dave', changes: [] }
  assert.equal((await post({ id: 'a', answer }, 'https://example.org')).status, 403)
  assert.equal((await post({ id: 'missing', answer })).status, 400)
  assert.equal((await post({ id: 'a', answer: {} })).status, 400)
  assert.equal((await post({ id: 'a', answer }, origin, 'pc20-11')).status, 422)
  assert.equal((await post({ id: 'a', answer })).status, 200)
  assert.deepEqual(list()[1].spots, [{ ...spot, answer }])
  assert.deepEqual(readReviews(root, { answered: false }).map(r => r.episodeId), ['pc20-10'])
  assert.equal((await post({ id: 'a', answer: null })).status, 200)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pc20-9.json'), 'utf8')).spots, [spot])
})
