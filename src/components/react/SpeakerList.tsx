import { ChevronDown } from 'lucide-react'
import directory from '../../data/guests.generated.json'
import { formatCompactWords, formatEpisodes, formatSpeakingTime } from '../../lib/social'
import { mentionCount, speakerPath, type LeaderboardSortKey } from '../../lib/leaderboardRow'
import { SpeakerAvatar } from './SpeakerAvatar'
import type { LeaderboardRow } from './types'

const sortLabels: Record<LeaderboardSortKey, string> = {
  minutesSpoken: 'Time',
  episodesAppeared: 'Appearances',
  wordsSpoken: 'Words',
  wpm: 'Words per minute',
  mentions: 'Mentions',
  displayName: 'Name',
}

function stats(speaker: LeaderboardRow, sortKey: LeaderboardSortKey) {
  const scored = speaker.episodesAppeared > speaker.unscored
  const time = scored ? formatSpeakingTime(speaker.minutesSpoken) : '—'
  const episodes = formatEpisodes(speaker.episodesAppeared)
  const detail = speaker.episodesAppeared === directory.episodes.length ? 'Every episode' : episodes
  switch (sortKey) {
    case 'episodesAppeared': return [episodes, time]
    case 'wordsSpoken': return [scored ? formatCompactWords(speaker.wordsSpoken) + ' words' : '—', detail]
    case 'wpm': return [speaker.wpm === null ? '—' : speaker.wpm + ' WPM', detail]
    case 'mentions': {
      const count = mentionCount(speaker)
      return [count === null ? '—' : `${count} ${count === 1 ? 'mention' : 'mentions'}`, detail]
    }
    default: return [time, detail]
  }
}

/** The phone version of the leaderboard table. */
export function SpeakerList({ speakers, sortKey, onSort }: {
  speakers: LeaderboardRow[]
  sortKey: LeaderboardSortKey
  onSort: (key: LeaderboardSortKey) => void
}) {
  return (
    <div className="sm:hidden">
      <div className="flex items-center justify-between border-b border-zinc-950/10 px-4 text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">
        <span>{speakers.length} speakers</span>
        <label className="relative -mr-2 flex h-11 items-center gap-1 rounded-lg px-2 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-blue-500">
          Sort by <span className="font-medium text-zinc-950 dark:text-white">{sortLabels[sortKey]}</span>
          <ChevronDown aria-hidden="true" className="size-4" {...{ 'skullet-ignore': '' }} />
          {/* The native menu needs 16px text to stop iOS zooming in. */}
          <select {...{ 'skullet-ignore': '' }} aria-label="Sort by" value={sortKey} className="absolute inset-0 cursor-pointer text-base opacity-0"
            onChange={event => onSort(event.target.value as LeaderboardSortKey)}>
            {Object.entries(sortLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <ul className="divide-y divide-zinc-950/10 dark:divide-white/10">
        {speakers.map(speaker => {
          const [value, detail] = stats(speaker, sortKey)
          return (
            <li key={speaker.speakerId}>
              <a href={speakerPath(speaker)} className="tap-tint flex items-center gap-3 px-4 py-3">
                <SpeakerAvatar speaker={speaker} size="list" />
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3 text-[0.9375rem]/5 text-zinc-950 dark:text-white">
                    <span className="truncate font-semibold">{speaker.displayName}</span>
                    <span className="shrink-0 font-medium tabular-nums">{value}</span>
                  </span>
                  <span className="flex justify-between gap-3 text-[0.8125rem]/5 text-zinc-500 dark:text-zinc-400">
                    <span className="truncate">{speaker.title}</span>
                    <span className="shrink-0 tabular-nums">{detail}</span>
                  </span>
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
