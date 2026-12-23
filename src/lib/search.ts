import { groupedTopicMatch } from './topicMatch.ts'
import directory from '../data/guests.generated.json' with { type: 'json' }
import entities from '../data/entities.json' with { type: 'json' }

export type SearchRow = { rowid: number; episode: string; speaker: string; marked: string; times: string }
export type SearchQuery = <T>(sql: string, values: (string | number)[]) => Promise<T[]>

// Only expand names for curated mention links. Ordinary searches stay literal.
export function mentionMatch(name: string) {
  return name === 'Oscar Merry' ? '"Oscar" OR "Oskar"' : '"' + name.replaceAll('"', '""') + '"'
}

function oscarMention(row: SearchRow) {
  const marked = row.marked.replace(/\x01([^\x02]+)\x02/g, (match, text, offset) => {
    const before = row.marked.slice(0, offset)
    const after = row.marked.slice(offset + match.length)
    // Film awards, phonetic spelling of OWN, and apparent Nostr transcription errors.
    if (/\b(?:won the|per|bitcoin and)\s+$/i.test(before) ||
        /^\s+(?:2025 award|win\b|whiskey november|spec\b)/i.test(after)) return text
    return match
  })
  return marked.includes('\x01') ? { ...row, marked } : null
}

const hosts = new Set(directory.speakers.filter(s => s.roleBucket === 'host').map(s => s.displayName))
const guestNames = new Set(directory.guests.map(g => g.displayName))
const guests = new Map(directory.episodes.map(e => [e.episodeId, new Set(e.guests.map(g => g.displayName))]))

// Examine each highlighted occurrence so a later, substantive mention in
// the same turn can still be counted and linked at the right word.
export function personMention(row: SearchRow, name: string, outside = false): SearchRow | null {
  if (row.speaker.replace(/ \(recording\)$/, '') === name) return null
  if (!hosts.has(name) && !guests.get(row.episode)?.has(name)) {
    return outside && name === 'Oscar Merry' ? oscarMention(row) : row
  }
  if (outside) return null
  const marked = row.marked.replace(/\x01([^\x02]+)\x02/g, (match, text, offset) => {
    const before = row.marked.slice(Math.max(0, offset - 150), offset).split('\x02').at(-1)!
    const after = row.marked.slice(offset + match.length, offset + match.length + 65)
    const introduction = /\b(?:say hello to|please welcome|joining us|our guest|ladies and gentlemen|friend on the other end|welcome (?:back|to the board(?:room)?|in)|happy to have|i give you|with me today|let me introduce|allow me to introduce|the one and only)\b/i.test(before)
      || /\b(?:welcome|hello|hey|the honorable|young master|my friend and partner)[, ]+(?:mr\.? )?$/i.test(before)
      || /^[,!. ]+(?:everybody\b|welcome (?:to|back)\b|on the microphone\b|is here\b)/i.test(after)
    const opening = name === 'Dave Jones' && row.speaker === 'Adam Curry' &&
      Number.parseInt(row.times, 10) < 90000 &&
      /\b(?:mr\.?|pods? ?sage|the man who|in austin|dev from|you.re hearing|heavyweight champion|board meeting|episode \d+)\b/i.test(before)
    return introduction || opening ? text : match
  })
  return marked.includes('\x01') ? { ...row, marked } : null
}

function excerpt({ rowid, episode, speaker, marked, times }: SearchRow) {
  // FTS tokenizes punctuation, while the player timestamps space-delimited words.
  const first = marked.indexOf('\x01')
  const index = marked.slice(0, first).split(' ').length - 1
  const words = marked.split(' ')
  const start = Math.max(0, index - 10)
  const end = Math.max(index + 20, marked.slice(0, marked.indexOf('\x02')).split(' ').length)
  const text = (start ? '… ' : '') + words.slice(start, end).join(' ') + (end < words.length ? ' …' : '')
  return { rowid, episode, speaker, ms: Number(times.split(',')[index]), parts: text.split(/[\x01\x02]/) }
}

export type SearchPage = { hits: ReturnType<typeof excerpt>[]; next: number | null }

export async function search(params: URLSearchParams, query: SearchQuery): Promise<Response> {
  const q = (params.get('q') ?? '').trim().replace(/[“”]/g, '"')
  const speaker = params.get('speaker')?.trim()
  const before = Number(params.get('before') ?? Number.MAX_SAFE_INTEGER)
  const invalid = (error: string) => Response.json({ error }, { status: 400 })
  if (!Number.isSafeInteger(before) || before < 1 || (speaker?.length ?? 0) > 120 || q.includes('\0')) {
    return invalid('Invalid search parameters.')
  }
  if (q.length > 160) return invalid('Use up to 160 characters.')
  // Only pass quoted literals to MATCH. FTS operators are never user-supplied.
  const terms = Array.from(q.matchAll(/"([^"]*)"?|([^"\s]+)/gu), m => m[1] ?? m[2])
    .filter(term => /[\p{L}\p{N}]/u.test(term))
  if (!terms.length) return invalid('Enter a word or phrase.')
  if (terms.length > 12) return invalid('Use up to 12 search terms.')
  const mode = params.get('mentions')
  const outside = mode === 'outside'
  const person = outside || mode === '1' ? terms[0] : undefined
  if (person && (q !== '"' + person + '"' || !(outside ? guestNames.has(person) : entities.Person.includes(person)))) {
    return invalid('Choose a recognized name.')
  }
  const pageSize = params.get('batch') === 'all' ? 200 : 20
  const match = person ? mentionMatch(person)
    : groupedTopicMatch(terms.length === 1 ? terms[0] : q) ?? terms.map(term => '"' + term + '"').join(' AND ')
  const countOnly = params.get('count') === '1'
  const where = `FROM passages WHERE passages MATCH ? AND rowid < ?
    ${speaker ? 'AND speaker IN (?, ?)' : ''}
    ${person ? 'AND speaker NOT IN (?, ?)' : ''}`
  const filters = [speaker, person].flatMap(name => name ? [name, name + ' (recording)'] : [])
  const headers = { 'Cache-Control': 'public, max-age=60' }
  if (countOnly && !person) {
    const [row] = await query<{ count: number }>(`SELECT count(*) AS count ${where}`, [match, before, ...filters])
    return Response.json(row, { headers })
  }
  const rows: SearchRow[] = []
  let count = 0
  let cursor = before
  // Apply exclusions before pagination, including when a whole batch is introductions.
  const limit = person ? Math.max(60, pageSize + 1) : pageSize + 1
  do {
    const batch = await query<SearchRow>(`SELECT rowid, episode, speaker, highlight(passages, 2, char(1), char(2)) AS marked, times
      ${where} ORDER BY rowid DESC LIMIT ${limit}`, [match, cursor, ...filters])
    for (const row of batch) {
      const hit = person ? personMention(row, person, outside) : row
      if (!hit) continue
      if (countOnly) count++
      else rows.push(hit)
    }
    if (batch.length < limit) break
    cursor = batch.at(-1)!.rowid
  } while (countOnly || rows.length <= pageSize)
  if (countOnly) return Response.json({ count }, { headers })
  const hits = rows.slice(0, pageSize).map(excerpt)
  return Response.json({ hits, next: rows.length > pageSize ? hits.at(-1)!.rowid : null },
    { headers })
}
