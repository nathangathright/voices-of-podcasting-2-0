import type { ReactNode } from 'react'
import { formatCompactWords, formatSpeakingTime, formatWords } from '../../lib/social'
import { SpeakerAvatar } from './SpeakerAvatar'
import type { LeaderboardRow } from './types'

type Props = {
  speaker: LeaderboardRow
  children?: ReactNode
}

export function SearchCard({ speaker, children }: Props) {
  const scored = speaker.episodesAppeared > speaker.unscored
  const stats = [
    { label: 'speaking', value: scored ? formatSpeakingTime(speaker.minutesSpoken) : '—' },
    { label: 'words', value: scored ? formatCompactWords(speaker.wordsSpoken) : '—', title: scored ? formatWords(speaker.wordsSpoken) : undefined },
    { label: 'wpm', value: speaker.wpm ?? '—' },
  ]

  return (
    <section aria-label={speaker.displayName}
      className="border-b border-zinc-950/10 bg-zinc-100/60 p-4 sm:px-6 sm:py-8 dark:border-white/10 dark:bg-white/5">
      {/* Phones put the stats beside the photo and the name below. Wider screens put everything beside the photo. */}
      <div className="mx-auto grid max-w-md grid-cols-[auto_1fr] items-center gap-x-5 sm:gap-x-8">
        <div className="flex sm:row-span-2">
          <SpeakerAvatar speaker={speaker} size="card" />
        </div>
        <div className="col-span-2 mt-3 sm:col-span-1 sm:col-start-2 sm:mt-0 sm:self-end">
          <h1 className="text-lg/6 font-semibold tracking-tight wrap-anywhere text-zinc-950 sm:text-xl/7 dark:text-white">{speaker.displayName}</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{speaker.title}</p>
        </div>
        <dl className="col-start-2 row-start-1 flex justify-around gap-3 text-center sm:row-start-2 sm:mt-3 sm:self-start sm:justify-start sm:gap-6">
          {stats.map(({ label, value, title }) => (
            <div key={label} className="flex flex-col-reverse sm:flex-row-reverse sm:items-baseline sm:gap-1">
              <dt className="text-[0.8125rem]/5 text-zinc-500 sm:text-sm dark:text-zinc-400">{label}</dt>
              <dd className="text-lg/6 font-semibold whitespace-nowrap tabular-nums text-zinc-950 sm:text-sm dark:text-white" title={title}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {children}
    </section>
  )
}
