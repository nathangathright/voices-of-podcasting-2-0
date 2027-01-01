import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, computePosition, flip, inline, offset, shift } from '@floating-ui/dom'
import { Combobox, ComboboxInput, ComboboxOptions, ComboboxOption, Listbox, ListboxButton, ListboxOptions, ListboxOption } from '@headlessui/react'
import { AtSign, Check, FilePlay, MessageCircleText, Speech, SquarePen, UserCheck, X } from 'lucide-react'
import { readPassage, type Correction, type Passage, type SpeechCorrection } from '../../lib/transcriptSelection'

const types = {
  live: { label: 'Host or guest', icon: UserCheck },
  recording: { label: 'Known speaker clip', icon: MessageCircleText },
  soundbite: { label: 'Unknown soundbite', icon: FilePlay },
}
const nobody = { speakerId: 'none', displayName: 'Not a speaker' }
// Stays in view when the list opens at the current speaker.
const pinned = 'sticky top-0 bg-white dark:bg-zinc-800 dark:data-focus:bg-zinc-700'
type SpeechType = keyof typeof types
const button = 'grid size-9 shrink-0 place-items-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40'
const menu = 'absolute inset-x-0 top-full mt-1 max-h-44 overflow-y-auto rounded-lg bg-white p-1 shadow-lg ring-1 ring-black/10 dark:bg-zinc-800 dark:ring-white/10 group-data-above:top-auto group-data-above:bottom-full group-data-above:mb-1'
const option = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 data-focus:bg-zinc-100 dark:data-focus:bg-white/10'

