import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'
import { atomicWrite } from './local-corrections.mjs'
import { bucket, download, hash, mirror } from './prepare-transcripts.mjs'

const [number, option, ...extra] = process.argv.slice(2)
if (!/^[1-9]\d*$/.test(number) || (option && option !== '--publish') || extra.length) {
  throw Error('Usage: npm run mirror-transcripts -- NUMBER [--publish]')
}
const id = `pc20-${number}`
const path = `src/data/source/episodes/${id}.json`
const record = JSON.parse(readFileSync(path, 'utf8'))
if (record.episodeId !== id || !record.audioUrl || record.pendingCredits?.length ||
    record.transcriptStatus !== 'local') throw Error(`Expected an approved local episode: ${id}`)

// Upload the baseline only. Corrections are replayed from tracked JSON.
const file = `.cache/vtt/output/${id}.vtt`
const data = readFileSync(file)
const log = `src/data/corrections/${id}.json`
if (existsSync(log) && JSON.parse(readFileSync(log, 'utf8')).source !== hash(data)) {
  throw Error('The correction log belongs to a different baseline')
}
const blocks = parseEnrichedVtt(data.toString())
if (blocks.some(b => b.sourceSpeakerKey === 'Unassigned')) throw Error('Unassigned speaker')
const pin = mirror(id, hash(data))
console.log(file, pin.transcriptMirrorUrl)
if (option === '--publish') {
  execFileSync('node_modules/.bin/wrangler', ['r2', 'object', 'put', `${bucket}/${pin.transcriptMirrorKey}`,
    '--remote', '--file', file, '--content-type', 'text/vtt; charset=utf-8'], {stdio: 'inherit'})
  await download(pin)
  atomicWrite(path, JSON.stringify({...record, ...pin}, null, 2) + '\n')
  console.log('Verified and recorded', id)
} else console.log('Dry run. Pass --publish to upload this baseline to R2.')
