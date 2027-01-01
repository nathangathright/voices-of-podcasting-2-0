// Writes chapters for episodes whose publisher offers none. Claude reads the transcript and
// quotes the sentence that opens each chapter, so its position can be checked.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readEpisodeVtt } from '../src/lib/episodeVtt.ts'
import { parseEnrichedVtt, sentences } from '../src/lib/transcript.ts'
import { atomicWrite } from './local-corrections.mjs'

const model = 'claude-sonnet-5-6'
const folder = 'public/chapters'
const instructions = `Below is a transcript of the Podcasting 2.0 podcast, one numbered sentence per line. Divide it into chapters so a listener can skip a subject they don't care about.

Start a chapter wherever the conversation turns to a new subject, story, clip, guest introduction or show segment, such as thanking donors or signing off. A new angle that lasts more than a couple of minutes on a broad subject counts too. Ignore jokes and asides that return to the same subject. Most chapters run 2 to 6 minutes, so a 100-minute episode usually has 20 to 35. Work through the whole transcript evenly, including the end.

Pick the exact sentence that opens the new subject, including any lead-in such as "So did you notice...". The first chapter is sentence 0.

Title each chapter like a plain headline, in title case and under 60 characters. Say what is discussed, using only what the transcript says. The transcript is automatic, so avoid names that look misheard.

Reply with only a JSON array. Each entry is [sentence number, "the first five words of that sentence, copied exactly", "title"].

`
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const words = text => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 5).join(' ')

/** Chapters from the reply, moved to the quoted sentence when its number is slightly off. */
export function readReply(reply, lines) {
  const entries = JSON.parse(reply.slice(reply.indexOf('['), reply.lastIndexOf(']') + 1))
  const openings = lines.map(line => words(line.text))
  const found = new Map()
  let lost = 0
  for (const [number, quote, title] of entries) {
    const opening = words(String(quote))
    let index = -1
    for (let away = 0; away <= 40 && index < 0 && opening; away++) {
      index = [number - away, number + away].find(i => openings[i] && (openings[i].startsWith(opening) || opening.startsWith(openings[i]))) ?? -1
    }
    if (index < 0 || typeof title !== 'string' || !title.trim()) lost++
    else if (!found.has(index)) found.set(index, title.trim())
  }
  const chapters = [...found].sort(([a], [b]) => a - b).map(([i, title]) => ({ startTime: lines[i].startTime, title }))
  const minutes = lines.at(-1).startTime / 60
  const longest = Math.max(...chapters.map((c, i) => (chapters[i + 1]?.startTime ?? minutes * 60) - c.startTime)) / 60
  if (lost > entries.length / 10 || !found.has(0) || chapters.length < minutes / 12 || chapters.length > minutes || longest > 25) {
    throw Error(`Unusable reply: ${chapters.length} chapters, ${lost} lost, longest ${Math.round(longest)} minutes`)
  }
  return chapters
}

// Run outside the repository so its instructions stay out of the prompt.
const cwd = mkdtempSync(join(tmpdir(), 'chapters-'))
const ask = input => new Promise((resolve, reject) => {
  const child = execFile('claude', ['-p', '--model', model, '--tools', '', '--no-session-persistence', '--setting-sources', ''],
    { cwd, timeout: 300_000, maxBuffer: 1e7 }, (error, out) => error ? reject(Error(`${error.message.split('\n')[0]} ${out.slice(0, 200)}`)) : resolve(out))
  child.stdin.on('error', () => {})
  child.stdin.end(input)
})

async function generate(id) {
  const lines = sentences(parseEnrichedVtt(await readEpisodeVtt(id)))
  const input = instructions + lines.map((l, i) => `${i} [${clock(l.startTime)}] ${l.speaker}: ${l.text}`).join('\n')
  for (let attempt = 1; ; attempt++) {
    try {
      const chapters = readReply(await ask(input), lines)
      atomicWrite(`${folder}/${id}.json`, JSON.stringify({ version: '1.2.0', origin: model, chapters }, null, 2) + '\n')
      return console.log(id, chapters.length, 'chapters')
    } catch (error) {
      if (attempt === 3) throw error
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const numbers = process.argv.slice(2)
  if (numbers.some(n => n !== '--all' && !/^[1-9]\d*$/.test(n)) || !numbers.length) {
    throw Error('Usage: npm run generate-chapters -- NUMBER... | --all')
  }
  mkdirSync(folder, { recursive: true })
  const ids = numbers.includes('--all')
    ? readdirSync('src/data/source/episodes').filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)) : numbers.map(n => `pc20-${n}`)
  const waiting = ids.filter(id => !existsSync(`${folder}/${id}.json`))
  let failures = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    // Stop early if every request fails, such as at a usage limit. A rerun continues from here.
    for (let id; failures < 8 && (id = waiting.shift());) {
      await generate(id).catch(error => { failures++; console.error(id, error.message) })
    }
  }))
  if (failures || waiting.length) process.exitCode = 1
}
