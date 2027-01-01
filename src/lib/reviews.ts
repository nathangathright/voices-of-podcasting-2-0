import { applyCorrections, type Passage, type SpeechCorrection } from './transcriptSelection.ts'

/** `words` is how many of the transcript's current words the line replaces. */
export type ReviewLine = { speakerId: string; text: string; words?: number }
export type ReviewOption = { label: string; note?: string; lines: ReviewLine[] }
export type ReviewAnswer = { label: string; changes: SpeechCorrection[] }
export type ReviewSpot = {
  id: string
  start: number
  end: number
  question: string
  /** The recommended option comes first. */
  options: ReviewOption[]
  answer?: ReviewAnswer
}

type Word = { text: string; start: number; end: number; speakerId: string }

export function wordsBetween(blocks: Passage[], start: number, end: number): Word[] {
  return blocks.flatMap(block => {
    const starts = block.wordStartsMs ?? []
    return block.text.split(' ').map((text, i) => ({
      text, start: starts[i] / 1000, speakerId: block.assignedSpeakerId,
      end: i + 1 < starts.length ? starts[i + 1] / 1000 : block.endSeconds,
    }))
  }).filter(word => word.start >= start && word.start < end)
}

/** Groups consecutive words by speaker, so the current text can be shown and edited as lines. */
export function currentLines(words: Word[]): Required<ReviewLine>[] {
  const lines: Required<ReviewLine>[] = []
  for (const word of words) {
    const last = lines.at(-1)
    if (last?.speakerId === word.speakerId) {
      last.text += ' ' + word.text
      last.words++
    } else lines.push({ speakerId: word.speakerId, text: word.text, words: 1 })
  }
  return lines
}

/** When each word starts, divided into the same lines as `currentLines`. */
export function wordTimes(words: Word[]): number[][] {
  let from = 0
  return currentLines(words).map(line => words.slice(from, from += line.words).map(word => word.start))
}

/** Turns the chosen lines into corrections, leaving out any that change nothing. */
export function reviewChanges(words: Word[], input: ReviewLine[]): SpeechCorrection[] {
  const lines = input.map(line => ({ ...line, text: line.text.trim().replace(/\s+/g, ' ') })).filter(line => line.text)
  if (!lines.length) throw Error('Write at least one line.')
  if (lines.length > words.length) throw Error(`This passage can hold at most ${words.length} lines.`)
  const counted = lines.every(line => line.words) && lines.reduce((sum, line) => sum + line.words!, 0) === words.length
  const total = lines.reduce((sum, line) => sum + line.text.split(' ').length, 0)
  let from = 0
  let written = 0
  return lines.flatMap((line, i) => {
    // Without word counts, share the time out by how much each line says.
    written += line.text.split(' ').length
    const left = lines.length - i - 1
    const to = counted ? from + line.words!
      : left ? Math.min(words.length - left, Math.max(from + 1, Math.round(words.length * written / total))) : words.length
    const covered = words.slice(from, to)
    from = to
    const original = covered.map(word => word.text).join(' ')
    if (original === line.text && covered.every(word => word.speakerId === line.speakerId)) return []
    return { start: covered[0].start, end: covered.at(-1)!.end, original, text: line.text, speakerId: line.speakerId }
  })
}

/** When each word of the lines would start if they were saved, or nothing if they can't be. */
export function lineTimes(blocks: Passage[], spot: { start: number; end: number }, lines: ReviewLine[]): number[][] | undefined {
  const words = wordsBetween(blocks, spot.start, spot.end)
  if (words.length < lines.length) return
  const saved = wordsBetween(applyCorrections(blocks, reviewChanges(words, lines)).blocks, spot.start, spot.end)
  const counts = lines.map(line => line.text.split(' ').length)
  if (counts.reduce((sum, count) => sum + count, 0) !== saved.length) return
  let from = 0
  return counts.map(count => saved.slice(from, from += count).map(word => word.start))
}
