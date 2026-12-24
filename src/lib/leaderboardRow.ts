import type { LeaderboardRow } from '../components/react/types'
import type { SpeakerMentions } from './mentions'

export type LeaderboardSortKey =
  | 'displayName' | 'episodesAppeared' | 'minutesSpoken' | 'wordsSpoken' | 'wpm' | 'mentions'

const mentions: SpeakerMentions[] = import.meta.env.SPEAKER_MENTIONS
const mentionsByName = new Map(mentions.map(row => [row.name, row.passages]))

/** Null for hosts: mentions only count episodes a speaker isn't in. */
export function mentionCount(speaker: LeaderboardRow) {
  if (speaker.roleBucket === 'host') return null
  return mentionsByName.get(speaker.displayName) ?? 0
}

export function speakerPath(speaker: LeaderboardRow) {
  return `/search/?q=${encodeURIComponent(speaker.displayName)}`
}
