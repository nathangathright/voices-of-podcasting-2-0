import rules from '../data/term-rules.json' with { type: 'json' }

const normal = (text: string) => text.toLowerCase().replaceAll('’', "'").trim()

// Spellings the transcripts used before correction, and names typed as one word, mapped to the corrected spelling.
const aliases = new Map<string, Set<string>>()
for (const [term, { heard = [] }] of Object.entries({ ...rules.people, ...rules.terms } as Record<string, { heard?: string[] }>)) {
  for (const text of [...heard, term.replaceAll(' ', '')]) {
    const key = normal(text)
    if (key !== normal(term)) aliases.set(key, (aliases.get(key) ?? new Set()).add(term))
  }
}
const longest = Math.max(...[...aliases.keys()].map(key => key.split(' ').length))

export type Term = { text: string; quoted: boolean }

/** An FTS5 expression matching every term as typed, or the corrected spelling of a name typed another way. */
export function matchExpression(terms: Term[]): string {
  const quote = (text: string) => '"' + text + '"'
  const parts: string[] = []
  for (let i = 0; i < terms.length;) {
    let count = 1
    let found: Set<string> | undefined
    // Unquoted names span several terms, so try the longest run first.
    for (let n = terms[i].quoted ? 1 : longest; n > 0 && !found; n--) {
      const run = terms.slice(i, i + n)
      if (run.length < n || n > 1 && run.some(term => term.quoted)) continue
      found = aliases.get(normal(run.map(term => term.text).join(' ')))
      if (found) count = n
    }
    const typed = terms.slice(i, i + count).map(term => quote(term.text)).join(' AND ')
    parts.push(found ? `((${typed}) OR ${[...found].map(quote).join(' OR ')})` : typed)
    i += count
  }
  return parts.join(' AND ')
}
