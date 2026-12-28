import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { readEpisodeVtt } from '../src/lib/episodeVtt.ts'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'
import directory from '../src/data/guests.generated.json' with { type: 'json' }

const schema = 'CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(episode UNINDEXED, speaker UNINDEXED, body, times UNINDEXED)'
const revisions = 'CREATE TABLE IF NOT EXISTS revisions (episode TEXT PRIMARY KEY, hash TEXT)'
const range = 100000
// Bump this when the same transcript should produce different rows.
const version = 1
mkdirSync('.cache', { recursive: true })
const db = new DatabaseSync('.cache/search.sqlite')
db.exec(schema)
db.exec(revisions)
const revision = db.prepare('SELECT hash FROM revisions WHERE episode=?')
const save = db.prepare('INSERT OR REPLACE INTO revisions VALUES (?,?)')
const insert = db.prepare('INSERT INTO passages(rowid,episode,speaker,body,times) VALUES (?,?,?,?,?)')
const remove = db.prepare('DELETE FROM passages WHERE rowid BETWEEN ? AND ?')
const { episodes } = directory
let updated = 0
db.exec('BEGIN')
for (const {episodeId, episodeNumber} of episodes) {
  const text = await readEpisodeVtt(episodeId)
  const hash = createHash('sha256').update(version + '\n' + text).digest('hex')
  if (revision.get(episodeId)?.hash === hash) continue
  const first = episodeNumber * range
  remove.run(first, first + range - 1)
  // Join adjacent cues so quoted phrases can span caption boundaries.
  let turn
  let id = first
  function flush() {
    if (!turn) return
    if (id >= first + range) throw Error('Too many turns in ' + episodeId)
    insert.run(id++, episodeId, turn.speaker, turn.text.join(' '), turn.times.join(','))
  }
  for (const block of parseEnrichedVtt(text)) {
    if (turn?.speaker !== block.sourceSpeakerKey) {
      flush()
      turn = { speaker: block.sourceSpeakerKey, text: [], times: [] }
    }
    turn.text.push(block.text)
    turn.times.push(...block.wordStartsMs)
  }
  flush()
  save.run(episodeId, hash)
  updated++
}
for (const {episode} of db.prepare('SELECT episode FROM revisions').all()) {
  if (episodes.some(e => e.episodeId === episode)) continue
  db.prepare('DELETE FROM passages WHERE episode=?').run(episode)
  db.prepare('DELETE FROM revisions WHERE episode=?').run(episode)
}
db.exec('COMMIT')
console.log('Updated', updated, 'episodes.', db.prepare('SELECT count(*) AS passages FROM passages').get())
if (process.argv.includes('--sync')) sync()
db.close()

function d1(...args) {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', 'voices-of-podcasting-search', '--remote', '--yes', ...args],
    { encoding: 'utf8', maxBuffer: 2 ** 26, stdio: ['ignore', 'pipe', 'inherit'] })
}

// Replace only the episodes whose revision differs from production.
function sync() {
  const rows = JSON.parse(d1('--json', '--command', revisions + '; SELECT episode, hash FROM revisions')).at(-1).results
  const remote = new Map(rows.map(r => [r.episode, r.hash]))
  const local = new Map(db.prepare('SELECT episode, hash FROM revisions').all().map(r => [r.episode, r.hash]))
  const changed = episodes.filter(e => remote.get(e.episodeId) !== local.get(e.episodeId))
  const removed = [...remote.keys()].filter(id => !local.has(id))
  if (!changed.length && !removed.length) return console.log('Production search is up to date.')

  const file = '.cache/search.sql'
  const fd = openSync(file, 'w')
  const quote = value => "'" + value.replaceAll("'", "''") + "'"
  writeSync(fd, schema + ';\n')
  for (const id of removed) {
    writeSync(fd, `DELETE FROM passages WHERE episode=${quote(id)};\nDELETE FROM revisions WHERE episode=${quote(id)};\n`)
  }
  for (const {episodeId, episodeNumber} of changed) {
    const first = episodeNumber * range
    const where = ` WHERE rowid BETWEEN ${first} AND ${first + range - 1}`
    writeSync(fd, 'DELETE FROM passages' + where + ';\n')
    // Keep each statement below D1's 100 KB SQL limit.
    let batch = ''
    let bytes = 0
    const flush = () => {
      if (batch) writeSync(fd, 'INSERT INTO passages(rowid,episode,speaker,body,times) VALUES ' + batch + ';\n')
      batch = ''
      bytes = 0
    }
    for (const {tuple} of db.prepare(`SELECT printf('(%d,%Q,%Q,%Q,%Q)',rowid,episode,speaker,body,times) AS tuple FROM passages${where}`).iterate()) {
      const size = Buffer.byteLength(tuple) + 1
      if (size > 95000) throw Error('Turn exceeds the D1 statement limit')
      if (bytes + size > 95000) flush()
      bytes += size
      batch += (batch ? ',' : '') + tuple
    }
    flush()
    writeSync(fd, `INSERT OR REPLACE INTO revisions VALUES (${quote(episodeId)},${quote(local.get(episodeId))});\n`)
  }
  closeSync(fd)
  // D1 rolls the whole file back if any statement fails.
  d1('--file=' + file)
  console.log('Updated production search:', [...changed.map(e => e.episodeId), ...removed].join(', '))
}
