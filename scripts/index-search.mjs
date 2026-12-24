import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { readEpisodeVtt } from '../src/lib/episodeVtt.ts'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'
import directory from '../src/data/guests.generated.json' with { type: 'json' }

const schema = 'CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(episode UNINDEXED, speaker UNINDEXED, body, times UNINDEXED)'
const range = 100000
mkdirSync('.cache', { recursive: true })
const db = new DatabaseSync('.cache/search.sqlite')
db.exec(schema)
db.exec('CREATE TABLE IF NOT EXISTS revisions (episode TEXT PRIMARY KEY, hash TEXT)')
const revision = db.prepare('SELECT hash FROM revisions WHERE episode=?')
const save = db.prepare('INSERT OR REPLACE INTO revisions VALUES (?,?)')
const insert = db.prepare('INSERT INTO passages(rowid,episode,speaker,body,times) VALUES (?,?,?,?,?)')
const remove = db.prepare('DELETE FROM passages WHERE rowid BETWEEN ? AND ?')
const [mode, target] = process.argv.slice(2)
const episodes = directory.episodes.filter(e => !target || e.episodeId === target)
if (!episodes.length) throw Error('Unknown episode')
let updated = 0
db.exec('BEGIN')
for (const {episodeId, episodeNumber} of episodes) {
  const text = await readEpisodeVtt(episodeId)
  const hash = createHash('sha256').update(text).digest('hex')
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
if (!target) {
  for (const {episode} of db.prepare('SELECT episode FROM revisions').all()) {
    if (episodes.some(e => e.episodeId === episode)) continue
    db.prepare('DELETE FROM passages WHERE episode=?').run(episode)
    db.prepare('DELETE FROM revisions WHERE episode=?').run(episode)
  }
}
db.exec('COMMIT')
console.log('Updated', updated, 'episodes.', db.prepare('SELECT count(*) AS passages FROM passages').get())
if (mode === '--sql') {
  const fd = openSync('.cache/search.sql', 'w')
  const first = episodes[0].episodeNumber * range
  const where = target ? ' WHERE rowid BETWEEN ' + first + ' AND ' + (first + range - 1) : ''
  writeSync(fd, schema + ';\nDELETE FROM passages' + where + ';\n')
  // Keep each statement below D1's 100 KB SQL limit.
  let batch = ''
  let bytes = 0
  function flush() {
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
  closeSync(fd)
}
db.close()
