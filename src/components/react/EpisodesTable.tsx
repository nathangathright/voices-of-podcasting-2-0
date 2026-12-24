import { mentionQuery } from '../../lib/mentionQuery'
import { TranscriptSearch } from './TranscriptSearch'
import { useEffect, useState } from 'react'
import { Segments } from './Segments'
import { SortButton } from './SortButton'
import { getEpisodeDisplayTitle, getEpisodeFullTitle } from '../../lib/episode'
import { formatCompactWords, formatDate, formatDuration, formatWords } from '../../lib/social'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../catalyst/table'
import { AvatarStack } from './AvatarStack'
import { SearchCard } from './SearchCard'
import type { EpisodeIndexRow, LeaderboardRow } from './types'
import type { SiteSearch } from './useSiteSearch'

type EpisodeSortKey = 'title' | 'guests' | 'publishedAt' | 'duration' | 'transcriptWords'
type SortDirection = 'asc' | 'desc'

function useMentionCount(q: string, speaker = '', mentions = '') {
  const params = new URLSearchParams({ q, count: '1', batch: 'all' })
  if (speaker) params.set('speaker', speaker)
  if (mentions) params.set('mentions', mentions)
  const key = params.toString()
  const [result, setResult] = useState<{ key: string; count: number | null }>()

  useEffect(() => {
    if (!q) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/search?' + key, { signal: controller.signal })
        if (!response.ok) throw Error()
        const { count } = await response.json()
        if (!controller.signal.aborted) setResult({ key, count })
      } catch {
        // Keep transcript search accessible if the count request fails.
        if (!controller.signal.aborted) setResult({ key, count: null })
      }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [key, q])

  return !q ? 0 : result?.key === key ? result.count : undefined
}

function episodeDuration({ durationSeconds, transcriptMinutes }: EpisodeIndexRow) {
  return formatDuration(durationSeconds ?? (transcriptMinutes ? transcriptMinutes * 60 : null))
}

export default function EpisodesTable({ episodes, speakers, search }: {
  episodes: EpisodeIndexRow[]
  speakers: LeaderboardRow[]
  search?: SiteSearch
}) {
  const q = search?.query.trim() ?? ''
  const [sortKey, setSortKey] = useState<EpisodeSortKey>('title')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const normalizedQuery = q.toLowerCase().replace(/[“”]/g, '"').replace(/^"([^"]*)"$/, '$1').trim()

  const selectedSpeaker = speakers.find(speaker => speaker.displayName.toLowerCase() === normalizedQuery)
  const { query, mentions } = mentionQuery(q, search?.mentions, selectedSpeaker)
  // Hosts are in every episode, so their results are only episodes.
  const isHost = selectedSpeaker?.roleBucket === 'host'
  const mentionCount = useMentionCount(isHost ? '' : query, search?.speaker, mentions)
  const hosts = speakers.filter(speaker => speaker.roleBucket === 'host').map(speaker => speaker.displayName)
  const filteredEpisodes = episodes.filter((episode) => {
    if (selectedSpeaker) {
      return isHost ||
        episode.guests.some(guest => guest.speakerId === selectedSpeaker.speakerId)
    }
    const haystack = [
      episode.title,
      getEpisodeFullTitle(episode.episodeNumber, episode.title),
      '#' + episode.episodeNumber + ' ' + getEpisodeDisplayTitle(episode.episodeNumber, episode.title),
      ...hosts,
      ...episode.guests.flatMap((guest) => [guest.displayName, guest.speakerId]),
    ]
      .join(' ')
      .toLowerCase()

    return normalizedQuery.length === 0 || haystack.includes(normalizedQuery)
  })

  const hasAppearances = filteredEpisodes.length > 0
  const preferredScope = search?.scope || (search?.mentions || search?.speaker ? 'transcripts' : 'episodes')
  const scope = !hasAppearances ? 'transcripts' : mentionCount === 0 ? 'episodes' : preferredScope
  const sortedEpisodes = filteredEpisodes.sort((left, right) => {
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
    setSortDirection('desc')
  }

  const segments = (className?: string) => search && hasAppearances && mentionCount !== 0 && (
    <Segments label="Search results" current={search.href(scope)} onSelect={search.select} className={className}
      items={[
        { label: 'Appearances', count: filteredEpisodes.length, href: search.href('episodes') },
        { label: 'Mentions', count: mentionCount ?? undefined, href: search.href('transcripts') },
      ]} />
  )

  return (
    <>
      {!selectedSpeaker && mentionCount !== undefined && segments()}
      <section className="overflow-hidden lg:rounded-xl lg:ring-1 lg:ring-zinc-950/10 lg:dark:ring-white/10">
        {search && selectedSpeaker && (
          <SearchCard speaker={selectedSpeaker}>
            {segments('mt-4 bg-zinc-950/5 sm:mt-6 dark:bg-white/5')}
          </SearchCard>
        )}
        {search?.speaker && !isHost && (scope === 'transcripts' || preferredScope === 'transcripts') && (
          <div className="flex flex-wrap items-center gap-2 border-b border-zinc-950/10 px-6 py-3 text-sm font-medium dark:border-white/10">
            <button className="tap-tint rounded-lg px-2 py-1"
              onClick={search.clearSpeaker}>{search.speaker} ×</button>
          </div>
        )}
        {scope === 'episodes' && selectedSpeaker && (
          <ul className="divide-y divide-zinc-950/10 sm:hidden dark:divide-white/10">
            {sortedEpisodes.map(episode => (
              <li key={episode.episodeId} className="[content-visibility:auto] [contain-intrinsic-size:auto_4rem]">
                <a href={episode.pagePath} className="tap-tint block px-4 py-3">
                  <span className="block truncate text-[0.9375rem]/5 font-semibold text-zinc-950 dark:text-white">
                    {getEpisodeDisplayTitle(episode.episodeNumber, episode.title)}
                  </span>
                  <span className="flex justify-between gap-3 text-[0.8125rem]/5 tabular-nums text-zinc-500 dark:text-zinc-400">
                    <span>#{episode.episodeNumber} · {formatDate(episode.publishedAt)}</span>
                    <span>{episodeDuration(episode)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {scope === 'episodes' && (
          <Table bleed className={selectedSpeaker ? 'episodes-table max-sm:hidden' : 'episodes-table'}>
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
              {sortedEpisodes.map((episode) => {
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
                      {episodeDuration(episode)}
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
              })}
            </TableBody>
          </Table>
        )}
        {search && scope === 'transcripts' && (q ? (
          <section aria-label="Mentions">
            <TranscriptSearch key={JSON.stringify([query, search.speaker, mentions])}
              q={query} speaker={search.speaker} mentions={mentions} episodes={episodes} speakers={speakers} />
          </section>
        ) : (
          <p className="p-5 text-center text-sm">Enter a word or phrase to search transcripts.</p>
        ))}
      </section>
    </>
  )
}
