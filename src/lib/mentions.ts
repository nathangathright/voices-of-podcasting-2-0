import type { DatabaseSync } from 'node:sqlite'

export type SpeakerMentions = { name: string; passages: number }

// Count the turns that mention each guest outside their credited episodes.
export function countMentions(db: DatabaseSync): SpeakerMentions[] {
  return db.prepare('SELECT name, count(*) AS passages FROM mentions GROUP BY name').all() as SpeakerMentions[]
}
