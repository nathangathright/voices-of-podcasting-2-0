import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { countMentions } from '../src/lib/mentions.ts'
import { personMention, search } from '../src/lib/search.ts'
import directory from '../src/data/guests.generated.json' with { type: 'json' }

test('guest mention links and leaderboard counts agree across every page', async () => {
  const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
  const guests = countMentions(db, directory.guests.map(g => g.displayName))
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
        ids.add(hit.rowid)
      }
      if (!next) break
      params.set('before', next)
    }
    assert.equal(ids.size, passages, name)
  }
  db.close()
})

test('Dovydas is counted by first name outside his own episodes', () => {
  const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
  const [{passages}] = countMentions(db, ['Dovydas Joksas'])
  const credited = directory.episodes.filter(e => e.guests.some(g => g.displayName === 'Dovydas Joksas')).map(e => e.episodeId)
  const rows = db.prepare(`SELECT episode, speaker FROM passages WHERE passages MATCH '"Dovydas"'`).all()
  assert.ok(passages > 0)
  assert.equal(passages, rows.filter(r => !credited.includes(r.episode) && !r.speaker.startsWith('Dovydas Joksas')).length)
  db.close()
})

test('Oscar aliases match in outside mentions and skip unrelated uses and appearances', () => {
  const mention = (marked, episode = 'pc20-50') => personMention(
    {speaker: 'Adam Curry', episode, marked, times: '0'}, 'Oscar Merry')
  const oscar = '\x01Oscar\x02'
  for (const text of [oscar, oscar + ' Mary', oscar + ' Marry', '\x01Oskar\x02 from Fountain']) {
    assert.ok(mention(text))
  }
  for (const episode of ['pc20-59', 'pc20-84', 'pc20-186', 'pc20-221']) assert.equal(mention(oscar, episode), null)
  assert.equal(mention('Which one won the ' + oscar + '?'), null)
  assert.equal(mention(oscar + ' whiskey November'), null)
  assert.equal(mention('per ' + oscar + '. Then ' + oscar + ' from Fountain').marked, 'per Oscar. Then ' + oscar + ' from Fountain')
})
