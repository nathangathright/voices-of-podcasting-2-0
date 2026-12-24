import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { buildPeople, buildTopics } from '../src/lib/topics.ts'
import { personMention, search } from '../src/lib/search.ts'
import directory from '../src/data/guests.generated.json' with { type: 'json' }
import entities from '../src/data/entities.json' with { type: 'json' }
import analysis from '../src/data/topics.generated.json' with { type: 'json' }

test('terms and entities link to the same matching turns counted in search', async () => {
  const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
  const names = Object.values(entities).flat()
  assert.equal(new Set(names).size, names.length)
  const rows = buildTopics(db, names)
  assert.equal(rows.length, names.length)
  for (const row of [...rows, ...buildTopics(db)]) {
    const params = new URLSearchParams({q: '"' + row.name + '"'})
    const response = await search(params, async (sql, values) => db.prepare(sql).all(...values))
    const { hits, next } = await response.json()
    assert.equal(hits.length, Math.min(row.passages, 20), row.name)
    assert.equal(Boolean(next), row.passages > 20)
    assert.ok(row.episodes > 0 && row.episodes <= row.passages)
  }
  db.close()
})

test('theme excerpts begin at their linked word in the corrected transcript', () => {
  const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
  const turns = db.prepare('SELECT times,body FROM passages WHERE rowid BETWEEN ? AND ? ORDER BY rowid')
  for (const theme of analysis.themes) {
    assert.ok(theme.episodes <= theme.passages)
    assert.equal(new Set(theme.examples.map(e => e.episode)).size, 3)
    for (const {episode, ms, excerpt} of theme.examples) {
      const first = Number(episode.split('-')[1]) * 100000
      const rows = turns.all(first, first + 99999)
      const index = rows.flatMap(row => row.times.split(',')).indexOf(String(ms))
      assert.ok(index >= 0, episode)
      assert.ok(rows.map(row => row.body).join(' ').split(' ').slice(index).join(' ').startsWith(excerpt.slice(0, -1)), episode)
    }
  }
  db.close()
})

test('person mention links and rankings agree across every page', async () => {
  const db = new DatabaseSync('.cache/search.sqlite', {readOnly: true})
  const people = buildPeople(db, entities.Person)
  const guests = buildPeople(db, directory.guests.map(g => g.displayName), true)
  assert.ok(guests.length > 0)
  for (const row of [...people, ...guests]) {
    const {name, passages, episodes} = row
    const outside = guests.includes(row)
    const credited = new Set(directory.episodes.filter(e => e.guests.some(g => g.displayName === name)).map(e => e.episodeId))
    const params = new URLSearchParams({q: '"' + name + '"', mentions: outside ? 'outside' : '1'})
    const ids = new Set()
    const shows = new Set()
    while (true) {
      const response = await search(params, async (sql, values) => db.prepare(sql).all(...values))
      const {hits, next} = await response.json()
      for (const hit of hits) {
        assert.notEqual(hit.speaker.replace(/ \(recording\)$/, ''), name)
        if (outside) assert.ok(!credited.has(hit.episode), name + ' appeared in ' + hit.episode)
        assert.ok(!ids.has(hit.rowid))
        ids.add(hit.rowid)
        shows.add(hit.episode)
      }
      if (!next) break
      params.set('before', next)
    }
    assert.equal(ids.size, passages, name)
    assert.equal(shows.size, episodes, name)
  }
  db.close()
})

test('introductions are credit-aware and preserve later mentions in the same turn', () => {
  const name = 'Sam Sethi'
  const match = '\x01Sam Sethi\x02'
  const row = { speaker: 'Adam Curry', episode: 'pc20-272', marked: 'Please welcome ' + match, times: '1709523,1709700,1710000,1710400' }
  assert.equal(personMention(row, name), null)
  assert.equal(personMention({...row, speaker: name + ' (recording)'}, name), null)
  assert.equal(personMention({...row, episode: 'pc20-280'}, name).marked, row.marked)
  const mixed = row.marked + '. Last week ' + match + ' interviewed me.'
  assert.equal(personMention({...row, marked: mixed}, name).marked, mixed.replace(match, name))
})

test('Oscar aliases match in outside mentions and skip unrelated uses and appearances', () => {
  const mention = (marked, episode = 'pc20-50') => personMention(
    {speaker: 'Adam Curry', episode, marked, times: '0'}, 'Oscar Merry', true)
  const oscar = '\x01Oscar\x02'
  for (const text of [oscar, oscar + ' Mary', oscar + ' Marry', '\x01Oskar\x02 from Fountain']) {
    assert.ok(mention(text))
  }
  for (const episode of ['pc20-59', 'pc20-84', 'pc20-186', 'pc20-221']) assert.equal(mention(oscar, episode), null)
  assert.equal(mention('Which one won the ' + oscar + '?'), null)
  assert.equal(mention(oscar + ' whiskey November'), null)
  assert.equal(mention('per ' + oscar + '. Then ' + oscar + ' from Fountain').marked, 'per Oscar. Then ' + oscar + ' from Fountain')
})

