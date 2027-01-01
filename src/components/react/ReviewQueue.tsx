import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { PassageToolbar } from './PassageToolbar'
import { ArrowLeft, ArrowRight, Check, LoaderCircle, Pause, Play, Plus, SquarePen, Undo2, X } from 'lucide-react'
import directory from '../../data/guests.generated.json'
import { currentLines, linePassages, lineTimes, reviewChanges, withoutAnswer, wordsBetween, type ReviewLine, type ReviewSpot } from '../../lib/reviews'
import { blockMentions, mentionBetween } from '../../lib/blockMentions'
import { formatTimestamp, groupSpeakerTurns, parseEnrichedVtt, type TranscriptBlock } from '../../lib/transcript'
import { applyCorrections, voiceLabels, type Correction, type Passage } from '../../lib/transcriptSelection'
import { useCorrections } from './useCorrections'

type Item = { episodeId: string; spot: ReviewSpot }
type Episode = typeof directory.episodes[number]

const labels = voiceLabels(directory.speakers)
const voiceIds = new Map([...labels].map(([id, name]) => [name, id]))
const quiet = 'inline-flex h-9 items-center gap-2 rounded-lg px-3 font-medium ring-1 ring-zinc-950/10 ring-inset hover:bg-zinc-100 disabled:opacity-40 dark:ring-white/15 dark:hover:bg-white/10'
const solid = 'inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-950 px-3 font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200'
const key = 'grid size-6 shrink-0 place-items-center rounded-md bg-zinc-100 text-xs font-semibold tabular-nums text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
const field = 'rounded-md border border-zinc-300 bg-white px-2 py-1.5 dark:border-zinc-600 dark:bg-zinc-900'
const leadIn = 4
const leadOut = 2

const voiceName = (id: string) => labels.get(id) || 'Unknown speaker'

function Words({ text, times }: { text: string; times?: number[] }) {
  return times ? text.split(' ').map((word, i) => (
    <Fragment key={i}>{i > 0 && ' '}<span data-start={times[i]}>{word}</span></Fragment>
  )) : text
}

function Lines({ lines, times }: { lines: ReviewLine[]; times?: number[][] }) {
  return lines.map((line, i) => (
    <span key={i} className="block">
      <b className="font-semibold">{voiceName(line.speakerId)}:</b> <Words text={line.text} times={times?.[i]} />
    </span>
  ))
}

/** Lines of the current transcript. Their words can be selected to correct them. */
function Passages({ passages }: { passages: Passage[] }) {
  return passages.map(passage => (
    <span key={passage.blockId} className="block">
      <b className="font-semibold select-none">{voiceName(passage.assignedSpeakerId)}:</b>{' '}
      <span data-cue={passage.blockId} className="cursor-text select-text">
        <Words text={passage.text} times={passage.wordStartsMs?.map(ms => ms / 1000)} />
      </span>
    </span>
  ))
}

function LineEditor({ initial, voices, busy, save, cancel }: {
  initial: ReviewLine[]
  voices: string[]
  busy: boolean
  save: (lines: ReviewLine[]) => void
  cancel: () => void
}) {
  const [lines, setLines] = useState(initial)
  const update = (index: number, change: Partial<ReviewLine>) =>
    setLines(lines.map((line, i) => i === index ? { ...line, ...change } : line))
  // Adding or removing a line changes how the passage is divided, so the old word counts no longer apply.
  const divide = (next: ReviewLine[]) => setLines(next.map(({ speakerId, text }) => ({ speakerId, text })))
  return (
    <form className="mt-4 space-y-2" onSubmit={event => { event.preventDefault(); save(lines) }}
      onKeyDown={event => { if (event.key === 'Escape') cancel() }}>
      {lines.map((line, i) => (
        <div key={i} className="flex flex-wrap gap-2 sm:flex-nowrap">
          <select aria-label={`Speaker for line ${i + 1}`} value={line.speakerId} onChange={event => update(i, { speakerId: event.target.value })}
            className={`${field} w-48 shrink-0`}>
            {!line.speakerId && <option value="">Choose a speaker</option>}
            {[...new Set([...voices, ...lines.map(l => l.speakerId).filter(Boolean)])].map(id => <option key={id} value={id}>{voiceName(id)}</option>)}
          </select>
          <textarea autoFocus={i === 0} aria-label={`Words for line ${i + 1}`} rows={2} value={line.text}
            onChange={event => update(i, { text: event.target.value })}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.shiftKey) return
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }}
            className={`${field} min-w-0 flex-1`} />
          <button type="button" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1}
            onClick={() => divide(lines.filter((_, j) => j !== i))}
            className="grid size-9 place-items-center rounded-lg hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-white/10"><X size={16} /></button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className={quiet} onClick={() => divide([...lines, { speakerId: '', text: '' }])}><Plus size={16} />Add line</button>
        <button type="button" className={`${quiet} ml-auto`} onClick={cancel}>Cancel</button>
        <button type="submit" className={solid} disabled={busy || lines.some(line => line.text.trim() && !line.speakerId)}>Save</button>
      </div>
    </form>
  )
}

