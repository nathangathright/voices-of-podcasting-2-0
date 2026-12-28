import type { MentionTag, TranscriptBlock } from './transcript'

export type Passage = TranscriptBlock & { blockId: string; assignedSpeakerId: string }
type Selected = { start: number; end: number; original: string }
export type SpeechCorrection = Selected & { text: string; speakerId: string }
/** Marks the words as naming a speaker, or as naming nobody. The transcript stays the same. */
export type MentionCorrection = Selected & { mention: string | null }
export type Correction = SpeechCorrection | MentionCorrection

export const isMention = (change: Correction): change is MentionCorrection => 'mention' in change

export const mentionTag = ({ start, end, mention }: MentionCorrection): MentionTag =>
  ({ startMs: Math.round(start * 1000), endMs: Math.round(end * 1000), speakerId: mention })

// Keep existing correction IDs for live speakers. Clips are distinct VTT voices.
export function voiceLabels(speakers: { speakerId: string; displayName: string }[]) {
  const labels = new Map([['soundbite', 'Recorded audio']])
  for (const { speakerId, displayName } of speakers) {
    labels.set(speakerId, displayName)
    labels.set('recording:' + speakerId, displayName + ' (recording)')
  }
  return labels
}

function times(block: Passage) {
  if (block.wordStartsMs) return block.wordStartsMs.map(ms => ms / 1000)
  const words = block.text.split(' ')
  return words.map((_, i) => block.startSeconds + (block.endSeconds - block.startSeconds) * i / words.length)
}

// Measure offsets across the individual word spans.
function offset(node: Element, container: Node, index: number, fallback: number) {
  if (!node.contains(container)) return fallback
  const prefix = document.createRange()
  prefix.selectNodeContents(node)
  prefix.setEnd(container, index)
  return prefix.toString().length
}

export function readPassage(root: HTMLElement, range: Range, blocks: Map<string, Passage>) {
  if (range.collapsed || !root.contains(range.commonAncestorContainer)) return null
  const words: string[] = []
  const speakers = new Set<string>()
  let start = Infinity
  let end = 0
  for (const node of root.querySelectorAll<HTMLElement>('[data-cue]')) {
    if (!range.intersectsNode(node)) continue
    const block = blocks.get(node.dataset.cue!)
    if (!block) continue
    const from = offset(node, range.startContainer, range.startOffset, 0)
    const to = offset(node, range.endContainer, range.endOffset, block.text.length)
    const starts = times(block)
    let i = 0
    for (const match of block.text.matchAll(/\S+/g)) {
      if (match.index < to && match.index + match[0].length > from) {
        start = Math.min(start, starts[i])
        end = starts[i + 1] ?? block.endSeconds
        words.push(match[0])
        speakers.add(block.assignedSpeakerId)
      }
      i++
    }
  }
  if (!words.length) return null
  const text = words.join(' ')
  return { start, end, text, original: text, speakerId: speakers.size === 1 ? [...speakers][0] : '' }
}

/** Returns the same array when the passage no longer matches. */
export function applyCorrection(blocks: Passage[], change: Correction): Passage[] {
  const result: Passage[] = []
  const selected: Passage[] = []
  const tail: Passage[] = []
  for (const block of blocks) {
    if (block.endSeconds <= change.start) { result.push(block); continue }
    if (block.startSeconds >= change.end) { tail.push(block); continue }
    const starts = times(block)
    const words = block.text.split(' ')
    const cut = (time: number) => starts.filter(start => start < time).length
    const from = cut(change.start)
    const to = cut(change.end)
    function slice(a: number, b: number): Passage {
      return {
        ...block, blockId: block.blockId + ':' + a,
        text: words.slice(a,b).join(' '),
        startSeconds: starts[a], endSeconds: starts[b] ?? block.endSeconds,
        wordStartsMs: block.wordStartsMs?.slice(a,b),
      }
    }
    if (from) result.push(slice(0,from))
    if (to > from) selected.push(slice(from,to))
    if (to < words.length) tail.push(slice(to,words.length))
  }
  // Ignore stale drafts if the published transcript has been regenerated.
  if (!selected.length || selected.map(b => b.text).join(' ') !== change.original) return blocks
  if (isMention(change)) return [...blocks]
  if (change.text === change.original) {
    return result.concat(selected.map(b => ({...b, assignedSpeakerId: change.speakerId})), tail)
  }
  const oldStarts = selected.flatMap(times)
  const words = change.text.split(' ')
  const wordStartsMs = words.map((_, i) => {
    const position = i * oldStarts.length / words.length
    const j = Math.floor(position)
    const next = oldStarts[j+1] ?? change.end
    return Math.round(1000 * (oldStarts[j] + (position - j) * (next - oldStarts[j])))
  })
  return [...result, {...selected[0], assignedSpeakerId: change.speakerId, text: change.text,
    endSeconds: change.end, wordStartsMs}, ...tail]
}

/** Replay saved changes in order, skipping any that no longer match. */
export function applyCorrections(blocks: Passage[], changes: Correction[]) {
  const tags: MentionTag[] = []
  for (const change of changes) {
    const next = applyCorrection(blocks, change)
    if (next !== blocks && isMention(change)) tags.push(mentionTag(change))
    blocks = next
  }
  return { blocks, tags }
}
