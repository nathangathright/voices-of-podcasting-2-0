import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SkulletProvider } from 'skullet/react'
import { DirectoryLoading, TranscriptLoading } from './components/react/Loading'
import { useSiteSearch, type SiteSearch } from './components/react/useSiteSearch'
import { Header } from './components/react/Header'
import LeaderboardTable from './components/react/LeaderboardTable'
import EpisodesTable from './components/react/EpisodesTable'
import type { LeaderboardRow } from './components/react/types'
import directory from './data/guests.generated.json'
import { getEpisodeDisplayTitle, getEpisodeFullTitle } from './lib/episode'
import { formatDate } from './lib/social'
import { siteTitle } from './lib/site'
import { parseEnrichedVtt, parseMentionTags, type Chapter } from './lib/transcript'
import './styles/global.css'

const Editor = lazy(() => import('./components/react/EpisodeTranscriptEditor'))
// The review queue edits local files, so production builds leave it out.
const Review = import.meta.env.DEV ? lazy(() => import('./components/react/ReviewQueue')) : null
const path = location.pathname.replace(/\/+$/, '') + '/'
const episode = directory.episodes.find(item => item.pagePath === path)
const title = episode ? getEpisodeFullTitle(episode.episodeNumber, episode.title)
  : path === '/' ? 'Speakers' : Review && path === '/review/' ? 'Review' : 'Page not found'

async function load(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Cannot load ${url}`)
  return response
}

async function loadTranscript(id: string) {
  const [vtt, chapters] = await Promise.all([
    load(`/transcripts/${id}.vtt`).then(r => r.text()),
    // Transcripts still work without chapters.
    load(`/chapters/${id}.json`).then(r => r.json()).then((file): Chapter[] => file.chapters).catch(() => []),
  ])
  return { blocks: parseEnrichedVtt(vtt), tags: parseMentionTags(vtt), chapters }
}

function Transcript({ item }: { item: typeof directory.episodes[number] }) {
  const [transcript, setTranscript] = useState<Awaited<ReturnType<typeof loadTranscript>> | null>(null)
  useEffect(() => {
    loadTranscript(item.episodeId).then(setTranscript).catch(() => setTranscript({ blocks: [], tags: [], chapters: [] }))
  }, [item.episodeId])
  const loading = <TranscriptLoading count={2 + item.guests.length} />
  return (
    <section className="overflow-clip bg-white dark:bg-zinc-900 lg:rounded-xl lg:shadow-sm lg:ring-1 lg:ring-zinc-950/10 lg:dark:ring-white/10">
      <div className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 lg:px-0">
        <time dateTime={item.publishedAt ?? undefined} className="block text-sm text-zinc-500 dark:text-zinc-400">{formatDate(item.publishedAt)}</time>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">#{item.episodeNumber} {getEpisodeDisplayTitle(item.episodeNumber, item.title)}</h1>
      </div>
      <div className="px-4 pb-6 sm:px-6">
        <Suspense fallback={loading}>
          {!transcript ? loading : transcript.blocks.length ? (
            <Editor episodeId={item.episodeId} episodeTitle={title} episodeUrl={item.episodeUrl}
              audioUrl={item.audioUrl} transcriptUrl={new URL(`/transcripts/${item.episodeId}.vtt`, location.origin).href} transcriptBlocks={transcript.blocks} mentionTags={transcript.tags} chapters={transcript.chapters}
              speakers={directory.speakers} episodeGuestSpeakerIds={item.guests.map(g => g.speakerId)} />
          ) : (
            <>
              <p className="py-4">Transcript unavailable. <a href={path} className="underline">Retry</a></p>
              {item.audioUrl && <audio controls preload="none" className="w-full" src={item.audioUrl} aria-label={title} />}
            </>
          )}
        </Suspense>
      </div>
    </section>
  )
}

function Directory({ search }: { search: SiteSearch }) {
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null)
  useEffect(() => {
    load('/leaderboard.json').then(r => r.json()).then(setRows).catch(() => setRows([]))
  }, [])
  if (!rows) return <DirectoryLoading episodes={search.active} />
  if (!rows.length) return <p className="p-4">Speakers unavailable. <a className="underline" href={location.href}>Retry</a></p>
  return !search.active ? <LeaderboardTable leaderboard={rows} />
    : <EpisodesTable search={search} episodes={directory.episodes} speakers={rows} />
}

function App() {
  const search = useSiteSearch()
  useEffect(() => {
    document.title = `${search.active ? 'Search' : title} · ${siteTitle}`
  }, [search.active])

  return (
    <>
      <Header search={episode ? undefined : search} />
      <main className="mx-auto max-w-6xl lg:px-6 lg:py-8">
        {episode ? <Transcript item={episode} /> :
          Review && path === '/review/' && !search.active ? <Suspense><Review /></Suspense> :
          search.active || path === '/' ? <Directory search={search} /> :
          <h1 className="p-4">Page not found</h1>}
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<SkulletProvider mode="system"><App /></SkulletProvider>)
