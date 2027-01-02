import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, isLocal, readBody, reply } from './local-corrections.mjs'

const name = /^pc20-[1-9]\d{0,5}\.json$/

/** Sends a cached recording, or the part of it the player asks for when it seeks. */
function sendAudio(req, res, file) {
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

/**
 * Passages that need someone to listen, newest episode first. `next` is the next episode that has some.
 * Builds leave out the answered ones.
 */
export function readReviews(root = process.cwd(), { answered = true } = {}) {
  const dir = join(root, 'src/data/reviews')
  const files = existsSync(dir) ? readdirSync(dir).filter(file => name.test(file)) : []
  files.sort((a, b) => parseInt(b.slice(5)) - parseInt(a.slice(5)))
  const reviews = files.map(file => ({
    episodeId: file.slice(0, -5),
    spots: JSON.parse(readFileSync(join(dir, file), 'utf8')).spots.filter(spot => answered || !spot.answer),
  })).filter(review => review.spots.length)
  const open = reviews.filter(review => review.spots.some(spot => !spot.answer))
  return reviews.map(review => {
    const later = open.filter(other => other !== review)
    const next = later.find(other => parseInt(other.episodeId.slice(5)) < parseInt(review.episodeId.slice(5))) ?? later[0]
    return { ...review, next: next?.episodeId }
  })
}

/** One passage per line, so a diff shows only the passages that changed. */
const formatReviews = ({ spots }) => `{"spots": [\n${spots.map(spot => JSON.stringify(spot)).join(',\n')}\n]}\n`

/** Sends the podcast's host the request when there is no cached recording. */
function audioElsewhere(res, root, id) {
  const file = join(root, 'src/data/source/episodes', id + '.json')
  const url = existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).audioUrl
  if (!url) return reply(res, 404, {})
  res.writeHead(302, { Location: url }).end()
}

/** Serves the queue in src/data/reviews and records the answer to each passage. */
export function localReviews(root = process.cwd()) {
  return async (req, res, next) => {
    const audio = /^\/__reviews\/(pc20-[1-9]\d{0,5})\.mp3$/.exec(req.url)
    if (audio && req.method === 'GET') {
      if (!isLocal(req)) return reply(res, 403, {})
      const file = join(root, '.cache/podcasting20/audio', audio[1] + '.mp3')
      return existsSync(file) ? sendAudio(req, res, file) : audioElsewhere(res, root, audio[1])
    }
    const page = /^\/reviews\/(pc20-[1-9]\d{0,5})\.json$/.exec(req.url)
    // Other hosts get the built file, without answers, as visitors do.
    if (page && req.method === 'GET' && isLocal(req)) {
      return reply(res, 200, readReviews(root).find(review => review.episodeId === page[1]) ?? { spots: [] })
    }
    const match = /^\/__reviews\/(pc20-[1-9]\d{0,5})$/.exec(req.url)
    if (!match) return next()
    if (!isLocal(req)) return reply(res, 403, {})
    try {
      if (req.method !== 'POST') return reply(res, 405, {})
      const body = await readBody(req)
      if (body === null) return reply(res, 413, {})
      const { id, answer } = JSON.parse(body)
      const file = join(root, 'src/data/reviews', match[1] + '.json')
      const data = JSON.parse(readFileSync(file, 'utf8'))
      const spot = data.spots.find(spot => spot.id === id)
      if (!spot || answer !== null && (typeof answer?.label !== 'string' || !Array.isArray(answer.changes))) {
        return reply(res, 400, {})
      }
      if (answer) spot.answer = { label: answer.label, changes: answer.changes }
      else delete spot.answer
      atomicWrite(file, formatReviews(data))
      return reply(res, 200, {})
    } catch (error) {
      console.error('Review failed for', match[1], error.message)
      return reply(res, 422, {})
    }
  }
}
