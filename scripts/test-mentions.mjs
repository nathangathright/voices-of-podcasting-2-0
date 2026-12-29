import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { countMentions } from '../src/lib/mentions.ts'
import { resolveMentions } from '../src/lib/resolveMentions.ts'
import { blockMentions } from '../src/lib/blockMentions.ts'
import { search } from '../src/lib/search.ts'
import directory from '../src/data/guests.generated.json' with { type: 'json' }
import rules from '../src/data/mention-rules.json' with { type: 'json' }

test('guest mention links and leaderboard counts agree across every page', async () => {
  const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
  const guests = countMentions(db)
  assert.ok(guests.length > 0)
  for (const {name, passages} of guests) {
    const credited = new Set(directory.episodes.filter(e => e.guests.some(g => g.displayName === name)).map(e => e.episodeId))
    const params = new URLSearchParams({q: '"' + name + '"', mentions: 'outside'})
    const ids = new Set()
    while (true) {
      const response = await search(params, async (sql, values) => db.prepare(sql).all(...values))
      const {hits, next} = await response.json()
      for (const hit of hits) {
        assert.notEqual(hit.speaker.replace(/ \(recording\)$/, ''), name)
        assert.ok(!credited.has(hit.episode), name + ' appeared in ' + hit.episode)
        assert.ok(!ids.has(hit.rowid))
        assert.ok(hit.parts.length > 1 && hit.parts[1].trim(), name + ' is highlighted')
        assert.ok(Number.isFinite(hit.ms))
        ids.add(hit.rowid)
      }
      if (!next) break
      params.set('before', next)
    }
    assert.equal(ids.size, passages, name)
  }
  db.close()
})

// Names found in a series of turns, as "name: matched words".
function found(turns, episode = 'pc20-150') {
  const rows = turns.map((body, rowid) => ({rowid, speaker: 'Adam Curry', body}))
  return resolveMentions(episode, rows).flatMap(({name, passage, spans}) => spans.map(([first, last]) =>
    name + ': ' + turns[passage].split(' ').slice(first, last + 1).join(' ')))
}

test('transcripts mark every speaker named, including hosts and credited guests', () => {
  const block = (blockId, text) => ({blockId, text})
  const found = blockMentions('pc20-59', [
    {key: 'adam-curry', paragraphs: [[block('a', 'Hey Dave, welcome'), block('b', 'Oscar')], [block('c', 'Merry from Fountain.')]]},
    {key: 'dave-jones', paragraphs: [[block('d', 'Dave Winer called, Adam.')]]},
  ])
  assert.deepEqual([...found].map(([id, words]) => [id, ...words]),
    [['a', [1, 'Dave Jones']], ['b', [0, 'Oscar Merry']], ['d', [3, 'Adam Curry']]])
})

test('every speaker has a mention rule', () => {
  assert.deepEqual(Object.keys(rules.hosts).sort(), directory.speakers.filter(s => s.roleBucket === 'host').map(s => s.displayName).sort())
  assert.deepEqual(Object.keys(rules.guests).sort(), directory.guests.map(g => g.displayName).sort())
})

test('surnames and mishearings identify the person', () => {
  assert.deepEqual(found(['I spoke to James Cridland and Todd Cochran.']), ['James Cridland: James Cridland', 'Todd Cochrane: Todd Cochran.'])
  assert.deepEqual(found(['James Sullivan $10. Thank you, James.']), [])
  assert.deepEqual(found(['Kevin Bay, $5. Thank you, Kevin.']), [])
  assert.deepEqual(found(['Cameron Rose $25', 'and Cameron, Rose $25']), [])
  assert.deepEqual(found(['It works for Brian of', 'London calling']), ['Brian of London: Brian'])
  assert.deepEqual(found(['Steven B. and Stephen crater']), ['Steven Bell: Steven B.', 'Steven Crader: Stephen crater'])
})

