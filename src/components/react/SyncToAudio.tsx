import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'

export function SyncToAudio({ root, audio, hidden }: {
  root: RefObject<HTMLDivElement | null>
  audio: RefObject<HTMLAudioElement | null>
  hidden: boolean
}) {
  const following = useRef(true)
  const expectedY = useRef(0)
  const [edge, setEdge] = useState<'top' | 'bottom' | null>(null)
  const [playerHeight, setPlayerHeight] = useState(0)

  function resume() {
    following.current = true
    setEdge(null)
    root.current?.querySelector('[aria-current="time"]')?.scrollIntoView({ block: 'center', behavior: 'instant' })
    expectedY.current = window.scrollY
  }

  useEffect(() => {
    const transcript = root.current!
    const player = audio.current!.closest('[data-player]')!
    let frame = 0
    expectedY.current = window.scrollY
    let started = false
    function measure() {
      frame = 0
      const word = transcript.querySelector('[aria-current="time"]')
      const el = audio.current
      if (!word || !el || el.ended || el.currentTime === 0) {
        setEdge(null)
        return
      }
      started = true
      const rect = word.getBoundingClientRect()
      const bottom = player.getBoundingClientRect().top
      const direction = rect.bottom <= 0 ? 'top' : rect.top >= bottom ? 'bottom' : null
      if (following.current && window.getSelection()?.isCollapsed && (rect.bottom > bottom - 12 || rect.top < 12)) {
        // Keep a known scroll position so only independent scrolling detaches playback.
        window.scrollBy({ top: rect.top - bottom * 0.4, behavior: 'instant' })
        expectedY.current = window.scrollY
        setEdge(null)
      } else {
        setEdge(direction)
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    function onScroll() {
      if (started && Math.abs(window.scrollY - expectedY.current) > 1) following.current = false
      expectedY.current = window.scrollY
      schedule()
    }
    const mutations = new MutationObserver(schedule)
    mutations.observe(transcript, { childList: true, subtree: true, attributeFilter: ['aria-current'] })
    const resize = new ResizeObserver(() => {
      setPlayerHeight(player.getBoundingClientRect().height)
      schedule()
    })
    resize.observe(player)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      mutations.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', schedule)
    }
  }, [audio,root])

  if (!edge || hidden) return null
  const Icon = edge === 'top' ? ArrowUp : ArrowDown
  return (
    <button type="button" onClick={resume}
      style={edge === 'top' ? { top: 16 } : { bottom: playerHeight + 16 }}
      className="fixed left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-zinc-950 px-4 py-2.5 text-sm font-medium text-white shadow-lg dark:bg-white dark:text-zinc-950">
      <Icon size={16} aria-hidden="true" />Sync to audio time
    </button>
  )
}
