import { mentionMatch, personMention, type SearchRow } from './search.ts'
import type { DatabaseSync } from 'node:sqlite'

export type SpeakerMentions = { name: string; passages: number }

// Count the turns that mention each guest outside their credited episodes.
export function countMentions(db: DatabaseSync, names: string[]): SpeakerMentions[] {
  const turns = db.prepare(`SELECT rowid, episode, speaker, highlight(passages, 2, char(1), char(2)) AS marked, times
    FROM passages WHERE passages MATCH ?`)
  return names.map(name => {
    const rows = turns.all(mentionMatch(name)) as SearchRow[]
    return { name, passages: rows.filter(row => personMention(row, name)).length }
  }).filter(row => row.passages > 0)
}
