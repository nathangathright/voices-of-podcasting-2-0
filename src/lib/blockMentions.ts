import { resolveNames } from './resolveMentions.ts'
import type { MentionTag } from './transcript.ts'
import type { Passage } from './transcriptSelection.ts'

type Turn = { key: string; paragraphs: { blockId: string; text: string; wordStartsMs?: number[] }[][] }

/** For each transcript block, the speaker named at a word, keyed by that word's index. */
export function blockMentions(episodeId: string, turns: Turn[], tags: MentionTag[] = []) {
  const words = turns.map(turn => turn.paragraphs.flat().flatMap(block =>
    block.text.split(' ').map((_, index) => ({ blockId: block.blockId, index }))))
  const found = new Map<string, Map<number, string>>()
  const rows = turns.map((turn, rowid) => {
    const blocks = turn.paragraphs.flat()
    return { rowid, speaker: turn.key, body: blocks.map(block => block.text).join(' '),
      times: blocks.flatMap(block => block.wordStartsMs ?? []) }
  })
  for (const { name, passage, spans } of resolveNames(episodeId, rows, tags)) {
    for (const [first] of spans) {
      const { blockId, index } = words[passage][first]
      if (!found.has(blockId)) found.set(blockId, new Map())
      found.get(blockId)!.set(index, name)
    }
  }
  return found
}

/** The first speaker named between two times. */
export function mentionBetween(blocks: Passage[], mentions: ReturnType<typeof blockMentions>, start: number, end: number) {
  for (const block of blocks) {
    for (const [index, name] of mentions.get(block.blockId) ?? []) {
      const ms = block.wordStartsMs?.[index]
      if (ms !== undefined && ms >= Math.round(start * 1000) && ms < Math.round(end * 1000)) return name
    }
  }
}
