import { defineConfig, type Connect } from 'vite'
import { DatabaseSync } from 'node:sqlite'
import { search } from './src/lib/search'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { localCorrections } from './scripts/local-corrections.mjs'
import { localReviews, readReviews } from './scripts/local-reviews.mjs'
import { countMentions } from './src/lib/mentions'
import { buildLeaderboard } from './src/lib/leaderboard'
import { readEpisodeVtt } from './src/lib/episodeVtt'
import directory from './src/data/guests.generated.json'

const transcripts = new Map(directory.episodes.map(e => [`/transcripts/${e.episodeId}.vtt`, e]))

const localSearch: Connect.NextHandleFunction = async (req, res, next) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname !== '/api/search' || req.method !== 'GET') return next()
  try {
    const response = await search(url.searchParams, async <T>(sql: string, values: (string | number)[]) => {
      const db = new DatabaseSync('.cache/search.sqlite', { readOnly: true })
      try { return db.prepare(sql).all(...values) as T[] }
      finally { db.close() }
    })
    res.writeHead(response.status, { 'Content-Type': 'application/json' })
    res.end(await response.text())
  } catch (error) { next(error) }
}

function searchData() {
  const db = new DatabaseSync('.cache/search.sqlite', { readOnly: true })
  try {
    return {
      'import.meta.env.SPEAKER_MENTIONS': JSON.stringify(countMentions(db)),
    }
  } finally { db.close() }
}

export default defineConfig({
  define: searchData(),
  server: { host: '127.0.0.1', port: 4322, strictPort: true },
  preview: { host: '127.0.0.1', port: 4322, strictPort: true },
  build: {
    rollupOptions: { output: { manualChunks: { directory: ['./src/data/guests.generated.json'] } } },
  },
  plugins: [react(), tailwind(), {
    name: 'episode-data',
    configureServer(server) {
      server.middlewares.use(localCorrections())
      server.middlewares.use(localReviews())
      server.middlewares.use(localSearch)
      let leaderboard: ReturnType<typeof buildLeaderboard> | undefined
      const watch = ['.cache/vtt/output', 'src/data/corrections']
      server.watcher.add(watch)
      server.watcher.on('all', (_, file) => {
        if (file.endsWith('.vtt')) leaderboard = undefined
      })
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        const episode = transcripts.get(path)
        try {
          if (path === '/leaderboard.json') {
            leaderboard ??= buildLeaderboard()
            const rows = await leaderboard
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(rows))
          } else if (episode) {
            const text = await readEpisodeVtt(episode.episodeId)
            res.setHeader('Content-Type', 'text/vtt; charset=utf-8')
            res.end(text)
          } else next()
        } catch (error) {
          leaderboard = undefined
          next(error)
        }
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use(localCorrections())
      server.middlewares.use(localReviews())
      server.middlewares.use(localSearch)
    },
    async generateBundle() {
      const rows = await buildLeaderboard((fileName, source) => {
        this.emitFile({ type: 'asset', fileName, source })
      })
      this.emitFile({ type: 'asset', fileName: 'leaderboard.json', source: JSON.stringify(rows) })
      for (const { episodeId, spots, next } of readReviews(undefined, { answered: false })) {
        this.emitFile({ type: 'asset', fileName: `reviews/${episodeId}.json`, source: JSON.stringify({ spots, next }) })
      }
    },
  }],
})
