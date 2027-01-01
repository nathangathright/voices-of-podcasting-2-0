import { GitHubIcon } from './GitHubIcon'
import { Save, Undo2 } from 'lucide-react'
import { SpeakerAvatar } from './SpeakerAvatar'
import { MentionAvatar } from './MentionAvatar'
import { blockMentions, mentionBetween } from '../../lib/blockMentions'
import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { SyncToAudio } from './SyncToAudio'
import { formatCompactWords, formatWords } from '../../lib/social'
import { TranscriptPlayer } from './TranscriptPlayer'
import { PassageToolbar } from './PassageToolbar'
import { useCorrections } from './useCorrections'
import { applyCorrections, isMention, voiceLabels, type Passage } from '../../lib/transcriptSelection'
import { groupSpeakerTurns, divideTurns, snapChapters, splitAtChapters, currentPassage, currentWord, formatTimestamp, type Chapter, type MentionTag, type TranscriptBlock } from '../../lib/transcript'
import { getGithubIssueUrl } from '../../lib/site'

const wordLeadInMs = 250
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
  const {base, changes, store, busy, message} = useCorrections(episodeId, storageKey + ':passages', transcriptBlocks)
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
  const { blocks, tags } = useMemo(() => {
    const corrected = applyCorrections(original, changes)
    // Local saves replay every change over the baseline, so they already include the published tags.
    return {
      blocks: splitAtChapters(corrected.blocks, chapters),
      tags: base === transcriptBlocks ? [...mentionTags, ...corrected.tags] : corrected.tags,
    }
  }, [changes, original, base, transcriptBlocks, mentionTags, chapters])
  const participants = useMemo(() => {
    const totals = new Map<string, number>()
    for (const block of blocks) {
      const id = block.assignedSpeakerId
      if (!id) continue
      const count = block.wordStartsMs?.length ?? block.text.trim().split(/\s+/).length
      totals.set(id, (totals.get(id) ?? 0) + count)
    }
    return assignableSpeakers.filter(s => totals.has(s.speakerId)).map(s => ({
      ...s, count: totals.get(s.speakerId)!,
    }))
  }, [blocks, assignableSpeakers])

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

  function handleOpenIssue() {
    const lines = changes.map(change => {
      const time = `- ${formatTimestamp(change.start)}–${formatTimestamp(change.end)}`
      if (isMention(change)) {
        const mentioned = change.mention ? labels.get(change.mention) ?? change.mention : 'Not a speaker'
        return `${time} · Mention\n  Text: ${change.original}\n  Speaker: ${mentioned}`
      }
      const name = labels.get(change.speakerId) ?? change.speakerId
      return `${time} · ${name}\n  Original: ${change.original}\n  Correction: ${change.text}`
    })
    const url = new URL(getGithubIssueUrl())
    url.searchParams.set('title', `[Transcript correction] ${episodeId} · ${episodeTitle}`)
    url.searchParams.set('body', [episodeUrl, transcriptUrl, ...lines].filter(Boolean).join('\n\n'))
    window.open(url.toString(), '_blank', 'noopener,noreferrer')
  }

  function handleSeek(seconds: number) {
    const audio = audioRef.current
    if (!audio) {
      return
    }

    audio.currentTime = seconds
    void audio.play().catch(() => {
      // Playback may still require a user gesture depending on the browser.
    })
  }

  return (
    <section className={`mx-auto max-w-3xl ${changes.length ? 'pb-64 md:pb-44' : 'pb-36 md:pb-24'}`}>
      <div data-player className="fixed inset-x-0 bottom-0 z-40 bg-white shadow-[0_-6px_24px_rgb(0_0_0/0.05)] dark:bg-zinc-950">
        {changes.length > 0 && (
          <div role="toolbar" aria-label="Saved corrections" className="border-t border-zinc-200 bg-zinc-100 px-4 py-2.5 dark:border-white/10 dark:bg-zinc-900">
            <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{changes.length} {changes.length === 1 ? 'correction' : 'corrections'}</span>
                {(busy || (message && message !== 'Browser draft')) && (
                  <span role="status" className="text-xs text-zinc-500 dark:text-zinc-400">{busy ? 'Saving…' : message}</span>
                )}
              </div>
              <div className="ml-auto flex flex-wrap justify-end gap-2">
                {['Browser draft', 'Not saved to disk'].includes(message) && (
                  <button type="button" disabled={busy} onClick={() => store(changes)} aria-label="Save locally" title="Save locally" className={`${toolbarButton} w-9`}>
                    <Save size={18} aria-hidden="true" />
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => store(changes.slice(0, -1))} aria-label="Undo last" title="Undo last" className={`${toolbarButton} w-9`}>
                  <Undo2 size={18} aria-hidden="true" />
                </button>
                <button type="button" onClick={handleOpenIssue} aria-label="Propose changes on GitHub" className={`${toolbarButton} px-3`}>
                  <GitHubIcon className="size-5" />
                  Propose changes
                </button>
              </div>
            </div>
          </div>
        )}
        {audioUrl && <TranscriptPlayer audio={audioRef} title={episodeTitle} src={audioUrl} chapters={chapters} />}
      </div>
      {audioUrl && <SyncToAudio root={root} audio={audioRef} />}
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
        save={change => store([...changes, change])} />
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
                        return (
                          <span key={block.blockId}>
                            {i > 0 && ' '}
                            <span data-cue={block.blockId} tabIndex={selected ? 0 : -1}
                              onKeyDown={event => {
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  handleSeek(block.startSeconds)
                                }
                              }}
                              ref={node => { rowRefs.current[block.blockId] = node }}
                              onClick={event => {
                                if (!window.getSelection()?.isCollapsed || event.detail > 1) return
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
