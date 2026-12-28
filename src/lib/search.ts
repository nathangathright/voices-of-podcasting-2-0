import directory from '../data/guests.generated.json' with { type: 'json' }

export type SearchRow = { rowid: number; episode: string; speaker: string; marked: string; times: string }
export type SearchQuery = <T>(sql: string, values: (string | number)[]) => Promise<T[]>

// Only expand names for curated mention links. Ordinary searches stay literal.
const aliases = new Map([
  ['Oscar Merry', '"Oscar" OR "Oskar"'],
  ['Dovydas Joksas', '"Dovydas"'],
])
export function mentionMatch(name: string) {
  return aliases.get(name) ?? '"' + name.replaceAll('"', '""') + '"'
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

const guestNames = new Set(directory.guests.map(g => g.displayName))
const guests = new Map(directory.episodes.map(e => [e.episodeId, new Set(e.guests.map(g => g.displayName))]))

// Skip a guest's own turns and the episodes where they are credited.
export function personMention(row: SearchRow, name: string): SearchRow | null {
  if (row.speaker.replace(/ \(recording\)$/, '') === name) return null
  if (guests.get(row.episode)?.has(name)) return null
  return name === 'Oscar Merry' ? oscarMention(row) : row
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
  const outside = params.get('mentions') === 'outside'
  const person = outside ? terms[0] : undefined
  if (person && (q !== '"' + person + '"' || !guestNames.has(person))) {
    return invalid('Choose a recognized name.')
  }
  const pageSize = params.get('batch') === 'all' ? 200 : 20
  const match = person ? mentionMatch(person)
    : terms.map(term => '"' + term + '"').join(' AND ')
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
      const hit = person ? personMention(row, person) : row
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
