import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, mkdirSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'
import { applyCorrection, isMention, mentionTag, voiceLabels } from '../src/lib/transcriptSelection.ts'

const hash = value => createHash('sha256').update(value).digest('hex')
const timestamp = ms => new Date(ms).toISOString().slice(11, 23)
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function correctedVtt(base, changes, names) {
  let blocks = parseEnrichedVtt(base).map((b, index) => ({...b, blockId: String(index), assignedSpeakerId: ''}))
  const tags = []
  for (const change of changes) {
    const valid = isMention(change)
      ? change.mention === null || names.has(change.mention) && !/^(recording:|soundbite$)/.test(change.mention)
      : names.has(change.speakerId) && typeof change.text === 'string' && /^\S+( \S+)*$/u.test(change.text)
    if (!valid || !Number.isFinite(change.start) || !Number.isFinite(change.end) || change.end <= change.start) {
      throw Error('Invalid correction')
    }
    const next = applyCorrection(blocks, change)
    if (next === blocks) throw Error('Passage no longer matches')
    blocks = next
    if (isMention(change)) tags.push(mentionTag(change))
  }
  const cues = blocks.map(block => {
    const name = names.get(block.assignedSpeakerId) ?? block.sourceSpeakerKey
    const words = block.text.split(' ').map((word, i) =>
      (i ? '<' + timestamp(block.wordStartsMs[i]) + '>' : '') + escapeText(word))
    return timestamp(block.wordStartsMs[0]) + ' --> ' + timestamp(Math.round(block.endSeconds * 1000)) +
      '\n<v ' + escapeText(name) + '>' + words.join(' ') + '</v>\n\n'
  })
  const notes = tags.map(({startMs, endMs, speakerId}) =>
    `NOTE Mention ${timestamp(startMs)} ${timestamp(endMs)} ${speakerId ?? 'none'}\n\n`)
  const vtt = 'WEBVTT\n\n' + notes.join('') + cues.join('')
  parseEnrichedVtt(vtt)
  return vtt
}

export function atomicWrite(file, data) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(tmp, data, {flag: 'wx'})
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, {force:true})
  }
}

export const reply = (res, status, data) => {
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
  res.end(JSON.stringify(data))
}

/** Only pages served from this computer may read or write project files. */
export function isLocal(req) {
  const host = req.headers.host
  const own = 'http://' + host
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) &&
    (!req.headers.origin || req.headers.origin === own) &&
    (req.method !== 'POST' || req.headers.origin === own && req.headers['content-type'] === 'application/json')
}

/** Returns null when the body is too large. */
export async function readBody(req) {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    if (body.length > 256000) return null
  }
  return body
}

export function localCorrections(root = process.cwd()) {
  return async (req, res, next) => {
    const match = /^\/__corrections\/(pc20-[1-9]\d{0,5})$/.exec(req.url)
    if (!match) return next()
    if (!isLocal(req)) return reply(res, 403, {})
    const id = match[1]
    const dir = join(root, 'src/data/corrections')
    const log = join(dir, id + '.json')
    const file = join(dir, id + '.vtt')
    try {
      if (!['GET', 'POST'].includes(req.method)) return reply(res, 405, {})
      const body = req.method === 'POST' ? await readBody(req) : ''
      if (body === null) return reply(res, 413, {})

      // Check the revision and commit without yielding to another save.
      const base = readFileSync(join(root,'.cache/vtt/output',id+'.vtt'),'utf8')
      const previous = existsSync(log) ? JSON.parse(readFileSync(log,'utf8')) : null
      const source = hash(base)
      if (previous && previous.source !== source) return reply(res, 409, {})
      const revision = hash(source + JSON.stringify(previous?.changes ?? []))
      if (req.method === 'GET') return reply(res, 200, {revision, changes: previous?.changes ?? [], base: previous ? base : undefined})

      const data = JSON.parse(body)
      if (data.revision !== revision) return reply(res, 409, {})
      if (!Array.isArray(data.changes) || data.changes.length > 500) return reply(res, 400, {})
      const speakers = JSON.parse(readFileSync(join(root,'src/data/guests.generated.json'),'utf8')).speakers
      const names = voiceLabels(speakers)
      const changes = data.changes.map(({start,end,original,text,speakerId,mention}) =>
        mention === undefined ? {start,end,original,text,speakerId} : {start,end,original,mention})
      const vtt = correctedVtt(base, changes, names)
      mkdirSync(dir, {recursive:true})
      if (changes.length) {
        atomicWrite(file, vtt)
        atomicWrite(log, JSON.stringify({source,changes},null,2) + '\n')
      } else {
        rmSync(file,{force:true})
        rmSync(log,{force:true})
      }
      return reply(res, 200, { revision: hash(source + JSON.stringify(changes)) })
    } catch (error) {
      console.error('Correction failed for', id, error.message)
      return reply(res, 422, {})
    }
  }
}
