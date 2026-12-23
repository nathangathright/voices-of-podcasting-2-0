import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions } from '@headlessui/react'
import { SpeakerAvatar } from './SpeakerAvatar'
import type { SearchSpeaker } from './types'
import { Icon } from '@iconify/react'
import { useId } from 'react'

export function TableSearch({
  label,
  placeholder,
  value,
  onChange,
  speakers,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (nextValue: string) => void
  speakers: SearchSpeaker[]
}) {
  const inputId = useId()
  const query = value.trim().toLowerCase()
  const matches = query ? speakers.filter(speaker => speaker.displayName.toLowerCase().includes(query)) : []

  return (
    <div className="border-b border-zinc-950/10 px-6 py-4 dark:border-white/10">
      <div className="w-full">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <div className="relative">
          <Icon
            icon="hugeicons:search-01"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
          />
          <Combobox value={value} onChange={(name) => onChange(name ?? '')}>
            <ComboboxInput
              id={inputId}
              type="search"
              autoComplete="off"
              placeholder={placeholder}
              onChange={(event) => onChange(event.target.value)}
              className="block w-full rounded-lg border border-zinc-950/10 bg-white py-2 pr-3 pl-9 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950/20 focus:outline-hidden focus:ring-2 focus:ring-zinc-950/10 dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-white/20 dark:focus:ring-white/10"
            />
            {matches.length > 0 && (
              <ComboboxOptions
                anchor="bottom start"
                modal={false}
                className="z-50 max-h-72 w-(--input-width) overflow-y-auto rounded-lg bg-white p-1 shadow-lg ring-1 ring-zinc-950/10 [--anchor-gap:4px] dark:bg-zinc-900 dark:ring-white/10"
              >
                {matches.map(speaker => (
                  <ComboboxOption key={speaker.speakerId} value={speaker.displayName}
                    className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-zinc-950 data-focus:bg-zinc-100 dark:text-white dark:data-focus:bg-white/10">
                    <SpeakerAvatar speaker={speaker} stacked />
                    {speaker.displayName}
                  </ComboboxOption>
                ))}
              </ComboboxOptions>
            )}
          </Combobox>
        </div>
      </div>
    </div>
  )
}