for (const [name, aliases, extra] of [
  ['Google', ['Chrome', 'Gmail', 'Google Reader', 'Android', 'Gemini'], []],
  ['Apple', ['Mac', 'Macintosh', 'Apple Pay', 'App Store', 'Safari'], []],
  ['Amazon', ['AWS'], []],
  ['PayPal', ['Venmo'], []],
  ['Podverse', ['Pod Verse'], []],
  ['Pocket Casts', ['Pocket Cast', 'PocketCasts'], []],
  ['TikTok', ['Tik Tok', 'Tick Tock'], []],
  ['United States', ['America'], []],
  ['Alabama', ['Birmingham'], []],
  ['Florida', ['Miami'], []],
  ['Netherlands', ['Holland', 'Amsterdam'], ['the Netherlands', '"The Netherlands"']],
]) {
  const names = [name, ...aliases]
  test(`${names.join(', ')} share one ranking and count each turn once`, async () => {
    assert.deepEqual(Object.values(entities).flat().filter(n => names.includes(n)), [name])
    const db = new DatabaseSync('.cache/search.sqlite', { readOnly: true })
    try {
      const expected = db.prepare(`SELECT count(*) AS passages, count(DISTINCT episode) AS episodes
        FROM passages WHERE passages MATCH ?`).get(names.map(n => `"${n}"`).join(' OR '))
      assert.deepEqual(buildTopics(db, [name]), [{ name, ...expected }])
      for (const q of [...names.flatMap(n => [n.toLowerCase(), `"${n}"`]), ...extra]) {
        const response = await search(new URLSearchParams({ q, count: '1' }), async (sql, args) => db.prepare(sql).all(...args))
        assert.equal((await response.json()).count, expected.passages, q)
      }
    } finally {
      db.close()
    }
  })
}

test('merged search terms share the same counts as their canonical query', async () => {
  const db = new DatabaseSync('.cache/search.sqlite', { readOnly: true })
  try {
    for (const [name, aliases, terms] of [
      ['Wallets and the Lightning Network', ['Lightning Network'], ['Lightning Network']],
      ['Bitcoin and digital currencies', ['Bitcoin'], ['Bitcoin']],
      ['Podping', ['Podping and feed updates', 'Pod Ping', 'Feed updates'],
        ['Podping', 'Podpings', 'Pod ping', 'Pod pings', 'Feed update', 'Feed updates']],
      ['Fediverse', ['Mastodon', 'Podcast Index social network', 'podcastindex.social'],
        ['Fediverse', 'Mastodon', 'ActivityPub', 'Activity Pub', 'Podcast Index social',
          'Podcastindex social', 'Podcast Index dot social', 'Podcastindex dot social']],
      ['Texas', ['Houston', 'Dallas', 'Austin'], ['Texas', 'Fredericksburg', 'Houston', 'Dallas', 'Austin']],
      ['Boostagrams', ['Super Chat'], ['Boostagram', 'Boostagrams', 'Super Chat', 'Super Chats', 'Superchat', 'Superchats']],
    ]) {
      for (const alias of aliases) assert.ok(!Object.values(entities).flat().includes(alias))
      const expected = db.prepare('SELECT count(*) AS n FROM passages WHERE passages MATCH ?')
        .get(terms.map(term => `"${term}"`).join(' OR ')).n
      for (const q of [name, ...aliases.flatMap(alias => [alias.toLowerCase(), `"${alias}"`])]) {
        const response = await search(new URLSearchParams({ q, count: '1' }), async (sql, args) => db.prepare(sql).all(...args))
        assert.equal((await response.json()).count, expected, q)
      }
    }
  } finally {
    db.close()
  }
})

test('grouped topics skip lookalike phrases', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE VIRTUAL TABLE passages USING fts5(episode, speaker, body, times)')
    const insert = db.prepare("INSERT INTO passages VALUES (?, 'Dave', ?, '')")
    for (const [name, queries, matches, skipped] of [
      ['New York', ['Brooklyn'], ['a New York banker', 'back in Brooklyn'], ['the New York Times', 'the New York time when they left']],
      ['Microsoft', ['Windows', 'Excel'], ['Microsoft', 'Windows', 'an Excel spreadsheet'], ['we can really excel at this']],
      ['TrueFans', ['True Fans'], ['TrueFans', 'coming in from true fans'], ['the book 1000 true fans']],
      ['Meta', ['Facebook', 'Instagram', 'WhatsApp'], ['Facebook', 'Instagram', 'WhatsApp', 'Google and Meta'],
        ['that is so meta', 'the meta boost', 'a meta tag']],
    ]) {
      db.exec('DELETE FROM passages')
      for (const text of [...matches, ...skipped]) insert.run('a', text)
      for (const query of queries) assert.ok(!Object.values(entities).flat().includes(query))
      for (const q of [name, ...queries]) {
        const response = await search(new URLSearchParams({ q: `"${q}"` }), async (sql, args) => db.prepare(sql).all(...args))
        const { hits } = await response.json()
        assert.deepEqual(hits.map(hit => hit.parts.join('')).sort(), [...matches].sort(), q)
      }
    }
  } finally {
    db.close()
  }
})

test('Linux combines distro names and Omarchy variants without double counting', async () => {
  assert.ok(entities.Product.includes('Linux') && !entities.Product.includes('Ubuntu'))
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE VIRTUAL TABLE passages USING fts5(episode, speaker, body, times)')
    const insert = db.prepare("INSERT INTO passages VALUES (?, 'Dave', ?, '')")
    insert.run('a', 'Ubuntu and Debian on Linux')
    insert.run('a', 'Omarchi or Omarchy')
    insert.run('b', 'Oh Marchy')
    insert.run('b', 'NixOS and Fedora')
    insert.run('c', 'Perth Mint and arch wizard')
    assert.deepEqual(buildTopics(db, ['Linux']), [{ name: 'Linux', episodes: 2, passages: 4 }])
    for (const q of ['Linux', 'Ubuntu', 'omarchy', '"Omarchi"', 'Arch Linux', 'Linux Mint', 'Pop!_OS']) {
      const response = await search(new URLSearchParams({ q, count: '1' }), async (sql, args) => db.prepare(sql).all(...args))
      assert.equal((await response.json()).count, 4, q)
    }
  } finally {
    db.close()
  }
})
