import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseEnrichedVtt } from '../src/lib/transcript.ts'
import { voiceLabels } from '../src/lib/transcriptSelection.ts'
import { atomicWrite, correctedVtt } from './local-corrections.mjs'
import rules from '../src/data/term-rules.json' with { type: 'json' }

/*
 * term-rules.json lists names and show terms the transcripts often get wrong, keyed by the correct spelling.
 * A key fixes its own capitals. Keys that start lowercase stay lowercase except at the start of a sentence.
 *   heard       how the transcripts write it, in lowercase
 *   notAfter    skip when one of these words comes just before
 *   notBefore   skip when one of these comes just after
 *   onlyBefore  apply only when one of these comes just after
 *   near        apply only when one of these is within 9 words
 *   notNear     skip when one of these is within 4 words
 * In these word lists, "#" means any word containing a digit.
 * Terms also apply inside web addresses, such as "true fans.fm". People don't.
 * Search uses the same file, so a misspelled query finds the corrected name.
 */
const bare = word => word.toLowerCase().replaceAll('’', "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
const lookup = new Map()
for (const [group, entries] of Object.entries(rules)) for (const [term, rule] of Object.entries(entries)) {
  for (const heard of [term.toLowerCase(), ...rule.heard ?? []]) {
    lookup.set(heard, [...lookup.get(heard) ?? [], { ...rule, term, person: group === 'people' }])
  }
}
const longest = Math.max(...[...lookup.keys()].map(heard => heard.split(' ').length))

function includes(words, list) {
  const text = ' ' + words.map(bare).join(' ') + ' '
  return list.some(item => item === '#' ? /\d/.test(text) : text.includes(' ' + item + ' '))
}

function applies(rule, words, i, end) {
  const before = words.slice(0, i)
  const after = words.slice(end)
  return !(rule.notAfter && includes(before.slice(-1), rule.notAfter))
    && !(rule.notBefore?.some(item => includes(after.slice(0, item.split(' ').length), [item])))
    && !(rule.onlyBefore && !includes(after.slice(0, 1), rule.onlyBefore))
    && !(rule.near && !includes([...before.slice(-9), '|', ...after.slice(0, 9)], rule.near))
    && !(rule.notNear && includes([...before.slice(-4), '|', ...after.slice(0, 4)], rule.notNear))
}

function replacement(words, i, end) {
  const text = words.slice(i, end).join(' ')
  const [, head, core, possessive = '', domain = '', tail] =
    /^([^\p{L}\p{N}]*)(.*?)(['’]s|['’])?(\.[a-z]{2,}\S*?|[-/]\S+?)?([^\p{L}\p{N}]*)$/u.exec(text) ?? []
  // Leave words already joined into an address or handle alone.
  if (core === undefined || /[/@_]$/.test(head) || /[/@]/.test(domain)) return
  for (const [heard, rest] of [[core + possessive + domain, ''], [core + possessive, domain], [core, possessive + domain]]) {
    const rule = lookup.get(heard.toLowerCase().replaceAll('’', "'"))?.find(rule => applies(rule, words, i, end))
    if (!rule || rest.startsWith('.') && rule.person) continue
    let { term } = rule
    if (rest.startsWith('.')) term = term.toLowerCase().replaceAll(' ', '')
    else if (term[0] !== term[0].toUpperCase() && !term.includes('.') && (!i || /[.?!]["”]?$/.test(words[i - 1]))) {
      term = term[0].toUpperCase() + term.slice(1)
    }
    return head + term + rest + tail
  }
}

/** Corrections that fix known names and terms in a transcript. `voices` maps displayed speaker names to speaker IDs. */
export function termCorrections(vtt, voices) {
  const changes = []
  const turns = []
  for (const block of parseEnrichedVtt(vtt)) {
    if (turns.at(-1)?.speaker !== block.sourceSpeakerKey) turns.push({ speaker: block.sourceSpeakerKey, words: [], starts: [], ends: [] })
    const turn = turns.at(-1)
    const starts = block.wordStartsMs.map(ms => ms / 1000)
    turn.words.push(...block.text.split(' '))
    turn.starts.push(...starts)
    turn.ends.push(...starts.slice(1), block.endSeconds)
  }
  for (const { speaker, words, starts, ends } of turns) {
    const speakerId = voices.get(speaker)
    if (!speakerId) continue // A correction has to name its speaker.
    for (let i = 0; i < words.length; i++) {
      for (let end = Math.min(i + longest, words.length); end > i; end--) {
        const text = replacement(words, i, end)
        if (!text) continue
        const original = words.slice(i, end).join(' ')
        if (text !== original) changes.push({ start: starts[i], end: ends[end - 1], original, text, speakerId })
        i = end - 1
        break
      }
    }
  }
  return changes
}

function main([episode, flag]) {
  if (!/^[1-9]\d*$/.test(episode ?? '') || flag && flag !== '--write') {
    throw Error('Usage: npm run correct-terms -- <episode> [--write]')
  }
  const id = 'pc20-' + episode
  const speakers = readdirSync('src/data/source/speakers').filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(readFileSync('src/data/source/speakers/' + f, 'utf8')))
  const names = voiceLabels(speakers)
  const base = readFileSync(`.cache/vtt/output/${id}.vtt`, 'utf8')
  const source = createHash('sha256').update(base).digest('hex')
  const log = `src/data/corrections/${id}.json`
  const saved = existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')) : { source, changes: [] }
  if (saved.source !== source) throw Error(`${log} was made for a different transcript`)
  const voices = new Map([...names].map(([key, name]) => [name, key]))
  const changes = [...saved.changes]
  // A correction can put a name near a word it depends on, so repeat until nothing changes.
  for (let pass = 0; pass < 5; pass++) {
    const found = termCorrections(correctedVtt(base, changes, names), voices)
    if (!found.length) break
    changes.push(...found)
  }
  const added = changes.slice(saved.changes.length)
  for (const { start, original, text } of added) {
    console.log(new Date(start * 1000).toISOString().slice(11, 19), original, '→', text)
  }
  correctedVtt(base, changes, names) // Throws if a correction doesn't apply.
  if (added.length && flag) {
    mkdirSync('src/data/corrections', { recursive: true })
    atomicWrite(log, JSON.stringify({ source, changes }, null, 2) + '\n')
  }
  console.log(added.length, flag ? 'corrections added to ' + log : 'corrections found. Add --write to save them.')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2))
