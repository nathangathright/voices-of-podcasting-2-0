import directory from '../data/guests.generated.json' with { type: 'json' }
import type { MentionTag } from './transcript.ts'
import rules from '../data/mention-rules.json' with { type: 'json' }

/** `times` holds each word's start in milliseconds, which places mention tags. */
export type Turn = { rowid: number; speaker: string; body: string; times?: number[] }
/** Word positions are inclusive indexes into the turn's space-delimited words. */
export type Mention = { name: string; passage: number; spans: [number, number][] }

type Rule = { first: string[]; handles?: string[]; surnames?: string[]; cues?: string[]; default?: boolean; from?: number; until?: number; unique?: boolean }
type Token = { text: string; key: string; stop: boolean; turn: Turn; index: number }

const near = 30 // Words either side in which a project name identifies someone.
const memory = 400 // Words for which a full name settles later uses of the first name.
const ahead = 25 // Words in which a full name settles an earlier use.

const clean = (text: string) => text.toLowerCase().replaceAll('’', "'").replace(/[^\p{L}\p{N}']/gu, '').replace(/'s?$/, '')
const phrase = (text: string) => text.split(' ').map(clean)
const upper = (text: string) => /^["“]?\p{Lu}/u.test(text)
// Lowercase entries are common words, which only follow a name directly: "Kevin all", not "Kevin. All".
const surname = (text: string) => ({ words: phrase(text), proper: upper(text) })

// Capitalized words that can follow a first name without being a surname.
const notSurname = new Set(phrase(
  'I I\'m I\'ll I\'ve I\'d Adam Dave Oh Yeah Yes No Okay So And But The This That He She They We You It It\'s He\'s If What When Where Who Why How ' +
  'Boost Thank Thanks Hey Hello Well Now Right Podcasting Podcast Podcasts RSS Bitcoin SATs Sats Fountain Podverse Albi Alby Mastodon ' +
  'Is Was Has Does Did Do Can Are In On At From For Of To With As Or Then There Also Just Not Nice Wow Go Uh Um Mr Because Let ' +
  'YouTube Spotify Apple Version Podping Boostagram Boostagrams Podfriend CurioCaster Castamatic Helipad Nostr Buzzsprout Cottongin LNPay Podfather ' +
  'TrueFans Overcast Umbrel Wavlake Blubrry Libsyn Sovereign Split LNBeats PeerTube Castopod Hypercatcher Podhome PodFans Podpage ' +
  'Mitch Oscar James Roy Todd Nathan Franco January February March April May June July August ' +
  'September October November December Monday Tuesday Wednesday Thursday Friday Saturday Sunday'))

const people = (Object.entries({ ...rules.hosts, ...rules.guests }) as [string, Rule][]).map(([name, rule]) => ({
  name,
  first: new Set(rule.first.map(clean)),
  surnames: (rule.surnames ?? []).map(surname),
  cues: (rule.cues ?? []).map(phrase),
  assumed: (episode: number) => !!rule.default && episode >= (rule.from ?? 0) && episode <= (rule.until ?? Infinity),
  unique: rule.unique ?? false,
}))
const byFirst = new Map<string, typeof people>()
const byHandle = new Map((Object.entries(rules.guests) as [string, Rule][])
  .flatMap(([name, rule]) => (rule.handles ?? []).map(handle => [clean(handle), name] as const)))
for (const person of people) for (const first of person.first) byFirst.set(first, [...byFirst.get(first) ?? [], person])
const table = <T>(source: Record<string, string[]>, parse: (text: string) => T) =>
  new Map(Object.entries(source).map(([key, values]) => [key, values.map(parse)]))
const otherSurnames = table(rules.otherSurnames, surname)
const notAfter = table(rules.notAfter, phrase)
const speakerNames = new Map(directory.speakers.map(s => [s.speakerId, s.displayName]))
const credits = new Map(directory.episodes.map(e => [e.episodeId, new Set(e.guests.map(g => g.displayName))]))

/**
 * Decide which speaker, if any, each first name in an episode refers to.
 *
 * mention-rules.json holds what the transcripts can't tell us. For each host and guest:
 *   handles   nicknames that always mean this guest
 *   surnames  the real surname and how the transcripts mishear it
 *   cues      projects and people that identify the guest when named nearby
 *   default   whether a bare first name means this guest, optionally only `from` or `until` an episode
 *   unique    nobody else on the show has this name, so ignore whatever capitalized word follows
 * `otherSurnames` lists other people with the same first name. `notAfter` lists words that make the name
 * part of something else, such as "booster Graham".
 *
 * Mention tags saved with an episode's corrections replace whatever was decided for the same words.
 */
export function resolveNames(episodeId: string, turns: Turn[], tags: MentionTag[] = []): Mention[] {
  const episodeNumber = Number(episodeId.replace('pc20-', ''))
  const credited = credits.get(episodeId) ?? new Set<string>()
  const tokens: Token[] = turns.flatMap(turn => turn.body.split(' ').map((text, index) =>
    ({ text, key: clean(text), stop: /[.,?!;:]["”]?$/.test(text), turn, index })))
  const at = (i: number, words: string[]) => words.every((word, n) => tokens[i + n]?.key === word)

  type Use = { at: number; end: number; first: string; who?: string | null }
  const uses: Use[] = []
  for (let i = 0; i < tokens.length; i++) {
    const { key: first, text, stop } = tokens[i]
    const handle = byHandle.get(first)
    if (handle) uses.push({ at: i, end: i, first, who: handle })
    const candidates = byFirst.get(first)
    if (!candidates) continue
    const use: Use = { at: i, end: i, first }
    const next = tokens[i + 1]?.turn === tokens[i].turn ? tokens[i + 1] : undefined
    const follows = ({ words, proper }: ReturnType<typeof surname>) =>
      !!next && at(i + 1, words) && tokens[i + words.length].turn === next.turn && (!stop || proper && upper(next.text))
    const match = candidates.flatMap(g => g.surnames.filter(follows).map(s => ({ name: g.name, length: s.words.length })))
      .sort((a, b) => b.length - a.length)[0]
    if (match) {
      use.who = match.name
      use.end = i + match.length
    } else if (otherSurnames.get(first)?.some(follows)) use.who = null
    else if (!upper(text)) continue
    else if (notAfter.get(first)?.some(words => at(i - words.length, words))) continue
    else if (next && !stop && upper(next.text) && !notSurname.has(next.key) && !byFirst.has(next.key) &&
      !candidates.some(g => g.unique)) use.who = null
    uses.push(use)
  }

  const found = new Map<string, Mention>()
  for (const [n, use] of uses.entries()) {
    const who = use.who === undefined ? infer(n) : use.who
    if (!who) continue
    const { turn, index } = tokens[use.at]
    const key = who + turn.rowid
    if (!found.has(key)) found.set(key, { name: who, passage: turn.rowid, spans: [] })
    found.get(key)!.spans.push([index, index + use.end - use.at])
  }
  return applyTags([...found.values()], turns, tags)

  function infer(n: number): string | null {
    const { at: i, first } = uses[n]
    const candidates = byFirst.get(first)!
    const present = candidates.filter(g => credited.has(g.name))
    // A full name nearby settles it, whether it is a guest or someone else. "Aric Mackie" also settles "Eric".
    const settles = (u: Use) => u.who !== undefined && (u.first === first || candidates.some(g => g.name === u.who))
    const before = uses.slice(0, n).findLast(u => settles(u) && i - u.at <= memory)
    const after = uses.slice(n + 1).find(u => settles(u) && u.at - i <= ahead)
    if (before && i - before.at <= near) return before.who!
    // Hosts are always present, so naming another Dave later doesn't change who "Dave" was.
    if (after && (after.who || !candidates.some(g => g.name in rules.hosts))) return after.who!
    if (present.length) return present[0].name
    let best: { name: string; distance: number } | undefined
    for (const g of candidates) for (const cue of g.cues) {
      for (let j = Math.max(0, i - near); j <= i + near; j++) {
        const distance = Math.abs(j - i)
        if (at(j, cue) && distance < (best?.distance ?? Infinity)) best = { name: g.name, distance }
      }
    }
    if (best) return best.name
    if (before?.who) return before.who
    return candidates.find(g => g.assumed(episodeNumber))?.name ?? null
  }
}

function applyTags(mentions: Mention[], turns: Turn[], tags: MentionTag[]): Mention[] {
  if (!tags.length) return mentions
  let spans = mentions.flatMap(({ name, passage, spans }) => spans.map(([first, last]) => ({ name, passage, first, last })))
  for (const { startMs, endMs, speakerId } of tags) {
    let name = speakerId && speakerNames.get(speakerId)
    for (const { rowid: passage, times } of turns) {
      if (!times?.length || times[0] >= endMs || times.at(-1)! < startMs) continue
      const first = times.findIndex(ms => ms >= startMs)
      const last = times.findLastIndex(ms => ms < endMs)
      if (first > last) continue
      spans = spans.filter(span => span.passage !== passage || span.last < first || span.first > last)
      if (name) spans.push({ name, passage, first, last })
      name = null // One tag is one mention, even if a later correction splits its words between speakers.
    }
  }
  const merged = new Map<string, Mention>()
  for (const { name, passage, first, last } of spans.sort((a, b) => a.passage - b.passage || a.first - b.first)) {
    const key = name + passage
    if (!merged.has(key)) merged.set(key, { name, passage, spans: [] })
    merged.get(key)!.spans.push([first, last])
  }
  return [...merged.values()]
}

/** Mentions that count towards a guest: outside their credited episodes and not in their own voice. */
export function resolveMentions(episodeId: string, turns: Turn[], tags: MentionTag[] = []): Mention[] {
  const speakers = new Map(turns.map(turn => [turn.rowid, turn.speaker.replace(/ \(recording\)$/, '')]))
  return resolveNames(episodeId, turns, tags).filter(({ name, passage }) =>
    !(name in rules.hosts) && !credits.get(episodeId)?.has(name) && speakers.get(passage) !== name)
}
