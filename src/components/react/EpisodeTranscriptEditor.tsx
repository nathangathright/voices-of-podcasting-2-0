import { GitHubIcon } from './GitHubIcon'
import { Save, Undo2 } from 'lucide-react'
import { SpeakerAvatar } from './SpeakerAvatar'
import { MentionAvatar } from './MentionAvatar'
import { blockMentions, mentionBetween } from '../../lib/blockMentions'
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SyncToAudio } from './SyncToAudio'
import { formatCompactWords, formatWords } from '../../lib/social'
import { TranscriptPlayer } from './TranscriptPlayer'
import { PassageToolbar } from './PassageToolbar'
import { useCorrections } from './useCorrections'
import { issueUrls, quote } from '../../lib/proposals'
import { ReviewCard } from './ReviewCard'
import { useReviews } from './useReviews'
import { currentLines, reviewChanges, unsettledSpots, withoutAnswer, wordsBetween, type EpisodeReview, type ReviewAnswer, type ReviewLine } from '../../lib/reviews'
import { applyCorrections, isMention, voiceLabels, type Correction, type Passage } from '../../lib/transcriptSelection'
import { groupSpeakerTurns, divideTurns, snapChapters, splitAtTimes, currentPassage, currentWord, formatExactTimestamp, formatTimestamp, type Chapter, type MentionTag, type TranscriptBlock } from '../../lib/transcript'
import { getGithubIssueUrl } from '../../lib/site'

const wordLeadInMs = 250
const clipLeadIn = 4
const clipLeadOut = 2
const toolbarButton = 'inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-zinc-950 font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-50'

type SpeakerOption = {
  speakerId: string
  displayName: string
  roleBucket: string
  avatarUrl?: string | null
}

type EditorBlock = Passage

function getAssignableSpeakers(speakers: SpeakerOption[], episodeGuestSpeakerIds: string[]) {
  const guestSet = new Set(episodeGuestSpeakerIds)

  const hosts = speakers
    .filter((speaker) => speaker.roleBucket === 'host')
    .sort((left, right) => left.displayName.localeCompare(right.displayName))

  const episodeGuests = speakers
    .filter((speaker) => guestSet.has(speaker.speakerId))
    .sort((left, right) => left.displayName.localeCompare(right.displayName))

  const seenSpeakerIds = new Set<string>()

  return [...hosts, ...episodeGuests].filter((speaker) => {
    if (seenSpeakerIds.has(speaker.speakerId)) {
      return false
    }
    seenSpeakerIds.add(speaker.speakerId)
    return true
  })
}

// Keep text nodes stable while the playback highlight moves through a selection.
const TimedWords = memo(function TimedWords({ block, mentions, speakers }: {
  block: EditorBlock
  mentions?: Map<number, string>
  speakers: Map<string, SpeakerOption>
}) {
  const starts = block.wordStartsMs
  if (!starts) return block.text
  return block.text.split(' ').map((word, index) => {
    const mentioned = speakers.get(mentions?.get(index) ?? '')
    return (
      <Fragment key={index}>
        {index > 0 && ' '}
        <span data-start-ms={starts[index]} className={mentioned && 'whitespace-nowrap'}>
          {mentioned && <MentionAvatar speaker={mentioned} />}{word}
        </span>
      </Fragment>
    )
  })
})

