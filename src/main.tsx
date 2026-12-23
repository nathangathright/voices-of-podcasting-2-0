import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SkulletProvider } from 'skullet/react'
import { DirectoryLoading, TranscriptLoading } from './components/react/Loading'
import { useSiteSearch, type SiteSearch } from './components/react/useSiteSearch'
import { Segments } from './components/react/Segments'
import { Header } from './components/react/Header'
import TopicsTable from './components/react/TopicsTable'
import LeaderboardTable from './components/react/LeaderboardTable'
import EpisodesTable from './components/react/EpisodesTable'
import type { LeaderboardRow } from './components/react/types'
import directory from './data/guests.generated.json'
import { getEpisodeDisplayTitle, getEpisodeFullTitle } from './lib/episode'
import { formatDate } from './lib/social'
import { siteTitle } from './lib/site'
import { parseEnrichedVtt } from './lib/transcript'
import './styles/global.css'

const Editor = lazy(() => import('./components/react/EpisodeTranscriptEditor'))
const pathname = location.pathname.replace(/\/+$/, '') + '/'
const path = pathname === '/entities/' ? '/topics/' : pathname
const rankings = [
  { href: '/', label: 'Speakers' },
  { href: '/topics/', label: 'Topics' },
]
const ranking = rankings.find(item => item.href === path)
const episode = directory.episodes.find(item => item.pagePath === path)
const title = episode ? getEpisodeFullTitle(episode.episodeNumber, episode.title)
  : ranking?.label ?? 'Page not found'

async function load(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Cannot load ${url}`)
  return response
}

function Transcript({ item }: { item: typeof directory.episodes[number] }) {
  const [blocks, setBlocks] = useState<ReturnType<typeof parseEnrichedVtt> | null>(null)
  useEffect(() => {
    load(`/transcripts/${item.episodeId}.vtt`).then(r => r.text()).then(parseEnrichedVtt)
      .then(setBlocks).catch(() => setBlocks([]))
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
          {!blocks ? loading : blocks.length ? (
            <Editor episodeId={item.episodeId} episodeTitle={title} episodeUrl={item.episodeUrl}
              audioUrl={item.audioUrl} transcriptUrl={new URL(`/transcripts/${item.episodeId}.vtt`, location.origin).href} transcriptBlocks={blocks}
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
        {ranking && !search.active && (
          <Segments label="Leaderboard" items={rankings} current={ranking.href} />
        )}
        {episode ? <Transcript item={episode} /> :
          search.active || path === '/' ? <Directory search={search} /> :
          path === '/topics/' ? <TopicsTable /> :
          <h1 className="p-4">Page not found</h1>}
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<SkulletProvider mode="system"><App /></SkulletProvider>)
