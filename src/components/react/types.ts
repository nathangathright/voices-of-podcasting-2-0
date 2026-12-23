import type { SocialLink } from '../../lib/social'

export interface SpeakerDirectoryEntry {
  speakerId: string
  displayName: string
  roleBucket: string
  avatarUrl?: string | null
  primaryProfileUrl?: string | null
  socialLinks: SocialLink[]
}

export interface EpisodeGuest {
  speakerId: string
  displayName: string
  avatarUrl?: string | null
  profileUrl?: string | null
  socialLinks: SocialLink[]
  minutesSpoken: number
  wordsSpoken: number
  reviewStatus?: string
}

export interface EpisodeIndexRow {
  episodeId: string
  episodeNumber: number
  title: string
  pagePath: string
  publishedAt?: string | null
  episodeUrl?: string | null
  durationSeconds?: number | null
  transcriptMinutes?: number | null
  transcriptWords: number
  guestCount: number
  guests: EpisodeGuest[]
}

export type SearchSpeaker = Pick<SpeakerDirectoryEntry, 'speakerId' | 'displayName' | 'avatarUrl' | 'roleBucket'>

export type LeaderboardRow = SpeakerDirectoryEntry & {
  lastHeard: number
  minutesSpoken: number
  wordsSpoken: number
  wpm: number | null
  episodesAppeared: number
  unscored: number
}
