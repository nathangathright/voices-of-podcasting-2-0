import { useMemo, useState } from 'react'
import type { ReviewAnswer, ReviewSpot } from '../../lib/reviews'
import { isLocalSite } from './useCorrections'

type Answers = Record<string, ReviewAnswer | undefined>

/** The reader's answers to an episode's passages. Locally they are saved to the queue, otherwise in the browser. */
export function useReviews(episodeId: string, published: ReviewSpot[]) {
  const key = `episode-reviews:${episodeId}`
  const [answers, setAnswers] = useState<Answers>(() => {
    if (isLocalSite()) return Object.fromEntries(published.map(spot => [spot.id, spot.answer]))
    try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {} }
    catch { return {} }
  })

  /** Resolves to true once the answer is saved. */
  async function record(id: string, answer?: ReviewAnswer) {
    const next = { ...answers, [id]: answer }
    if (isLocalSite()) {
      const response = await fetch('/__reviews/' + episodeId, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, answer: answer ?? null }),
      })
      if (!response.ok) return false
    } else {
      try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* In memory only. */ }
    }
    setAnswers(next)
    return true
  }

  const spots = useMemo(() => published.map(spot => ({ ...spot, answer: answers[spot.id] })), [published, answers])
  return { spots, record }
}
