import { memo, useEffect, useState } from 'react'
import type { SearchPage } from '../../lib/search'
import { formatTimestamp } from '../../lib/transcript'
import { getEpisodeDisplayTitle } from '../../lib/episode'
import { SpeakerAvatar } from './SpeakerAvatar'
import type { EpisodeIndexRow, LeaderboardRow } from './types'

type Props = {
  episodes: EpisodeIndexRow[]
  speakers: LeaderboardRow[]
  q: string
  mentions: string
  speaker: string
}

export function TranscriptSearch({ q, speaker, episodes, speakers, mentions }: Props) {
  const [pages, setPages] = useState<SearchPage['hits'][]>([])
  const [request, setRequest] = useState<{ before: number | null }>({ before: null })
  const [retryBefore, setRetryBefore] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q, batch: 'all' })
      if (mentions) params.set('mentions', mentions)
      if (speaker) params.set('speaker', speaker)
      let before = request.before
      try {
        do {
          if (before !== null) params.set('before', String(before))
          const response = await fetch('/api/search?' + params, { signal: controller.signal })
          if (response.status === 400) {
            const { error } = await response.json()
            if (!controller.signal.aborted) setError(error)
            return
          }
          if (!response.ok) throw Error()
          const page: SearchPage = await response.json()
          if (controller.signal.aborted) return
          if (page.next !== null && before !== null && page.next >= before) throw Error()
          if (page.hits.length) setPages(previous => [...previous, page.hits])
          before = page.next
        } while (before !== null)
      } catch {
        if (!controller.signal.aborted) {
          setRetryBefore(before)
          setError('Transcript search unavailable.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, request.before ? 0 : 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [q, speaker, mentions, request])

  return (
    <>
      <ul className="divide-y divide-zinc-950/10 dark:divide-white/10">
        {pages.map(hits => (
          <ResultBatch key={hits[0].rowid} hits={hits} episodes={episodes} speakers={speakers} />
        ))}
      </ul>
      <div role="status" className="text-center text-sm">
        {loading ? <p className="p-5">Searching…</p> : error || !pages.length
          ? <p className="p-5">{error || 'No matching results.'}</p> : null}
        {!loading && error === 'Transcript search unavailable.' &&
          <button className="tap-tint w-full p-4 font-medium" onClick={() => {
            setLoading(true)
            setError('')
            setRequest({ before: retryBefore })
          }}>Retry</button>}
      </div>
    </>
  )
}

// Keep earlier results mounted without rendering them again as new batches arrive.
const ResultBatch = memo(function ResultBatch({ hits, episodes, speakers }:
  Pick<Props, 'episodes' | 'speakers'> & { hits: SearchPage['hits'] }) {
  return hits.map(hit => {
    const episode = episodes.find(e => e.episodeId === hit.episode)
    if (!episode) return null
    const person = speakers.find(s => s.displayName === hit.speaker.replace(/ \(recording\)$/, ''))
    return (
      <li key={hit.rowid} className="[content-visibility:auto] [contain-intrinsic-size:auto_9rem]">
        <a className="tap-tint flex items-start gap-3 px-6 py-5 text-sm" href={episode.pagePath + '?t=' + hit.ms / 1000}>
          <SpeakerAvatar speaker={person ?? { displayName: hit.speaker }} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <strong className="font-semibold">{hit.speaker}</strong>
              <span className="text-zinc-500 dark:text-zinc-400">#{episode.episodeNumber} {getEpisodeDisplayTitle(episode.episodeNumber, episode.title)}</span>
              <span className="ml-auto font-medium tabular-nums">{formatTimestamp(hit.ms / 1000)}</span>
            </div>
            <p className="mt-1 leading-6 wrap-anywhere">{hit.parts.map((part, i) => i % 2
              ? <mark key={i} className="rounded-xs bg-amber-200/70 text-inherit dark:bg-amber-400/30">{part}</mark>
              : part)}</p>
          </div>
        </a>
      </li>
    )
  })
})
