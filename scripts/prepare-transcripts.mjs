import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { voiceLabels } from '../src/lib/transcriptSelection.ts'
import { atomicWrite, correctedVtt } from './local-corrections.mjs'

export const bucket = 'guests-of-podcasting-2-0'
const publicUrl = 'https://pub-0e3d8e8da38949ceabf070cdae756a8b.r2.dev'
export const hash = data => createHash('sha256').update(data).digest('hex')
const output = '.cache/vtt/output'
const overrides = 'src/data/corrections'

export function mirror(id, checksum) {
  if (!/^pc20-[1-9]\d*$/.test(id) || !/^[a-f0-9]{64}$/.test(checksum)) throw Error(`Invalid transcript pin for ${id}`)
  const key = `baselines/${checksum}/${id}.vtt`
  return { transcriptMirrorKey: key, transcriptMirrorUrl: `${publicUrl}/${key}`,
    transcriptMirrorBucket: bucket, transcriptSha256: checksum, transcriptStatus: 'mirrored' }
}

export async function download(pin) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(pin.transcriptMirrorUrl, {signal: AbortSignal.timeout(45000)})
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      const data = Buffer.from(await response.arrayBuffer())
      if (hash(data) !== pin.transcriptSha256) throw Error('Checksum mismatch')
      return data
    } catch (error) {
      if (attempt >= 3) throw Error(`Cannot verify ${pin.transcriptMirrorUrl}: ${error.message}`)
      await delay(1000 * 2 ** attempt)
    }
  }
}

async function prepare(record, names) {
  const id = record.episodeId
  if (!/^pc20-[1-9]\d*$/.test(id)) throw Error("Invalid episode ID")
  const file = join(output, id + '.vtt')
  if (record.transcriptStatus === 'mirrored') {
    const pin = mirror(id, record.transcriptSha256)
    if (Object.keys(pin).some(k => pin[k] !== record[k])) throw Error(`Inconsistent R2 metadata for ${id}`)
    if (!existsSync(file)) atomicWrite(file, await download(pin))
  } else if (record.transcriptStatus !== 'local' || !existsSync(file)) {
    throw Error(`No baseline for ${id}. Run npm run process-episode -- ${record.episodeNumber}`)
  }
  let text = readFileSync(file, 'utf8')
  const digest = hash(text)
  if (record.transcriptSha256 && digest !== record.transcriptSha256) {
    throw Error(`Unexpected baseline in ${file}. Back up local edits and remove the file to restore it from R2.`)
  }
  const log = join(overrides, id + '.json')
  if (existsSync(log)) {
    const {source, changes} = JSON.parse(readFileSync(log, 'utf8'))
    if (source !== digest) throw Error(`Transcript changed since corrections were saved for ${id}`)
    text = correctedVtt(text, changes, names)
    const corrected = join(overrides, id + '.vtt')
    if (!existsSync(corrected) || readFileSync(corrected, 'utf8') !== text) atomicWrite(corrected, text)
  }
  // Each cue has one voice tag, then one inline timestamp per additional word.
  return text.match(/<v |<\d{2}:/g)?.length ?? 0
}

export async function prepareTranscripts(directory, records) {
  mkdirSync(output, {recursive: true})
  const names = voiceLabels(directory.speakers)
  const queue = directory.episodes.values()
  async function worker() {
    for (const episode of queue) {
      episode.transcriptWords = await prepare(records.get(episode.episodeId), names)
    }
  }
  await Promise.all(Array.from({length: 4}, worker))
}
