import { useState } from 'react'
import { Icon } from '@iconify/react'
import { getEpisodeDisplayTitle, getEpisodeFullTitle } from '../../lib/episode'
import { formatCompactWords, formatDate, formatDuration, formatWords } from '../../lib/social'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../catalyst/table'
import { AvatarStack } from './AvatarStack'
import { SpeakerCard } from './SpeakerCard'
import { TableSearch } from './TableSearch'
import type { EpisodeIndexRow, LeaderboardRow } from './types'
import { useQueryFilter } from './useQueryFilter'

type EpisodeSortKey = 'title' | 'guests' | 'publishedAt' | 'duration' | 'transcriptWords'
type SortDirection = 'asc' | 'desc'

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

export default function EpisodesTable({ episodes, speakers }: { episodes: EpisodeIndexRow[]; speakers: LeaderboardRow[] }) {
  const { query, deferredQuery, setQuery } = useQueryFilter('q')
  const [sortKey, setSortKey] = useState<EpisodeSortKey>('title')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const normalizedQuery = deferredQuery.toLowerCase().trim()

  const selectedSpeaker = speakers.find(speaker => speaker.displayName.toLowerCase() === normalizedQuery)
  const hosts = speakers.filter(speaker => speaker.roleBucket === 'host').map(speaker => speaker.displayName)
  const filteredEpisodes = episodes.filter((episode) => {
    if (selectedSpeaker) {
      return selectedSpeaker.roleBucket === 'host' ||
        episode.guests.some(guest => guest.speakerId === selectedSpeaker.speakerId)
    }
    const haystack = [
      episode.title,
      getEpisodeFullTitle(episode.episodeNumber, episode.title),
      String(episode.episodeNumber),
      ...hosts,
      ...episode.guests.flatMap((guest) => [guest.displayName, guest.speakerId]),
    ]
      .join(' ')
      .toLowerCase()

    return normalizedQuery.length === 0 || haystack.includes(normalizedQuery)
  })

  const sortedEpisodes = [...filteredEpisodes].sort((left, right) => {
    let comparison = 0

    switch (sortKey) {
      case 'title':
        comparison = left.episodeNumber - right.episodeNumber
        break
      case 'guests':
        comparison = left.guests.length - right.guests.length
        break
      case 'publishedAt':
        comparison = (left.publishedAt ? Date.parse(left.publishedAt) : 0) - (right.publishedAt ? Date.parse(right.publishedAt) : 0)
        break
      case 'duration':
        comparison =
          (left.durationSeconds ?? (left.transcriptMinutes ? left.transcriptMinutes * 60 : 0)) -
          (right.durationSeconds ?? (right.transcriptMinutes ? right.transcriptMinutes * 60 : 0))
        break
      case 'transcriptWords':
        comparison = left.transcriptWords - right.transcriptWords
        break
    }

    if (comparison === 0) {
      comparison = left.episodeNumber - right.episodeNumber
    }

    return sortDirection === 'asc' ? comparison : -comparison
  })

  function toggleSort(nextKey: EpisodeSortKey) {
    if (sortKey === nextKey) {
      setSortDirection((current) => (current === 'desc' ? 'asc' : 'desc'))
      return
    }

    setSortKey(nextKey)
    setSortDirection(nextKey === 'title' ? 'desc' : 'desc')
  }

  return (
    <section className="overflow-hidden lg:rounded-xl lg:ring-1 lg:ring-zinc-950/10 lg:dark:ring-white/10">
      <TableSearch
        speakers={speakers}
        label="Search episodes"
        placeholder="Search episodes or speakers"
        value={query}
        onChange={setQuery}
      />
      {selectedSpeaker && <SpeakerCard speaker={selectedSpeaker} />}
      <Table bleed className="episodes-table">
        <TableHead>
          <tr>
            <TableHeader aria-sort={sortKey === 'title' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <SortButton
                label="Episode"
                isActive={sortKey === 'title'}
                direction={sortDirection}
                onClick={() => toggleSort('title')}
              />
            </TableHeader>
            <TableHeader
              aria-sort={sortKey === 'guests' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="Guests"
                isActive={sortKey === 'guests'}
                direction={sortDirection}
                onClick={() => toggleSort('guests')}
                align="right"
              />
            </TableHeader>
            <TableHeader
              aria-sort={sortKey === 'publishedAt' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="Published"
                isActive={sortKey === 'publishedAt'}
                direction={sortDirection}
                onClick={() => toggleSort('publishedAt')}
                align="right"
              />
            </TableHeader>
            <TableHeader
              aria-sort={sortKey === 'duration' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="Duration"
                isActive={sortKey === 'duration'}
                direction={sortDirection}
                onClick={() => toggleSort('duration')}
                align="right"
              />
            </TableHeader>
            <TableHeader
              aria-sort={sortKey === 'transcriptWords' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="text-right text-zinc-700 dark:text-zinc-200"
            >
              <SortButton
                label="Words"
                isActive={sortKey === 'transcriptWords'}
                direction={sortDirection}
                onClick={() => toggleSort('transcriptWords')}
                align="right"
              />
            </TableHeader>
          </tr>
        </TableHead>
        <TableBody>
          {sortedEpisodes.length > 0 ? (
            sortedEpisodes.map((episode) => {
              const label = `#${episode.episodeNumber} ${getEpisodeDisplayTitle(episode.episodeNumber, episode.title)}`
              return (
                <TableRow key={episode.episodeId} className="linked-row tap-tint">
                  <TableCell className="w-full max-w-0">
                    <a
                      href={episode.pagePath}
                      title={label}
                      className="row-target block font-medium text-zinc-950 dark:text-white"
                    >
                      <span className="block truncate">{label}</span>
                    </a>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex h-8 items-center justify-end">
                      {episode.guests.length > 0 && (
                        <a href={episode.pagePath} tabIndex={-1} className="relative z-10">
                          <AvatarStack guests={episode.guests} />
                        </a>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-medium text-zinc-950 dark:text-white">{formatDate(episode.publishedAt)}</TableCell>
                  <TableCell className="text-right font-medium text-zinc-950 dark:text-white">
                    {formatDuration(episode.durationSeconds ?? (episode.transcriptMinutes ? episode.transcriptMinutes * 60 : null))}
                  </TableCell>
                  <TableCell className="text-right font-medium text-zinc-950 dark:text-white">
                    {episode.transcriptWords ? (
                      <a href={episode.pagePath} tabIndex={-1} className="relative z-10" title={formatWords(episode.transcriptWords)}>
                        {formatCompactWords(episode.transcriptWords)}
                      </a>
                    ) : '—'}
                  </TableCell>
                </TableRow>
              )
            })
          ) : (
            <TableRow>
              <TableCell colSpan={5} className="px-6 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No episodes match this search.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </section>
  )
}
