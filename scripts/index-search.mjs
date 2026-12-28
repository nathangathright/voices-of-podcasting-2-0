import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { readEpisodeVtt } from '../src/lib/episodeVtt.ts'
import { parseEnrichedVtt, parseMentionTags } from '../src/lib/transcript.ts'
import { resolveMentions } from '../src/lib/resolveMentions.ts'
import directory from '../src/data/guests.generated.json' with { type: 'json' }

const schema = 'CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(episode UNINDEXED, speaker UNINDEXED, body, times UNINDEXED)'
const revisions = 'CREATE TABLE IF NOT EXISTS revisions (episode TEXT PRIMARY KEY, hash TEXT)'
const mentions = 'CREATE TABLE IF NOT EXISTS mentions (name TEXT, passage INTEGER, words TEXT, PRIMARY KEY (name, passage)) WITHOUT ROWID'
// The revisions row for the whole mentions table, stored beside the episode rows.
const mentionsKey = 'mentions'
const range = 100000
// Bump this when the same transcript should produce different rows.
const version = 1
mkdirSync('.cache', { recursive: true })
const db = new DatabaseSync('.cache/search.sqlite')
db.exec(schema)
db.exec(revisions)
db.exec(mentions)
const revision = db.prepare('SELECT hash FROM revisions WHERE episode=?')
const save = db.prepare('INSERT OR REPLACE INTO revisions VALUES (?,?)')
const insert = db.prepare('INSERT INTO passages(rowid,episode,speaker,body,times) VALUES (?,?,?,?,?)')
const remove = db.prepare('DELETE FROM passages WHERE rowid BETWEEN ? AND ?')
const { episodes } = directory
const tags = new Map()
let updated = 0
db.exec('BEGIN')
for (const {episodeId, episodeNumber} of episodes) {
  const text = await readEpisodeVtt(episodeId)
  tags.set(episodeId, parseMentionTags(text))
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
  if (episode === mentionsKey || episodes.some(e => e.episodeId === episode)) continue
  db.prepare('DELETE FROM passages WHERE episode=?').run(episode)
  db.prepare('DELETE FROM revisions WHERE episode=?').run(episode)
}
// Resolve every episode each time: it takes about a second, and the rules can change without the transcripts.
db.exec('DELETE FROM mentions')
const turns = db.prepare('SELECT rowid, speaker, body, times FROM passages WHERE rowid BETWEEN ? AND ? ORDER BY rowid')
const mention = db.prepare('INSERT INTO mentions VALUES (?,?,?)')
const mentionsHash = createHash('sha256')
for (const {episodeId, episodeNumber} of episodes) {
  const first = episodeNumber * range
  const rows = turns.all(first, first + range - 1).map(row => ({...row, times: row.times.split(',').map(Number)}))
  for (const {name, passage, spans} of resolveMentions(episodeId, rows, tags.get(episodeId))) {
    const row = [name, passage, spans.map(span => span.join('-')).join(',')]
    mention.run(...row)
    mentionsHash.update(row.join('\t') + '\n')
  }
}
save.run(mentionsKey, mentionsHash.digest('hex'))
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
  const mentionsChanged = remote.get(mentionsKey) !== local.get(mentionsKey)
  if (!changed.length && !removed.length && !mentionsChanged) return console.log('Production search is up to date.')

  const file = '.cache/search.sql'
  const fd = openSync(file, 'w')
  const quote = value => "'" + value.replaceAll("'", "''") + "'"
  // Keep each statement below D1's 100 KB SQL limit.
  const insertAll = (table, select) => {
    let batch = ''
    let bytes = 0
    const flush = () => {
      if (batch) writeSync(fd, `INSERT INTO ${table} VALUES ${batch};\n`)
      batch = ''
      bytes = 0
    }
    for (const {tuple} of db.prepare(select).iterate()) {
      const size = Buffer.byteLength(tuple) + 1
      if (size > 95000) throw Error('Row exceeds the D1 statement limit')
      if (bytes + size > 95000) flush()
      bytes += size
      batch += (batch ? ',' : '') + tuple
    }
    flush()
  }
  writeSync(fd, schema + ';\n')
  for (const id of removed) {
    writeSync(fd, `DELETE FROM passages WHERE episode=${quote(id)};\nDELETE FROM revisions WHERE episode=${quote(id)};\n`)
  }
  for (const {episodeId, episodeNumber} of changed) {
    const first = episodeNumber * range
    const where = ` WHERE rowid BETWEEN ${first} AND ${first + range - 1}`
    writeSync(fd, 'DELETE FROM passages' + where + ';\n')
    insertAll('passages(rowid,episode,speaker,body,times)',
      `SELECT printf('(%d,%Q,%Q,%Q,%Q)',rowid,episode,speaker,body,times) AS tuple FROM passages${where}`)
    writeSync(fd, `INSERT OR REPLACE INTO revisions VALUES (${quote(episodeId)},${quote(local.get(episodeId))});\n`)
  }
  if (mentionsChanged) {
    writeSync(fd, mentions + ';\nDELETE FROM mentions;\n')
    insertAll('mentions', "SELECT printf('(%Q,%d,%Q)',name,passage,words) AS tuple FROM mentions")
    writeSync(fd, `INSERT OR REPLACE INTO revisions VALUES (${quote(mentionsKey)},${quote(local.get(mentionsKey))});\n`)
  }
  closeSync(fd)
  // D1 rolls the whole file back if any statement fails.
  d1('--file=' + file)
  console.log('Updated production search:', [...changed.map(e => e.episodeId), ...removed, ...mentionsChanged ? ['mentions'] : []].join(', '))
}
