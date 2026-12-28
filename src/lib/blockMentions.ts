import { resolveNames } from './resolveMentions.ts'

type Turn = { key: string; paragraphs: { blockId: string; text: string }[][] }

/** For each transcript block, the speaker named at a word, keyed by that word's index. */
export function blockMentions(episodeId: string, turns: Turn[]) {
  const words = turns.map(turn => turn.paragraphs.flat().flatMap(block =>
    block.text.split(' ').map((_, index) => ({ blockId: block.blockId, index }))))
  const found = new Map<string, Map<number, string>>()
  const rows = turns.map((turn, rowid) =>
    ({ rowid, speaker: turn.key, body: turn.paragraphs.flat().map(block => block.text).join(' ') }))
  for (const { name, passage, spans } of resolveNames(episodeId, rows)) {
    for (const [first] of spans) {
      const { blockId, index } = words[passage][first]
      if (!found.has(blockId)) found.set(blockId, new Map())
      found.get(blockId)!.set(index, name)
    }
  }
  return found
}