export function PassageToolbar({ root, blocks, speakers, mentionedIn, save, busy }: {
  root: RefObject<HTMLDivElement | null>
  blocks: Passage[]
  speakers: { speakerId: string; displayName: string }[]
  mentionedIn: (start: number, end: number) => string | undefined
  save: (change: Correction) => void
  busy: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<{range: Range; value: SpeechCorrection} | null>(null)
  const [mode, setMode] = useState<'actions' | 'speech' | 'text' | 'mention'>('actions')
  const [kind, setKind] = useState<SpeechType>('live')
  const [query, setQuery] = useState('')
  const [speaker, setSpeaker] = useState('')
  const [text, setText] = useState('')

  function close() {
    setSelection(null)
    window.getSelection()?.removeAllRanges()
  }

  useEffect(() => {
    const byId = new Map(blocks.map(b => [b.blockId,b]))
    let timer = 0
    let dragging = false
    function read() {
      if (dragging || panel.current?.contains(document.activeElement)) return
      const native = window.getSelection()
      if (!native?.rangeCount || native.isCollapsed || !root.current) {
        setSelection(null)
        return
      }
      const range = native.getRangeAt(0).cloneRange()
      const value = readPassage(root.current, range, byId)
      if (!value) { setSelection(null); return }
      setKind(value.speakerId === 'soundbite' ? 'soundbite' : value.speakerId.startsWith('recording:') ? 'recording' : 'live')
      setSpeaker(value.speakerId === 'soundbite' ? '' : value.speakerId.replace(/^recording:/, ''))
      setQuery('')
      setText(value.text)
      setMode('actions')
      setSelection({range,value})
    }
    function schedule() {
      clearTimeout(timer)
      timer = window.setTimeout(read, 70)
    }
    function down(e: PointerEvent) {
      if (panel.current?.contains(e.target as Node)) return
      dragging = true
      setSelection(null)
    }
    function up() { if (dragging) { dragging = false; schedule() } }
    function escape(e: KeyboardEvent) { if (!e.defaultPrevented && e.key === 'Escape' && panel.current) close() }
    document.addEventListener('selectionchange', schedule)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    document.addEventListener('keydown', escape)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', schedule)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
      document.removeEventListener('keydown', escape)
    }
  }, [blocks,root])

  useEffect(() => {
    const el = panel.current
    if (!selection || !el) return
    const { range } = selection
    const anchor = {
      contextElement: root.current!,
      getBoundingClientRect: () => range.getBoundingClientRect(),
      getClientRects: () => range.getClientRects(),
    }
    const position = async () => {
      const bottom = (document.querySelector('[data-player]')?.clientHeight ?? 0) + 10
      const padding = {top:10,bottom,left:10,right:10}
      const { x,y } = await computePosition(anchor,el,{
        strategy:'fixed',placement:'top',middleware:[inline(),offset(9),flip({padding}),shift({padding,crossAxis:true})],
      })
      el.toggleAttribute('data-above', y + el.offsetHeight + 190 > innerHeight - bottom && y > innerHeight - bottom - y - el.offsetHeight)
      const rect = range.getBoundingClientRect()
      Object.assign(el.style,{left:x+'px',top:y+'px',visibility:rect.bottom < 0 || rect.top > innerHeight-bottom ? 'hidden' : 'visible'})
    }
    return autoUpdate(anchor,el,position)
  }, [selection,root])

  if (!selection) return null
  const { value } = selection
  const cleaned = text.trim().replace(/\s+/g,' ')
  const KindIcon = types[kind].icon
  const people = mode === 'mention' ? [nobody, ...speakers] : speakers
  const matches = people.filter(s => s.displayName.toLowerCase().includes(query.trim().toLowerCase()))
  const selected = query ? people.find(s => s.displayName.toLowerCase() === query.trim().toLowerCase())?.speakerId : speaker
  const id = kind === 'soundbite' ? 'soundbite' : selected && (kind === 'recording' ? 'recording:' + selected : selected)
  const canSave = !busy && (mode === 'mention'
    ? selected && selected !== mentionedIn(value.start, value.end)
    : cleaned && id && (id !== value.speakerId || cleaned !== value.original))

  const picker = (label: string) => (
    <Combobox immediate value={speaker} onChange={id => { setSpeaker(id ?? ''); setQuery('') }}>
      <ComboboxInput autoFocus aria-label={label} placeholder="Search speakers" autoComplete="off"
        displayValue={(id: string) => people.find(s => s.speakerId === id)?.displayName ?? ''}
        onFocus={e => {
          // The current name is filled in after focus, so wait for it. Typing then replaces it.
          const input = e.currentTarget
          requestAnimationFrame(() => input.select())
        }}
        onChange={e => { setQuery(e.target.value); setSpeaker('') }}
        className="min-w-0 flex-1 rounded-md border border-zinc-300 px-2 py-1.5 dark:border-zinc-600" />
      <ComboboxOptions modal={false} className={`${menu} ${mode === 'mention' ? 'scroll-pt-10' : ''}`}>
        {matches.length === 0 && <div className="p-2 text-zinc-500">No speakers found</div>}
        {matches.map(person => <ComboboxOption key={person.speakerId} value={person.speakerId} className={`${option} ${person === nobody ? pinned : ''}`}>
          {person.displayName}
        </ComboboxOption>)}
      </ComboboxOptions>
    </Combobox>
  )

  return createPortal(
    <div ref={panel} role="dialog" aria-label="Correct selection" style={{visibility:'hidden'}}
      className={`group fixed z-50 max-w-[calc(100vw-20px)] rounded-xl border border-zinc-200 bg-white p-1.5 text-sm shadow-xl motion-safe:transition-[width] motion-safe:duration-150 dark:border-zinc-700 dark:bg-zinc-800 ${mode === 'actions' ? 'w-[130px]' : 'w-[334px]'}`}>
      {mode === 'actions' ? (
        <div className="flex gap-1">
          <button type="button" title="Assign speaker" aria-label="Assign speaker" className={button}
            onClick={() => setMode('speech')}><Speech size={18} /></button>
          <button type="button" title="Edit text" aria-label="Edit text" className={button}
            onClick={() => setMode('text')}><SquarePen size={17} /></button>
          <button type="button" title="Tag mention" aria-label="Tag mention" className={button}
            onClick={() => { setSpeaker(mentionedIn(value.start, value.end) ?? ''); setMode('mention') }}><AtSign size={17} /></button>
        </div>
      ) : (
        <form className="flex w-full items-center gap-1" onSubmit={e => {
          e.preventDefault()
          if (!canSave) return
          if (mode === 'mention') {
            save({start: value.start, end: value.end, original: value.original, mention: selected === nobody.speakerId ? null : selected!})
          } else if (id) save({...value, text: cleaned, speakerId: id})
          close()
        }}>
          {mode === 'mention' ? picker('Speaker mentioned') : mode === 'speech' ? (
            <>
              <Listbox value={kind} onChange={setKind}>
                <ListboxButton aria-label={`Speech type: ${types[kind].label}`} title={types[kind].label} className={button}>
                  <KindIcon size={18} />
                </ListboxButton>
                <ListboxOptions modal={false} className={menu}>
                  {(Object.keys(types) as SpeechType[]).map(key => {
                    const { icon: Icon, label } = types[key]
                    return <ListboxOption key={key} value={key} className={option}>
                      <Icon size={17} />{label}{key === kind && <Check className="ml-auto" size={16} />}
                    </ListboxOption>
                  })}
                </ListboxOptions>
              </Listbox>
              {kind === 'soundbite' ? <span className="flex-1 text-zinc-500 dark:text-zinc-300">Recorded audio</span> : (
                picker('Speaker')
              )}
            </>
          ) : (
            <textarea autoFocus aria-label="Selected text" value={text} onChange={e => setText(e.target.value)}
              className="min-h-24 min-w-0 flex-1 rounded-lg border border-zinc-300 p-2 leading-6 dark:border-zinc-600" />
          )}
          <button type="button" aria-label="Cancel" className={button} onClick={close}><X size={17} /></button>
          <button type="submit" aria-label="Save correction" disabled={!canSave} className={button}><Check size={18} /></button>
        </form>
      )}
    </div>, document.body)
}