test('a full name settles other spellings of the first name', () => {
  assert.deepEqual(found(['Please welcome Aric Mackie, everybody.', 'Eric, you want to jump in?']), ['Aric Mackie: Aric Mackie,', 'Aric Mackie: Eric,'])
  assert.deepEqual(found(['James Boostagram']), found(['James boostagram']))
})

test('a handle always means its owner', () => {
  assert.deepEqual(found(["That is Errhead's, says Errhead."]), ["Don Kimberlin - aka errhead: Errhead's,", 'Don Kimberlin - aka errhead: Errhead.'])
})

test('nearby projects separate guests who share a first name', () => {
  assert.deepEqual(found(['Michael and Sam from Wavlake']), ['Michael Rhee: Michael', 'Sam Means: Sam'])
  assert.deepEqual(found(['James and Sam on the Weekly Review']), ['James Cridland: James', 'Sam Sethi: Sam'])
  assert.deepEqual(found(['Thanks to Tom and Kevin at Buzzsprout']), ['Tom Rossi: Tom', 'Kevin Finn: Kevin'])
})

test('ambiguous names and other uses are not counted', () => {
  assert.deepEqual(found(['I saw Michael and Mike yesterday.']), [])
  assert.deepEqual(found(['Send us a booster Graham. Which one won the Oscar?', 'Dan Benjamin called.']), ['Dan Benjamin: Dan Benjamin'])
  assert.deepEqual(found(['Bad career advice, Chad sent a boost']), [])
})

test('credited guests and their own voice are not outside mentions', () => {
  assert.deepEqual(found(['Welcome, Oscar.'], 'pc20-59'), [])
  assert.deepEqual(resolveMentions('pc20-150', [{rowid: 1, speaker: 'James Cridland (recording)', body: 'I am James Cridland'}]), [])
})

test('mention tags override the automatic match in transcripts and counts', () => {
  const body = 'James Cridland met the Buzzsprout guy and Oscar'
  const times = [0, 100, 200, 300, 400, 500, 600, 700]
  const turns = [{rowid: 1, speaker: 'Adam Curry', body, times}, {rowid: 2, speaker: 'Dave Jones', body: 'Oscar Merry', times: [900, 1000]}]
  const tag = (startMs, endMs, speakerId) => ({startMs, endMs, speakerId})
  const read = (tags, episode = 'pc20-150') => resolveMentions(episode, turns, tags).map(m => [m.name, m.passage, ...m.spans])
  assert.deepEqual(read([]), [['James Cridland', 1, [0, 1]], ['Oscar Merry', 1, [7, 7]], ['Oscar Merry', 2, [0, 1]]])
  // A tag on part of a name replaces the whole match, and can name someone the rules can't find.
  assert.deepEqual(read([tag(100, 200, null), tag(300, 600, 'tom-rossi')]),
    [['Tom Rossi', 1, [3, 5]], ['Oscar Merry', 1, [7, 7]], ['Oscar Merry', 2, [0, 1]]])
  // The latest tag wins.
  assert.deepEqual(read([tag(700, 900, null), tag(700, 900, 'tom-rossi')]).slice(1), [['Tom Rossi', 1, [7, 7]], ['Oscar Merry', 2, [0, 1]]])
  // A guest's own episode still isn't an outside mention.
  assert.ok(!read([tag(300, 600, 'oscar-merry')], 'pc20-59').some(([name]) => name === 'Oscar Merry'))

  const page = blockMentions('pc20-150', [{key: 'adam-curry', paragraphs: [[
    {blockId: 'a', text: 'Hey James', wordStartsMs: [0, 100]}, {blockId: 'b', text: 'from Buzzsprout, Dave', wordStartsMs: [200, 300, 400]},
  ]]}], [tag(100, 200, 'tom-rossi'), tag(400, 500, null)])
  assert.deepEqual([...page].map(([id, words]) => [id, ...words]), [['a', [1, 'Tom Rossi']]])
})