function EpisodeSpot({ episode, spot, transcript, answered, go }: {
  episode: Episode
  spot: ReviewSpot
  transcript: TranscriptBlock[]
  answered: (answer: ReviewSpot['answer']) => void
  go: (step: number) => void
}) {
  const { base, changes, store, busy, message } = useCorrections(episode.episodeId, `episode-transcript-labels:${episode.episodeId}:vtt:passages`, transcript)
  const audio = useRef<HTMLAudioElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const transcriptBox = useRef<HTMLDivElement>(null)
  const [playback, setPlayback] = useState<'paused' | 'loading' | 'playing'>('paused')
  const [editing, setEditing] = useState<ReviewLine[] | null>(null)
  const [error, setError] = useState('')
  const saving = useRef(false)

  const { blocks, tags } = useMemo(() => {
    const passages: Passage[] = base.map((block, i) => ({ ...block, blockId: String(i), assignedSpeakerId: voiceIds.get(block.sourceSpeakerKey ?? '') ?? '' }))
    return applyCorrections(passages, changes)
  }, [base, changes])
  const words = useMemo(() => wordsBetween(blocks, spot.start, spot.end), [blocks, spot])
  const now = useMemo(() => currentLines(words), [words])
  const [before, current, after] = useMemo(() => [
    wordsBetween(blocks, spot.start - 6, spot.start), words, wordsBetween(blocks, spot.end, spot.end + 5),
  ].map(linePassages), [blocks, spot, words])
  const shown = useMemo(() => [...before, ...current, ...after], [before, current, after])
  const mentions = useMemo(() => blockMentions(episode.episodeId, groupSpeakerTurns(blocks), tags), [episode, blocks, tags])
  const optionTimes = useMemo(() => spot.options.map(option => lineTimes(blocks, spot, option.lines)), [blocks, spot])
  const voices = useMemo(() => {
    const people = [...directory.speakers.filter(s => s.roleBucket === 'host'), ...episode.guests].map(s => s.speakerId)
    return [...new Set([...people, 'soundbite', ...people.map(id => 'recording:' + id)])]
  }, [episode])
  const from = Math.max(0, spot.start - leadIn)
  const to = spot.end + leadOut

  function play() {
    const element = audio.current
    if (!element) return
    if (!element.paused) return element.pause()
    // Try again if neither source loaded.
    if (element.networkState === element.NETWORK_NO_SOURCE) {
      setError('')
      element.load()
    }
    if (element.currentTime < from || element.currentTime >= to - 0.2) element.currentTime = from
    // The browser may block playback until the first click or key press.
    void element.play().catch(() => {})
  }

  useEffect(() => {
    const element = audio.current
    setEditing(null)
    setError('')
    if (!element) return
    element.pause()
    element.currentTime = from
    if (!spot.answer) void element.play().catch(() => {})
    // Stop at the end of the clip.
    let frame = 0
    function watch() {
      if (element!.currentTime >= to) element!.pause()
      if (!element!.paused) frame = requestAnimationFrame(watch)
    }
    element.addEventListener('play', watch)
    return () => { cancelAnimationFrame(frame); element.removeEventListener('play', watch); element.pause() }
  }, [spot.id])

  // Mark the word being spoken in the current transcript and in every option.
  useEffect(() => {
    const element = audio.current
    if (!element) return
    let frame = 0
    function sync() {
      cancelAnimationFrame(frame)
      const time = element!.currentTime
      for (const list of root.current?.querySelectorAll<HTMLElement>('[data-lines]') ?? []) {
        const words = [...list.querySelectorAll<HTMLElement>('[data-start]')]
        const word = time < Number(list.dataset.lines) ? words.findLast(word => Number(word.dataset.start) <= time) ?? null : null
        const last = list.querySelector('[aria-current="time"]')
        if (last === word) continue
        last?.removeAttribute('aria-current')
        word?.setAttribute('aria-current', 'time')
      }
      if (!element!.paused) frame = requestAnimationFrame(sync)
    }
    sync()
    element.addEventListener('play', sync)
    element.addEventListener('seeked', sync)
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('play', sync)
      element.removeEventListener('seeked', sync)
    }
  }, [blocks, spot, editing])

  async function record(answer: ReviewSpot['answer']) {
    const response = await fetch('/__reviews/' + episode.episodeId, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: spot.id, answer: answer ?? null }),
    })
    if (!response.ok) throw Error('The transcript was saved, but this answer was not recorded.')
    answered(answer)
  }

  async function run(action: () => Promise<void>) {
    if (busy || saving.current) return
    saving.current = true
    setError('')
    try { await action() } catch (error) { setError((error as Error).message) } finally { saving.current = false }
  }

  const choose = (label: string, lines: ReviewLine[] | null) => run(async () => {
    const next = lines ? reviewChanges(words, lines) : []
    if (next.length && !await store([...changes, ...next])) throw Error('Not saved. Reload the page and try again.')
    await record({ label, changes: next })
    go(1)
  })

  // Corrections from the selection tooltip add up, so stay on the passage.
  const correct = (change: Correction) => run(async () => {
    if (!await store([...changes, change])) throw Error('Not saved. Reload the page and try again.')
    await record({ label: spot.answer?.label ?? 'Corrected', changes: [...spot.answer?.changes ?? [], change] })
  })

  const undo = () => run(async () => {
    const kept = withoutAnswer(changes, spot.answer!)
    if (kept.length !== changes.length && !await store(kept)) throw Error('Not undone. Reload the page and try again.')
    await record(undefined)
  })

  const choices = [...spot.options, { label: 'Leave as is', note: undefined, lines: null }]

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"]') || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return
      if (event.key === ' ') play()
      else if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
      else if (spot.answer || editing) return
      else if (event.key === 'e') setEditing(spot.options[0]?.lines ?? now)
      else if (choices[Number(event.key) - 1]) { const pick = choices[Number(event.key) - 1]; void choose(pick.label, pick.lines) }
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div ref={root}>
      <audio ref={audio} preload="auto" onPlay={() => setPlayback('loading')} onWaiting={() => setPlayback('loading')}
        onPlaying={() => setPlayback('playing')} onPause={() => setPlayback('paused')}>
        {/* The cached recording starts at once. The podcast's host can take many seconds. */}
        <source src={`/__reviews/${episode.episodeId}.mp3`} type="audio/mpeg" />
        <source src={episode.audioUrl ?? undefined} type="audio/mpeg" onError={() => { audio.current?.pause(); setError('Audio unavailable') }} />
      </audio>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={play} className={solid} aria-keyshortcuts="Space">
          {playback === 'playing' ? <><Pause size={16} className="fill-current" />Pause</>
            : playback === 'loading' ? <><LoaderCircle size={16} className="motion-safe:animate-spin" />Loading…</>
            : <><Play size={16} className="fill-current" />Play clip</>}
        </button>
        <a className="text-zinc-500 underline-offset-2 hover:underline dark:text-zinc-400" target="_blank" href={`${episode.pagePath}?t=${words[0]?.start ?? spot.start}`}>
          Episode {episode.episodeNumber} at {formatTimestamp(spot.start)}
        </a>
      </div>
      <h2 className="mt-5 text-lg font-semibold text-balance">{spot.question}</h2>
      <PassageToolbar root={transcriptBox} blocks={shown} speakers={directory.speakers} busy={busy} save={correct}
        mentionedIn={(start, end) => voiceIds.get(mentionBetween(blocks, mentions, start, end) ?? '')} />
      <div ref={transcriptBox} data-lines={shown.at(-1)?.endSeconds ?? spot.end} className="mt-3 rounded-lg bg-zinc-50 p-4 leading-7 text-zinc-500 dark:bg-white/5 dark:text-zinc-400">
        <Passages passages={before} />
        <span className="my-1 block rounded bg-amber-200/60 px-1.5 text-zinc-950 dark:bg-amber-400/20 dark:text-white"><Passages passages={current} /></span>
        <Passages passages={after} />
      </div>
      {spot.answer ? (
        <div className="mt-4 flex items-center gap-3">
          <Check size={18} className="text-emerald-600 dark:text-emerald-400" />
          <span className="font-medium">{spot.answer.label}</span>
          <button type="button" className={`${quiet} ml-auto`} disabled={busy} onClick={undo}><Undo2 size={16} />Undo</button>
          <button type="button" className={solid} onClick={() => go(1)}>Next<ArrowRight size={16} /></button>
        </div>
      ) : editing ? (
        <LineEditor initial={editing} voices={voices} busy={busy} cancel={() => setEditing(null)} save={lines => choose('Edited', lines)} />
      ) : (
        <>
          <ol className="mt-4 space-y-2">
            {choices.map((choice, i) => (
              <li key={choice.label} className="flex items-stretch gap-1">
                <button type="button" disabled={busy} aria-keyshortcuts={String(i + 1)} onClick={() => choose(choice.label, choice.lines)}
                  className="flex min-w-0 flex-1 gap-3 rounded-lg p-3 text-left ring-1 ring-zinc-950/10 ring-inset hover:bg-zinc-50 disabled:opacity-50 dark:ring-white/15 dark:hover:bg-white/5">
                  <span className={key}>{i + 1}</span>
                  <span className="min-w-0">
                    <span className="font-medium">{choice.label}</span>
                    {i === 0 && choice.lines && <span className="ml-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">Recommended</span>}
                    {choice.note && <span className="block text-zinc-500 dark:text-zinc-400">{choice.note}</span>}
                    {choice.lines && <span data-lines={spot.end} className="mt-1 block leading-6"><Lines lines={choice.lines} times={optionTimes[i]} /></span>}
                  </span>
                </button>
                {choice.lines && (
                  <button type="button" aria-label={`Edit ${choice.label}`} title="Edit first" onClick={() => setEditing(choice.lines)}
                    className="grid w-10 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/10"><SquarePen size={16} /></button>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      <p role="status" className="mt-3 min-h-5 text-red-700 dark:text-red-400">{error || (['Local files unavailable', 'Not saved to disk', 'File changed. Reload before saving.'].includes(message) ? message : '')}</p>
    </div>
  )
}

function EpisodeReview(props: Omit<Parameters<typeof EpisodeSpot>[0], 'transcript'>) {
  const [transcript, setTranscript] = useState<TranscriptBlock[] | null>()
  useEffect(() => {
    fetch(`/transcripts/${props.episode.episodeId}.vtt`).then(response => {
      if (!response.ok) throw Error()
      return response.text()
    }).then(vtt => setTranscript(parseEnrichedVtt(vtt))).catch(() => setTranscript(null))
  }, [props.episode.episodeId])
  if (transcript === null) return <p>Transcript unavailable.</p>
  return transcript ? <EpisodeSpot {...props} transcript={transcript} /> : <p className="min-h-96 text-zinc-500">Loading…</p>
}

/** A local queue of passages that need someone to listen and choose who said what. */
export default function ReviewQueue() {
  const [items, setItems] = useState<Item[] | null>()
  const [index, setIndex] = useState(0)

  useEffect(() => {
    fetch('/__reviews').then(response => {
      if (!response.ok) throw Error()
      return response.json()
    }).then((reviews: { episodeId: string; spots: ReviewSpot[] }[]) => {
      const next = reviews.flatMap(({ episodeId, spots }) => spots.map(spot => ({ episodeId, spot })))
      setItems(next)
      setIndex(Math.max(0, next.findIndex(item => !item.spot.answer)))
    }).catch(() => setItems(null))
  }, [])

  if (items === undefined) return null
  if (!items?.length) return <p className="p-4">{items ? 'Nothing to review.' : 'Reviews unavailable. Restart the dev server and reload.'}</p>
  const item = items[index]
  const episode = directory.episodes.find(e => e.episodeId === item.episodeId)
  const done = items.filter(i => i.spot.answer).length
  const go = (step: number) => setIndex(i => Math.min(items.length - 1, Math.max(0, i + step)))

  return (
    <section className="mx-auto max-w-3xl bg-white p-4 text-sm sm:p-6 lg:rounded-xl lg:shadow-sm lg:ring-1 lg:ring-zinc-950/10 dark:bg-zinc-900 lg:dark:ring-white/10">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Review</h1>
        <span className="ml-auto tabular-nums text-zinc-500 dark:text-zinc-400">{done} of {items.length} answered</span>
        <button type="button" aria-label="Previous" aria-keyshortcuts="ArrowLeft" className={quiet} disabled={!index} onClick={() => go(-1)}><ArrowLeft size={16} /></button>
        <button type="button" aria-label="Next" aria-keyshortcuts="ArrowRight" className={quiet} disabled={index === items.length - 1} onClick={() => go(1)}><ArrowRight size={16} /></button>
      </div>
      <progress className="mt-3 mb-5 block h-1 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:bg-emerald-600 [&::-webkit-progress-bar]:bg-zinc-200 [&::-webkit-progress-value]:bg-emerald-600 dark:[&::-webkit-progress-bar]:bg-zinc-700"
        aria-label="Answered" value={done} max={items.length} />
      {done === items.length && <p className="mb-5 font-medium">All answered. Run <code>npm run build</code>, then commit the correction logs.</p>}
      {episode ? (
        <EpisodeReview key={item.episodeId} episode={episode} spot={item.spot} go={go}
          answered={answer => setItems(items.map(i => i === item ? { ...i, spot: { ...i.spot, answer } } : i))} />
      ) : <p>Episode not found.</p>}
      <p className="mt-2 hidden text-xs text-zinc-500 sm:block dark:text-zinc-400">
        Select words in the transcript to correct them yourself. Keys: 1–9 to answer, E to edit the recommendation, Space to play, ← and → to move.
      </p>
    </section>
  )
}
