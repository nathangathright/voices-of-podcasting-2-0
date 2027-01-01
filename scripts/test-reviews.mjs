import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { localReviews } from './local-reviews.mjs'
import { currentLines, linePassages, lineTimes, reviewChanges, withoutAnswer, wordsBetween } from '../src/lib/reviews.ts'
import { applyCorrections } from '../src/lib/transcriptSelection.ts'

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

test('every version of a passage has word times for playback', () => {
  const passages = linePassages(words)
  assert.deepEqual(passages.map(p => p.wordStartsMs), [[1000, 2000], [3000], [4000, 5000, 6000]])
  assert.deepEqual(passages.map(p => [p.assignedSpeakerId, p.text, p.startSeconds, p.endSeconds]),
    [['adam', 'Well, which', 1, 3], ['dave', 'one', 3, 4], ['adam', 'do you mean?', 4, 7]])
  const spot = { start: 1, end: 7 }
  // Reworded lines share out the time they replace.
  assert.deepEqual(lineTimes(blocks, spot, [
    { speakerId: 'dave', text: 'Well, I forgot which one.', words: 3 }, { speakerId: 'adam', text: 'do you mean?', words: 3 },
  ]), [[1, 1.6, 2.2, 2.8, 3.4], [4, 5, 6]])
  assert.deepEqual(lineTimes(blocks, spot, [{ speakerId: 'adam', text: 'Well, mean?', words: 6 }]), [[1, 4]])
  assert.equal(lineTimes(blocks, { start: 50, end: 60 }, [{ speakerId: 'adam', text: 'Hi' }]), undefined)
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
  const list = async () => (await fetch(origin + '/__reviews')).json()
  const post = (body, from = origin, id = 'pc20-9') => fetch(`${origin}/__reviews/${id}`, {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  assert.deepEqual(await list(), [])
  const audio = (range, id = 'pc20-9') => fetch(`${origin}/__reviews/${id}.mp3`, { headers: range ? { Range: range } : {} })
  mkdirSync(join(root, '.cache/podcasting20/audio'), { recursive: true })
  writeFileSync(join(root, '.cache/podcasting20/audio/pc20-9.mp3'), '0123456789')
  assert.equal(await (await audio()).text(), '0123456789')
  const part = await audio('bytes=2-4')
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234'])
  assert.equal(await (await audio('bytes=7-')).text(), '789')
  assert.equal((await audio('bytes=10-')).status, 416)
  assert.equal((await audio('', 'pc20-10')).status, 404)
  const dir = join(root, '.cache/reviews')
  mkdirSync(dir, { recursive: true })
  const spot = { id: 'a', start: 1, end: 2, question: 'Who?', options: [] }
  for (const id of ['pc20-9', 'pc20-10']) writeFileSync(join(dir, id + '.json'), JSON.stringify({ spots: [spot] }))
  writeFileSync(join(dir, 'notes.json'), '{}')
  assert.deepEqual((await list()).map(r => r.episodeId), ['pc20-10', 'pc20-9'])
  const answer = { label: 'Dave', changes: [] }
  assert.equal((await post({ id: 'a', answer }, 'https://example.org')).status, 403)
  assert.equal((await post({ id: 'missing', answer })).status, 400)
  assert.equal((await post({ id: 'a', answer: {} })).status, 400)
  assert.equal((await post({ id: 'a', answer }, origin, 'pc20-11')).status, 422)
  assert.equal((await post({ id: 'a', answer })).status, 200)
  assert.deepEqual((await list())[1].spots, [{ ...spot, answer }])
  assert.equal((await post({ id: 'a', answer: null })).status, 200)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pc20-9.json'), 'utf8')).spots, [spot])
})
