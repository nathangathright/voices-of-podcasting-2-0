import directory from '../data/guests.generated.json' with { type: 'json' }
import { matchExpression } from './searchAliases.ts'

export type SearchRow = { rowid: number; episode: string; speaker: string; marked: string; times: string }
export type SearchQuery = <T>(sql: string, values: (string | number)[]) => Promise<T[]>

const guestNames = new Set(directory.guests.map(g => g.displayName))

type MentionRow = Omit<SearchRow, 'marked'> & { body: string; words: string }

// Mark resolved words the way FTS highlight() does, leaving surrounding punctuation out.
function markMentions({ body, words, ...row }: MentionRow): SearchRow {
  const marked = body.split(' ')
  for (const span of words.split(',')) {
    const [first, last] = span.split('-').map(Number)
    marked[first] = marked[first].replace(/^([^\p{L}\p{N}]*)/u, '$1\x01')
    marked[last] = marked[last].replace(/([^\p{L}\p{N}]*)$/u, '\x02$1')
  }
  return { ...row, marked: marked.join(' ') }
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
  const terms = Array.from(q.matchAll(/"([^"]*)"?|([^"\s]+)/gu), m => ({ text: m[1] ?? m[2], quoted: m[1] !== undefined }))
    .filter(term => /[\p{L}\p{N}]/u.test(term.text))
  if (!terms.length) return invalid('Enter a word or phrase.')
  if (terms.length > 12) return invalid('Use up to 12 search terms.')
  const outside = params.get('mentions') === 'outside'
  const person = outside ? terms[0].text : undefined
  if (person && (q !== '"' + person + '"' || !guestNames.has(person))) {
    return invalid('Choose a recognized name.')
  }
  const pageSize = params.get('batch') === 'all' ? 200 : 20
  // Mentions are resolved from context when the index is built. CROSS JOIN reads that table first.
  const where = person
    ? 'FROM mentions CROSS JOIN passages ON passages.rowid = passage WHERE name = ? AND passage < ?'
    : 'FROM passages WHERE passages MATCH ? AND rowid < ?'
  const filter = speaker ? ' AND speaker IN (?, ?)' : ''
  const values = [person ?? matchExpression(terms), before,
    ...speaker ? [speaker, speaker + ' (recording)'] : []]
  const headers = { 'Cache-Control': 'public, max-age=60' }
  if (params.get('count') === '1') {
    const [row] = await query<{ count: number }>(`SELECT count(*) AS count ${where}${filter}`, values)
    return Response.json(row, { headers })
  }
  const limit = pageSize + 1
  const rows = person
    ? (await query<MentionRow>(`SELECT passage AS rowid, episode, speaker, body, times, words
        ${where}${filter} ORDER BY passage DESC LIMIT ${limit}`, values)).map(markMentions)
    : await query<SearchRow>(`SELECT rowid, episode, speaker, highlight(passages, 2, char(1), char(2)) AS marked, times
        ${where}${filter} ORDER BY rowid DESC LIMIT ${limit}`, values)
  const hits = rows.slice(0, pageSize).map(excerpt)
  return Response.json({ hits, next: rows.length > pageSize ? hits.at(-1)!.rowid : null },
    { headers })
}
