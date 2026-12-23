import directory from '../data/guests.generated.json'
import analysis from '../data/topics.generated.json'
import { topicKey } from './topicMatch'
import type { Topic } from './topics'

const outsideMentions: Topic[] = import.meta.env.SPEAKER_MENTIONS
export const speakerMentions = new Map(outsideMentions.map(row => [row.name, row]))

const topics: Topic[] = import.meta.env.TOPICS
const entities: (Topic & { kind: string })[] = import.meta.env.ENTITIES

const themes = analysis.themes.map(theme => ({ ...theme, kind: 'Theme' }))
const speakers = new Set(directory.speakers.map(speaker => speaker.displayName.toLowerCase()))
type TopicRow = Topic & { kind: string; examples?: (typeof themes)[number]['examples'] }
const rows = new Map<string, TopicRow>()
for (const theme of themes) rows.set(theme.name.toLowerCase(), theme)
for (const entity of entities) {
  const key = entity.name.toLowerCase()
  if (entity.kind === 'Person' && speakers.has(key)) continue
  rows.set(key, entity)
}
export const topicRows = [...rows.values()]

// Later entries replace broader matches with exact counts and entity artwork.
const byName = new Map<string, Topic & { kind: string }>()
for (const theme of themes) byName.set(theme.name.toLowerCase(), theme)
for (const topic of topics) byName.set(topic.name.toLowerCase(), { ...topic, kind: 'Topic' })
for (const entity of entities) byName.set(entity.name.toLowerCase(), entity)

export function findRanking(name: string) {
  return byName.get(topicKey(name))
}
