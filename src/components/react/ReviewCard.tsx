import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { autoUpdate } from '@floating-ui/dom'
import { ArrowLeft, ArrowRight, Check, Plus, RotateCcw, SquarePen, Undo2, X } from 'lucide-react'
import type { ReviewLine, ReviewSpot } from '../../lib/reviews'

const quiet = 'inline-flex h-9 items-center gap-2 rounded-lg px-3 font-medium ring-1 ring-zinc-950/10 ring-inset hover:bg-zinc-100 disabled:opacity-40 dark:ring-white/15 dark:hover:bg-white/10'
const solid = 'inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-950 px-3 font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200'
const icon = 'grid size-9 shrink-0 place-items-center rounded-lg hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-700'
const field = 'rounded-md border border-zinc-300 bg-white px-2 py-1.5 max-sm:text-base dark:border-zinc-600 dark:bg-zinc-900'
const width = 300

function LineEditor({ initial, most, voices, voiceName, busy, save, cancel }: {
  initial: ReviewLine[]
  /** Each line needs a word of the passage to take its time from. */
  most: number
  voices: string[]
  voiceName: (id: string) => string
  busy: boolean
  save: (lines: ReviewLine[]) => void
  cancel: () => void
}) {
  const [lines, setLines] = useState(initial)
  const ready = !busy && lines.some(line => line.text.trim()) && lines.every(line => line.speakerId || !line.text.trim())
  const update = (index: number, change: Partial<ReviewLine>) =>
    setLines(lines.map((line, i) => i === index ? { ...line, ...change } : line))
  // Adding or removing a line changes how the passage is divided, so the old word counts no longer apply.
  const divide = (next: ReviewLine[]) => setLines(next.map(({ speakerId, text }) => ({ speakerId, text })))
  return (
    <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); if (ready) save(lines) }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); cancel() } }}>
      {lines.map((line, i) => (
        <div key={i} className="space-y-1">
          <div className="flex gap-1">
            <select aria-label={`Speaker for line ${i + 1}`} value={line.speakerId} onChange={event => update(i, { speakerId: event.target.value })}
              className={`${field} min-w-0 flex-1`}>
              {!line.speakerId && <option value="">Choose a speaker</option>}
              {[...new Set([...voices, ...lines.map(l => l.speakerId).filter(Boolean)])].map(id => <option key={id} value={id}>{voiceName(id)}</option>)}
            </select>
            <button type="button" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1}
              onClick={() => divide(lines.filter((_, j) => j !== i))} className={icon}><X size={16} /></button>
          </div>
          <textarea autoFocus={i === 0} aria-label={`Words for line ${i + 1}`} rows={2} value={line.text}
            onChange={event => update(i, { text: event.target.value })}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.shiftKey) return
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }}
            className={`${field} block w-full`} />
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" aria-label="Add line" title="Add line" className={icon} disabled={lines.length >= most} onClick={() => divide([...lines, { speakerId: '', text: '' }])}><Plus size={16} /></button>
        <button type="button" className={`${quiet} ml-auto`} onClick={cancel}>Cancel</button>
        <button type="submit" className={solid} disabled={!ready}>Save</button>
      </div>
    </form>
  )
}

