import { SpeakerAvatar } from './SpeakerAvatar'
import { useState } from 'react'
import { SortButton } from './SortButton'
import { formatAppearances, formatCompactWords, formatSpeakingTime, formatWords } from '../../lib/social'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../catalyst/table'
import { speakerMentions } from '../../lib/rankings'
import type { LeaderboardRow } from './types'

const columns = [
  { key: 'displayName', label: 'Speaker' },
  { key: 'episodesAppeared', label: 'Appearances' },
  { key: 'minutesSpoken', label: 'Time' },
  { key: 'wordsSpoken', label: 'Words' },
  { key: 'wpm', label: 'WPM' },
  { key: 'mentions', label: 'Mentions' },
] as const

type LeaderboardSortKey = typeof columns[number]['key']
type SortDirection = 'asc' | 'desc'

function StatLabel({ children }: { children: string }) {
  return <span aria-hidden className="hidden text-xs font-normal text-zinc-500 sm:max-lg:block dark:text-zinc-400">{children}</span>
}

function speakerPath(speaker: LeaderboardRow) {
  return `/search/?q=${encodeURIComponent(speaker.displayName)}`
}

function mentionCount(speaker: LeaderboardRow) {
  return speakerMentions.get(speaker.displayName)?.passages ?? 0
}

export default function LeaderboardTable({ leaderboard }: { leaderboard: LeaderboardRow[] }) {
  const [sortKey, setSortKey] = useState<LeaderboardSortKey>('minutesSpoken')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const sortedSpeakers = [...leaderboard].sort((left, right) => {
    let comparison = 0

    switch (sortKey) {
      case 'displayName':
        comparison = left.displayName.localeCompare(right.displayName)
        break
      case 'mentions':
        comparison = mentionCount(left) - mentionCount(right)
        break
      case 'episodesAppeared':
        comparison = left.episodesAppeared - right.episodesAppeared
        break
      case 'minutesSpoken':
        comparison = left.minutesSpoken - right.minutesSpoken
        break
      case 'wpm':
        if (left.wpm === null || right.wpm === null) {
          return Number(left.wpm === null) - Number(right.wpm === null)
        }
        comparison = left.wpm - right.wpm
        break
      case 'wordsSpoken':
        comparison = left.wordsSpoken - right.wordsSpoken
        break
    }

    if (comparison === 0) {
      comparison = left.displayName.localeCompare(right.displayName)
    }

    return sortDirection === 'asc' ? comparison : -comparison
  })

  function toggleSort(nextKey: LeaderboardSortKey) {
    if (sortKey === nextKey) {
      setSortDirection((current) => (current === 'desc' ? 'asc' : 'desc'))
      return
    }

    setSortKey(nextKey)
    setSortDirection(nextKey === 'displayName' ? 'asc' : 'desc')
  }

  return (
    <section className="overflow-hidden lg:rounded-xl lg:ring-1 lg:ring-zinc-950/10 lg:dark:ring-white/10">
      <Table bleed className="leaderboard-table">
        <colgroup>
          <col />
          <col className="w-40" />
          <col className="w-36" />
          <col className="w-28" />
          <col className="w-24" />
          <col className="w-36" />
        </colgroup>
        <TableHead>
          <tr>
            {columns.map(({ key, label }) => (
              <TableHeader key={key}
                title={key === 'wpm' ? 'Words per minute' : undefined}
                aria-sort={sortKey === key ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                className={key === 'displayName' ? undefined : 'text-right text-zinc-700 dark:text-zinc-200'}
              >
                <SortButton
                  label={label}
                  isActive={sortKey === key}
                  direction={sortDirection}
                  onClick={() => toggleSort(key)}
                  align={key === 'displayName' ? 'left' : 'right'}
                />
              </TableHeader>
            ))}
          </tr>
        </TableHead>
        <TableBody>
          {sortedSpeakers.length > 0 ? (
            sortedSpeakers.map((speaker) => (
              <TableRow key={speaker.speakerId} className="linked-row tap-tint">
                <TableCell>
                  <div className="flex w-fit items-center gap-4 max-sm:contents sm:max-lg:gap-3">
                    <SpeakerAvatar speaker={speaker} size="leaderboard" />
                    <div className="max-sm:contents">
                      <a
                        href={speakerPath(speaker)}
                        className="block max-sm:basis-full sm:max-lg:text-base sm:max-lg:font-semibold whitespace-normal font-medium text-zinc-950 row-target dark:text-white"
                      >
                        {speaker.displayName}
                      </a>
                      {speaker.title && (
                        <div className="whitespace-normal text-xs text-zinc-500 max-sm:mb-1 max-sm:basis-full dark:text-zinc-400">
                          {speaker.title}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums text-zinc-950 dark:text-white">
                  <StatLabel>Appearances</StatLabel>
                  <span className="sm:hidden">{formatAppearances(speaker.episodesAppeared)}</span>
                  <span className="max-sm:hidden">{speaker.episodesAppeared}</span>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums text-zinc-950 dark:text-white">
                  <StatLabel>Time</StatLabel>
                  {speaker.unscored && speaker.unscored === speaker.episodesAppeared ? "—" : formatSpeakingTime(speaker.minutesSpoken)}
                </TableCell>
                <TableCell className="text-right font-medium text-zinc-950 dark:text-white">
                  <StatLabel>Words</StatLabel>
                  {speaker.unscored && speaker.unscored === speaker.episodesAppeared ? '—' : (
                    <a href={speakerPath(speaker)} tabIndex={-1} className="relative z-10" title={formatWords(speaker.wordsSpoken)}>
                      {formatCompactWords(speaker.wordsSpoken)}<span className="sm:hidden"> words</span>
                    </a>
                  )}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums text-zinc-950 dark:text-white">
                  <StatLabel>WPM</StatLabel>
                  {speaker.wpm ?? '—'}<span className="sm:hidden"> WPM</span>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums text-zinc-950 dark:text-white">
                  <StatLabel>Mentions</StatLabel>
                  {mentionCount(speaker)}<span className="sm:hidden"> {mentionCount(speaker) === 1 ? 'mention' : 'mentions'}</span>
                </TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={columns.length} className="px-6 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No speakers available.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </section>
  )
}
