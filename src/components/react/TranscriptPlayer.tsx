// Audio-only adaptation of https://diceui.com/docs/components/base/media-player#audio-player
import {
  Container, Controls, createPlayer, MuteButton, PlayButton, usePlaybackRateOptions,
  TimeSlider, VolumeSlider,
} from '@videojs/react'
import { Listbox, ListboxButton, ListboxOption, ListboxOptions, Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { Audio, audioFeatures } from '@videojs/react/audio'
import { Pause, Play, Check, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import type { Chapter } from '../../lib/transcript'

const { Player, usePlayer } = createPlayer({ features: audioFeatures })
const button = 'relative grid size-10 place-items-center rounded-lg transition-colors hover:bg-zinc-100 focus-visible:outline-2 disabled:opacity-50 dark:hover:bg-white/10 [&_svg]:size-5'
const slider = 'relative flex h-6 cursor-pointer touch-none select-none items-center'
const track = 'relative h-1 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700'
const fill = 'absolute inset-y-0 left-0 w-(--media-slider-fill) bg-current'
const thumb = 'absolute top-1/2 size-2.5 -translate-1/2 rounded-full bg-current hover:ring-4 focus-visible:ring-4 ring-zinc-400/40'

const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

function VolumeControl() {
  const silent = usePlayer(state => state.muted || state.volume === 0)
  const Icon = silent ? VolumeX : Volume2
  return (
    <Popover>
      <PopoverButton aria-label="Volume" title="Volume" className={button}
        onPointerUp={event => event.stopPropagation()}>
        <Icon />
      </PopoverButton>
      <PopoverPanel anchor="top end" onPointerUp={event => event.stopPropagation()}
        className="z-50 flex items-center gap-2 rounded-lg bg-white py-1 pr-5 pl-1 text-zinc-950 shadow-lg ring-1 ring-black/10 [--anchor-gap:10px] dark:bg-zinc-900 dark:text-white dark:ring-white/15">
        <MuteButton className={button}><Icon /></MuteButton>
        <VolumeSlider.Root className={`${slider} h-10 w-32`}>
          <VolumeSlider.Track className={track}><VolumeSlider.Fill className={fill} /></VolumeSlider.Track>
          <VolumeSlider.Thumb className={`${thumb} left-(--media-slider-fill)`} />
        </VolumeSlider.Root>
      </PopoverPanel>
    </Popover>
  )
}

function PlaybackSpeed() {
  const rate = usePlaybackRateOptions()
  if (!rate || rate.hidden) return null

  return (
    <Listbox value={rate.value} onChange={rate.setValue} disabled={rate.disabled}>
      <ListboxButton aria-label={`${rate.label}, ${rate.selectedLabel}`} title={rate.label}
        onPointerUp={event => event.stopPropagation()}
        className={`${button} text-sm font-medium tabular-nums`}>
        {rate.rate}x
      </ListboxButton>
      <ListboxOptions anchor="top start" modal={false} onPointerUp={event => event.stopPropagation()}
        className="z-50 min-w-28 rounded-lg bg-white p-1 text-sm text-zinc-950 shadow-lg ring-1 ring-black/10 outline-none [--anchor-gap:10px] dark:bg-zinc-900 dark:text-white dark:ring-white/15">
        {rate.options.map(option => (
          <ListboxOption key={option.value} value={option.value} aria-label={option.ariaLabel} disabled={option.disabled}
            className="group flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 data-focus:bg-zinc-100 dark:data-focus:bg-white/10">
            <Check aria-hidden className="invisible size-4 group-data-selected:visible" />
            {option.label}
          </ListboxOption>
        ))}
      </ListboxOptions>
    </Listbox>
  )
}

/** Gives the time slider its markers and titles. */
function ChapterTrack({ chapters }: { chapters: Chapter[] }) {
  const player = usePlayer()
  useEffect(() => {
    const track = player.addTextTrack({ kind: 'chapters', cues: chapters.map(({ startTime, title }) => ({ startTime, text: title })) })
    return () => track.remove()
  }, [player, chapters])
  return null
}

function ChapterButton({ audio, chapters, step }: {
  audio: RefObject<HTMLAudioElement | null>
  chapters: Chapter[]
  step: -1 | 1
}) {
  const atLast = usePlayer(state => state.currentTime >= chapters[chapters.length - 1].startTime)
  const label = step < 0 ? 'Previous chapter' : 'Next chapter'
  function skip() {
    const el = audio.current!
    // Like a music player, going back restarts the chapter unless it has only just begun.
    const target = step > 0 ? chapters.find(({ startTime }) => startTime > el.currentTime + 0.1)?.startTime
      : chapters.findLast(({ startTime }) => startTime < el.currentTime - 3)?.startTime ?? 0
    if (target != null) el.currentTime = target
  }
  const Icon = step < 0 ? SkipBack : SkipForward
  return (
    <button type="button" aria-label={label} title={label} disabled={step > 0 && atLast} onClick={skip} className={button}>
      <Icon className="fill-current" />
    </button>
  )
}

export function TranscriptPlayer({ audio, src, title, chapters: published }: {
  audio: RefObject<HTMLAudioElement | null>
  src: string
  title: string
  chapters: Chapter[]
}) {
  const [error, setError] = useState(false)
  // The opening chapter includes anything before the first word.
  const chapters = useMemo(() => published.map((chapter, i) => i ? chapter : { ...chapter, startTime: 0 }), [published])

  useEffect(() => {
    const el = audio.current!
    function onKey(event: KeyboardEvent) {
      if ((event.code !== 'Space' && event.key !== ' ') || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable ||
        target.closest('input:not([type=range]), textarea, select, button, a, [role="button"], [role="dialog"], [role="listbox"]'))) return
      event.preventDefault()
      if (event.repeat) return
      if (el.paused) void el.play().catch(() => setError(true))
      else el.pause()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [audio])

  return (
    <Player defaultPlaybackRates={speeds}>
      <Container aria-label={title} className="bg-white pb-[max(0.5rem,env(safe-area-inset-bottom))] text-zinc-950 dark:bg-zinc-950 dark:text-white"
        onClick={event => {
          if (event.detail && event.target instanceof Element) event.target.closest('button')?.blur()
        }}>
        <Audio ref={audio} src={src} preload="metadata" className="sr-only"
          onError={() => setError(true)} onPlaying={() => setError(false)} />
        <ChapterTrack chapters={chapters} />
        <Controls.Root visibility="always">
          <Controls.Content className="flex w-full flex-col">
            <TimeSlider.Root className={`${slider} group/seek -mt-2.5 w-full`}>
              <TimeSlider.Track className="relative h-1 w-full overflow-hidden bg-zinc-200 dark:bg-zinc-700">
                <TimeSlider.Buffer className="absolute inset-y-0 left-0 w-(--media-slider-buffer) bg-zinc-400" />
                <TimeSlider.Fill className={`${fill} group-data-dragging/seek:w-(--media-slider-pointer)`} />
                <TimeSlider.Chapters className="absolute inset-0" renderChapter={props => (
                  <div {...props} className="absolute inset-y-0 left-(--media-slider-chapter-start) w-px bg-white first:hidden sm:w-0.5 dark:bg-zinc-950" />
                )} />
              </TimeSlider.Track>
              <TimeSlider.Thumb className={`${thumb} [left:clamp(5px,var(--media-slider-fill),100%-5px)] group-data-dragging/seek:[left:clamp(5px,var(--media-slider-pointer),100%-5px)]`} />
              <TimeSlider.Preview className="pointer-events-none absolute bottom-full mb-1 rounded-md bg-zinc-900 text-xs text-white opacity-0 shadow group-data-pointing/seek:opacity-100 group-data-dragging/seek:opacity-100 dark:bg-white dark:text-zinc-950">
                {/* The slider measures this box without its own padding to keep it on screen. */}
                <div className="flex max-w-screen gap-2 px-2 py-1 whitespace-nowrap">
                  <TimeSlider.Value type="pointer" className="tabular-nums" />
                  <TimeSlider.ChapterTitle className="min-w-0 truncate font-medium empty:hidden" />
                </div>
              </TimeSlider.Preview>
            </TimeSlider.Root>
            {error && <p role="alert" className="text-center text-sm">Audio unavailable</p>}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center px-2">
              <div className="justify-self-start"><PlaybackSpeed /></div>
              <div className="flex items-center gap-2">
                {chapters.length > 1 && <ChapterButton audio={audio} chapters={chapters} step={-1} />}
                <PlayButton aria-keyshortcuts="Space" className={`${button} group/play`}>
                  <Play className="hidden fill-current group-data-paused/play:block" />
                  <Pause className="fill-current group-data-paused/play:hidden" />
                </PlayButton>
                {chapters.length > 1 && <ChapterButton audio={audio} chapters={chapters} step={1} />}
              </div>
              <div className="justify-self-end"><VolumeControl /></div>
            </div>
          </Controls.Content>
        </Controls.Root>
      </Container>
    </Player>
  )
}
