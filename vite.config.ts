import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { localCorrections } from './scripts/local-corrections.mjs'
import { buildLeaderboard } from './src/lib/leaderboard'
import { readEpisodeVtt } from './src/lib/episodeVtt'
import directory from './src/data/guests.generated.json'

const transcripts = new Map(directory.episodes.map(e => [`/transcripts/${e.episodeId}.vtt`, e]))

export default defineConfig({
  server: { host: '127.0.0.1', port: 4322, strictPort: true },
  preview: { host: '127.0.0.1', port: 4322, strictPort: true },
  build: {
    rollupOptions: { output: { manualChunks: { directory: ['./src/data/guests.generated.json'] } } },
  },
  plugins: [react(), tailwind(), {
    name: 'episode-data',
    configureServer(server) {
      server.middlewares.use(localCorrections())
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
          } else if (episode?.transcriptMirrorUrl) {
            const text = await readEpisodeVtt(episode.episodeId, episode.transcriptMirrorUrl)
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
    },
    async generateBundle() {
      const rows = await buildLeaderboard((fileName, source) => {
        this.emitFile({ type: 'asset', fileName, source })
      })
      this.emitFile({ type: 'asset', fileName: 'leaderboard.json', source: JSON.stringify(rows) })
    },
  }],
})
