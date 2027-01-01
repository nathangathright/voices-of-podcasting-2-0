import { mentionQuery } from '../src/lib/mentionQuery.ts'
import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { search } from '../src/lib/search.ts'
import { parseEnrichedVtt, currentPassage, currentWord } from '../src/lib/transcript.ts'

const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
after(() => db.close())
const request = params => search(new URLSearchParams(params), async (sql, values) => db.prepare(sql).all(...values))
async function results(params) {
  const response = await request(params)
  assert.equal(response.status, 200)
  return response.json()
}

test('the index covers all published episodes and uses accepted corrections', async () => {
  const catalog = JSON.parse(readFileSync('src/data/guests.generated.json', 'utf8'))
  assert.equal(db.prepare('SELECT count(distinct episode) AS n FROM passages').get().n, catalog.episodes.length)
  const {hits} = await results({q: '“banned us”', speaker: 'Dave Jones'})
  const hit = hits.find(h => h.episode === 'pc20-272' && Math.abs(h.ms - 574499) < 100)
  assert.equal(hit.parts[1], 'banned us')
  assert.equal(hit.speaker, 'Dave Jones')
  assert.ok(!(await results({q: 'bandus'})).hits.some(h => h.episode === hit.episode && h.ms === hit.ms))
})

test('quoted phrases span cues and seek to the first matching word', async () => {
  const {hits} = await results({q: '"again it’s friday"', speaker: 'Adam Curry'})
  const match = db.prepare("SELECT rowid FROM passages WHERE episode='pc20-96' ORDER BY rowid LIMIT 1").get()
  const page = await results({q: '"again it’s friday"', speaker: 'Adam Curry', before: match.rowid + 1})
  assert.ok(hits.length)
  assert.equal(page.hits[0].episode, 'pc20-96')
  assert.ok(Math.abs(page.hits[0].ms - 10800) < 100)
  assert.match(page.hits[0].parts[1], /again[.,]? it's Friday/i)
})

test('speaker filters and keyset pagination preserve exact word links', async () => {
  const params = {q: '"lightning network"', speaker: 'Dave Jones'}
  const first = await results(params)
  assert.equal(first.hits.length, 20)
  const second = await results({...params, before: first.next})
  assert.ok(second.hits.length && second.hits.every(h => h.rowid < first.next))
  for (const hit of [...first.hits, ...second.hits]) {
    assert.equal(hit.speaker, params.speaker)
    const blocks = parseEnrichedVtt(readFileSync('dist/transcripts/' + hit.episode + '.vtt', 'utf8'))
    const seconds = hit.ms / 1000
    const block = blocks[currentPassage(blocks, seconds)]
    assert.match(block.text.split(' ')[currentWord(block, seconds)], /lightning/i)
  }
})

test('names match however they are spelled', async () => {
  const count = async q => (await results({q, count: '1'})).count
  const trueFans = await count('TrueFans')
  assert.ok(trueFans > 300)
  for (const q of ['"true fans"', 'true fans']) assert.ok(await count(q) >= trueFans, q)
  assert.ok(await count('ellen pay') >= await count('LNPay'))
  assert.ok(await count('podcastindex') >= await count('"Podcast Index"'))
  // Other terms still have to match.
  assert.ok(await count('true fans hosting') < await count('true fans'))
  const {hits} = await results({q: '"wave lake"'})
  assert.match(hits[0].parts[1], /wavlake/i)
})

test('invalid requests are bounded and FTS operators are literal', async () => {
  for (const params of [{q:'***'}, {q:'a'.repeat(161)}, {q:'the', before:'-1'}, {q:'a '.repeat(13)}]) {
    assert.equal((await request(params)).status, 400)
  }
  assert.deepEqual((await results({q:'gibberishxyz OR lightning*'})).hits, [])
  assert.deepEqual((await results({q:'lightning', speaker:"' OR 1=1 --"})).hits, [])
})

test('ordinary searches match only the words entered', async () => {
  const matches = db.prepare('SELECT count(*) AS n FROM passages WHERE passages MATCH ?')
  for (const q of ['Google', 'Apple', 'Linux']) {
    assert.equal((await results({q, count: '1'})).count, matches.get(q).n, q)
  }
})

test('automatic batches return all matching turns once, newest first', async () => {
  const params = {q: 'Spotify', batch: 'all'}
  const ids = []
  for (;;) {
    const {hits, next} = await results(params)
    ids.push(...hits.map(hit => hit.rowid))
    if (next === null) break
    assert.ok(!params.before || next < params.before)
    params.before = next
  }
  const expected = db.prepare('SELECT rowid FROM passages WHERE passages MATCH ? ORDER BY rowid DESC').all(params.q)
  assert.deepEqual(ids, expected.map(row => row.rowid))
})

test('segment totals match all results across pages and filters', async () => {
  for (const params of [
    {q: '"lightning network"', speaker: 'Dave Jones'},
    {q: '"Oscar Merry"', mentions: 'outside'},
    {q: '"Oscar Merry"'},
    {q: 'unmatchedxyz987654'},
  ]) {
    const {count} = await results({...params, count: '1'})
    let total = 0
    let before
    do {
      const page = await results({...params, batch: 'all', ...(before && {before})})
      total += page.hits.length
      before = page.next
    } while (before)
    assert.equal(count, total, JSON.stringify(params))
  }
})

test('typed guest names use the same outside mentions as speaker links', async () => {
  const guest = { roleBucket: 'guest', displayName: 'Sam Sethi' }
  const {query, mentions} = mentionQuery('sam sethi', '', guest)
  const linked = {q: '"Sam Sethi"', mentions: 'outside'}
  assert.deepEqual({q: query, mentions}, linked)
  const {count} = await results({q: query, mentions, count: '1'})
  assert.equal(count, (await results({...linked, count: '1'})).count)
  assert.deepEqual(mentionQuery('sam sethi', 'all', guest), {query: 'sam sethi', mentions: ''})
  assert.deepEqual(mentionQuery('Adam Curry', '', {roleBucket: 'host', displayName: 'Adam Curry'}),
    {query: 'Adam Curry', mentions: ''})
})