/** Offers answers for one uncertain passage, beside it where there is room. */
export function ReviewCard({ root, spot, now, position, count, voices, voiceName, busy, nextEpisode, choose, undo, go, replay, close }: {
  root: RefObject<HTMLDivElement | null>
  spot: ReviewSpot
  now: ReviewLine[]
  position: number
  count: number
  voices: string[]
  voiceName: (id: string) => string
  busy: boolean
  nextEpisode?: { href: string; label: string }
  choose: (label: string, lines: ReviewLine[] | null) => void
  undo: () => void
  go: (step: number) => void
  replay: () => void
  close: () => void
}) {
  const card = useRef<HTMLElement>(null)
  const [editing, setEditing] = useState<ReviewLine[] | null>(null)
  useEffect(() => setEditing(null), [spot.id])

  useLayoutEffect(() => {
    const el = card.current!
    const transcript = root.current!
    function rect() {
      const marks = [...transcript.querySelectorAll(`[data-spot="${CSS.escape(spot.id)}"]`)].map(mark => mark.getBoundingClientRect())
      const column = transcript.getBoundingClientRect()
      const top = Math.min(...marks.map(mark => mark.top))
      const bottom = Math.max(...marks.map(mark => mark.bottom))
      return marks.length ? new DOMRect(column.left, top, column.width, bottom - top) : column
    }
    function place() {
      const passage = rect()
      const bottom = innerHeight - (document.querySelector('[data-player]')?.clientHeight ?? 0)
      if (innerWidth < 640) {
        Object.assign(el.style, { left: '0', right: '0', top: 'auto', bottom: innerHeight - bottom + 'px', width: 'auto', visibility: 'visible' })
        return
      }
      const limit = bottom - el.offsetHeight - 10
      const beside = passage.right + 24 + width + 10 <= document.documentElement.clientWidth
      const below = passage.bottom + 8
      const top = beside ? Math.max(10, Math.min(passage.top - 8, limit)) : below <= limit ? below : passage.top - el.offsetHeight - 8
      const hidden = !beside && (passage.bottom < 0 || passage.top > bottom)
      Object.assign(el.style, { left: (beside ? passage.right + 24 : passage.right - width) + 'px', right: 'auto', bottom: 'auto',
        top: top + 'px', width: width + 'px', visibility: hidden ? 'hidden' : 'visible' })
    }
    place()
    return autoUpdate({ contextElement: transcript, getBoundingClientRect: rect }, el, place)
  }, [root, spot.id])

  const choices = [...spot.options, { label: 'Leave as is', note: undefined, lines: null }]
  const wording = now.map(line => line.text).join(' ')

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"]') || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [role="slider"], [role="listbox"]')) return
      if (card.current?.style.visibility === 'hidden') return
      const pick = choices[Number(event.key) - 1]
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
      else if (event.key === 'r') replay()
      else if (spot.answer || editing) return
      else if (event.key === 'e') setEditing(now)
      else if (pick) choose(pick.label, pick.lines)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <section ref={card} aria-label="Uncertain passage" style={{ visibility: 'hidden' }}
      // Space should go back to playing the audio after a click.
      onClick={event => { if (event.detail && event.target instanceof Element) event.target.closest('button')?.blur() }}
      className="fixed z-30 max-h-[60dvh] overflow-y-auto border-zinc-200 bg-white p-3 text-sm shadow-xl max-sm:border-t sm:rounded-xl sm:border dark:border-zinc-700 dark:bg-zinc-800">
      <div className="flex items-center">
        <span className="mr-auto pl-1 tabular-nums text-zinc-500 dark:text-zinc-400">{position} of {count}</span>
        <button type="button" aria-label="Replay" title="Replay (R)" className={icon} onClick={replay}><RotateCcw size={20} strokeWidth={1.75}>
            <path d="M10 8.5v7l5.5-3.5z" fill="currentColor" strokeWidth={1} />
          </RotateCcw></button>
        <button type="button" aria-label="Previous" title="Previous (←)" className={icon} disabled={count < 2} onClick={() => go(-1)}><ArrowLeft size={16} /></button>
        <button type="button" aria-label="Next" title="Next (→)" className={icon} disabled={count < 2} onClick={() => go(1)}><ArrowRight size={16} /></button>
        <button type="button" aria-label="Close" title="Close (Esc)" className={icon} onClick={close}><X size={16} /></button>
      </div>
      <h2 aria-live="polite" className="mt-1 px-1 font-semibold text-pretty">{spot.question}</h2>
      {spot.answer ? (
        <>
          <div className="mt-3 flex items-center gap-2 pl-1">
            <Check size={18} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="min-w-0 font-medium">{spot.answer.label}</span>
            <button type="button" className={`${quiet} ml-auto`} disabled={busy} onClick={undo}><Undo2 size={16} />Undo</button>
          </div>
          {nextEpisode && <a href={nextEpisode.href} className={`${quiet} mt-3`}>{nextEpisode.label}<ArrowRight size={16} /></a>}
        </>
      ) : editing ? (
        <LineEditor initial={editing} most={wording.split(' ').length} voices={voices} voiceName={voiceName} busy={busy} cancel={() => setEditing(null)} save={lines => choose('Edited', lines)} />
      ) : (
        <>
          <ol className="mt-2 space-y-1">
            {choices.map((choice, i) => {
              const lines = choice.lines ?? []
              const text = choice.lines ? lines.map(line => line.text).join(' ') : wording
              // The transcript already shows the words, so repeat them only when the choice divides or changes them.
              const detail = lines.length > 1 || text !== wording
              return (
                <li key={i}>
                  <button type="button" disabled={busy} aria-keyshortcuts={String(i + 1)} onClick={() => choose(choice.label, choice.lines)}
                    className="flex w-full gap-2 rounded-lg p-2 text-left ring-1 ring-zinc-950/10 ring-inset hover:bg-zinc-50 disabled:opacity-50 dark:ring-white/15 dark:hover:bg-white/5">
                    <span aria-hidden="true" className="w-4 shrink-0 text-center tabular-nums text-zinc-400 max-sm:hidden">{i + 1}</span>
                    <span className="min-w-0">
                      <span className="font-medium">{choice.label}</span>
                      {choice.note && <span className="block text-zinc-500 dark:text-zinc-400">{choice.note}</span>}
                      {text !== wording && <del className="block text-zinc-500 dark:text-zinc-400">{wording}</del>}
                      {detail && lines.map((line, j) => (
                        <span key={j} className="block text-zinc-500 dark:text-zinc-400">{voiceName(line.speakerId)}: {line.text}</span>
                      ))}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
          <button type="button" className={`${quiet} mt-2`} aria-keyshortcuts="e" onClick={() => setEditing(now)}><SquarePen size={16} />Edit</button>
        </>
      )}
    </section>
  )
}
