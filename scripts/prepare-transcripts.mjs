import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { voiceLabels } from '../src/lib/transcriptSelection.ts'
import { atomicWrite, correctedVtt } from './local-corrections.mjs'

const release = 'transcripts-2026-12-23'
const url = `https://github.com/nathangathright/voices-of-podcasting-2-0/releases/download/${release}/transcripts.tar.gz`
const checksum = '0c8c95cc9a9e9aee5992ac1113f157595b9a238041308eb9b79cab134835ea28'
const hash = data => createHash('sha256').update(data).digest('hex')
const output = '.cache/vtt/output'
const overrides = 'src/data/corrections'
const directory = JSON.parse(readFileSync('src/data/guests.generated.json', 'utf8'))
const ids = Array.from({ length: 280 }, (_, index) => `pc20-${index + 1}`)
const missing = ids.filter(id => !existsSync(join(output, id + '.vtt')))

if (missing.length) {
  console.log('Downloading transcript archive from', url)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Transcript download failed: HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (hash(data) !== checksum) throw new Error('Transcript archive checksum mismatch')
  mkdirSync(output, { recursive: true })
  const temp = mkdtempSync('.cache/vtt/download-')
  try {
    const archive = join(temp, 'transcripts.tar.gz')
    writeFileSync(archive, data)
    execFileSync('tar', ['-xzf', archive, '-C', temp])
    for (const id of missing) {
      const name = id + '.vtt'
      copyFileSync(join(temp, name), join(output, name), constants.COPYFILE_EXCL)
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

// Replay tracked edits against their exact baseline, without rewriting unchanged files.
const names = voiceLabels(directory.speakers)
for (const { episodeId } of directory.episodes) {
  const log = join(overrides, episodeId + '.json')
  if (!existsSync(log)) continue
  const { source, changes } = JSON.parse(readFileSync(log, 'utf8'))
  const base = readFileSync(join(output, episodeId + '.vtt'), 'utf8')
  if (hash(base) !== source) throw new Error(`Transcript changed since corrections were saved for ${episodeId}`)
  const file = join(overrides, episodeId + '.vtt')
  const text = correctedVtt(base, changes, names)
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) atomicWrite(file, text)
}
