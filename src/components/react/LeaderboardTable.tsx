import { SpeakerAvatar } from './SpeakerAvatar'
import { useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import { formatCompactWords, formatLastHeard, formatSpeakingTime, formatWords } from '../../lib/social'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../catalyst/table'
import type { LeaderboardRow } from './types'

type LeaderboardSortKey = 'displayName' | 'minutesSpoken' | 'wordsSpoken' | 'wpm' | 'lastHeard'
type SortDirection = 'asc' | 'desc'

function StatLabel({ children }: { children: string }) {
  return <span aria-hidden className="hidden text-xs font-normal text-zinc-500 sm:max-lg:block dark:text-zinc-400">{children}</span>
}

function speakerPath(speaker: LeaderboardRow) {
  return `/episodes/?q=${encodeURIComponent(speaker.displayName)}`
}

function SortButton({
  label,
  isActive,
  direction,
  onClick,
  align = 'left',
}: {
  label: string
  isActive: boolean
  direction: SortDirection
  onClick: () => void
  align?: 'left' | 'right'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex w-full items-center gap-1.5 font-medium transition hover:text-zinc-950 dark:hover:text-white ${
        align === 'right' ? 'justify-end text-right' : 'justify-start text-left'
      }`}
    >
      <span>{label}</span>
      {isActive ? (
        <Icon
          icon={direction === 'desc' ? 'hugeicons:arrow-down-02' : 'hugeicons:arrow-up-02'}
          className="size-4"
        />
      ) : null}
    </button>
  )
}

const showLastHeard = import.meta.env.DEV
const dayMs = 86_400_000
const dateLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

export default function LeaderboardTable({ leaderboard, builtAt }: { leaderboard: LeaderboardRow[]; builtAt: number }) {
  const [today, setToday] = useState(Math.floor(builtAt / dayMs))
  useEffect(() => {
    if (!showLastHeard) return
    function refreshDay() {
      setToday(Math.floor(Date.now() / dayMs))
    }
    refreshDay()
    const timer = window.setInterval(refreshDay, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const [sortKey, setSortKey] = useState<LeaderboardSortKey>('minutesSpoken')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const sortedSpeakers = [...leaderboard].sort((left, right) => {
    let comparison = 0

    switch (sortKey) {
      case 'displayName':
        comparison = left.displayName.localeCompare(right.displayName)
        break
      case 'lastHeard':
        if (!left.lastHeard || !right.lastHeard) return Number(!left.lastHeard) - Number(!right.lastHeard)
        comparison = left.lastHeard - right.lastHeard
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
      {leaderboard.some((row) => row.unscored) && (
        <p className="px-4 pt-4 text-sm text-zinc-500 dark:text-zinc-400">Appearances include episodes awaiting speaker analysis. Time, words, and WPM exclude them.</p>
      )}
      <Table bleed className="leaderboard-table">
        <colgroup>
          <col />
          <col span={showLastHeard ? 4 : 3} className="w-36 min-w-36" />
        </colgroup>
        <TableHead>
          <tr>
            <TableHeader aria-sort={sortKey === 'displayName' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <SortButton
                label="Speaker"
                isActive={sortKey === 'displayName'}
                direction={sortDirection}
                onClick={() => toggleSort('displayName')}
              />
            </TableHeader>
            <TableHeader
              aria-sort={sortKey === 'minutesSpoken' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="Time"
                isActive={sortKey === 'minutesSpoken'}
                direction={sortDirection}
                onClick={() => toggleSort('minutesSpoken')}
                align="right"
              />
            </TableHeader>
            <TableHeader
              aria-sort={sortKey === 'wordsSpoken' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="Words"
                isActive={sortKey === 'wordsSpoken'}
                direction={sortDirection}
                onClick={() => toggleSort('wordsSpoken')}
                align="right"
              />
            </TableHeader>
            <TableHeader
              title="Words per minute"
              aria-sort={sortKey === 'wpm' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="WPM"
                isActive={sortKey === 'wpm'}
                direction={sortDirection}
                onClick={() => toggleSort('wpm')}
                align="right"
              />
            </TableHeader>
            {showLastHeard && (
              <TableHeader
                aria-sort={sortKey === 'lastHeard' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                className="text-right text-zinc-700 dark:text-zinc-200"
              >
                <SortButton
                  label="Last heard"
                  isActive={sortKey === 'lastHeard'}
                  direction={sortDirection}
                  onClick={() => toggleSort('lastHeard')}
                  align="right"
                />
              </TableHeader>
            )}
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
                        className="block max-sm:basis-full sm:max-lg:text-base sm:max-lg:font-semibold max-lg:whitespace-normal font-medium text-zinc-950 row-target dark:text-white"
                      >
                        {speaker.displayName}
                      </a>
                      <div className="lg:min-h-6 text-xs sm:max-lg:text-sm lg:leading-6 text-zinc-500 dark:text-zinc-400">
                        {speaker.episodesAppeared} {speaker.episodesAppeared === 1 ? 'episode' : 'episodes'}
                      </div>
                    </div>
                  </div>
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
                {showLastHeard && (
                  <TableCell className="text-right font-medium tabular-nums text-zinc-950 dark:text-white">
                    <StatLabel>Last heard</StatLabel>
                    {speaker.lastHeard ? (
                      <a href={speakerPath(speaker)} tabIndex={-1} className="relative z-10" title={dateLabel.format(speaker.lastHeard)}>
                        <time dateTime={new Date(speaker.lastHeard).toISOString()}>
                          {formatLastHeard(speaker.lastHeard, today)}<span className="sm:hidden"> ago</span>
                        </time>
                      </a>
                    ) : '—'}
                  </TableCell>
                )}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={showLastHeard ? 5 : 4} className="px-6 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No speakers available.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </section>
  )
}
