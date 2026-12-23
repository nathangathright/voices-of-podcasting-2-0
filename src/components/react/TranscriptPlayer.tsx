// Audio-only adaptation of https://diceui.com/docs/components/base/media-player#audio-player
import {
  Container, Controls, createPlayer, MuteButton, PlayButton, usePlaybackRateOptions,
  TimeSlider, VolumeSlider,
} from '@videojs/react'
import { Listbox, ListboxButton, ListboxOption, ListboxOptions, Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { Audio, audioFeatures } from '@videojs/react/audio'
import { Pause, Play, Check, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'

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
    <Popover className="grid w-16 place-items-center">
      <PopoverButton aria-label="Volume" title="Volume" className={button}
        onPointerUp={event => event.stopPropagation()}>
        <Icon />
      </PopoverButton>
      <PopoverPanel anchor="top" onPointerUp={event => event.stopPropagation()}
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
        className={`${button} min-w-16 text-sm font-medium tabular-nums`}>
        {rate.rate}x
      </ListboxButton>
      <ListboxOptions anchor="top" modal={false} onPointerUp={event => event.stopPropagation()}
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

export function TranscriptPlayer({ audio, src, title }: {
  audio: RefObject<HTMLAudioElement | null>
  src: string
  title: string
}) {
  const [error, setError] = useState(false)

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
        <Controls.Root visibility="always">
          <Controls.Content className="flex w-full flex-col">
            <TimeSlider.Root className={`${slider} group/seek -mt-2.5 w-full`}>
              <TimeSlider.Track className="relative h-1 w-full overflow-hidden bg-zinc-200 dark:bg-zinc-700">
                <TimeSlider.Buffer className="absolute inset-y-0 left-0 w-(--media-slider-buffer) bg-zinc-400" />
                <TimeSlider.Fill className={`${fill} group-data-dragging/seek:w-(--media-slider-pointer)`} />
              </TimeSlider.Track>
              <TimeSlider.Thumb className={`${thumb} [left:clamp(5px,var(--media-slider-fill),100%-5px)] group-data-dragging/seek:[left:clamp(5px,var(--media-slider-pointer),100%-5px)]`} />
              <TimeSlider.Preview className="pointer-events-none absolute bottom-full mb-1 rounded-md bg-zinc-900 px-2 py-1 text-xs text-white opacity-0 shadow group-data-pointing/seek:opacity-100 group-data-dragging/seek:opacity-100 dark:bg-white dark:text-zinc-950">
                <TimeSlider.Value type="pointer" />
              </TimeSlider.Preview>
            </TimeSlider.Root>
            {error && <p role="alert" className="text-center text-sm">Audio unavailable</p>}
            <div className="flex items-center justify-center gap-2">
              <PlaybackSpeed />
              <PlayButton aria-keyshortcuts="Space" className={`${button} group/play`}>
                <Play className="hidden fill-current group-data-paused/play:block" />
                <Pause className="fill-current group-data-paused/play:hidden" />
              </PlayButton>
              <VolumeControl />
            </div>
          </Controls.Content>
        </Controls.Root>
      </Container>
    </Player>
  )
}
