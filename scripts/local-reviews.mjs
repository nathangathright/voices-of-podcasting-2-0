import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, isLocal, readBody, reply } from './local-corrections.mjs'

const name = /^pc20-[1-9]\d{0,5}\.json$/

/** Sends a cached recording, or the part of it the player asks for when it seeks. */
function sendAudio(req, res, file) {
  if (!existsSync(file)) return reply(res, 404, {})
  const { size } = statSync(file)
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  const start = range ? Number(range[1]) : 0
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (start > end) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` })
    return res.end()
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...range && { 'Content-Range': `bytes ${start}-${end}/${size}` },
  })
  const stream = createReadStream(file, { start, end })
  stream.on('error', () => res.destroy())
  // The player drops the request whenever it seeks.
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

/** Serves the passages waiting in .cache/reviews and records the answer to each. */
export function localReviews(root = process.cwd()) {
  const dir = join(root, '.cache/reviews')
  return async (req, res, next) => {
    const audio = /^\/__reviews\/(pc20-[1-9]\d{0,5}\.mp3)$/.exec(req.url)
    if (audio && req.method === 'GET') {
      return isLocal(req) ? sendAudio(req, res, join(root, '.cache/podcasting20/audio', audio[1])) : reply(res, 403, {})
    }
    const match = /^\/__reviews(?:\/(pc20-[1-9]\d{0,5}))?$/.exec(req.url)
    if (!match) return next()
    if (!isLocal(req)) return reply(res, 403, {})
    try {
      if (req.method === 'GET' && !match[1]) {
        const files = existsSync(dir) ? readdirSync(dir).filter(file => name.test(file)) : []
        // Newest episode first.
        files.sort((a, b) => parseInt(b.slice(5)) - parseInt(a.slice(5)))
        return reply(res, 200, files.map(file => ({
          episodeId: file.slice(0, -5), spots: JSON.parse(readFileSync(join(dir, file), 'utf8')).spots,
        })))
      }
      if (req.method !== 'POST' || !match[1]) return reply(res, 405, {})
      const body = await readBody(req)
      if (body === null) return reply(res, 413, {})
      const { id, answer } = JSON.parse(body)
      const file = join(dir, match[1] + '.json')
      const data = JSON.parse(readFileSync(file, 'utf8'))
      const spot = data.spots.find(spot => spot.id === id)
      if (!spot || answer !== null && (typeof answer?.label !== 'string' || !Array.isArray(answer.changes))) {
        return reply(res, 400, {})
      }
      if (answer) spot.answer = { label: answer.label, changes: answer.changes }
      else delete spot.answer
      atomicWrite(file, JSON.stringify(data, null, 2) + '\n')
      return reply(res, 200, {})
    } catch (error) {
      console.error('Review failed for', match[1] ?? 'queue', error.message)
      return reply(res, 422, {})
    }
  }
}