export default function EpisodeTranscriptEditor({
  audioUrl,
  chapters: published,
  review,
  episodeId,
  episodeTitle,
  episodeUrl,
  transcriptUrl,
  transcriptBlocks,
  mentionTags,
  speakers,
  episodeGuestSpeakerIds,
  sourceSpeakerHints = {},
}: {
  audioUrl?: string | null
  chapters: Chapter[]
  review: EpisodeReview
  episodeId: string
  episodeTitle: string
  episodeUrl?: string | null
  transcriptUrl?: string | null
  transcriptBlocks: TranscriptBlock[]
  mentionTags: MentionTag[]
  speakers: SpeakerOption[]
  episodeGuestSpeakerIds: string[]
  sourceSpeakerHints?: Record<
    string,
    {
      suggestedSpeakerId?: string | null
      existingSpeakerId?: string | null
    }
  >
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rowRefs = useRef<Record<string, HTMLSpanElement | null>>({})
  const enriched = Boolean(transcriptBlocks[0]?.wordStartsMs)
  const storageKey = `episode-transcript-labels:${episodeId}${enriched ? ':vtt' : ''}`
  const root = useRef<HTMLDivElement>(null)
  const {base, changes, store, busy, unsaved} = useCorrections(episodeId, storageKey + ':passages', transcriptBlocks)
  const [assignments, setAssignments] = useState<Record<string,string>>({})
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null)

  const speakerLookup = useMemo(
    () => new Map(speakers.map((speaker) => [speaker.speakerId, speaker])),
    [speakers],
  )
  const assignableSpeakers = useMemo(
    () => getAssignableSpeakers(speakers, episodeGuestSpeakerIds),
    [episodeGuestSpeakerIds, speakers],
  )

  const labels = useMemo(() => voiceLabels(speakers), [speakers])
  const voiceIds = useMemo(() => new Map([...labels].map(([id, name]) => [name, id])), [labels])
  const original = useMemo<EditorBlock[]>(
    () =>
      base.map((block, index) => {
        const blockId = `${index}:${block.startSeconds.toFixed(3)}-${block.endSeconds.toFixed(3)}`
        const detectedSpeakerId = block.wordStartsMs
          ? voiceIds.get(block.sourceSpeakerKey ?? '') ?? ''
          : ''
        return {
          ...block,
          blockId,
          assignedSpeakerId: assignments[blockId] ?? detectedSpeakerId,
        }
      }),
    [assignments, base, voiceIds],
  )

  const chapters = useMemo(() => snapChapters(base, published), [base, published])
  const corrected = useMemo(() => applyCorrections(original, changes), [original, changes])
  const { spots: queue, record } = useReviews(episodeId, review.spots)
  const [activeSpotId, setActiveSpotId] = useState<string | null>(null)
  const spots = useMemo(() => {
    const open = new Set(unsettledSpots(corrected.blocks, queue))
    // An answer's corrections are saved before the answer, so keep its passage meanwhile.
    return queue.filter(spot => spot.answer || spot.id === activeSpotId || open.has(spot))
  }, [corrected, queue, activeSpotId])
  const activeSpot = spots.find(spot => spot.id === activeSpotId)
  const spotWords = useMemo(() => activeSpot ? wordsBetween(corrected.blocks, activeSpot.start, activeSpot.end) : [], [activeSpot, corrected])
  const { blocks, tags } = useMemo(() => ({
    blocks: splitAtTimes(corrected.blocks,
      [...chapters.map(chapter => chapter.startTime), ...spots.flatMap(spot => [spot.start, spot.end])]),
    // Local saves replay every change over the baseline, so they already include the published tags.
    tags: base === transcriptBlocks ? [...mentionTags, ...corrected.tags] : corrected.tags,
  }), [corrected, spots, base, transcriptBlocks, mentionTags, chapters])
  const spotAt = (block: Passage) => spots.find(spot => (!spot.answer || spot === activeSpot) &&
    block.startSeconds >= spot.start - 0.001 && block.startSeconds < spot.end - 0.001)
  const participants = useMemo(() => {
    const totals = new Map<string, number>()
    for (const block of corrected.blocks) {
      const id = block.assignedSpeakerId
      if (!id) continue
      const count = block.wordStartsMs?.length ?? block.text.trim().split(/\s+/).length
      totals.set(id, (totals.get(id) ?? 0) + count)
    }
    return assignableSpeakers.filter(s => totals.has(s.speakerId)).map(s => ({
      ...s, count: totals.get(s.speakerId)!,
    }))
  }, [corrected, assignableSpeakers])

  const turns = useMemo(() => groupSpeakerTurns(blocks), [blocks])
  const sections = useMemo(() => divideTurns(turns, chapters), [turns, chapters])
  const mentions = useMemo(() => blockMentions(episodeId, turns, tags), [episodeId, turns, tags])
  const speakersByName = useMemo(() => new Map(speakers.map(speaker => [speaker.displayName, speaker])), [speakers])
  const selectedBlockIndex = useMemo(
    () => blocks.findIndex((block) => block.blockId === selectedBlockId),
    [blocks, selectedBlockId],
  )
  const selectedBlock = selectedBlockIndex >= 0 ? blocks[selectedBlockIndex] : null
  useEffect(() => {
    try { setAssignments(JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}) }
    catch { /* Ignore malformed legacy assignments. */ }
  }, [storageKey])

  useEffect(() => {
    if (blocks.length === 0) {
      setSelectedBlockId(null)
      return
    }

    if (selectedBlockId && blocks.some((block) => block.blockId === selectedBlockId)) {
      return
    }

    setSelectedBlockId(blocks[0].blockId)
  }, [blocks, selectedBlockId])

  const jumped = useRef(false)
  useEffect(() => {
    if (busy || jumped.current) return
    const raw = new URLSearchParams(location.search).get('t')
    if (!raw || !/^\d+(?:\.\d{1,3})?$/.test(raw)) return
    const ms = Math.round(Number(raw) * 1000)
    const word = root.current?.querySelector(`[data-start-ms="${ms}"]`)
    word?.scrollIntoView({ block: 'center', behavior: 'instant' })
    const audio = audioRef.current
    if (!audio) return
    function seek() {
      if (!audio || ms / 1000 > audio.duration) return
      audio.currentTime = ms / 1000
      jumped.current = true
    }
    if (audio.readyState) seek()
    else audio.addEventListener('loadedmetadata', seek, { once: true })
    return () => audio.removeEventListener('loadedmetadata', seek)
  }, [busy])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }
    const element = audio

    let frame = 0
    let highlighted: Element | null = null
    function sync() {
      cancelAnimationFrame(frame)
      const time = element.currentTime
      const block = blocks[currentPassage(blocks, time)]
      const index = block ? currentWord(block, time) : -1
      const word = index < 0 ? null : rowRefs.current[block.blockId]?.children[index] ?? null
      if (highlighted !== word) {
        highlighted?.removeAttribute('aria-current')
        word?.setAttribute('aria-current', 'time')
        highlighted = word
      }
      if (!element.paused) frame = requestAnimationFrame(sync)
    }
    sync()
    element.addEventListener('play', sync)
    element.addEventListener('seeked', sync)
    return () => {
      cancelAnimationFrame(frame)
      highlighted?.removeAttribute('aria-current')
      element.removeEventListener('play', sync)
      element.removeEventListener('seeked', sync)
    }
  }, [blocks])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"]') || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      const target = event.target instanceof HTMLElement ? event.target : null
      if (
        target &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.closest('[role="dialog"]') || target.closest('[role="listbox"]') ||
          target.closest('[role="option"]'))
      ) {
        return
      }

      const key = event.key.toLowerCase()

      if (key === 'j') {
        event.preventDefault()
        selectBlockByIndex((selectedBlockIndex >= 0 ? selectedBlockIndex : -1) + 1)
        return
      }

      if (key === 'k') {
        event.preventDefault()
        selectBlockByIndex((selectedBlockIndex >= 0 ? selectedBlockIndex : blocks.length) - 1)
        return
      }

      if (key === 'p' && selectedBlock) {
        event.preventDefault()
        handleSeek(selectedBlock.startSeconds)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [blocks, selectedBlock, selectedBlockIndex])

  function selectBlockByIndex(index: number) {
    if (blocks.length === 0) {
      return
    }

    const clampedIndex = Math.max(0, Math.min(index, blocks.length - 1))
    const id = blocks[clampedIndex].blockId
    setSelectedBlockId(id)
    rowRefs.current[id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  function mentionedIn(start: number, end: number) {
    return speakersByName.get(mentionBetween(blocks, mentions, start, end) ?? '')?.speakerId
  }

  const leftAsIs = useMemo(() => spots.filter(spot => spot.answer && !spot.answer.changes.length), [spots])
  const proposals = useMemo(() => {
    const time = (range: { start: number; end: number }) => `- ${formatExactTimestamp(range.start)}–${formatExactTimestamp(range.end)}`
    const lines = changes.map(change => {
      if (isMention(change)) {
        const mentioned = change.mention ? labels.get(change.mention) ?? change.mention : 'Not a speaker'
        return `${time(change)} · Mention\n  Text: ${quote(change.original)}\n  Speaker: ${mentioned}`
      }
      const name = labels.get(change.speakerId) ?? change.speakerId
      return `${time(change)} · ${name}\n  ${change.text === change.original ? `Text: ${quote(change.text)}` : `Original: ${quote(change.original)}\n  Correction: ${change.text}`}`
    })
    lines.push(...leftAsIs.map(spot =>
      `${time(spot)} · Leave as is\n  Text: ${wordsBetween(corrected.blocks, spot.start, spot.end).map(word => word.text).join(' ')}`))
    return issueUrls(getGithubIssueUrl(), `[Transcript correction] ${episodeId} · ${episodeTitle}`,
      [episodeUrl, transcriptUrl].filter(link => link != null), lines)
  }, [changes, leftAsIs, corrected, labels, episodeId, episodeTitle, episodeUrl, transcriptUrl])
  // Each press opens the next issue, even after leaving the page for GitHub and coming back.
  const proposedKey = `episode-proposed:${episodeId}`
  const [proposed, setProposed] = useState<{ urls: string[]; next: number }>(() => {
    try { return JSON.parse(localStorage.getItem(proposedKey) ?? '') }
    catch { return { urls: [], next: 0 } }
  })
  const nextIssue = proposed.urls.join() === proposals.join() ? proposed.next : 0

  function handleOpenIssue() {
    const url = proposals[nextIssue]
    const after = { urls: proposals, next: (nextIssue + 1) % proposals.length }
    setProposed(after)
    if (proposals.length > 1) {
      try { localStorage.setItem(proposedKey, JSON.stringify(after)) } catch { /* In memory only. */ }
    }
    const tab = window.open(url, '_blank')
    if (tab) tab.opener = null
    // Browsers inside other apps often can't open a tab. The corrections are saved, so leaving the page is safe.
    else location.assign(url)
  }

  const clip = useRef<{ from: number; to: number } | null>(null)
  const saving = useRef(false)

  function playClip() {
    if (!activeSpot) return
    const from = Math.max(0, activeSpot.start - clipLeadIn)
    handleSeek(from)
    clip.current = { from, to: activeSpot.end + clipLeadOut }
  }

  // Stop at the end of the clip, unless the reader has moved somewhere else.
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    function onTime() {
      if (!clip.current || audio!.seeking) return
      const { from, to } = clip.current
      const time = audio!.currentTime
      if (time >= from - 1 && time < to) return
      if (time >= to && time < to + 1) audio!.pause()
      clip.current = null
    }
    audio.addEventListener('timeupdate', onTime)
    return () => audio.removeEventListener('timeupdate', onTime)
  }, [])

  useLayoutEffect(() => {
    clip.current = null
    if (!activeSpot) return
    const mark = root.current?.querySelector<HTMLElement>(`[data-spot="${CSS.escape(activeSpot.id)}"]`)
    if (!mark) return
    setSelectedBlockId(mark.dataset.cue!)
    const { top } = mark.getBoundingClientRect()
    const height = innerHeight - (document.querySelector('[data-player]')?.clientHeight ?? 0)
    // Leave room for the card under the passage.
    if (top < 80 || top > height * 0.45) window.scrollBy({ top: top - height * 0.25, behavior: 'instant' })
    if (!activeSpot.answer) playClip()
  }, [activeSpotId])

  function go(step: number) {
    const index = spots.findIndex(spot => spot.id === activeSpotId)
    setActiveSpotId(spots[(index + step + spots.length) % spots.length].id)
  }

  /** Runs one save at a time. */
  async function attempt(action: () => Promise<void>) {
    if (busy || saving.current) return
    saving.current = true
    try { await action() } finally { saving.current = false }
  }

  const choose = (label: string, lines: ReviewLine[] | null) => attempt(async () => {
    const spot = activeSpot!
    const next = lines ? reviewChanges(spotWords, lines) : []
    if (next.length && !await store([...changes, ...next])) return
    if (!await record(spot.id, { label, changes: next })) return
    const index = spots.indexOf(spot)
    const open = [...spots.slice(index + 1), ...spots.slice(0, index)].find(other => !other.answer)
    if (open) setActiveSpotId(open.id)
  })

  const undoAnswer = (id: string, answer: ReviewAnswer) => attempt(async () => {
    const kept = withoutAnswer(changes, answer)
    if (kept.length !== changes.length && !await store(kept)) return
    await record(id)
  })

  const correct = (change: Correction) => attempt(async () => {
    const spot = activeSpot && change.start < activeSpot.end && change.end > activeSpot.start ? activeSpot : null
    if (await store([...changes, change]) && spot) await record(spot.id, { label: spot.answer?.label ?? 'Corrected', changes: [...spot.answer?.changes ?? [], change] })
  })

  function undoLast() {
    const last = changes.at(-1)
    const spot = last ? spots.find(spot => spot.answer && withoutAnswer([last], spot.answer).length === 0) : leftAsIs.at(-1)
    if (spot) void undoAnswer(spot.id, spot.answer!)
    else void store(changes.slice(0, -1))
  }

  const reviewVoices = useMemo(() => {
    const people = assignableSpeakers.map(speaker => speaker.speakerId)
    return [...people, 'soundbite', ...people.map(id => 'recording:' + id)]
  }, [assignableSpeakers])
  const nextEpisode = review.next && { href: `/episodes/${review.next}/`, label: `Episode ${review.next.slice(5)}` }

  function handleSeek(seconds: number) {
    const audio = audioRef.current
    if (!audio) {
      return
    }

    clip.current = null
    audio.currentTime = seconds
    void audio.play().catch(() => {
      // Playback may still require a user gesture depending on the browser.
    })
  }

  return (
    <section className={`mx-auto max-w-3xl ${changes.length || leftAsIs.length ? 'pb-64 md:pb-44' : 'pb-36 md:pb-24'}`}>
      <div data-player className="fixed inset-x-0 bottom-0 z-40 bg-white shadow-[0_-6px_24px_rgb(0_0_0/0.05)] dark:bg-zinc-950">
        {changes.length + leftAsIs.length > 0 && (
          <div role="toolbar" aria-label="Saved corrections" className="border-t border-zinc-200 bg-zinc-100 px-4 py-2.5 dark:border-white/10 dark:bg-zinc-900">
            <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{[
                  changes.length && `${changes.length} ${changes.length === 1 ? 'correction' : 'corrections'}`,
                  leftAsIs.length && `${leftAsIs.length} left as is`,
                ].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="ml-auto flex flex-wrap justify-end gap-2">
                {unsaved && (
                  <button type="button" disabled={busy} onClick={() => store(changes)} aria-label="Save locally" title="Save locally" className={`${toolbarButton} w-9`}>
                    <Save size={18} aria-hidden="true" />
                  </button>
                )}
                <button type="button" disabled={busy} onClick={undoLast} aria-label="Undo last" title="Undo last" className={`${toolbarButton} w-9`}>
                  <Undo2 size={18} aria-hidden="true" />
                </button>
                <button type="button" onClick={handleOpenIssue} className={`${toolbarButton} px-3`}>
                  <GitHubIcon className="size-5" />
                  Propose changes{proposals.length > 1 && ` (${nextIssue + 1} of ${proposals.length})`}
                </button>
              </div>
            </div>
          </div>
        )}
        {audioUrl && <TranscriptPlayer audio={audioRef} title={episodeTitle} src={audioUrl} chapters={chapters} />}
      </div>
      {audioUrl && <SyncToAudio root={root} audio={audioRef} hidden={Boolean(activeSpot)} />}
      {participants.length > 0 && (
        <div className="mt-3 border-b border-zinc-200 pb-4 dark:border-white/10">
          <ul aria-label="Speakers in this episode"
            className="-mx-2 flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
            {participants.map(speaker => (
              <li key={speaker.speakerId} className="w-28 shrink-0 snap-start sm:w-36">
                <a href={`/search/?q=${encodeURIComponent(speaker.displayName)}`}
                  className="tap-tint flex h-full flex-col items-center rounded-xl px-1 py-2 text-center focus-visible:-outline-offset-2">
                  <SpeakerAvatar speaker={speaker} size="episode" />
                  <span className="mt-2 text-sm font-semibold text-balance wrap-anywhere">{speaker.displayName}</span>
                  <span className="mt-0.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400" title={formatWords(speaker.count)}>
                    {formatCompactWords(speaker.count)} {speaker.count === 1 ? 'word' : 'words'}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <PassageToolbar root={root} blocks={blocks} speakers={speakers} mentionedIn={mentionedIn} busy={busy}
        save={correct} />
      {activeSpot && (
        <ReviewCard root={root} spot={activeSpot} now={currentLines(spotWords)} position={spots.indexOf(activeSpot) + 1} count={spots.length}
          voices={reviewVoices} voiceName={id => labels.get(id) || 'Unknown speaker'} busy={busy}
          nextEpisode={spots.every(spot => spot.answer) ? nextEpisode || undefined : undefined}
          choose={choose} undo={() => undoAnswer(activeSpot.id, activeSpot.answer!)} go={go} replay={playClip} close={() => setActiveSpotId(null)} />
      )}
      <div ref={root} className="space-y-8 py-6">
        {sections.map(({ key, paragraphs, title }) => {
          const first = paragraphs[0][0]
          const speaker = speakerLookup.get(key)
          const recordedSpeaker = key.startsWith('recording:') ? speakerLookup.get(key.slice(10)) : undefined
          const hint = sourceSpeakerHints[key]
          const suggested = speakerLookup.get(hint?.existingSpeakerId ?? hint?.suggestedSpeakerId ?? '')
          const name = labels.get(key) ?? suggested?.displayName ?? first.sourceSpeakerKey ?? 'Unlabeled'
          return (
            <section key={first.blockId}>
              {title && <h2 className="mb-5 border-t border-zinc-200 pt-8 text-xl font-semibold tracking-tight text-balance text-zinc-950 dark:border-white/10 dark:text-white">{title}</h2>}
              <h3 className="mb-1">
                <button type="button" className="tap-tint -mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center gap-3 rounded-lg px-2 py-1 text-left sm:gap-4"
                  aria-label={`Play ${name} at ${formatTimestamp(first.startSeconds)}`}
                  onClick={event => { if (event.detail) event.currentTarget.blur(); setSelectedBlockId(first.blockId); handleSeek(first.startSeconds) }}>
                  <SpeakerAvatar speaker={speaker ?? recordedSpeaker ?? { displayName: name }} stacked />
                  <span className="font-semibold">{name}</span>
                  <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{formatTimestamp(first.startSeconds)}</span>
                </button>
              </h3>
              <div className="pl-11 sm:pl-12">
                <div className="space-y-4 text-base leading-7 text-zinc-700 sm:text-[17px] sm:leading-8 dark:text-zinc-200">
                  {paragraphs.map(paragraph => (
                    <p key={paragraph[0].blockId}>
                      {paragraph.map((block, i) => {
                        const selected = selectedBlockId === block.blockId
                        const spot = spotAt(block)
                        const active = spot && spot === activeSpot
                        // Mark the space between two cues of the same passage too.
                        const joined = spot && i > 0 && spot === spotAt(paragraph[i - 1])
                        return (
                          <Fragment key={block.blockId}>
                            {i > 0 && !joined && ' '}
                            <span className={active ? 'rounded bg-emerald-100 underline decoration-emerald-600 decoration-2 underline-offset-4 dark:bg-emerald-400/15 dark:decoration-emerald-400'
                              : spot && 'underline decoration-amber-500 decoration-dotted decoration-2 underline-offset-4'}>
                            {joined && ' '}
                            <span data-cue={block.blockId} data-spot={spot?.id} tabIndex={selected || spot ? 0 : -1} aria-description={spot?.question}
                              onKeyDown={event => {
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  if (spot && !active) setActiveSpotId(spot.id)
                                  else handleSeek(block.startSeconds)
                                }
                              }}
                              ref={node => { rowRefs.current[block.blockId] = node }}
                              onClick={event => {
                                if (!window.getSelection()?.isCollapsed || event.detail > 1) return
                                if (spot && !active) {
                                  event.currentTarget.blur()
                                  setActiveSpotId(spot.id)
                                  return
                                }
                                setSelectedBlockId(block.blockId)
                                const target = event.target
                                if (!(target instanceof HTMLElement) || !target.dataset.startMs || !audioUrl) return
                                event.currentTarget.blur()
                                handleSeek(Math.max(0, Number(target.dataset.startMs) - wordLeadInMs) / 1000)
                              }}
                              className="inline cursor-text scroll-mt-16 scroll-mb-40 select-text rounded focus-visible:outline-blue-500 md:scroll-mb-28">
                              {audioUrl ? <TimedWords block={block} mentions={mentions.get(block.blockId)} speakers={speakersByName} /> : block.text}
                            </span>
                            </span>
                          </Fragment>
                        )
                      })}
                    </p>
                  ))}
                </div>
              </div>
            </section>
          )
        })}
      </div>
    </section>
  )
}
