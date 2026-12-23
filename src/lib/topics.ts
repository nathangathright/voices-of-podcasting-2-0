import { topicMatch } from './topicMatch.ts'
import { mentionMatch, personMention, type SearchRow } from './search.ts'
import type { DatabaseSync } from 'node:sqlite'

// Each label doubles as an exact phrase in transcript search.
const topics = [
  'Advertising', 'AI', 'Alby', 'Analytics', 'Android', 'AntennaPod', 'Apple Podcasts',
  'Bitcoin', 'Blubrry', 'Boostagram', 'Buzzsprout', 'Chapters', 'ChatGPT', 'Copyright',
  'Cryptocurrency', 'Decentralization', 'Dynamic ad insertion', 'Fountain', 'Free speech',
  'Funding', 'GitHub', 'Google Podcasts', 'Hosting', 'iHeartRadio', 'iTunes', 'Libsyn',
  'Live Item', 'Live streaming', 'Metadata', 'Micropayments',
  'Monetization', 'Music', 'Namespace', 'Nostr', 'OP3', 'Open source', 'Overcast',
  'Patreon', 'Pocket Casts', 'Podcast Addict', 'Podcast Index', 'Podchaser', 'Podnews',
  'Podverse', 'Privacy', 'Remote Item', 'RSS', 'Satoshis', 'SoundCloud', 'Spotify',
  'Streaming sats', 'Subscriptions', 'Transcripts', 'TrueFans', 'Value for Value',
  'Video', 'Wavlake', 'WebSub', 'YouTube', 'Zap',
]

export type Topic = { name: string; passages: number; episodes: number }

export function buildTopics(db: DatabaseSync, names = topics): Topic[] {
  const count = db.prepare(`SELECT count(*) AS passages, count(DISTINCT episode) AS episodes
    FROM passages WHERE passages MATCH ?`)
  return names.map(name => {
    const row = count.get(topicMatch(name))!
    return { name, passages: Number(row.passages), episodes: Number(row.episodes) }
  }).filter(topic => topic.passages > 0)
}

export function buildPeople(db: DatabaseSync, names: string[], outside = false): Topic[] {
  const turns = db.prepare(`SELECT rowid, episode, speaker, highlight(passages, 2, char(1), char(2)) AS marked, times
    FROM passages WHERE passages MATCH ?`)
  return names.map(name => {
    const rows = turns.all(mentionMatch(name)) as SearchRow[]
    const mentions = rows.filter(row => personMention(row, name, outside))
    return { name, passages: mentions.length, episodes: new Set(mentions.map(row => row.episode)).size }
  }).filter(row => row.passages > 0)
}
